// Key-value storage. Browser: localStorage. Android app (Capacitor): Preferences plugin (added in stage 7).

export interface KeyValueStore {
  get(key: string): Promise<string | null>;
  set(key: string, value: string): Promise<void>;
  remove(key: string): Promise<void>;
}

class WebStore implements KeyValueStore {
  async get(key: string) {
    return localStorage.getItem(key);
  }
  async set(key: string, value: string) {
    localStorage.setItem(key, value);
  }
  async remove(key: string) {
    localStorage.removeItem(key);
  }
}

export function isNativeApp(): boolean {
  return !!(globalThis as { Capacitor?: { isNativePlatform?: () => boolean } }).Capacitor?.isNativePlatform?.();
}

let store: KeyValueStore = new WebStore();
export function getStore(): KeyValueStore {
  return store;
}
export function setStore(s: KeyValueStore): void {
  store = s;
}

/** Ask the browser not to evict our data. Ignored where unsupported. */
export async function requestPersistence(): Promise<void> {
  try {
    await navigator.storage?.persist?.();
  } catch {
    /* not available */
  }
}
