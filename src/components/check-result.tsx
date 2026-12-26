import { formatUnits } from "viem";
import type { CheckState } from "@/state/use-check";
import { type Address, differences, inGroups, isEvm, sameAddress, startOf } from "@/wallet/address";
import { formatAmount, formatMoney } from "@/wallet/amount";
import type { Finding } from "@/wallet/check";
import { coinOf, networkById } from "@/wallet/networks";
import type { Checked } from "@/wallet/send";
import type { TransferDraft } from "@/wallet/transfer";
import styles from "./check-result.module.css";
import { Notice } from "./notice";
import { Tile } from "./tile";
import { Working } from "./working";
import { describe, formatCoins, whose, YOU } from "./words";

type Props = {
  draft: TransferDraft | null;
  /** False for an NFT that there is only one of. */
  needsAmount: boolean;
  check: CheckState;
  /** The recipient's name, or something to call them. */
  recipient: string;
  /** US dollars for one of the network's coins, if known. */
  coinPrice: number | null;
  onReplaceAddress(address: Address): void;
};

/** What the network says will happen, before anything is signed. */
export function CheckResult({ draft, needsAmount, check, recipient, coinPrice, onReplaceAddress }: Props) {
  const { checked, failed, retry } = check;
  return (
    <section className={styles.result} aria-labelledby="result-title" aria-live="polite">
      <h3 id="result-title">What will happen</h3>
      {!draft ? (
        <p>{needsAmount ? "Fill in an amount and an address first." : "Fill in an address first."}</p>
      ) : checked ? (
        <Answer
          draft={draft}
          checked={checked}
          recipient={recipient}
          coinPrice={coinPrice}
          onReplaceAddress={onReplaceAddress}
        />
      ) : failed ? (
        <Notice level="stop" title="This transfer could not be checked">
          <p>{networkById(draft.token.chainId).name} did not answer, so nothing can be sent yet.</p>
          <button type="button" className="button-outline" onClick={retry}>
            Try again
          </button>
        </Notice>
      ) : (
        <p className={styles.checking}>
          <Working /> Trying it on {networkById(draft.token.chainId).name} without sending…
        </p>
      )}
    </section>
  );
}

function Answer({ draft, checked, recipient, coinPrice, onReplaceAddress }: Omit<Props, "check" | "draft" | "needsAmount"> & { draft: TransferDraft; checked: Checked }) {
  const { facts, findings } = checked;
  const warnings = findings.filter((finding) => finding.level !== "note");
  const notes = findings.filter((finding) => finding.level === "note");
  const moves = !findings.some((finding) => finding.id === "refused" || finding.id === "nothing-arrives");

  const show = (finding: Finding) => {
    const { title, detail } = describe(finding, draft, recipient);
    return (
      <Notice key={finding.id} level={finding.level} title={title}>
        <p>{detail}</p>
        {finding.id === "look-alike" && (
          <>
            <Comparison entered={draft.to} known={finding.known.address} label={whose(finding.known)} />
            <button type="button" className="button-outline" onClick={() => onReplaceAddress(finding.known.address)}>
              Use {whose(finding.known)}
            </button>
          </>
        )}
      </Notice>
    );
  };

  return (
    <>
      {warnings.map(show)}
      {moves && <Balances draft={draft} facts={facts} recipient={recipient} coinPrice={coinPrice} />}
      {notes.map(show)}
    </>
  );
}

function Balances({ draft, facts, recipient, coinPrice }: Pick<Props, "recipient" | "coinPrice"> & { draft: TransferDraft; facts: Checked["facts"] }) {
  const { symbol, decimals, chainId } = draft.token;
  const toYourself = sameAddress(draft.from, draft.to);
  const rows = [{ who: YOU, ...facts.sender }, ...(toYourself ? [] : [{ who: recipient, ...facts.recipient }])];
  // Six digits are enough, unless they hide the change.
  const digits = rows.every(({ before, after }) => before === after || show(before, 6) !== show(after, 6)) ? 6 : decimals;
  function show(value: bigint, places: number) {
    return formatAmount(value, decimals, places);
  }
  const inDollars = (coins: bigint) =>
    coinPrice === null ? "" : ` (${formatMoney(Number(formatUnits(coins, coinOf(chainId).decimals)) * coinPrice)})`;

  return (
    <table className={styles.balances}>
      <thead>
        <tr>
          <th scope="col">
            <span className="visually-hidden">Who</span>
          </th>
          <th scope="col">Now</th>
          <th scope="col">After</th>
        </tr>
      </thead>
      <tbody>
        {rows.map(({ who, before, after }) => (
          <tr key={who}>
            <th scope="row">{who}</th>
            <td>{show(before, digits)}</td>
            <td>
              <strong>{show(after, digits)}</strong> {!draft.nft && symbol}
            </td>
          </tr>
        ))}
        <tr>
          <th scope="row">Network fee</th>
          <td colSpan={2}>
            up to {formatCoins(chainId, facts.fee)}
            {inDollars(facts.fee)}
          </td>
        </tr>
        {facts.deposit !== undefined && facts.deposit > 0n && (
          <tr>
            <th scope="row">Deposit</th>
            <td colSpan={2}>
              {formatCoins(chainId, facts.deposit)}
              {inDollars(facts.deposit)}, so that {recipient} can hold {symbol}
            </td>
          </tr>
        )}
      </tbody>
    </table>
  );
}

/** Both addresses under each other, with every character marked that is not the same. */
function Comparison({ entered, known, label }: { entered: Address; known: Address; label: string }) {
  const differs = differences(entered, known);
  return (
    <dl className={styles.comparison}>
      {[
        { title: "You entered", address: entered },
        { title: label[0].toUpperCase() + label.slice(1), address: known },
      ].map(({ title, address }) => (
        <div key={address}>
          <Tile address={address} size="large" />
          <dt>{title}</dt>
          <dd translate="no">
            {isEvm(address) && <span>{startOf(address)}</span>}
            <span className={styles.groups} data-long={!isEvm(address) || undefined}>
              {inGroups(address).map((group, index) => (
                <span key={index}>
                  {Array.from(group, (character, position) =>
                    differs[index * 4 + position] ? <mark key={position}>{character}</mark> : character,
                  )}
                </span>
              ))}
            </span>
          </dd>
        </div>
      ))}
    </dl>
  );
}
