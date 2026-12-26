import { useQueryClient } from "@tanstack/react-query";
import { useEffect } from "react";
import { isAddressEqual } from "viem";
import { changeSent, requestOf, type SentTransfer } from "@/wallet/sent";
import type { Session } from "./use-session";
import { useStore } from "./use-store";

/** Follows every transfer that is still on its way, also those from an earlier visit. */
export function Landings({ session }: { session: Session }) {
  const pending = useStore(session.sent).filter(
    (sent) => sent.status === "pending" && isAddressEqual(sent.from, session.wallet.address),
  );
  return pending.map((sent) => <Landing key={sent.id} session={session} sent={sent} />);
}

function Landing({ session, sent }: { session: Session; sent: SentTransfer }) {
  const queryClient = useQueryClient();
  const { wallet } = session;
  const { id } = sent;

  useEffect(() => {
    const controller = new AbortController();
    const start = session.sent.get().find((entry) => entry.id === id);
    if (!start) return;

    const refresh = () => {
      void queryClient.invalidateQueries({ queryKey: ["tokens"] });
      void queryClient.invalidateQueries({ queryKey: ["check"] });
    };
    wallet
      .waitForLanding(start.token.chainId, requestOf(start), {
        signal: controller.signal,
        onNonce: (nonce) => session.sent.set(changeSent(id, { nonce })),
      })
      .then((landing) => {
        session.sent.set(changeSent(id, landing));
        refresh();
        // The service that lists tokens can be a few seconds behind the network.
        if (!wallet.ready) setTimeout(refresh, 5_000);
      })
      .catch(() => {
        // Closed or offline. The transfer stays pending and is picked up on the next visit.
      });
    return () => controller.abort();
  }, [id, queryClient, session, wallet]);

  return null;
}
