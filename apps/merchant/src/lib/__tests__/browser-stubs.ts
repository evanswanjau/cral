import { vi } from "vitest";

/** An in-memory Storage, enough for lib/auth.ts. */
export class MemoryStorage implements Storage {
  private m = new Map<string, string>();
  get length() {
    return this.m.size;
  }
  clear() {
    this.m.clear();
  }
  getItem(k: string) {
    return this.m.has(k) ? this.m.get(k)! : null;
  }
  key(i: number) {
    return [...this.m.keys()][i] ?? null;
  }
  removeItem(k: string) {
    this.m.delete(k);
  }
  setItem(k: string, v: string) {
    this.m.set(k, String(v));
  }
}

/** Stubs `window`, its two storages and `StorageEvent` for a node test. */
export function stubBrowser() {
  const localStorage = new MemoryStorage();
  const sessionStorage = new MemoryStorage();
  const target = new EventTarget();
  vi.stubGlobal("StorageEvent", class extends Event {
    key: string | null;
    constructor(type: string, init?: { key?: string }) {
      super(type);
      this.key = init?.key ?? null;
    }
  });
  vi.stubGlobal("window", {
    localStorage,
    sessionStorage,
    addEventListener: target.addEventListener.bind(target),
    removeEventListener: target.removeEventListener.bind(target),
    dispatchEvent: target.dispatchEvent.bind(target),
  });
  return { localStorage, sessionStorage };
}
