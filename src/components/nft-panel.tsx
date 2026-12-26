import Image from "next/image";
import { useState } from "react";
import { networkIcons } from "@/icons";
import { useHouse } from "@/state/use-house";
import { problemOf } from "@/state/use-reading";
import { networkById, networks } from "@/wallet/networks";
import { collectionKey, collectionsOf, type Nft, nftKey } from "@/wallet/nft";
import { Dropdown } from "./dropdown";
import { Fold } from "./fold";
import { NetworkLine } from "./network-line";
import styles from "./nft-panel.module.css";
import { NftPicture } from "./nft-picture";
import { Notice } from "./notice";
import panel from "./panel.module.css";
import { ReadProblem } from "./read-problem";
import { Unseen } from "./token-line";
import { formatCount } from "./words";

const ALL = "all";

/** Every NFT of this wallet, as a wall of pictures. */
export function NftPanel() {
  const { nftsQuery, nfts } = useHouse();
  const { data, error, isPending, isFetchingNextPage, hasNextPage, fetchNextPage, refetch } = nftsQuery;
  const [picked, setPicked] = useState(ALL);

  if (isPending) return <LoadingWall />;
  if (!data) {
    return <ReadProblem what="Your NFTs" problem={problemOf(error) ?? "unreachable"} onRetry={() => refetch()} />;
  }

  const wanted = [...nfts.real, ...nfts.test];
  const collections = collectionsOf(wanted);
  // It can be gone after an update.
  const collection = collections.some(({ key }) => key === picked) ? picked : ALL;
  const isShown = (nft: Nft) => collection === ALL || collectionKey(nft) === collection;
  const [real, test] = [nfts.real.filter(isShown), nfts.test.filter(isShown)];
  const missing = [...new Set(data.pages.flatMap((page) => page.unavailable))].map((id) => networkById(id).name).join(", ");

  return (
    <section aria-label="NFTs">
      <div className={panel.head}>
        <p className={panel.total}>
          {wanted.length}
          {hasNextPage && "+"} {wanted.length === 1 && !hasNextPage ? "NFT" : "NFTs"}
        </p>
        {collections.length > 1 && (
          <Dropdown
            label="Collection"
            className={panel.filter}
            value={collection}
            onChange={setPicked}
            choices={[
              { value: ALL, text: "All collections", content: "All collections" },
              ...collections.map(({ key, chainId, collection: name, count }) => ({
                value: key,
                text: name,
                content: <NetworkLine id={chainId} name={name} count={count} />,
              })),
            ]}
          />
        )}
      </div>

      {error && (
        <Notice level="note" title="This may be out of date">
          <p>The last update did not get through.</p>
        </Notice>
      )}
      {missing && (
        <Notice level="note" title={`${missing} did not answer`}>
          <p>NFTs there are missing from this wall.</p>
        </Notice>
      )}
      {(error || missing) && (
        <button type="button" className={`button-outline ${panel.again}`} onClick={() => refetch()}>
          Try again
        </button>
      )}
      {wanted.length === 0 && !hasNextPage && (
        <p className={panel.empty}>This address has no NFTs on {networks.map(({ name }) => name).join(", ")}.</p>
      )}

      {real.length > 0 && <Wall nfts={real} />}
      {test.length > 0 && (
        <>
          <h3 className={panel.group}>Test networks</h3>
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
          why="Alchemy lists the makers of these as spam. Do not open links that they show, and sign nothing to claim a prize."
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
    <div className={panel.head} aria-hidden="true" />
    <ul className={styles.wall} aria-hidden="true">
      {Array.from({ length: 12 }, (_, index) => (
        <li key={index} className={styles.blank} />
      ))}
    </ul>
  </div>
);
