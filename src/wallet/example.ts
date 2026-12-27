import { keccak256, parseUnits, stringToHex, UserRejectedRequestError, zeroAddress } from "viem";
import { type Address, sameAddress, type SavedAddress, type SolanaAddress } from "./address";
import type { TransferFacts } from "./check";
import { exampleNfts, HELD_NFTS } from "./example-nfts";
import type { HistoryPage, Transfer } from "./history";
import { coinOf, type NetworkId } from "./networks";
import { contractAsToken, movedNft, type Nft, nftIn, nftKey, type NftPage, type NftRef } from "./nft";
import type { Wallet } from "./source";
import { createStore, type Store } from "./store";
import { type Token, tokenKey } from "./token";
import type { Landing } from "./track";
import { assetKey, type TransactionId, type TransferDraft } from "./transfer";

/**
 * A wallet to try without connecting one. Addresses, balances and prices are
 * made up, except for the contract addresses of well-known tokens. It answers
 * the same questions as a real wallet, so it goes through the same check and the
 * same steps. It cannot reach any network.
 */
export type ExampleWallet = Wallet & {
  kind: "example";
  /** The transfer that is waiting for an answer, if any. */
  request: Store<TransferDraft | null>;
  answer(answer: Answer): void;
};

/** What the person does in the wallet, and what the network does after that. */
export type Answer = "approve" | "decline" | "fail" | "speed-up" | "cancel" | "expire";

const OWNER = "0x82c42AAf30665C64470129f8c6b2e90E52E4a603";
const OWNER_ON_SOLANA = "EfnWYCroPXr49sT9FZ795EVb2bPNWWU3vfTrPPeejjPw" as SolanaAddress;
const MAI: Address = "0x9f91DA9b434813122606F5E8961296a80622dA61";
const NOT_MAI: Address = "0x9f91C721a4400Ac4C0096d506E352580da33dA61";
const DAD: Address = "0xE2bAf289cf7674D4c4A21Ba27c482fA9EaBcde28";
const EXCHANGE: Address = "0x73C9347B0276fa834Bc9ECA61dF8fF512bCd01Cc";
const LAN = "DNRbnb47E95rS3MxioThHTzBFyaAgpYwyFBG7YzhmSGU" as SolanaAddress;
const STRANGER: Address = "0x3cc80c9D79bBCf395241B015b91E187a3eA84e6f";
const STUBBORN_CONTRACT: Address = "0x30B7836f6019acc11eBf7258285e2a3AC08fbe26";

export const exampleAddresses: SavedAddress[] = [
  { name: "Mai", address: MAI },
  { name: "Dad", address: DAD },
  { name: "Exchange", address: EXCHANGE },
  { name: "Lan", address: LAN },
];

const token = (
  chainId: NetworkId,
  address: Address | null,
  symbol: string,
  name: string,
  decimals: number,
  balance: string,
  price: number | null,
): Token => ({ chainId, address, symbol, name, decimals, balance: parseUnits(balance, decimals), price, logo: null });

const ETH_BASE = token(8453, null, "ETH", "Ether", 18, "0.0312", 3330);
const USDC_BASE = token(8453, "0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913", "USDC", "USD Coin", 6, "1250", 1);
const TOLL_BASE = token(8453, "0xd9e9C9594Fa3cC73F1e38206fC1cc63bD761cE8c", "TOLL", "Tollgate", 18, "5400", 0.012);
const ARB = token(42161, "0x912CE59144191C1204E64559FE8253a0e49E6548", "ARB", "Arbitrum", 18, "320.75", 0.41);

const SOL = token("solana", null, "SOL", "Solana", 9, "1.84", 142);

const HOLDINGS: readonly Token[] = [
  token(1, null, "ETH", "Ether", 18, "0.8421", 3330),
  USDC_BASE,
  token(1, "0x514910771AF9Ca656af840dff83E8264EcF986CA", "LINK", "Chainlink", 18, "41.5", 14.76),
  ARB,
  ETH_BASE,
  TOLL_BASE,
  SOL,
  token(10, null, "ETH", "Ether", 18, "0.0000021", 3330),
  token(137, null, "POL", "POL", 18, "0.0118", 0.38),
  token(8453, "0x2a7e1337592Eb2baA68b182062416A5d8343a9BE", "USDC", "USD Coin", 6, "90000", null),
  token(8453, "0x5560dDd04bE78E15223C9cD19a129e942A5d9dE1", "FREE", "Claim your reward", 18, "1", null),
  // Test networks are hidden until somebody switches them on.
  token(84532, null, "ETH", "Ether", 18, "0.5", null),
  token("solana-devnet", null, "SOL", "Solana", 9, "2", null),
];

