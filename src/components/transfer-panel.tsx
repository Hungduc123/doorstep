import type { ReactNode } from "react";
import { useHouse } from "@/state/use-house";
import { useHydrated } from "@/state/use-hydrated";
import { findKnown, findLookAlike, isNobody, shortAddress } from "@/wallet/address";
import { directionOf, otherSide, type Transfer } from "@/wallet/history";
import { explorerPage, isSolana, networkById } from "@/wallet/networks";
import { nftIn, nftKey } from "@/wallet/nft";
import { CopyButton } from "./copy-button";
import { OutsideIcon } from "./icons";
import { NftPicture } from "./nft-picture";
import { Notice } from "./notice";
import { FullAddress } from "./plate";
import { TokenMark } from "./token-mark";
import styles from "./transfer-panel.module.css";
import { nameOf, nameOfMoved, nameplateOf, STATUS, whose, whySpam } from "./words";

const when = new Intl.DateTimeFormat("en-GB", { dateStyle: "long", timeStyle: "short" });

const TITLE = { sent: "Sent", received: "Received", "to-yourself": "Sent to yourself" };

/** One transfer from the history, with what you can do next. */
export function TransferPanel() {
  const { open, mine, known, transfer, startSending, goTo } = useHouse();
  const hydrated = useHydrated();
  if (!hydrated || !transfer) return <p>Pick a transfer on the left to see more about it.</p>;

  const { token, status, at, hash } = transfer;
  const direction = directionOf(transfer, mine);
  const person = otherSide(transfer, mine);
  const lookAlike = findLookAlike(person, known);
  const name = findKnown(person, known)?.name;
  const nft = nftIn(transfer);

  return (
    <section aria-labelledby="transfer-title">
      <h2 id="transfer-title" className={styles.title}>
        {status === "confirmed" ? TITLE[direction] : STATUS[status]}
      </h2>
      {nft ? (
        <div className={styles.nft}>
          <div className={styles.frame}>
            <NftPicture key={nftKey(nft)} nft={nft} size="small" />
          </div>
          <div translate="no">
            <p className={styles.piece}>{nameOfMoved(transfer)}</p>
            <p>{nft.collection}</p>
          </div>
        </div>
      ) : (
        <p className={styles.amount}>
          <TokenMark token={token} />
          <span translate="no">{nameOfMoved(transfer)}</span>
        </p>
      )}

      {lookAlike && (
        <Notice level="stop" title={`This is not ${whose(lookAlike)}`}>
          <p>
            Both ends are the same, but the middle is different. Do not copy this address. It was put in your history to be
            mistaken for the real one.
          </p>
        </Notice>
      )}

      {nft?.isSpam && (
        <Notice level="stop" title="Nobody asked for this one">
          <p>{whySpam(token.chainId)} Prizes like this lead to sites that empty your wallet.</p>
        </Notice>
      )}

      <dl className={styles.facts}>
        <Fact title={direction === "received" ? "From" : "To"}>
          {name && <strong translate="no">{name}</strong>}
          <FullAddress address={person} />
        </Fact>
        <Fact title="Network">{networkById(token.chainId).name}</Fact>
        {nft && (
          <Fact title={nameplateOf(nft).name}>
            <code>{nameplateOf(nft).short}</code>
          </Fact>
        )}
        <Fact title="When">{when.format(at)}</Fact>
        {status !== "confirmed" && <Fact title="Status">{STATUS[status]}</Fact>}
        <Fact title="Transaction">
          <span className={styles.hash}>
            <code>{shortAddress(hash)}</code>
            <CopyButton text={hash} label={isSolana(token.chainId) ? "Copy the signature" : "Copy the transaction hash"} />
            {!open.example && <ExplorerLink sent={transfer} />}
          </span>
        </Fact>
      </dl>

      {!lookAlike && !nft?.isSpam && !isNobody(person) && direction !== "to-yourself" && (
        <button
          type="button"
          className={`button ${styles.again}`}
          onClick={() => {
            goTo("tokens");
            startSending({ to: person });
          }}
        >
          Send to {name ?? nameOf(person, known)}
        </button>
      )}
    </section>
  );
}

function Fact({ title, children }: { title: string; children: ReactNode }) {
  return (
    <div>
      <dt>{title}</dt>
      <dd>{children}</dd>
    </div>
  );
}

export function ExplorerLink({ sent, children }: { sent: Pick<Transfer, "hash"> & { token: Pick<Transfer["token"], "chainId"> }; children?: string }) {
  const { name, url } = explorerPage(sent.token.chainId, { transaction: sent.hash });
  return (
    <a
      className={children ? undefined : "icon-button"}
      href={url}
      target="_blank"
      rel="noreferrer"
      aria-label={children ? undefined : `Show on ${name}`}
    >
      {children ? `${children} ${name}` : <OutsideIcon />}
    </a>
  );
}
