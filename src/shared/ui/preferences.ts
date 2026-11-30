export function readPreference<T>(key: string, fallback: T): T {
  try {
    const value = localStorage.getItem(`getgo-tools:preference:${key}`);
    return value === null ? fallback : JSON.parse(value) as T;
  } catch { return fallback; }
}

export function writePreference<T>(key: string, value: T): void {
  try { localStorage.setItem(`getgo-tools:preference:${key}`, JSON.stringify(value)); }
  catch { /* Preferences remain optional in hardened renderer sessions. */ }
}
