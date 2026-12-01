// Small per-session state store (sessionStorage) for list pages that should
// come back exactly as the shopper left them after opening a product and
// pressing back — same products, same scroll position — but start fresh on
// the next launch of the site/app. sessionStorage already dies with the
// tab/app; `ttlMs` also expires an entry after a long idle period (an
// installed PWA can stay open in the background for days).

interface Stored<T> {
  value: T;
  touchedAt: number;
}

export function readSessionState<T>(key: string, ttlMs: number): T | null {
  try {
    const raw = window.sessionStorage.getItem(key);
    if (!raw) return null;
    const stored = JSON.parse(raw) as Stored<T>;
    if (!stored || typeof stored.touchedAt !== "number" || Date.now() - stored.touchedAt > ttlMs) {
      return null;
    }
    return stored.value;
  } catch {
    return null;
  }
}

export function writeSessionState<T>(key: string, value: T): void {
  try {
    window.sessionStorage.setItem(key, JSON.stringify({ value, touchedAt: Date.now() } satisfies Stored<T>));
  } catch {
    // Private mode / storage full — the page still works, it just won't be
    // restored after a back navigation.
  }
}
