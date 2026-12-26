"use client";

import { useQueryClient } from "@tanstack/react-query";
import { type FormEvent, useLayoutEffect, useRef, useState } from "react";
import { draftKey, useCheck } from "@/state/use-check";
import { useHouse } from "@/state/use-house";
import type { TransferForm } from "@/state/use-transfer-form";
import { shortAddress } from "@/wallet/address";
import { strictestLevel } from "@/wallet/check";
import { isTestNetwork, mainNetworksOpen, networkById } from "@/wallet/networks";
import { readName } from "@/wallet/people";
import { addSent, saveAddress, sentTransfer } from "@/wallet/sent";
import { sendTransfer } from "@/wallet/send";
import { showNetworks, TEST_NETWORKS } from "@/wallet/shown";
import { assetKey } from "@/wallet/transfer";
import { CheckResult } from "./check-result";
import { AmountField, RecipientField } from "./fields";
import { NftLine } from "./nft-line";
import { Notice } from "./notice";
import { CaseMenu } from "./practice";
import { Progress } from "./progress";
import styles from "./send-panel.module.css";
import { TokenLine } from "./token-line";
import { Working } from "./working";
import { describeChanges, nameOfMoved } from "./words";

/** Sends the token or NFT that is picked on the left to whoever is picked on the right. */
export function SendPanel() {
  const { open, form, known, saved, sending, tokensQuery, placeCursor, dropNft, setSide } = useHouse();
  const { wallet, addresses, sent } = open;
  useLayoutEffect(placeCursor);
  const { draft, token, nft, recipient, recipientName, fields } = form;
  const needsAmount = nft?.balance !== "1";
  const reconnect = open.reconnect[form.kind];
  const { stage, setStage } = sending;
  const queryClient = useQueryClient();
  const formElement = useRef<HTMLFormElement>(null);

  const [attempted, setAttempted] = useState(false);
  /** The person agreed to the warnings about this one transfer, and to no other. */
  const [agreedTo, setAgreedTo] = useState<string | null>(null);

  const check = useCheck(wallet, form.isOpen ? draft : null, known);
  const level = check.checked && strictestLevel(check.checked.findings);
  const key = draft && draftKey(draft);
  const warnings = check.checked?.findings.filter((finding) => finding.level === "confirm").map(({ id }) => id) ?? [];
  const agreement = `${key} ${warnings.join(" ")}`;
  const agreed = agreedTo === agreement;

  if (sending.draft && (sending.isInWallet || stage.at === "sent")) {
    const done = () => {
      sending.stop();
      setAttempted(false);
      form.clear();
      // The next NFT is on the wall.
      if (sending.draft?.nft) setSide("mine");
    };
    return <Progress open={open} draft={sending.draft} stage={stage} known={known} onDone={done} />;
  }

  const busy = stage.at === "checking";
  const change: TransferForm["change"] = (next) => {
    sending.stop();
    form.change(next);
  };

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (busy || !form.isOpen) return;
    setAttempted(true);
    if (!draft) {
      const field = form.toProblem ? "to" : "amount";
      return formElement.current?.querySelector<HTMLElement>(`[name="${field}"]`)?.focus();
    }
    if (reconnect) return reconnect();
    if (!check.checked || level === "stop") return;
    if (level === "confirm" && !agreed) {
      return formElement.current?.querySelector<HTMLElement>('[name="agree"]')?.focus();
    }
    const newName = readName(fields.saveAs, saved, draft.to);
    await sendTransfer({
      wallet,
      draft,
      shown: check.checked,
      known,
      signal: sending.begin(draft),
      onStage(next) {
        setStage(next);
        if (next.at !== "changed") return;
        // Show the new result, and ask for a new agreement to it.
        queryClient.setQueryData(["check", draftKey(draft)], next.latest.facts);
        setAgreedTo(null);
      },
      onSent(signed) {
        sent.set(addSent(sentTransfer(draft, signed, Date.now())));
        if (!recipientName && "name" in newName) addresses.set(saveAddress({ name: newName.name, address: draft.to }));
      },
    });
  };

  const what = draft ? nameOfMoved(draft) : (nft?.name ?? token?.symbol);
  const coin = tokensQuery.data?.tokens.find((entry) => entry.chainId === token?.chainId && entry.address === null);

  return (
    <form ref={formElement} onSubmit={submit} noValidate aria-labelledby="send-title">
      <div className={styles.head}>
        <h2 id="send-title">Send</h2>
        {fields.nft !== null ? (
          <button type="button" className="button-text" onClick={dropNft}>
            Cancel
          </button>
        ) : (
          open.example && <CaseMenu />
        )}
      </div>

      {!token ? (
        <NothingToSend />
      ) : (
        <>
          {/* It is drawn again for another token, so that you see it arrive from the left. */}
          <div
            key={assetKey({ token, nft: nft ?? undefined })}
            className={styles.token}
            role="group"
            aria-label={nft ? "NFT to send" : "Token to send"}
          >
            {nft ? <NftLine nft={nft} /> : <TokenLine token={token} />}
          </div>

          {!form.isOpen ? (
            <ClosedNetwork />
          ) : (
            <>
              <RecipientField attempted={attempted} onChange={change} />
              {needsAmount && <AmountField token={token} attempted={attempted} onChange={change} />}
              <CheckResult
                draft={draft}
                needsAmount={needsAmount}
                check={check}
                recipient={recipientName ?? (recipient ? shortAddress(recipient) : "")}
                coinPrice={coin?.price ?? null}
                onReplaceAddress={(address) => change({ to: address })}
              />

              {level === "confirm" && (
                <label className={styles.agree} data-missing={(attempted && !agreed) || undefined}>
                  <input
                    type="checkbox"
                    name="agree"
                    checked={agreed}
                    onChange={(event) => setAgreedTo(event.target.checked ? agreement : null)}
                  />
                  I have read the warning and want to send this.
                </label>
              )}

              <div className={styles.outcome} aria-live="polite">
                {stage.at === "changed" && (
                  <Notice level="confirm" title="Something changed since you looked">
                    <p>{describeChanges(stage.changes)} Nothing was sent. Read the result again before you send.</p>
                  </Notice>
                )}
                {stage.at === "declined" && (
                  <Notice level="note" title="You declined in your wallet">
                    <p>Nothing was sent.</p>
                  </Notice>
                )}
                {stage.at === "problem" && (
                  <Notice level="stop" title="Not sent">
                    <p>{stage.message}</p>
                  </Notice>
                )}
              </div>

              <button
                type="submit"
                className={`button ${styles.submit}`}
                aria-disabled={busy || level === "stop" || undefined}
              >
                {busy ? (
                  <>
                    <Working /> Checking once more
                  </>
                ) : level === "stop" ? (
                  "This cannot be sent"
                ) : reconnect && draft ? (
                  "Open your wallet to send this"
                ) : (
                  `Send ${what}${recipientName && draft ? ` to ${recipientName}` : ""}`
                )}
              </button>
              {open.example && <p className={styles.small}>This is an example. Nothing leaves this page.</p>}
            </>
          )}
        </>
      )}
    </form>
  );
}

