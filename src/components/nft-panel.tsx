import Image from "next/image";
import { useState } from "react";
import { networkIcons } from "@/icons";
import { useHouse } from "@/state/use-house";
import { problemOf } from "@/state/use-reading";
import { namesOf, networkById } from "@/wallet/networks";
import { collectionKey, collectionsOf, type Nft, nftKey } from "@/wallet/nft";
import { Dropdown } from "./dropdown";
import { Fold } from "./fold";
import { NetworkLine } from "./network-line";
import styles from "./nft-panel.module.css";
import { NftPicture } from "./nft-picture";
import { NothingInView } from "./nothing-in-view";
import { Notice } from "./notice";
import { PanelHead } from "./panel-head";
import panel from "./panel.module.css";
import { ReadProblem } from "./read-problem";
import { Unseen } from "./token-line";
import { formatCount } from "./words";

const ALL = "all";

/** Every NFT of this wallet, as a wall of pictures. */
export function NftPanel() {
  const { nftsQuery, nfts, network, inView } = useHouse();
  const { data, error, isPending, isFetchingNextPage, hasNextPage, fetchNextPage, refetch } = nftsQuery;
  const [picked, setPicked] = useState(ALL);

  if (inView.length === 0 || isPending || !data) {
    return (
      <section aria-label="NFTs">
        <PanelHead />
        {inView.length === 0 ? (
          <NothingInView />
        ) : isPending ? (
          <LoadingWall />
        ) : (
          <ReadProblem what="Your NFTs" problem={problemOf(error) ?? "unreachable"} onRetry={() => refetch()} />
        )}
      </section>
    );
  }

  const wanted = [...nfts.real, ...nfts.test];
  const collections = collectionsOf(wanted);
  // It can be gone after an update.
  const collection = collections.some(({ key }) => key === picked) ? picked : ALL;
  const isShown = (nft: Nft) => collection === ALL || collectionKey(nft) === collection;
  const [real, test] = [nfts.real.filter(isShown), nfts.test.filter(isShown)];
  const missing = [...new Set(data.pages.flatMap((page) => page.unavailable))];
  const partial = [...new Set(data.pages.flatMap((page) => page.partial))].filter((id) => !missing.includes(id));

  return (
    <section aria-label="NFTs">
      <PanelHead
        filter={
          collections.length > 1 && (
            <Dropdown
              label="Collection"
              className={panel.filter}
              value={collection}
              onChange={setPicked}
              choices={[
                { value: ALL, text: "All collections", content: <span className={panel.words}>All collections</span> },
                ...collections.map(({ key, chainId, collection: name, count }) => ({
                  value: key,
                  text: name,
                  content: <NetworkLine id={chainId} name={name} count={count} />,
                })),
              ]}
            />
          )
        }
      >
        <p className={panel.total}>
          {wanted.length}
          {hasNextPage && "+"} {wanted.length === 1 && !hasNextPage ? "NFT" : "NFTs"}
        </p>
      </PanelHead>

      {error && (
        <Notice level="note" title="This may be out of date">
          <p>The last update did not get through.</p>
        </Notice>
      )}
      {missing.length > 0 && (
        <Notice level="note" title={`${namesOf(missing)} did not answer`}>
          <p>NFTs there are missing from this wall.</p>
        </Notice>
      )}
      {partial.length > 0 && (
        <Notice level="note" title={`Some NFTs on ${namesOf(partial)} may be missing`}>
          <p>
            The service that lists them does not answer. This wall has the ones that are tokens. Compressed NFTs and Core NFTs
            are not here, but they are still in your wallet.
          </p>
        </Notice>
      )}
      {(error || missing.length > 0 || partial.length > 0) && (
        <button type="button" className={`button-outline ${panel.again}`} onClick={() => refetch()}>
          Try again
        </button>
      )}
      {wanted.length === 0 && !hasNextPage && <p className={panel.empty}>You have no NFTs on {namesOf(inView)}.</p>}

      {real.length > 0 && <Wall nfts={real} />}
      {test.length > 0 && (
        <>
          {network === null && <h3 className={panel.group}>Test networks</h3>}
          <Wall nfts={test} />
        </>
      )}

      {hasNextPage && (
        <button
          type="button"
          className={`button-outline ${panel.more}`}
          aria-disabled={isFetchingNextPage}
          onClick={() => !isFetchingNextPage && fetchNextPage()}
        >
          {isFetchingNextPage ? "Loading more NFTs" : "Show more NFTs"}
        </button>
      )}

      {nfts.spam.length > 0 && (
        <Fold
          title={`${nfts.spam.length} that nobody asked for`}
          why="Alchemy lists the makers of these as spam, or their names look like it. Do not open links that they show, and sign nothing to claim a prize."
        >
          <Wall nfts={nfts.spam} />
        </Fold>
      )}
    </section>
  );
}

function Wall({ nfts }: { nfts: readonly Nft[] }) {
  const { nft: picked, pickNft } = useHouse();
  const current = picked && nftKey(picked);
  return (
    <ul className={styles.wall}>
      {nfts.map((nft) => {
        const key = nftKey(nft);
        return (
          <li key={key}>
            <button type="button" className={styles.piece} aria-current={key === current || undefined} onClick={() => pickNft(nft)}>
              <NftPicture nft={nft} size="small" />
              <span className={styles.caption} translate="no">
                {nft.name}
              </span>
              <Unseen>{` from ${nft.collection} on ${networkById(nft.chainId).name}`}</Unseen>
              <Image className={styles.network} src={networkIcons[nft.chainId]} alt="" />
              {nft.balance !== "1" && (
                <span className={styles.count}>
                  <Unseen>, you have </Unseen>
                  <span aria-hidden="true">×</span>
                  {formatCount(nft.balance)}
                </span>
              )}
            </button>
          </li>
        );
      })}
    </ul>
  );
}

const LoadingWall = () => (
  <div role="status">
    <span className="visually-hidden">Loading your NFTs</span>
    <ul className={styles.wall} aria-hidden="true">
      {Array.from({ length: 12 }, (_, index) => (
        <li key={index} className={styles.blank} />
      ))}
    </ul>
  </div>
);
