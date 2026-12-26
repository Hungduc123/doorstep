const listeners = new Set<() => void>();

/** Calls back whenever somebody signs in or out. Returns a function that stops it. */
export function onSessionChange(listener: () => void) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export const sessionChanged = () => listeners.forEach((listener) => listener());
