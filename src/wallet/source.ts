import type { Accounts, Address } from "./address";
import type { TransferFacts } from "./check";
import type { HistoryPage } from "./history";
import type { Kind, NetworkId } from "./networks";
import type { NftPage, NftRef } from "./nft";
import type { SentTransfer } from "./sent";
import type { Token, TokenList } from "./token";
import type { Landing } from "./track";
import type { TransactionId, TransferDraft } from "./transfer";

/**
 * What the screen needs from a wallet. There are two of them: the wallet that a
 * person connects (connected.ts) and an example that works without one
 * (example.ts). Everything else is the same for both.
 */
export type Wallet = Engine & {
  kind: "connected" | "example";
  /** The app that holds the keys of each account. They can be two different ones. */
  names: Record<Kind, string>;
  accounts: Accounts;
  /** The account that gives the wallet its tiles. */
  address: Address;
  /** Only reads these networks. The others cost nothing. */
  readTokens(networks: readonly NetworkId[], signal: AbortSignal): Promise<TokenList>;
  /** Transfers in and out, newest first. `after` is the `next` of the page before. */
  readHistory(networks: readonly NetworkId[], after: string | null, signal: AbortSignal): Promise<HistoryPage>;
  /** The NFTs of this wallet. `after` is the `next` of the page before. */
  readNfts(networks: readonly NetworkId[], after: string | null, signal: AbortSignal): Promise<NftPage>;
  /** How one NFT came here, newest first. */
  readNftHistory(nft: NftRef, signal: AbortSignal): Promise<HistoryPage>;
  /** Answers that are ready at once, so nothing has to load. */
  ready?: {
    tokens(networks: readonly NetworkId[]): TokenList;
    facts(draft: TransferDraft): TransferFacts;
    history(networks: readonly NetworkId[]): HistoryPage;
    nfts(networks: readonly NetworkId[]): NftPage;
    nftHistory(nft: NftRef): HistoryPage;
  };
};

/** Checking, sending and following a transfer. Ethereum and Solana each have their own way to do it. */
export type Engine = {
  readFacts(draft: TransferDraft): Promise<TransferFacts>;
  /** The most of this token that can be sent while the fee can still be paid. */
  readSpendable(token: Token): Promise<bigint>;
  /** Resolves once the wallet is on this network. The person may have to agree. */
  switchTo(chainId: NetworkId): Promise<void>;
  /** Resolves once the person approves and the transaction is out. Rejects if they decline. */
  sign(draft: TransferDraft): Promise<Signed>;
  waitForLanding(sent: SentTransfer, watch: Watch): Promise<Landing>;
};

export type Signed = {
  hash: TransactionId;
  /** Solana only: the block after which it cannot land any more. */
  lastBlock?: number;
};

export type Watch = {
  signal: AbortSignal;
  /** Called when the network has seen the transaction, which reveals its nonce. */
  onNonce(nonce: number): void;
};
