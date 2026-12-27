import { useHouse } from "@/state/use-house";
import { useHydrated } from "@/state/use-hydrated";
import { useNftHistory } from "@/state/use-reading";
import { combineHistory } from "@/wallet/history";
import { explorerPage, isSolana, networkById } from "@/wallet/networks";
import { type Nft, nftIn, nftKey } from "@/wallet/nft";
import { CopyButton } from "./copy-button";
import { OutsideIcon } from "./icons";
import { NetworkLine } from "./network-line";
import { NftPicture } from "./nft-picture";
import styles from "./nft-view.module.css";
import { Notice } from "./notice";
import { Party } from "./party";
import { SendPanel } from "./send-panel";
import { formatCount, nameplateOf, STATUS, whySpam } from "./words";

const day = new Intl.DateTimeFormat("en-GB", { dateStyle: "long" });

/** One NFT from the wall. It stands on the floor of its collection, until somebody sends it. */
export function NftView() {
  const { nft, isSendingNft } = useHouse();
  if (isSendingNft) return <SendPanel />;
  if (!nft) return <p>Pick an NFT on the left to see more about it.</p>;
  return <Piece key={nftKey(nft)} nft={nft} />;
}

function Piece({ nft }: { nft: Nft }) {
  const { open, sending, startSending, goTo } = useHouse();
  const { chainId, contract, tokenId, name, collection, standard, balance, description, traits, isSpam } = nft;
  const network = networkById(chainId);
  const id = nameplateOf(nft);
  const explorer = explorerPage(chainId, { contract, tokenId });

  return (
    <section aria-labelledby="nft-title">
      <div className={styles.hero}>
        <div className={styles.frame}>
          <NftPicture nft={nft} size="large" />
        </div>
        <div className={styles.about}>
          <p className={styles.collection} translate="no">
            {collection}
          </p>
          <h2 id="nft-title" translate="no">
            {name}
          </h2>
          <p className={styles.where}>
            <NetworkLine id={chainId} name={`${standard} on ${network.name}`} />
          </p>
          <p className={styles.number}>
            {id.name} <code>{id.short}</code>
            <CopyButton text={id.text} label={`Copy the ${id.name.toLowerCase()}`} />
          </p>
          {balance !== "1" && <p>You have {formatCount(balance)} of these.</p>}
          <div className={styles.actions}>
            {canLeave(nft) && (
              <button
                type="button"
                className="button"
                onClick={() => {
                  // The wallet still has another transfer open. That one is in the first room.
                  if (sending.isInWallet) goTo("tokens");
                  startSending({ nft });
                }}
              >
                Send
              </button>
            )}
            {!open.example && (
              <a
                className="icon-button"
                href={explorer.url}
                target="_blank"
                rel="noreferrer"
                aria-label={`Show on ${explorer.name}`}
              >
                <OutsideIcon />
              </a>
            )}
          </div>
        </div>
      </div>

      {isSpam ? (
        <div className={styles.words}>
          <Notice level="stop" title="Nobody asked for this one">
            <p>
              {whySpam(chainId)} Prizes like this lead to sites that empty your wallet. Leave it where it is: having it does no
              harm.
            </p>
          </Notice>
        </div>
      ) : (
        description && (
          <p className={styles.words} translate="no">
            {description}
          </p>
        )
      )}

      {traits.length > 0 && !isSpam && (
        <dl className={styles.traits} aria-label="Traits" translate="no">
          {traits.map((trait, index) => (
            <div key={index}>
              <dt>{trait.name}</dt>
              <dd>{trait.value}</dd>
            </div>
          ))}
        </dl>
      )}

      <h3 className={styles.title}>Its history</h3>
      <Past nft={nft} />
    </section>
  );
}

/** For Solana the spam is only a guess, and a wrong one must not keep anybody from their own NFT. */
const canLeave = ({ chainId, isSpam }: Nft) => !isSpam || isSolana(chainId);

function Past({ nft }: { nft: Nft }) {
  const { open, mine, sentHere } = useHouse();
  const { data, isPending, refetch } = useNftHistory(open.wallet, nft);
  // The server does not know in which time zone somebody lives.
  const hydrated = useHydrated();

  if (isPending || !hydrated) return <p role="status">Looking it up.</p>;
  if (!data) {
    return (
      <p>
        This did not load.{" "}
        <button type="button" className="button-text" onClick={() => refetch()}>
          Try again
        </button>
      </p>
    );
  }
  const isThis = (moved: ReturnType<typeof nftIn>) => moved !== null && nftKey(moved) === nftKey(nft);
  const transfers = combineHistory([data], sentHere.filter((sent) => isThis(nftIn(sent))), mine);
  if (transfers.length === 0) return <p>The network has no record of it.</p>;
  return (
    <ol className={styles.past}>
      {transfers.map((transfer) => (
        <li key={transfer.id}>
          <Party transfer={transfer} />
          <span className={styles.day}>{transfer.status === "confirmed" ? day.format(transfer.at) : STATUS[transfer.status]}</span>
        </li>
      ))}
    </ol>
  );
}
