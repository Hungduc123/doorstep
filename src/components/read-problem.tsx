import { useHouse } from "@/state/use-house";
import { namesOf } from "@/wallet/networks";
import { Notice } from "./notice";

/** `what`: "Your tokens" or "Your history". */
export function ReadProblem({ what, problem, onRetry }: { what: string; problem: string; onRetry(): void }) {
  const { inView } = useHouse();
  const again = (
    <button type="button" className="button-outline" onClick={onRetry}>
      Try again
    </button>
  );
  if (problem === "missing-key" || problem === "bad-key") {
    return (
      <Notice
        level="stop"
        title={problem === "missing-key" ? "This site has no Alchemy key yet" : "Alchemy did not accept the key"}
      >
        <p>
          Put your key in the <code>.env.local</code> file as <code>ALCHEMY_API_KEY</code>, then start the site again.
        </p>
      </Notice>
    );
  }
  if (problem === "refused") {
    return (
      <Notice level="stop" title="Alchemy refused to answer">
        <p>Open your app in the Alchemy dashboard and check that these networks are switched on:</p>
        <p>{namesOf(inView)}.</p>
        {again}
      </Notice>
    );
  }
  return (
    <Notice level="stop" title={problem === "busy" ? "Alchemy is busy" : `${what} did not load`}>
      <p>{problem === "busy" ? "Wait a few seconds." : "Check your internet connection."} Your tokens are safe.</p>
      {again}
    </Notice>
  );
}
