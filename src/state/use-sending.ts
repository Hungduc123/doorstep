import { useRef, useState } from "react";
import type { SendStage } from "@/wallet/send";
import type { TransferDraft } from "@/wallet/transfer";

export type Sending = ReturnType<typeof useSending>;

/** The transfer that is on its way from the form to the wallet, if there is one. */
export function useSending() {
  const [stage, setStage] = useState<SendStage>({ at: "editing" });
  const [draft, setDraft] = useState<TransferDraft | null>(null);
  const order = useRef<AbortController>(null);

  return {
    stage,
    setStage,
    draft,
    /** The wallet has this transfer on screen, so nothing may change under it. */
    isInWallet: stage.at === "switching" || stage.at === "signing",
    begin(next: TransferDraft): AbortSignal {
      order.current = new AbortController();
      setDraft(next);
      return order.current.signal;
    },
    /** Back to the form. A transfer that has been sent goes on without it. */
    stop() {
      order.current?.abort();
      setStage({ at: "editing" });
      setDraft(null);
    },
  };
}
