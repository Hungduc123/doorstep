import type { Address, Hash } from "viem";
import type { TransferFacts } from "./check";
import type { HistoryPage } from "./history";
import type { NetworkId } from "./networks";
import type { NftPage, NftRef } from "./nft";
import type { Token, TokenList } from "./token";
import type { Landing, SentRequest } from "./track";
import type { TransferDraft } from "./transfer";

/**
 * What the screen needs from a wallet. There are two of them: the wallet that a
 * person connects (connected.ts) and an example that works without one
 * (example.ts). Everything else is the same for both.
 */
export type Wallet = {
  kind: "connected" | "example";
  name: string;
  address: Address;
  readTokens(signal: AbortSignal): Promise<TokenList>;
  /** Transfers in and out, newest first. `after` is the `next` of the page before. */
  readHistory(after: string | null, signal: AbortSignal): Promise<HistoryPage>;
  /** The NFTs of this wallet. `after` is the `next` of the page before. */
  readNfts(after: string | null, signal: AbortSignal): Promise<NftPage>;
  /** How one NFT came here, newest first. */
  readNftHistory(nft: NftRef, signal: AbortSignal): Promise<HistoryPage>;
  readFacts(draft: TransferDraft): Promise<TransferFacts>;
  /** The most of this token that can be sent while the fee can still be paid. */
  readSpendable(token: Token): Promise<bigint>;
  /** Resolves once the wallet is on this network. The person may have to agree. */
  switchTo(chainId: NetworkId): Promise<void>;
  /** Resolves once the person approves. Rejects if they decline. */
  sign(draft: TransferDraft): Promise<Hash>;
  waitForLanding(chainId: NetworkId, sent: SentRequest, watch: Watch): Promise<Landing>;
  /** Answers that are ready at once, so nothing has to load. */
  ready?: {
    tokens(): TokenList;
    facts(draft: TransferDraft): TransferFacts;
    history(): HistoryPage;
    nfts(): NftPage;
    nftHistory(nft: NftRef): HistoryPage;
  };
};

export type Watch = {
  signal: AbortSignal;
  /** Called when the network has seen the transaction, which reveals its nonce. */
  onNonce(nonce: number): void;
};
