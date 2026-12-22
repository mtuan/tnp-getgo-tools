/**
 * The part of a download's response that Tools reads. A fetch `Response` fits it (tests use one); Tools' own
 * downloads build it from Electron's raw response headers instead, because Electron's fetch turns them into a
 * `Headers` object, which throws (outside any promise, crashing Tools) on a header with non-Latin-1 text,
 * such as a Google Drive file name in Vietnamese.
 */
export interface DownloadResponse {
  readonly status: number;
  readonly ok: boolean;
  readonly headers: { get(name: string): string | null };
  readonly body: ReadableStream<Uint8Array> | null;
  arrayBuffer(): Promise<ArrayBuffer>;
}

/** Headers kept as plain strings, whatever characters they hold. Names are matched without case. */
export function rawHeaders(headers: Record<string, string | string[] | undefined>): DownloadResponse["headers"] {
  const byName = new Map<string, string>();
  for (const [name, value] of Object.entries(headers))
    if (value !== undefined) byName.set(name.toLowerCase(), Array.isArray(value) ? value.join(", ") : value);
  return { get: name => byName.get(name.toLowerCase()) ?? null };
}

/**
 * Text that arrived as UTF-8 bytes but was read one byte per character ("Táº¡p" for "Tạp") is read again as
 * UTF-8; anything else is returned as it is.
 */
export function repairLatin1(value: string): string {
  if (!/[\u0080-\u00ff]/.test(value) || /[^\u0000-\u00ff]/.test(value)) return value;
  const decoded = Buffer.from(value, "latin1").toString("utf8");
  return decoded.includes("\uFFFD") ? value : decoded;
}

/**
 * The file name a server gives a download in Content-Disposition, if any: `filename*` (RFC 5987, any charset
 * label, percent-encoded) first, then `filename`, quoted or not, in raw UTF-8 or percent-encoded.
 */
export function dispositionName(header: string | null): string | undefined {
  if (!header) return undefined;
  const extended = /filename\*\s*=\s*"?([^;"]+)"?/i.exec(header)?.[1]?.trim();
  if (extended) {
    const [, charset = "", encoded = extended] = /^([^']*)'[^']*'(.*)$/.exec(extended) ?? [];
    try {
      const name = /^(iso-8859-1|latin1)$/i.test(charset)
        ? unescape(encoded)
        : decodeURIComponent(encoded);
      if (name.trim()) return name.trim();
    } catch { /* fall back to filename= */ }
  }
  const plain = /(?:^|;)\s*filename\s*=\s*(?:"((?:[^"\\]|\\.)*)"|([^;]*))/i.exec(header);
  let name = (plain?.[1]?.replace(/\\(.)/g, "$1") ?? plain?.[2] ?? "").trim();
  if (!name) return undefined;
  if (/%[0-9a-f]{2}/i.test(name)) try { name = decodeURIComponent(name); } catch { /* keep it as sent */ }
  return repairLatin1(name);
}
