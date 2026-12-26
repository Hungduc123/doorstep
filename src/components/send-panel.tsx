"use client";

import { useQueryClient } from "@tanstack/react-query";
import { type FormEvent, useRef, useState } from "react";
import { draftKey, useCheck } from "@/state/use-check";
import type { Session } from "@/state/use-session";
import type { useTokens } from "@/state/use-tokens";
import type { TransferForm } from "@/state/use-transfer-form";
import { type KnownAddress, shortAddress } from "@/wallet/address";
import { exactAmount } from "@/wallet/amount";
import { strictestLevel } from "@/wallet/check";
import { mainNetworksOpen } from "@/wallet/networks";
import { addSent, forgetAddress, saveAddress, sentTransfer } from "@/wallet/sent";
import { type SendStage, sendTransfer } from "@/wallet/send";
import type { TransferDraft } from "@/wallet/transfer";
import { CheckResult } from "./check-result";
import { AddressField, AmountField } from "./fields";
import { Notice } from "./notice";
import { CaseMenu } from "./practice";
import { Progress } from "./progress";
import styles from "./send-panel.module.css";
import { Working } from "./working";
import { describeChanges } from "./words";

type Props = {
  session: Session;
  form: TransferForm;
  known: readonly KnownAddress[];
  query: ReturnType<typeof useTokens>;
};

export function SendPanel({ session, form, known, query }: Props) {
  const { wallet, addresses, sent } = session;
  const { draft, token, recipient, recipientName, fields } = form;
  const queryClient = useQueryClient();
  const formElement = useRef<HTMLFormElement>(null);
  const order = useRef<AbortController>(null);

  const [stage, setStage] = useState<SendStage>({ at: "editing" });
  /** The transfer that is being signed. The form can change underneath it. */
  const [signing, setSigning] = useState<TransferDraft | null>(null);
  const [attempted, setAttempted] = useState(false);
  /** The person agreed to the warnings about this one transfer, and to no other. */
  const [agreedTo, setAgreedTo] = useState<string | null>(null);

  const check = useCheck(wallet, draft, known);
  const level = check.checked && strictestLevel(check.checked.findings);
  const key = draft && draftKey(draft);
  const warnings = check.checked?.findings.filter((finding) => finding.level === "confirm").map(({ id }) => id) ?? [];
  const agreement = `${key} ${warnings.join(" ")}`;
  const agreed = agreedTo === agreement;

  if (signing && (stage.at === "switching" || stage.at === "signing" || stage.at === "sent")) {
    const done = () => {
      setStage({ at: "editing" });
      setSigning(null);
      setAttempted(false);
      form.clear();
    };
    return <Progress session={session} draft={signing} stage={stage} known={known} onDone={done} />;
  }

  const busy = stage.at === "checking";
  const change: TransferForm["change"] = (next) => {
    order.current?.abort();
    setStage({ at: "editing" });
    form.change(next);
  };

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (busy) return;
    setAttempted(true);
    if (!draft) {
      const field = form.amountProblem ? "amount" : "to";
      return formElement.current?.querySelector<HTMLElement>(`[name="${field}"]`)?.focus();
    }
    if (!check.checked || level === "stop") return;
    if (level === "confirm" && !agreed) {
      return formElement.current?.querySelector<HTMLElement>('[name="agree"]')?.focus();
    }

    const name = fields.saveAs.trim();
    order.current = new AbortController();
    setSigning(draft);
    await sendTransfer({
      wallet,
      draft,
      shown: check.checked,
      known,
      signal: order.current.signal,
      onStage(next) {
        setStage(next);
        if (next.at !== "changed") return;
        // Show the new result, and ask for a new agreement to it.
        queryClient.setQueryData(["check", draftKey(draft)], next.latest.facts);
        setAgreedTo(null);
      },
      onSent(hash) {
        sent.set(addSent(sentTransfer(draft, hash, Date.now())));
        if (name && !recipientName) addresses.set(saveAddress({ name, address: draft.to }));
      },
    });
  };

  const amountText = draft && `${exactAmount(draft.amount, draft.token.decimals)} ${draft.token.symbol}`;
  const coin = query.data?.tokens.find((entry) => entry.chainId === token?.chainId && entry.address === null);

  return (
    <form ref={formElement} onSubmit={submit} noValidate aria-labelledby="send-title">
      <div className={styles.head}>
        <h2 id="send-title">Send</h2>
        {session.example && <CaseMenu form={{ ...form, change }} />}
      </div>

      {token ? (
        <>
          <AmountField
            key={wallet.address}
            wallet={wallet}
            token={token}
            sendable={form.sendable}
            value={fields.amount}
            problem={form.amountProblem}
            attempted={attempted}
            onChange={change}
          />
          <AddressField
            session={session}
            form={{ ...form, change }}
            attempted={attempted}
            onForget={(address) => addresses.set(forgetAddress(address))}
          />
          <CheckResult
            draft={draft}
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
            ) : (
              `Send ${amountText ?? ""}${recipientName && draft ? ` to ${recipientName}` : ""}`
            )}
          </button>
          {session.example && <p className={styles.small}>This is an example. Nothing leaves this page.</p>}
        </>
      ) : (
        <NothingToSend query={query} />
      )}
    </form>
  );
}

function NothingToSend({ query }: Pick<Props, "query">) {
  if (query.isPending) return <p>Your tokens are loading.</p>;
  if (!query.data) return <p>You can send as soon as your tokens have loaded.</p>;
  if (mainNetworksOpen) return <p>This wallet has nothing to send yet.</p>;
  return (
    <>
      <p>Sending works on test networks only, so real tokens stay where they are.</p>
      <p className={styles.faucet}>
        Get free test ETH from the{" "}
        <a href="https://www.alchemy.com/faucets" target="_blank" rel="noreferrer">
          Alchemy faucets
        </a>{" "}
        to try it.
      </p>
    </>
  );
}
