import { useQueryClient } from "@tanstack/react-query";
import { useEffect } from "react";
import { isAddressEqual } from "viem";
import { changeSent, requestOf, type SentTransfer } from "@/wallet/sent";
import type { OpenWallet } from "./open-wallet";
import { useStore } from "./use-store";

/** Follows every transfer that is still on its way, also those from an earlier visit. */
export function Landings({ open }: { open: OpenWallet }) {
  const pending = useStore(open.sent).filter(
    (sent) => sent.status === "pending" && isAddressEqual(sent.from, open.wallet.address),
  );
  return pending.map((sent) => <Landing key={sent.id} open={open} sent={sent} />);
}

function Landing({ open, sent }: { open: OpenWallet; sent: SentTransfer }) {
  const queryClient = useQueryClient();
  const { wallet, sent: list } = open;
  const { id } = sent;

  useEffect(() => {
    const controller = new AbortController();
    const start = list.get().find((entry) => entry.id === id);
    if (!start) return;

    const outdated = ["tokens", "check", ...(start.nft ? ["nfts", "nft-history"] : [])];
    const refresh = () => outdated.forEach((queryKey) => void queryClient.invalidateQueries({ queryKey: [queryKey] }));
    wallet
      .waitForLanding(start.token.chainId, requestOf(start), {
        signal: controller.signal,
        onNonce: (nonce) => list.set(changeSent(id, { nonce })),
      })
      .then((landing) => {
        list.set(changeSent(id, landing));
        refresh();
        // The service that lists tokens can be a few seconds behind the network.
        if (!wallet.ready) setTimeout(refresh, 5_000);
      })
      .catch(() => {
        // Closed or offline. The transfer stays pending and is picked up on the next visit.
      });
    return () => controller.abort();
  }, [id, list, queryClient, wallet]);

  return null;
}
