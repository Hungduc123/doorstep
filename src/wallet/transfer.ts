import type { Signature } from "@solana/kit";
import { encodeFunctionData, erc1155Abi, erc20Abi, erc721Abi, type Hash, type Hex } from "viem";
import { type Address, type EvmAddress, isEvm, type SolanaAddress } from "./address";
import { type EvmId, isSolana, type SolanaId } from "./networks";
import { type MovedNft, nftIn, nftKey } from "./nft";
import { type Token, tokenKey } from "./token";

export type TransferDraft = {
  from: Address;
  to: Address;
  token: Token;
  amount: bigint;
  /** Set when an NFT moves. The token is then its contract, and the amount is how many of them move. */
  nft?: MovedNft;
};

/** The same, once it is clear that everything in it is of one kind. */
type Of<A, Id> = Omit<TransferDraft, "from" | "to" | "token"> & {
  from: A;
  to: A;
  token: Omit<Token, "chainId" | "address"> & { chainId: Id; address: A | null };
};
export type EvmDraft = Of<EvmAddress, EvmId>;
export type SolanaDraft = Of<SolanaAddress, SolanaId>;

const addressesIn = ({ from, to, token }: TransferDraft) => [from, to, ...(token.address ? [token.address] : [])];

export const isEvmDraft = (draft: TransferDraft): draft is TransferDraft & EvmDraft =>
  !isSolana(draft.token.chainId) && addressesIn(draft).every(isEvm);

export const isSolanaDraft = (draft: TransferDraft): draft is TransferDraft & SolanaDraft =>
  isSolana(draft.token.chainId) && !addressesIn(draft).some(isEvm);

/** What a network calls a transaction. Solana goes by the first signature on it. */
export type TransactionId = Hash | Signature;

export type TransferRequest = { to: EvmAddress; value: bigint; data?: Hex };

/** What moves: a token, or one exact NFT. */
export function assetKey(draft: Pick<TransferDraft, "token" | "nft">): string {
  const nft = nftIn(draft);
  return nft ? nftKey(nft) : tokenKey(draft.token);
}

/**
 * The one place that turns a draft into a transaction. The check and the wallet
 * both use the result, so the thing that was checked is the thing that is signed.
 */
export function toRequest({ from, token, nft, to, amount }: EvmDraft): TransferRequest {
  if (token.address === null) return { to, value: amount };
  return { to: token.address, value: 0n, data: nft ? moveNft(nft, from, to, amount) : moveToken(to, amount) };
}

const moveToken = (to: EvmAddress, amount: bigint) => encodeFunctionData({ abi: erc20Abi, functionName: "transfer", args: [to, amount] });

/** The safe variants ask a contract first if it takes NFTs. Without that, the NFT could get stuck in there. */
function moveNft({ standard, tokenId }: MovedNft, from: EvmAddress, to: EvmAddress, amount: bigint): Hex {
  const id = BigInt(tokenId);
  return standard === "ERC-721"
    ? encodeFunctionData({ abi: erc721Abi, functionName: "safeTransferFrom", args: [from, to, id] })
    : encodeFunctionData({ abi: erc1155Abi, functionName: "safeTransferFrom", args: [from, to, id, amount, "0x"] });
}
