import { useHouse } from "@/state/use-house";
import { useStore } from "@/state/use-store";
import { type Answer, exampleCases, type ExampleWallet } from "@/wallet/example";
import { type Kind, kindOf } from "@/wallet/networks";
import { Dropdown } from "./dropdown";
import { CareIcon, CheckIcon, StopIcon } from "./icons";
import styles from "./practice.module.css";

/** Fills the form with a transfer that shows something. Only the example has this. */
export function CaseMenu() {
  const { form, sending, pickNetwork } = useHouse();
  const { token, amount, to } = form.fields;
  const current = exampleCases.findIndex((entry) => entry.token === token && entry.amount === amount && entry.to === to);
  return (
    <div className={styles.cases}>
      <span aria-hidden="true">Try</span>
      <Dropdown
        label="Try"
        value={current < 0 ? null : String(current)}
        empty="Your own example"
        onChange={(value) => {
          const { token, amount, to } = exampleCases[Number(value)];
          sending.stop();
          pickNetwork(null);
          form.change({ token, amount, to, saveAs: "" });
        }}
        choices={exampleCases.map(({ name, level }, index) => {
          const Icon = level === "stop" ? StopIcon : level === "confirm" ? CareIcon : CheckIcon;
          return {
            value: String(index),
            text: name,
            content: (
              <span className={styles.case}>
                <Icon />
                <span>{name}</span>
              </span>
            ),
          };
        })}
      />
    </div>
  );
}

/** A transaction on Solana cannot be changed any more, but it can come too late. */
const AFTER_APPROVAL: { answer: Answer; label: string; only?: Kind }[] = [
  { answer: "speed-up", label: "Approve, then speed it up", only: "evm" },
  { answer: "cancel", label: "Approve, then cancel it", only: "evm" },
  { answer: "expire", label: "Approve, but too late", only: "solana" },
  { answer: "fail", label: "Approve, but the network fails it" },
];

/** Stands where a real wallet would open its own window. */
export function PracticeWallet({ wallet }: { wallet: ExampleWallet }) {
  const request = useStore(wallet.request);
  if (!request) return null;
  return (
    <div className={styles.wallet} role="group" aria-labelledby="practice-title">
      <p id="practice-title">Your own wallet would open now. In this example you decide what it does.</p>
      <div className={styles.answers}>
        <button type="button" className="button" onClick={() => wallet.answer("approve")}>
          Approve
        </button>
        <button type="button" className="button-outline" onClick={() => wallet.answer("decline")}>
          Decline
        </button>
      </div>
      <ul>
        {AFTER_APPROVAL.filter(({ only }) => !only || only === kindOf(request.token.chainId)).map(({ answer, label }) => (
          <li key={answer}>
            <button type="button" className="button-text" onClick={() => wallet.answer(answer)}>
              {label}
            </button>
          </li>
        ))}
      </ul>
    </div>
  );
}
