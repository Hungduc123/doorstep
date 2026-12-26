import { useQuery } from "@tanstack/react-query";
import { TokensError } from "@/wallet/connected";
import type { Wallet } from "@/wallet/source";

const NEEDS_THE_OWNER = ["missing-key", "bad-key", "refused"];

/** Trying again helps when the network is busy. It does not help when the key is missing. */
const mayPass = (error: Error) => !(error instanceof TokensError && NEEDS_THE_OWNER.includes(error.problem));

export function useTokens(wallet: Wallet) {
  return useQuery({
    queryKey: ["tokens", wallet.kind, wallet.address],
    queryFn: ({ signal }) => wallet.readTokens(signal),
    initialData: wallet.ready?.tokens,
    staleTime: 20_000,
    refetchInterval: (query) => (wallet.ready || query.state.error ? false : 60_000),
    retry: (failures, error) => failures < 2 && mayPass(error),
  });
}
