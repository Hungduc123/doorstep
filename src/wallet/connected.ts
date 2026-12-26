import type { Config } from "wagmi";
import { type Accounts, accountsIn } from "./address";
import { evmEngine } from "./evm";
import { historyFromJson, type HistoryPageJson } from "./history";
import { type Kind, kindOf, type NetworkId } from "./networks";
import { nftKey, type NftPage } from "./nft";
import { solanaEngine, type SolanaSigner } from "./solana/engine";
import type { Engine, Wallet } from "./source";
import { fromJson, type TokenListJson } from "./token";

/** The server could not answer. `problem` is one of the names that it gives in its API routes. */
export class ReadError extends Error {
  constructor(readonly problem: string) {
    super(problem);
  }
}

async function read<T>(path: string, query: [string, string][], signal: AbortSignal): Promise<T> {
  const response = await fetch(`${path}?${new URLSearchParams(query)}`, { signal }).catch((error: unknown) => {
    throw signal.aborted ? error : new ReadError("offline");
  });
  const body = (await response.json().catch(() => ({}))) as T & { problem?: string };
  if (!response.ok) throw new ReadError(body.problem ?? "unreachable");
  return body;
}

type Connection = { config: Config; solana: () => SolanaSigner };

/** At least one of the accounts has to be there. */
export function connectedWallet({ config, solana }: Connection, accounts: Accounts, names: Record<Kind, string>): Wallet {
  const addresses = accountsIn(accounts);
  const engines: Partial<Record<Kind, Engine>> = {
    ...(accounts.evm && { evm: evmEngine(config, accounts.evm) }),
    ...(accounts.solana && { solana: solanaEngine(accounts.solana, solana) }),
  };
  const engineFor = (id: NetworkId): Engine => {
    const engine = engines[kindOf(id)];
    if (!engine) throw new Error("There is no account for this network.");
    return engine;
  };

  const shown = addresses.map((address): [string, string] => ["address", address]);
  const page = (networks: readonly NetworkId[], after: string | null) => [
    ...shown,
    ["networks", networks.join(",")] satisfies [string, string],
    ...(after ? [["after", after] satisfies [string, string]] : []),
  ];

  return {
    kind: "connected",
    names,
    accounts,
    address: addresses[0],

    readTokens: async (networks, signal) => fromJson(await read<TokenListJson>("/api/tokens", page(networks, null), signal)),
    readHistory: async (networks, after, signal) =>
      historyFromJson(await read<HistoryPageJson>("/api/history", page(networks, after), signal)),
    readNfts: (networks, after, signal) => read<NftPage>("/api/nfts", page(networks, after), signal),
    readNftHistory: async (nft, signal) =>
      historyFromJson(await read<HistoryPageJson>("/api/history", [...shown, ["nft", nftKey(nft)]], signal)),

    readFacts: async (draft) => engineFor(draft.token.chainId).readFacts(draft),
    readSpendable: async (token) => engineFor(token.chainId).readSpendable(token),
    switchTo: async (id) => engineFor(id).switchTo(id),
    sign: async (draft) => engineFor(draft.token.chainId).sign(draft),
    waitForLanding: async (sent, watch) => engineFor(sent.token.chainId).waitForLanding(sent, watch),
  };
}
