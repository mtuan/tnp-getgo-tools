/** HTTP helpers shared by the Firebase sign-in service and the per-environment Firebase client. */
export function tokenClaims(idToken: string): Record<string, unknown> {
  try {
    return JSON.parse(Buffer.from(idToken.split('.')[1] ?? '', 'base64url').toString('utf8')) as Record<string, unknown>;
  } catch {
    return {};
  }
}

export function isFirebaseIdToken(value: string): boolean {
  const parts = value.split(".");
  if (parts.length !== 3 || !parts.every(Boolean)) return false;
  try {
    const payload = JSON.parse(Buffer.from(parts[1], "base64url").toString("utf8")) as {
      aud?: unknown;
      iss?: unknown;
      sub?: unknown;
      exp?: unknown;
    };
    return typeof payload.aud === "string" &&
      typeof payload.iss === "string" &&
      payload.iss.startsWith("https://securetoken.google.com/") &&
      typeof payload.sub === "string" && Boolean(payload.sub) &&
      typeof payload.exp === "number";
  } catch {
    return false;
  }
}

export function requireFirebaseIdToken(value: unknown): string {
  const token = typeof value === "string" ? value : "";
  if (!isFirebaseIdToken(token))
    throw new Error("Firebase returned an invalid user ID token. Sign in again before publishing.");
  return token;
}

export function firebaseError(payload: unknown): Error {
  const code =
    (payload as { error?: { message?: string } })?.error?.message ??
    "Firebase request failed";
  const messages: Record<string, string> = {
    INVALID_LOGIN_CREDENTIALS: "The email or password is incorrect.",
    EMAIL_NOT_FOUND: "The email or password is incorrect.",
    INVALID_PASSWORD: "The email or password is incorrect.",
    USER_DISABLED: "This account has been disabled.",
    TOO_MANY_ATTEMPTS_TRY_LATER: "Too many attempts. Please try again later.",
  };
  return new Error(messages[code] ?? code.replaceAll("_", " ").toLowerCase());
}

export async function postJson(
  url: string,
  body: unknown,
  headers: Record<string, string> = {},
) {
  const response = await fetchWithRetry(
    url,
    {
      method: "POST",
      headers: { "content-type": "application/json", ...headers },
      body: JSON.stringify(body),
    },
    "Firebase authentication request",
    30_000,
  );
  const payload = await response.json().catch(() => ({}));
  if (
    !response.ok ||
    (payload && typeof payload === "object" && "error" in payload)
  )
    throw firebaseError(payload);
  return payload;
}

const retryableHttpStatuses = new Set([408, 429, 500, 502, 503, 504]);

/** Node reports every network problem as "fetch failed"; the reason (ENOTFOUND, ECONNRESET, ...) is in its cause. */
function failureDetail(cause: unknown): string {
  if (!(cause instanceof Error)) return String(cause);
  const inner = cause.cause as { code?: unknown; message?: unknown } | undefined;
  const reason = inner?.code ?? inner?.message;
  return reason ? `${cause.message} (${String(reason)})` : cause.message;
}

export async function fetchWithRetry(
  url: string | URL,
  init: RequestInit,
  label: string,
  timeoutMs: number,
  /** Wait before each attempt, in milliseconds. */
  delays: readonly number[] = [0, 350, 900],
): Promise<Response> {
  let lastCause: unknown;
  for (let attempt = 0; attempt < delays.length; attempt += 1) {
    if (delays[attempt]) await new Promise((resolve) => setTimeout(resolve, delays[attempt]));
    const timeoutSignal = AbortSignal.timeout(timeoutMs);
    const signal = init.signal
      ? AbortSignal.any([init.signal, timeoutSignal])
      : timeoutSignal;
    try {
      const response = await fetch(url, { ...init, signal });
      if (!retryableHttpStatuses.has(response.status) || attempt === delays.length - 1)
        return response;
      await response.body?.cancel().catch(() => undefined);
      lastCause = new Error(`HTTP ${response.status}`);
    } catch (cause) {
      if (init.signal?.aborted) throw cause;
      lastCause = cause;
      if (attempt === delays.length - 1) break;
    }
  }
  const detail = failureDetail(lastCause);
  throw new Error(`${label} failed after ${delays.length} attempts: ${detail}`, { cause: lastCause });
}
