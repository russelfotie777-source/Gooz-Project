import "@testing-library/jest-dom/vitest";
import { cleanup } from "@testing-library/react";
import { afterEach } from "vitest";

// vitest.config.mts doesn't set test.globals: true (keeping describe/test/
// expect explicit imports everywhere), which also means React Testing
// Library can't auto-register its usual cleanup-after-each-test hook —
// without this, every test after the first in a file renders on top of the
// previous test's leftover DOM.
afterEach(() => {
  cleanup();
});

// Node 25+ ships its own global localStorage/sessionStorage (Web Storage,
// on by default) — without a --localstorage-file it's undefined, and it
// shadows jsdom's working implementation, so window.localStorage reads as
// undefined in every test (seen on Node 26; CI's Node 20 isn't affected).
// Put jsdom's own Storage objects back in that case.
const jsdomWindow = (globalThis as { jsdom?: { window: Window } }).jsdom?.window;
for (const name of ["localStorage", "sessionStorage"] as const) {
  let usable = false;
  try {
    usable = typeof globalThis[name]?.clear === "function";
  } catch {
    usable = false;
  }
  if (!usable && jsdomWindow) {
    Object.defineProperty(globalThis, name, { value: jsdomWindow[name], configurable: true, writable: true });
  }
}

// jsdom doesn't implement matchMedia at all — any component checking
// prefers-reduced-motion/-color-scheme/breakpoints (BrandsSection,
// AnnouncementBar, HeroBanner, ...) throws without this. Reports no match
// and no-op listeners by default; tests that care about a specific
// preference override window.matchMedia themselves for that one test.
if (typeof window !== "undefined" && !window.matchMedia) {
  window.matchMedia = (query: string) => ({
    matches: false,
    media: query,
    onchange: null,
    addListener: () => {},
    removeListener: () => {},
    addEventListener: () => {},
    removeEventListener: () => {},
    dispatchEvent: () => false,
  });
}