/** Transfers worth trying, in the order of the menu. */
export const exampleCases = [
  { name: "All is well", level: null, token: tokenKey(USDC_BASE), amount: "250", to: MAI },
  { name: "An address that only looks like Mai’s", level: "confirm", token: tokenKey(USDC_BASE), amount: "250", to: NOT_MAI },
  { name: "A token that keeps a cut", level: "confirm", token: tokenKey(TOLL_BASE), amount: "100", to: DAD },
  { name: "A contract that refuses ETH", level: "stop", token: tokenKey(ETH_BASE), amount: "0.01", to: STUBBORN_CONTRACT },
  { name: "No ETH to pay the fee", level: "stop", token: tokenKey(ARB), amount: "50", to: EXCHANGE },
] as const;

const MINUTE = 60_000;
const DAY = 24 * 60 * MINUTE;

/** What came and went before today. The newest one is what a scammer put there. */
const PAST: readonly (Pick<Transfer, "from" | "to"> & { ago: number; amount: string } & ({ token: Token } | { nft: Nft }))[] = [
  { ago: 95 * MINUTE, from: NOT_MAI, to: OWNER, token: USDC_BASE, amount: "0.01" },
  { ago: 1 * DAY + 130 * MINUTE, from: OWNER, to: MAI, token: USDC_BASE, amount: "75" },
  { ago: 1 * DAY + 420 * MINUTE, from: OWNER, to: DAD, nft: exampleNfts.GARLIC, amount: "1" },
  { ago: 2 * DAY + 15 * MINUTE, from: STRANGER, to: OWNER, nft: exampleNfts.PRIZE, amount: "1" },
  { ago: 3 * DAY + 40 * MINUTE, from: EXCHANGE, to: OWNER, token: USDC_BASE, amount: "1324.99" },
  { ago: 4 * DAY + 200 * MINUTE, from: MAI, to: OWNER, nft: exampleNfts.COFFEE, amount: "3" },
  { ago: 5 * DAY + 70 * MINUTE, from: LAN, to: OWNER_ON_SOLANA, token: SOL, amount: "1.2" },
  { ago: 5 * DAY + 75 * MINUTE, from: LAN, to: OWNER_ON_SOLANA, nft: exampleNfts.KITE, amount: "1" },
  { ago: 6 * DAY + 300 * MINUTE, from: OWNER, to: DAD, token: ETH_BASE, amount: "0.05" },
  { ago: 8 * DAY + 90 * MINUTE, from: DAD, to: OWNER, nft: exampleNfts.ROUND, amount: "1" },
  { ago: 8 * DAY + 95 * MINUTE, from: DAD, to: OWNER, nft: exampleNfts.STAR, amount: "1" },
  { ago: 12 * DAY, from: EXCHANGE, to: OWNER, token: ARB, amount: "320.75" },
  { ago: 19 * DAY + 60 * MINUTE, from: MAI, to: OWNER, nft: exampleNfts.GINGER, amount: "1" },
  { ago: 31 * DAY + 200 * MINUTE, from: DAD, to: OWNER, token: HOLDINGS[0], amount: "0.8421" },
  { ago: 44 * DAY, from: zeroAddress, to: OWNER, nft: exampleNfts.INK, amount: "1" },
  { ago: 44 * DAY, from: zeroAddress, to: OWNER, nft: exampleNfts.CALICO, amount: "1" },
  { ago: 60 * DAY, from: zeroAddress, to: OWNER, nft: exampleNfts.DIAMOND, amount: "1" },
  { ago: 60 * DAY, from: zeroAddress, to: OWNER, nft: exampleNfts.TALL, amount: "1" },
  { ago: 60 * DAY, from: zeroAddress, to: OWNER, nft: exampleNfts.GARLIC, amount: "1" },
];

const FEES: Partial<Record<NetworkId, string>> = { 1: "0.000093", 8453: "0.0000021", 42161: "0.0000034", 10: "0.0000004", solana: "0.0000063" };
const TOLL_PERCENT = 5n;

