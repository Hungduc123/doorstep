import { type InfiniteData, keepPreviousData, useInfiniteQuery, useQuery, useQueryClient } from "@tanstack/react-query";
import { useCallback, useEffect } from "react";
import { accountsIn } from "@/wallet/address";
import { ReadError } from "@/wallet/connected";
import type { HistoryPage } from "@/wallet/history";
import type { NetworkId } from "@/wallet/networks";
import { type Nft, nftKey, type NftPage } from "@/wallet/nft";
import type { Wallet } from "@/wallet/source";
import { sessionChanged } from "./session-change";
import { useHydrated } from "./use-hydrated";

const NEEDS_THE_OWNER = ["missing-key", "bad-key", "refused"];
const NEEDS_A_SIGN_IN = ["signed-out", "other-account"];

/** Trying again helps when the network is busy. It does not help when the key is missing. */
const retry = (failures: number, error: Error) =>
  failures < 2 && !(error instanceof ReadError && [...NEEDS_THE_OWNER, ...NEEDS_A_SIGN_IN].includes(error.problem));

export const problemOf = (error: Error | null) => (error instanceof ReadError ? error.problem : error && "unreachable");

const keyOf = (what: "tokens" | "history" | "nfts" | "nft-history", wallet: Wallet) => [what, wallet.kind, accountsIn(wallet.accounts).join()];

/**
 * Which networks somebody wants to see is only known in the browser. Until then
 * nothing is asked, so that no hidden network is read.
 */
const useCanAsk = (networks: readonly NetworkId[]) => useHydrated() && networks.length > 0;

export function useTokens(wallet: Wallet, networks: readonly NetworkId[]) {
  const query = useQuery({
    queryKey: [...keyOf("tokens", wallet), networks],
    queryFn: ({ signal }) => wallet.readTokens(networks, signal),
    initialData: wallet.ready && (() => wallet.ready!.tokens(networks)),
    placeholderData: keepPreviousData,
    enabled: useCanAsk(networks),
    staleTime: 20_000,
    refetchInterval: ({ state }) => (wallet.ready || state.error ? false : 60_000),
    retry,
  });
  useSignedOut(query.error);
  return query;
}

/** `wanted`: only read the history once somebody looks at it. It costs a lot of requests. */
export function useHistory(wallet: Wallet, networks: readonly NetworkId[], wanted: boolean) {
  const canAsk = useCanAsk(networks);
  const query = useInfiniteQuery({
    queryKey: [...keyOf("history", wallet), networks],
    queryFn: ({ pageParam, signal }) => wallet.readHistory(networks, pageParam, signal),
    initialPageParam: null as string | null,
    getNextPageParam: (page: HistoryPage) => page.next,
    initialData: wallet.ready ? () => ({ pages: [wallet.ready!.history(networks)], pageParams: [null] }) : undefined,
    enabled: wanted && canAsk && !wallet.ready,
    staleTime: 60_000,
    // Who somebody sent to before is part of every check, also after they looked at another network.
    gcTime: Infinity,
    retry,
  });
  useSignedOut(query.error);
  return query;
}

/** Every page of the history that was read in this visit, on any network. */
export function useSeenHistory(wallet: Wallet): () => HistoryPage[] {
  const queryClient = useQueryClient();
  return useCallback(
    () =>
      queryClient
        .getQueriesData<InfiniteData<HistoryPage>>({ queryKey: keyOf("history", wallet) })
        .flatMap(([, data]) => data?.pages ?? []),
    [queryClient, wallet],
  );
}

/** `wanted`: only read the NFTs once somebody looks at them. It costs even more than the history. */
export function useNfts(wallet: Wallet, networks: readonly NetworkId[], wanted: boolean) {
  const canAsk = useCanAsk(networks);
  const query = useInfiniteQuery({
    queryKey: [...keyOf("nfts", wallet), networks],
    queryFn: ({ pageParam, signal }) => wallet.readNfts(networks, pageParam, signal),
    initialPageParam: null as string | null,
    getNextPageParam: (page: NftPage) => page.next,
    initialData: wallet.ready ? () => ({ pages: [wallet.ready!.nfts(networks)], pageParams: [null] }) : undefined,
    enabled: wanted && canAsk,
    staleTime: 5 * 60_000,
    retry,
  });
  useSignedOut(query.error);
  return query;
}

/** How one NFT came to this wallet. */
export function useNftHistory(wallet: Wallet, nft: Nft) {
  return useQuery({
    queryKey: [...keyOf("nft-history", wallet), nftKey(nft)],
    queryFn: ({ signal }) => wallet.readNftHistory(nft, signal),
    initialData: wallet.ready && (() => wallet.ready!.nftHistory(nft)),
    enabled: !wallet.ready,
    staleTime: 5 * 60_000,
    retry,
  });
}

/** The session can end while the page is open. The server then shows the right page. */
function useSignedOut(error: Error | null) {
  const problem = problemOf(error);
  useEffect(() => {
    if (problem && NEEDS_A_SIGN_IN.includes(problem)) sessionChanged();
  }, [problem]);
}
