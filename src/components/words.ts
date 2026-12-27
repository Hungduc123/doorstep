import type { Change, Finding } from "@/wallet/check";
import { exactAmount, formatAmount } from "@/wallet/amount";
import { type Address, differences, findKnown, type KnownAddress, shortAddress } from "@/wallet/address";
import { coinOf, isSolana, networkById, type NetworkId } from "@/wallet/networks";
import type { Transfer } from "@/wallet/history";
import { type NftRef, shortId } from "@/wallet/nft";
import type { TransferDraft } from "@/wallet/transfer";

/** The name that the app itself gives to the person's own address. */
export const YOU = "You";

export const nameOf = (address: Address, known: readonly KnownAddress[]) =>
  findKnown(address, known)?.name ?? shortAddress(address);

export const STATUS: Record<Transfer["status"], string> = {
  pending: "On its way",
  confirmed: "Delivered",
  failed: "Failed",
  cancelled: "Cancelled",
  replaced: "Replaced",
  expired: "Too late",
};

export function whose({ name }: KnownAddress): string {
  if (name === null) return "the address you sent to before";
  return name === YOU ? "your own address" : `${name}’s address`;
}

const compact = new Intl.NumberFormat("en-US", { notation: "compact", maximumFractionDigits: 1 });
/** How many there are of one NFT. Some have more than a number can hold. */
export const formatCount = (count: string) => (count.length < 6 ? count : compact.format(BigInt(count)));

export const formatCoins = (chainId: NetworkId, value: bigint) =>
  `${formatAmount(value, coinOf(chainId).decimals, 8)} ${coinOf(chainId).symbol}`;

/** What moves, in words: "250 USDC", "Round Lantern" or "2 × Cà phê sữa đá". */
export function nameOfMoved({ token, amount, nft }: Pick<TransferDraft, "amount" | "nft"> & { token: Transfer["token"] }): string {
  const count = exactAmount(amount, token.decimals);
  if (!nft) return `${count} ${token.symbol}`;
  return amount > 1n ? `${count} × ${nft.name}` : nft.name;
}

/** What tells this NFT from the others of its collection: a number, or on Solana an address. */
export function nameplateOf({ chainId, contract, tokenId }: NftRef): { name: "Number" | "Address"; short: string; text: string } {
  return isSolana(chainId)
    ? { name: "Address", short: shortAddress(contract), text: contract }
    : { name: "Number", short: shortId(tokenId), text: tokenId };
}

export const whySpam = (chainId: NetworkId) =>
  isSolana(chainId) ? "Its name looks like an advert." : "Alchemy lists its maker as spam.";

