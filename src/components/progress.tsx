import { type ReactNode, useEffect, useRef } from "react";
import type { OpenWallet } from "@/state/open-wallet";
import { useStore } from "@/state/use-store";
import type { KnownAddress } from "@/wallet/address";
import { kindOf, networkById } from "@/wallet/networks";
import type { SendStage } from "@/wallet/send";
import type { TransferDraft } from "@/wallet/transfer";
import { CheckIcon, CrossIcon } from "./icons";
import { FullAddress } from "./plate";
import { PracticeWallet } from "./practice";
import styles from "./progress.module.css";
import { ExplorerLink } from "./transfer-panel";
import { nameOf, nameOfMoved } from "./words";
import { Working } from "./working";

type Props = {
  open: OpenWallet;
  draft: TransferDraft;
  stage: SendStage;
  known: readonly KnownAddress[];
  onDone(): void;
};

/** Takes the place of the form from the moment the wallet is asked until the transfer has landed. */
export function Progress({ open, draft, stage, known, onDone }: Props) {
  const heading = useRef<HTMLHeadingElement>(null);
  useEffect(() => heading.current?.focus(), []);

  const id = stage.at === "sent" ? stage.id : null;
  const sent = useStore(open.sent).find((entry) => entry.id === id);
  const status = sent?.status;

  const network = networkById(draft.token.chainId).name;
  const recipient = nameOf(draft.to, known);
  const wallet = open.example ? "the example wallet" : open.wallet.names[kindOf(draft.token.chainId)];

  const landed = status !== undefined && status !== "pending";
  const title = { confirmed: "Delivered", failed: "Not delivered", cancelled: "Cancelled", replaced: "Replaced", expired: "Too late" };

  return (
    <div className={styles.progress}>
      <h2 ref={heading} tabIndex={-1}>
        {landed ? title[status] : "Sending"}
      </h2>
      <p className={styles.what}>
        {nameOfMoved(draft)} to {recipient}
      </p>

      <ol aria-live="polite">
        <Step state="done">Checked again just now</Step>
        {stage.at === "switching" ? (
          <Step state="now">
            Switch to {network} in {wallet}
          </Step>
        ) : stage.at === "signing" ? (
          <Step state="now">
            Approve it in {wallet}
            {open.example ? (
              <PracticeWallet wallet={open.example} />
            ) : (
              <p>
                Your wallet has to show this address:
                <FullAddress address={draft.to} />
              </p>
            )}
          </Step>
        ) : (
          <Step state="done">Approved in {wallet}</Step>
        )}
        {stage.at !== "sent" ? (
          <Step state="next">Delivered on {network}</Step>
        ) : !landed ? (
          <Step state="now">
            On its way on {network}
            <p>You can close this page. The transfer goes on without it.</p>
          </Step>
        ) : status === "confirmed" ? (
          <Step state="done">Delivered on {network}</Step>
        ) : (
          <Step state="failed">
            {status === "failed" ? `${network} did not accept it` : `Never reached ${recipient}`}
            <p>
              {status === "failed" && `Your ${draft.nft ? "NFT" : draft.token.symbol} did not move. The network keeps the fee.`}
              {status === "cancelled" && "You cancelled it in your wallet."}
              {status === "replaced" && "Your wallet sent a different transaction in its place."}
              {status === "expired" && `${network} did not take it in time. Nothing moved, and there was no fee.`}
            </p>
          </Step>
        )}
      </ol>

      {sent && (
        <div className={styles.after}>
          <button type="button" className="button" onClick={onDone}>
            Send something else
          </button>
          {!open.example && <ExplorerLink sent={sent}>Show on</ExplorerLink>}
        </div>
      )}
    </div>
  );
}

function Step({ state, children }: { state: "done" | "now" | "next" | "failed"; children: ReactNode }) {
  return (
    <li className={styles.step} data-state={state} aria-current={state === "now" ? "step" : undefined}>
      <span className={styles.mark}>
        {state === "done" && <CheckIcon />}
        {state === "failed" && <CrossIcon />}
        {state === "now" && <Working />}
      </span>
      <div>{children}</div>
    </li>
  );
}
