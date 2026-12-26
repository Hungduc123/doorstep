import { type Address, encodeFunctionData, erc1155Abi, erc20Abi, erc721Abi, type Hex } from "viem";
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

export type TransferRequest = { to: Address; value: bigint; data?: Hex };

/** What moves: a token, or one exact NFT. */
export function assetKey(draft: Pick<TransferDraft, "token" | "nft">): string {
  const nft = nftIn(draft);
  return nft ? nftKey(nft) : tokenKey(draft.token);
}

/**
 * The one place that turns a draft into a transaction. The check and the wallet
 * both use the result, so the thing that was checked is the thing that is signed.
 */
export function toRequest({ from, token, nft, to, amount }: TransferDraft): TransferRequest {
  if (token.address === null) return { to, value: amount };
  return { to: token.address, value: 0n, data: nft ? moveNft(nft, from, to, amount) : moveToken(to, amount) };
}

const moveToken = (to: Address, amount: bigint) => encodeFunctionData({ abi: erc20Abi, functionName: "transfer", args: [to, amount] });

/** The safe variants ask a contract first if it takes NFTs. Without that, the NFT could get stuck in there. */
function moveNft({ standard, tokenId }: MovedNft, from: Address, to: Address, amount: bigint): Hex {
  const id = BigInt(tokenId);
  return standard === "ERC-721"
    ? encodeFunctionData({ abi: erc721Abi, functionName: "safeTransferFrom", args: [from, to, id] })
    : encodeFunctionData({ abi: erc1155Abi, functionName: "safeTransferFrom", args: [from, to, id, amount, "0x"] });
}
