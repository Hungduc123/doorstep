import { useSyncExternalStore } from "react";

const never = () => () => {};

/** False on the server and for the first drawing in the browser. Times depend on where the reader is. */
export const useHydrated = () => useSyncExternalStore(never, () => true, () => false);