/** Every finding in plain words: what is going on, and what it means for the person. */
export function describe(finding: Finding, draft: TransferDraft, recipient: string): { title: string; detail: string } {
  const { nft } = draft;
  const { symbol, decimals, chainId } = draft.token;
  const network = networkById(chainId).name;
  const coin = coinOf(chainId).symbol;

  switch (finding.id) {
    case "refused":
      return describeRefusal(finding.refusal, draft);
    case "nothing-arrives":
      return {
        title: "Nothing would arrive",
        detail: nft
          ? "The contract says that the transfer worked, but the NFT does not arrive there."
          : `The token says that the transfer worked, but no ${symbol} moves.`,
      };
    case "no-money-for-fee":
      return {
        title: `Not enough ${coin} for the fee`,
        detail: `Fees on ${network} are paid in ${coin}. You need about ${formatCoins(chainId, finding.missing)} more there.`,
      };
    case "nobody-there":
      return { title: "Nobody owns this address", detail: `${nft ? "An NFT" : `Any ${symbol}`} sent here is lost for good.` };
    case "token-contract":
      if (nft && isSolana(chainId)) {
        return { title: "This is the address of the NFT itself", detail: "It is not a person. What you send here cannot be recovered." };
      }
      return {
        title: `This is the ${symbol} contract itself`,
        detail: `It belongs to the ${nft ? "collection" : "token"}, not to a person. What you send here usually cannot be recovered.`,
      };
    case "no-wallet":
      return {
        title: "This is not anybody’s wallet",
        detail: "It belongs to a program or to a token on Solana. What you send here cannot be recovered.",
      };
    case "look-alike": {
      const count = differences(draft.to, finding.known.address).filter(Boolean).length;
      return {
        title: `This is not ${whose(finding.known)}`,
        detail: `Both ends are the same, but ${count} characters in between are different. Scammers make addresses like this and hope that you copy the wrong one.`,
      };
    }
    case "less-arrives": {
      const percent = Number(((draft.amount - finding.arrives) * 1000n) / draft.amount) / 10 || "less than 0.1";
      return {
        title: `Only ${formatAmount(finding.arrives, decimals)} ${symbol} would arrive`,
        detail: `This token keeps ${percent}% of every transfer.`,
      };
    }
    case "contract":
      return finding.level === "note"
        ? { title: "This address is a contract", detail: "It is a program, not a personal wallet." }
        : {
            title: "This address is a contract",
            detail: nft
              ? `${isSolana(chainId) ? "It belongs to a program, and an NFT can get stuck there" : "It says that it accepts NFTs, but not that you can ever get this one out again"}. Only continue if you know what it is for.`
              : `Tokens can get stuck in a contract that was not made for them. Only continue if you know that it accepts ${symbol}.`,
          };
    case "yourself":
      return { title: "This is your own address", detail: "Only the fee would be spent." };
    case "unused-address":
      return {
        title: `This address has never been used on ${network}`,
        detail: `Ask ${recipient} if ${network} is the right network.`,
      };
    case "no-coins-left":
      return {
        title: `This leaves you almost no ${coin} on ${network}`,
        detail: `You need some ${coin} to pay the fee of your next transfer there.`,
      };
    case "worked-out":
      return {
        title: "These balances are an estimate",
        detail: `${network} accepts this transfer but could not show the result, so the numbers are worked out from the amount.`,
      };
  }
}

function describeRefusal(
  { kind, words }: Extract<Finding, { id: "refused" }>["refusal"],
  { token: { symbol, address }, nft, amount }: TransferDraft,
): { title: string; detail: string } {
  const title = "This transfer would fail";
  switch (kind) {
    case "balance":
      return { title, detail: `You do not have ${!nft ? `this much ${symbol}` : amount > 1n ? "this many" : "this NFT"} any more.` };
    case "paused":
      return { title, detail: `Whoever runs ${symbol} has stopped all transfers for now.` };
    case "blocked":
      return { title, detail: `${symbol} has blocked your address or the one you are sending to.` };
    case "receiver":
      return { title, detail: "This address is a contract that does not accept NFTs. You would only lose the fee." };
    case "too-little":
      return { title, detail: `Nobody has used this address yet. ${symbol} only stays there if at least about 0.0009 arrives.` };
    case "leaves-too-little":
      return { title, detail: `Solana wants about 0.0009 ${symbol} to stay in your account. Send a little less.` };
    case "locked":
      return { title, detail: "This NFT is locked. Most of the time that is because it is staked or for sale, and some can never move." };
    case "old-proof":
      return {
        title,
        detail: "The proof that this NFT is yours does not fit any more. Its collection is busy, or it has moved already. Look again in a minute.",
      };
    case "too-large":
      return {
        title: "This NFT cannot be sent from here",
        detail: "It needs more room than one transaction on Solana has. The place where you got it may have another way.",
      };
    case "no-reason":
      return {
        title,
        detail: address === null
          ? `This address does not accept ${symbol}. You would only lose the fee.`
          : "The network refuses it and gives no reason. You would only lose the fee.",
      };
    case "other":
      return { title, detail: `The ${nft ? "contract" : "token"} gives this reason: “${words}”. You would only lose the fee.` };
  }
}

const CHANGES: Record<Change, string> = {
  "new-warning": "There is a new warning.",
  "less-arrives": "Less would arrive.",
  "higher-fee": "The fee went up.",
};

export const describeChanges = (changes: readonly Change[]) => changes.map((change) => CHANGES[change]).join(" ");
