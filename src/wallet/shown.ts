import { families, isNetworkId, isTestNetwork, type NetworkId, networks } from "./networks";
import { createSavedStore } from "./store";

/**
 * Which networks somebody wants to see. Only what differs from the start is
 * saved, so a network that a later version adds shows up by itself.
 */
export type NetworkChoice = Partial<Record<NetworkId, boolean>>;

/** At the start all main networks are there, and no test network. */
export const isShown = (id: NetworkId, choice: NetworkChoice): boolean => choice[id] ?? !isTestNetwork(id);

export const shownNetworks = (choice: NetworkChoice): NetworkId[] =>
  networks.map(({ id }) => id).filter((id) => isShown(id, choice));

export const showNetworks = (ids: readonly NetworkId[], shown: boolean) => (choice: NetworkChoice): NetworkChoice => {
  const next = { ...choice };
  for (const id of ids) {
    if (shown === !isTestNetwork(id)) delete next[id];
    else next[id] = shown;
  }
  return next;
};

export const TEST_NETWORKS = families.map(({ test }) => test.id);

export function readNetworkChoice(json: unknown): NetworkChoice {
  if (typeof json !== "object" || json === null) return {};
  const saved = json as Record<string, unknown>;
  return Object.fromEntries(networks.flatMap(({ id }) => (typeof saved[id] === "boolean" ? [[id, saved[id]]] : [])));
}

export const networkChoice = createSavedStore<NetworkChoice>("doorstep.networks", {}, readNetworkChoice);

/** The one network that somebody looks at, or null for all of them together. */
export const pickedNetwork = createSavedStore<NetworkId | null>("doorstep.network", null, (json) => (isNetworkId(json) ? json : null));