export function createExampleWallet(landingDelay = 2_500): ExampleWallet {
  const owned = new Map([
    ...HOLDINGS.map((held) => [tokenKey(held), held.balance] as const),
    ...HELD_NFTS.map((held) => [nftKey(held), BigInt(held.balance)] as const),
  ]);
  /** What other people hold. Mai starts with a little, so that "before" is not zero. */
  const received = new Map<string, bigint>([[`${tokenKey(USDC_BASE)}>${MAI}`, parseUnits("75", 6)]]);
  const request = createStore<TransferDraft | null>(null);
  const outcomes = new Map<TransactionId, { draft: TransferDraft; answer: Answer }>();
  let settle: { approve(answer: Answer): void; decline(): void } | null = null;
  let count = 0;

  const tokens = (networks: readonly NetworkId[]) => ({
    tokens: HOLDINGS.map((held) => ({ ...held, balance: owned.get(tokenKey(held))! })).filter(
      (held) => held.balance > 0n && networks.includes(held.chainId),
    ),
    unavailable: [],
  });

  const facts = (draft: TransferDraft): TransferFacts => {
    const { token: sending, to, amount } = draft;
    const { decimals } = coinOf(sending.chainId);
    const isCoin = sending.address === null;
    const contracts = [STUBBORN_CONTRACT, ...HOLDINGS.flatMap((held) => held.address ?? []), ...HELD_NFTS.map(({ contract }) => contract)];
    const isContract = contracts.some((contract) => sameAddress(contract, to));
    const refused = isContract && (isCoin || draft.nft !== undefined);
    const moved = refused || sameAddress(to, draft.from) ? 0n : amount;
    const arrives = sending.address === TOLL_BASE.address ? (moved * (100n - TOLL_PERCENT)) / 100n : moved;
    const sender = owned.get(assetKey(draft)) ?? 0n;
    const recipient = received.get(`${assetKey(draft)}>${to}`) ?? 0n;
    return {
      refusal: refused ? { kind: draft.nft ? "receiver" : "no-reason" } : null,
      source: "tried",
      sender: { before: sender, after: sender - moved },
      recipient: { before: recipient, after: recipient + arrives, isContract, isUsed: true },
      fee: parseUnits(FEES[sending.chainId] ?? "0.0001", decimals),
      coins: owned.get(tokenKey({ chainId: sending.chainId, address: null })) ?? 0n,
    };
  };

  // The page is drawn on the server first, and has to come out the same in the browser.
  const now = Math.floor(Date.now() / MINUTE) * MINUTE;
  const past = PAST.map(({ ago, amount, from, to, ...moved }, index): Transfer => {
    const hash = keccak256(stringToHex(`example history ${index}`));
    const base = { id: hash, hash, status: "confirmed", at: now - ago, from, to } as const;
    if ("nft" in moved) {
      return { ...base, amount: BigInt(amount), token: contractAsToken(moved.nft), nft: movedNft(moved.nft) };
    }
    return { ...base, amount: parseUnits(amount, moved.token.decimals), token: moved.token };
  });
  const pastOf = (wanted: (transfer: Transfer) => boolean): HistoryPage => ({
    transfers: past.filter(wanted),
    completeSince: 0,
    next: null,
    unavailable: [],
  });
  const history = (networks: readonly NetworkId[]) => pastOf(({ token }) => networks.includes(token.chainId));
  const nftHistory = (one: NftRef) =>
    pastOf((transfer) => {
      const nft = nftIn(transfer);
      return nft !== null && nftKey(nft) === nftKey(one);
    });

  const nfts = (networks: readonly NetworkId[]): NftPage => ({
    nfts: HELD_NFTS.map((held) => ({ ...held, balance: String(owned.get(nftKey(held))) })).filter(
      ({ balance, chainId }) => balance !== "0" && networks.includes(chainId),
    ),
    next: null,
    unavailable: [],
    partial: [],
  });

  const deliver = (draft: TransferDraft) => {
    const { sender, recipient } = facts(draft);
    owned.set(assetKey(draft), sender.after);
    received.set(`${assetKey(draft)}>${draft.to}`, recipient.after);
  };

  return {
    kind: "example",
    names: { evm: "Example wallet", solana: "Example wallet" },
    accounts: { evm: OWNER, solana: OWNER_ON_SOLANA },
    ready: { tokens, facts, history, nfts, nftHistory },
    readTokens: async (networks) => tokens(networks),
    readHistory: async (networks) => history(networks),
    readNfts: async (networks) => nfts(networks),
    readNftHistory: async (nft) => nftHistory(nft),
    readFacts: async (draft) => facts(draft),
    async readSpendable(held) {
      if (held.address !== null) return held.balance;
      const fee = parseUnits(FEES[held.chainId] ?? "0.0001", held.decimals) * 2n;
      return held.balance > fee ? held.balance - fee : 0n;
    },
    switchTo: async () => {},

    request,
    sign(draft) {
      request.set(() => draft);
      return new Promise((resolve, reject) => {
        settle = {
          approve(answer) {
            const hash = keccak256(stringToHex(`example ${++count}`));
            outcomes.set(hash, { draft, answer });
            resolve({ hash });
          },
          decline: () => reject(new UserRejectedRequestError(new Error("Declined in the example wallet"))),
        };
      });
    },
    answer(answer) {
      if (answer === "decline") settle?.decline();
      else settle?.approve(answer);
      settle = null;
      request.set(() => null);
    },

    async waitForLanding({ hash }, { signal }): Promise<Landing> {
      await new Promise<void>((resolve, reject) => {
        const timer = setTimeout(resolve, landingDelay);
        signal.addEventListener("abort", () => (clearTimeout(timer), reject(signal.reason)), { once: true });
      });
      const { draft, answer } = outcomes.get(hash)!;
      if (answer === "cancel") return { status: "cancelled", hash };
      if (answer === "fail") return { status: "failed", hash };
      if (answer === "expire") return { status: "expired", hash };
      deliver(draft);
      return { status: "confirmed", hash: answer === "speed-up" ? keccak256(stringToHex(hash)) : hash };
    },
  };
}