function ClosedNetwork() {
  const { open, shown, form, startSending } = useHouse();
  const { token, nft, firstToSend } = form;
  return (
    <div className={styles.closed}>
      <Notice level="note" title={`Sending on ${networkById(token!.chainId).name} is switched off here`}>
        <p>This copy of Doorstep only sends on test networks, so that nobody loses real {nft ? "NFTs" : "tokens"} while trying it.</p>
        <p>
          To switch it on, set <code>NEXT_PUBLIC_ALLOW_MAINNET=true</code> and start the site again.
        </p>
        {nft ? null : firstToSend ? (
          <button type="button" className="button-outline" onClick={() => startSending({ token: firstToSend })}>
            Send {firstToSend.symbol} on {networkById(firstToSend.chainId).name} instead
          </button>
        ) : shown.some(isTestNetwork) ? (
          <Faucets />
        ) : (
          <button type="button" className="button-outline" onClick={() => open.networks.set(showNetworks(TEST_NETWORKS, true))}>
            Show the test networks
          </button>
        )}
      </Notice>
    </div>
  );
}

function NothingToSend() {
  const { form, tokensQuery, inView } = useHouse();
  if (form.fields.nft !== null) return <p>This NFT is not in your wallet any more.</p>;
  if (inView.length === 0) return <p>Pick a network on the left that you have an account for.</p>;
  if (tokensQuery.isPending) return <p>Your tokens are loading.</p>;
  if (!tokensQuery.data) return <p>You can send as soon as your tokens have loaded.</p>;
  if (mainNetworksOpen) return <p>This wallet has nothing to send yet.</p>;
  return (
    <>
      <p className={styles.nothing}>This wallet has nothing to send yet. Sending works on test networks only.</p>
      <Faucets />
    </>
  );
}

const Faucets = () => (
  <p>
    Get free test ETH from the{" "}
    <a href="https://www.alchemy.com/faucets" target="_blank" rel="noreferrer">
      Alchemy faucets
    </a>
    , or test SOL from the{" "}
    <a href="https://faucet.solana.com" target="_blank" rel="noreferrer">
      Solana faucet
    </a>
    , to try it.
  </p>
);
