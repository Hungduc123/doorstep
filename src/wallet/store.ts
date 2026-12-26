/** A value that React can follow (see use-store.ts) and plain code can change. */
export type Store<T> = {
  get(): T;
  set(update: (current: T) => T): void;
  subscribe(listener: () => void): () => void;
  /** What the server renders, before the browser has read anything. */
  initial: T;
};

export function createStore<T>(initial: T): Store<T> {
  let value = initial;
  const listeners = new Set<() => void>();
  return {
    initial,
    get: () => value,
    set(update) {
      value = update(value);
      listeners.forEach((listener) => listener());
    },
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
  };
}

/**
 * A store that survives a reload and follows changes made in other tabs.
 * `read` has to accept anything, because people and other versions of the app
 * can leave odd things in storage.
 */
export function createSavedStore<T>(key: string, initial: T, read: (json: unknown) => T): Store<T> {
  const memory = createStore(initial);
  let loaded = false;

  const load = () => {
    loaded = true;
    try {
      const text = localStorage.getItem(key);
      memory.set(() => (text === null ? initial : read(JSON.parse(text))));
    } catch {
      // Storage can be switched off or damaged. The app then starts empty.
    }
  };

  return {
    initial,
    get() {
      if (!loaded && typeof window !== "undefined") load();
      return memory.get();
    },
    set(update) {
      this.get();
      memory.set(update);
      try {
        localStorage.setItem(key, JSON.stringify(memory.get()));
      } catch {
        // Still works until the page is closed.
      }
    },
    subscribe(listener) {
      const unsubscribe = memory.subscribe(listener);
      const onStorage = (event: StorageEvent) => event.key === key && load();
      window.addEventListener("storage", onStorage);
      return () => {
        unsubscribe();
        window.removeEventListener("storage", onStorage);
      };
    },
  };
}
