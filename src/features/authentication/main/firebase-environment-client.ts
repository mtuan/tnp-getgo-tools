import { gunzipSync } from "node:zlib";
import { fetchWithRetry } from "./firebase-auth-http.js";
import type { FirebaseAuthService, GetGoEnvironment, Session } from "./firebase-auth.js";

export interface StorageObjectOptions {
  cacheControl?: string;
  /** "gzip" when `data` is already gzip-compressed; browsers then decompress it transparently. */
  contentEncoding?: "gzip";
  metadata?: Record<string, string>;
}

/** Storage requests wait longer between attempts (about 35 s in all), so a sync gets through a short network drop. */
const storageRetryDelays = [0, 1_000, 4_000, 10_000, 20_000];

/**
 * Firestore and Storage requests for one named environment, with that environment's own signed-in session.
 * The Dev and Prod pages use it so a page reads and writes only its own project, whichever environment Tools
 * is switched to.
 */
export class FirebaseEnvironmentClient {
  constructor(private readonly auth: FirebaseAuthService, readonly environment: GetGoEnvironment) {}

  async target() {
    const { firebase } = await this.auth.config(this.environment);
    return { projectId: firebase.projectId, bucket: firebase.storageBucket };
  }

  async signedInUser() {
    return (await this.auth.activeSession(false, this.environment))?.user ?? null;
  }

  private async session(forceRefresh = false): Promise<Session> {
    const session = await this.auth.activeSession(forceRefresh, this.environment);
    if (!session) throw new Error(`Sign in to ${this.environment} before changing its Firebase data.`);
    return session;
  }

  /** Sends a request with this environment's ID token, refreshing it once when Firebase refuses a stale one. */
  private async send(url: string | URL, init: RequestInit, label: string, timeoutMs: number, delays?: readonly number[]) {
    const request = (session: Session) => fetchWithRetry(url, {
      ...init,
      headers: { authorization: `Bearer ${session.idToken}`, ...init.headers },
    }, label, timeoutMs, delays);
    let response = await request(await this.session());
    if (response.status === 401 || response.status === 403) {
      await response.body?.cancel().catch(() => undefined);
      response = await request(await this.session(true));
    }
    return response;
  }

  async firestore(relativePath: string, init: RequestInit = {}): Promise<Response> {
    const { projectId } = await this.target();
    return this.send(
      `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(projectId)}/databases/(default)/documents${relativePath}`,
      { ...init, headers: { "content-type": "application/json", ...init.headers } },
      `Firestore request ${relativePath}`,
      30_000,
    );
  }

  /** Uploads one object with its content type, cache policy and custom metadata in a single multipart request. */
  async upload(objectPath: string, data: Uint8Array, contentType: string, options: StorageObjectOptions = {}) {
    const { bucket, projectId } = await this.target();
    const boundary = `getgo-${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}`;
    const metadata = JSON.stringify({
      name: objectPath,
      contentType,
      ...(options.cacheControl ? { cacheControl: options.cacheControl } : {}),
      ...(options.contentEncoding ? { contentEncoding: options.contentEncoding } : {}),
      ...(options.metadata ? { metadata: options.metadata } : {}),
    });
    const body = Buffer.concat([
      Buffer.from(`--${boundary}\r\nContent-Type: application/json; charset=utf-8\r\n\r\n${metadata}\r\n--${boundary}\r\nContent-Type: ${contentType}\r\n\r\n`),
      Buffer.from(data),
      Buffer.from(`\r\n--${boundary}--`),
    ]);
    const url = new URL(`https://firebasestorage.googleapis.com/v0/b/${encodeURIComponent(bucket)}/o`);
    url.searchParams.set("name", objectPath);
    const response = await this.send(url, {
      method: "POST",
      headers: { "content-type": `multipart/related; boundary=${boundary}`, "x-goog-upload-protocol": "multipart" },
      body,
    }, `Storage upload ${objectPath}`, 120_000, storageRetryDelays);
    if (!response.ok) {
      const payload = await response.json().catch(() => ({})) as { error?: { message?: string } };
      throw new Error(`Firebase Storage upload failed for “${objectPath}” in ${projectId} (HTTP ${response.status}): ${payload.error?.message ?? response.statusText}`);
    }
  }

  /** Whether an object exists. Content-addressed files never change, so existence is enough to skip an upload. */
  async exists(objectPath: string): Promise<boolean> {
    const { bucket } = await this.target();
    const response = await this.send(
      `https://firebasestorage.googleapis.com/v0/b/${encodeURIComponent(bucket)}/o/${encodeURIComponent(objectPath)}`,
      { method: "GET" },
      `Storage lookup ${objectPath}`,
      30_000,
      storageRetryDelays,
    );
    await response.body?.cancel().catch(() => undefined);
    if (response.status === 404) return false;
    // Storage answers 403 instead of 404 for a missing object the rules do not let this account read.
    if (response.status === 403) throw new Error(`Firebase Storage refused to read “${objectPath}” (HTTP 403). The Storage rules deployed on ${bucket} do not allow this path yet: deploy the Firebase rules (Firebase tab), then sync again.`);
    if (!response.ok) throw new Error(`Firebase Storage lookup failed for “${objectPath}” (HTTP ${response.status}).`);
    return true;
  }

  /** Paths of every Storage object under a prefix (Storage rules must allow reading it). */
  async list(prefix: string): Promise<string[]> {
    const { bucket } = await this.target();
    const names: string[] = [];
    let pageToken = "";
    do {
      const url = new URL(`https://firebasestorage.googleapis.com/v0/b/${encodeURIComponent(bucket)}/o`);
      url.searchParams.set("prefix", prefix);
      if (pageToken) url.searchParams.set("pageToken", pageToken);
      const response = await this.send(url, { method: "GET" }, `Storage list ${prefix}`, 30_000, storageRetryDelays);
      if (!response.ok) throw new Error(`Firebase Storage list failed for “${prefix}” (HTTP ${response.status}).`);
      const page = await response.json() as { items?: Array<{ name: string }>; nextPageToken?: string };
      names.push(...(page.items ?? []).map((item) => item.name));
      pageToken = page.nextPageToken ?? "";
    } while (pageToken);
    return names;
  }

  /** Deletes a Storage object; one that is already gone counts as deleted. */
  async remove(objectPath: string): Promise<void> {
    const { bucket } = await this.target();
    const response = await this.send(`https://firebasestorage.googleapis.com/v0/b/${encodeURIComponent(bucket)}/o/${encodeURIComponent(objectPath)}`, { method: "DELETE" }, `Storage delete ${objectPath}`, 30_000);
    await response.body?.cancel().catch(() => undefined);
    if (!response.ok && response.status !== 404) throw new Error(`Firebase Storage delete failed for “${objectPath}” (HTTP ${response.status}).`);
  }


  /** Downloads a Storage object (decompressed when it was stored gzip-encoded). */
  async download(objectPath: string): Promise<Buffer> {
    const { bucket } = await this.target();
    const response = await this.send(`https://firebasestorage.googleapis.com/v0/b/${encodeURIComponent(bucket)}/o/${encodeURIComponent(objectPath)}?alt=media`, { method: "GET" }, `Storage download ${objectPath}`, 60_000);
    if (!response.ok) throw new Error(`Firebase Storage download failed for “${objectPath}” (HTTP ${response.status}).`);
    const data = Buffer.from(await response.arrayBuffer());
    // fetch decompresses when Storage sends Content-Encoding: gzip; a raw gzip body starts with 1f 8b.
    return data[0] === 0x1f && data[1] === 0x8b ? gunzipSync(data) : data;
  }

}
