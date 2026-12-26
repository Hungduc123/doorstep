import { keepPreviousData, useInfiniteQuery, useQuery } from "@tanstack/react-query";
import { useEffect } from "react";
import { ReadError } from "@/wallet/connected";
import type { HistoryPage } from "@/wallet/history";
import { type Nft, nftKey, type NftPage } from "@/wallet/nft";
import type { Wallet } from "@/wallet/source";
import { sessionChanged } from "./session-change";

const NEEDS_THE_OWNER = ["missing-key", "bad-key", "refused"];
const NEEDS_A_SIGN_IN = ["signed-out", "other-account"];

/** Trying again helps when the network is busy. It does not help when the key is missing. */
const retry = (failures: number, error: Error) =>
  failures < 2 && !(error instanceof ReadError && [...NEEDS_THE_OWNER, ...NEEDS_A_SIGN_IN].includes(error.problem));

export const problemOf = (error: Error | null) => (error instanceof ReadError ? error.problem : error && "unreachable");

export function useTokens(wallet: Wallet) {
  const query = useQuery({
    queryKey: ["tokens", wallet.kind, wallet.address],
    queryFn: ({ signal }) => wallet.readTokens(signal),
    initialData: wallet.ready?.tokens,
    placeholderData: keepPreviousData,
    staleTime: 20_000,
    refetchInterval: ({ state }) => (wallet.ready || state.error ? false : 60_000),
    retry,
  });
  useSignedOut(query.error);
  return query;
}

/** `wanted`: only read the history once somebody looks at it. It costs a lot of requests. */
export function useHistory(wallet: Wallet, wanted: boolean) {
  const query = useInfiniteQuery({
    queryKey: ["history", wallet.kind, wallet.address],
    queryFn: ({ pageParam, signal }) => wallet.readHistory(pageParam, signal),
    initialPageParam: null as string | null,
    getNextPageParam: (page: HistoryPage) => page.next,
    initialData: wallet.ready ? () => ({ pages: [wallet.ready!.history()], pageParams: [null] }) : undefined,
    enabled: wanted && !wallet.ready,
    staleTime: 60_000,
    retry,
  });
  useSignedOut(query.error);
  return query;
}

/** `wanted`: only read the NFTs once somebody looks at them. It costs even more than the history. */
export function useNfts(wallet: Wallet, wanted: boolean) {
  const query = useInfiniteQuery({
    queryKey: ["nfts", wallet.kind, wallet.address],
    queryFn: ({ pageParam, signal }) => wallet.readNfts(pageParam, signal),
    initialPageParam: null as string | null,
    getNextPageParam: (page: NftPage) => page.next,
    initialData: wallet.ready ? () => ({ pages: [wallet.ready!.nfts()], pageParams: [null] }) : undefined,
    enabled: wanted,
    staleTime: 5 * 60_000,
    retry,
  });
  useSignedOut(query.error);
  return query;
}

/** How one NFT came to this wallet. */
export function useNftHistory(wallet: Wallet, nft: Nft) {
  return useQuery({
    queryKey: ["nft-history", wallet.kind, wallet.address, nftKey(nft)],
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
