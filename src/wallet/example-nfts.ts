import type { Nft } from "./nft";

/** Made up, like everything else in the example. Their pictures are in src/icons. */
export const EXAMPLE_COLLECTIONS = {
  lanterns: { chainId: 8453, contract: "0x793D72c6A720F2539e26460642dD7AC93dF2670C" },
  cats: { chainId: 1, contract: "0x850030908efD343fc8c805Bd9fe38dBf53F5D60D" },
  coffees: { chainId: 10, contract: "0x5da933F23156BfFA31708C1e7a20dc9599815eB6" },
  prizes: { chainId: 137, contract: "0xfA461988bf7947483409A51131DC36ab4AB041EE" },
} as const;

type Made = Pick<Nft, "tokenId" | "name"> & Partial<Nft>;
const traits = (all: Record<string, string>) => Object.entries(all).map(([name, value]) => ({ name, value }));

const make = (of: keyof typeof EXAMPLE_COLLECTIONS, collection: string, nft: Made): Nft => ({
  ...EXAMPLE_COLLECTIONS[of],
  collection,
  standard: "ERC-721",
  balance: "1",
  description: null,
  traits: [],
  picture: null,
  isSpam: false,
  ...nft,
});

const lantern = (tokenId: string, name: string, shape: string, silk: string, street: string) =>
  make("lanterns", "Lanterns of Hội An", {
    tokenId,
    name,
    description: "One of 40 silk lanterns that hang above the old town after dark.",
    traits: traits({ Shape: shape, Silk: silk, Street: street, Lit: "Every evening" }),
  });
const cat = (tokenId: string, name: string, coat: string, eyes: string, found: string) =>
  make("cats", "Alley Cats", { tokenId, name, traits: traits({ Coat: coat, Eyes: eyes, "Lives at": found }) });

const ROUND = lantern("3", "Round Lantern", "Round", "Vermilion", "Trần Phú");
const STAR = lantern("15", "Mid-Autumn Star", "Star", "Cellophane", "Bạch Đằng");
const DIAMOND = lantern("21", "Diamond Lantern", "Diamond", "Jade", "Nguyễn Thái Học");
const TALL = lantern("34", "Tall Lantern", "Cylinder", "Violet", "Lê Lợi");
/** This one has been given away. Only the history still knows it. */
const GARLIC = lantern("8", "Garlic Lantern", "Garlic bulb", "Saffron", "Trần Phú");
const GINGER = cat("7", "Cam", "Ginger", "Lime", "The noodle stall");
const INK = cat("12", "Mực", "Ink", "Amber", "The print shop");
const CALICO = cat("40", "Tam Thể", "Calico", "Blue", "The temple gate");
const COFFEE = make("coffees", "Phin Club", {
  tokenId: "1",
  name: "Cà phê sữa đá",
  standard: "ERC-1155",
  balance: "3",
  description: "Good for one iced coffee with condensed milk. Drips slowly.",
  traits: traits({ Beans: "Robusta", Milk: "Condensed" }),
});
const PRIZE = make("prizes", "$5,000 USDC Reward", {
  tokenId: "88112",
  name: "Claim at usdc-prize.example",
  standard: "ERC-1155",
  description: "Congratulations! Visit our site and connect your wallet to receive your prize.",
  isSpam: true,
});

export const exampleNfts = { ROUND, STAR, DIAMOND, TALL, GARLIC, GINGER, INK, CALICO, COFFEE, PRIZE };

/** What the example wallet has, in the order of the wall. */
export const HELD_NFTS: readonly Nft[] = [ROUND, GINGER, DIAMOND, STAR, INK, TALL, COFFEE, CALICO, PRIZE];
