import { useQuery } from "@tanstack/react-query";
import { useEffect, useMemo, useState } from "react";
import type { KnownAddress } from "@/wallet/address";
import { judge } from "@/wallet/check";
import type { Checked } from "@/wallet/send";
import type { Wallet } from "@/wallet/source";
import { tokenKey } from "@/wallet/token";
import type { TransferDraft } from "@/wallet/transfer";

/** Two drafts with the same key are the same transfer. */
export const draftKey = ({ from, to, token, amount }: TransferDraft) => [from, tokenKey(token), to, amount].join(" ");

export type CheckState = {
  /** The result for exactly the transfer that is on screen now, never for an older one. */
  checked: Checked | null;
  failed: boolean;
  retry(): void;
};

/** Checks the draft while the person is still typing, once they pause. */
export function useCheck(wallet: Wallet, draft: TransferDraft | null, known: readonly KnownAddress[]): CheckState {
  const key = draft && draftKey(draft);
  const settledKey = useSettled(key, 350);
  const { ready } = wallet;

  const { data, isError, refetch } = useQuery({
    queryKey: ["check", key],
    queryFn: () => wallet.readFacts(draft!),
    enabled: draft !== null && (ready !== undefined || key === settledKey),
    initialData: draft && ready ? () => ready.facts(draft) : undefined,
    staleTime: 15_000,
    refetchInterval: ready ? false : 30_000,
    gcTime: 60_000,
    retry: 1,
  });

  const checked = useMemo(
    () => (draft && data ? { facts: data, findings: judge(draft, data, known) } : null),
    [data, draft, known],
  );
  return { checked, failed: isError && !data, retry: refetch };
}

function useSettled<T>(value: T, delay: number): T {
  const [settled, setSettled] = useState(value);
  useEffect(() => {
    const timer = setTimeout(() => setSettled(value), delay);
    return () => clearTimeout(timer);
  }, [value, delay]);
  return settled;
}
