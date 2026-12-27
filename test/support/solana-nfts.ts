import { getAddressEncoder, getU32Encoder } from "@solana/kit";
import type { SolanaAddress } from "@/wallet/address";

const NOBODY = "11111111111111111111111111111111" as SolanaAddress;
const key = (address: SolanaAddress) => Buffer.from(getAddressEncoder().encode(address));
const size = (value: number) => Buffer.from(getU32Encoder().encode(value));

export const text = (value: string, room = Buffer.byteLength(value)) =>
  Buffer.concat([size(room), Buffer.from(value), Buffer.alloc(room - Buffer.byteLength(value))]);

const maybe = (value: Buffer | null) => (value ? Buffer.concat([Buffer.from([1]), value]) : Buffer.from([0]));

type Page = {
  name: string;
  symbol?: string;
  page?: string;
  /** The numbers of Metaplex: 0 for an NFT, 1 for one of several, 2 for a token, 4 for a programmable NFT. */
  kind?: number;
  collection?: { address: SolanaAddress; isAgreed: boolean };
  rules?: SolanaAddress;
};

/** The page of a token at Metaplex, byte by byte. */
export const metaplexPage = ({ name, symbol = "", page = "https://pages.example.com/1.json", kind, collection, rules }: Page) =>
  Buffer.concat([
    Buffer.from([4]),
    key(NOBODY),
    key(NOBODY),
    text(name, 32),
    text(symbol, 10),
    text(page, 200),
    Buffer.from([0, 0]),
    // One maker, who gets everything.
    maybe(Buffer.concat([size(1), key(NOBODY), Buffer.from([1, 100])])),
    Buffer.from([1, 1]),
    maybe(Buffer.from([255])),
    maybe(kind === undefined ? null : Buffer.from([kind])),
    maybe(collection ? Buffer.concat([Buffer.from([collection.isAgreed ? 1 : 0]), key(collection.address)]) : null),
    maybe(null),
    maybe(null),
    maybe(Buffer.concat([Buffer.from([0]), maybe(rules ? key(rules) : null)])),
  ]);

export const coreAsset = (owner: SolanaAddress, name: string, collection: SolanaAddress | null = null, page = "https://pages.example.com/2.json") =>
  Buffer.concat([Buffer.from([1]), key(owner), collection ? Buffer.concat([Buffer.from([2]), key(collection)]) : Buffer.from([0]), text(name), text(page), Buffer.from([0])]);

export const coreCollection = (name: string) => Buffer.concat([Buffer.from([5]), key(NOBODY), text(name), text("")]);

/** An account as the network gives it when it does not know what is in there. */
export const raw = (owner: SolanaAddress, bytes: Uint8Array, lamports = 1) => ({
  lamports,
  owner,
  executable: false,
  data: [Buffer.from(bytes).toString("base64"), "base64"],
});
