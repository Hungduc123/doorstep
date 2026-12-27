import {
  address,
  getAddressDecoder,
  getAddressEncoder,
  getProgramDerivedAddress,
  getU64Encoder,
} from "@solana/kit";
import type { SolanaAddress } from "../address";

/** The programs that NFTs on Solana belong to. All of them are from Metaplex. */
export const TOKEN_METADATA = address("metaqbxxUerdq28cj1RbAWkYQm3ybzjb6a8bt518x1s");
export const CORE = address("CoREENxT6tW1HoK8ypY1SxRMZTcVPm7R94rH4PZNhX7d");
export const BUBBLEGUM = address("BGUMAp9Gq7iTEuizy4pqaxsTyUCBK68MDfK752saRPUY");

const addressDecoder = getAddressDecoder();
const addressBytes = getAddressEncoder();

/** The page about a token at Metaplex. `more` leads to other pages about the same token. */
export async function findMetadata(mint: SolanaAddress, ...more: (string | SolanaAddress)[]): Promise<SolanaAddress> {
  const seeds = ["metadata", addressBytes.encode(TOKEN_METADATA), addressBytes.encode(mint), ...more];
  const [found] = await getProgramDerivedAddress({ programAddress: TOKEN_METADATA, seeds });
  return found;
}

/** Programmable NFTs have a page of their own for every place that holds them. */
export async function findTokenRecord(mint: SolanaAddress, place: SolanaAddress): Promise<SolanaAddress> {
  const seeds = ["metadata", addressBytes.encode(TOKEN_METADATA), addressBytes.encode(mint), "token_record", addressBytes.encode(place)];
  const [found] = await getProgramDerivedAddress({ programAddress: TOKEN_METADATA, seeds });
  return found;
}

/** A compressed NFT has no account. Its address comes from the tree that it is in, and its number there. */
export async function findCompressed(tree: SolanaAddress, number: bigint): Promise<SolanaAddress> {
  const seeds = ["asset", addressBytes.encode(tree), getU64Encoder().encode(number)];
  const [found] = await getProgramDerivedAddress({ programAddress: BUBBLEGUM, seeds });
  return found;
}

export async function findTreeSettings(tree: SolanaAddress): Promise<SolanaAddress> {
  const [found] = await getProgramDerivedAddress({ programAddress: BUBBLEGUM, seeds: [addressBytes.encode(tree)] });
  return found;
}

/** Texts can be longer than anybody wants to read, or claim to be. */
const LONGEST_TEXT = 2_000;

/** Reads what a program wrote, piece by piece. Throws at the end, or when it is something else. */
export function openBytes(bytes: Uint8Array) {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let at = 0;
  const step = (size: number) => {
    const start = at;
    if (size > bytes.length - start) throw new RangeError("There is nothing more to read.");
    at += size;
    return start;
  };
  const pieces = {
    small: () => view.getUint8(step(1)),
    middle: () => view.getUint32(step(4), true),
    large: () => view.getBigUint64(step(8), true),
    skip: (size: number) => void step(size),
    address: (): SolanaAddress => addressDecoder.decode(bytes, step(32)),
    text() {
      const size = pieces.middle();
      if (size > LONGEST_TEXT) throw new RangeError("This is no text.");
      const start = step(size);
      // Some programs fill short texts up with zeros.
      return new TextDecoder().decode(bytes.subarray(start, at)).replaceAll("\0", "").trim();
    },
    /** One byte says if the rest is there. */
    maybe: <T>(read: () => T): T | null => (pieces.small() === 1 ? read() : null),
  };
  return pieces;
}

const orNull = <T>(read: () => T): T | null => {
  try {
    return read();
  } catch {
    return null;
  }
};

export type Metadata = {
  name: string;
  symbol: string;
  /** Where the rest is, such as the picture. */
  page: string;
  /** What Metaplex calls the kind of token. Old pages do not say. */
  kind: number | null;
  /** Only if the collection agreed. Anybody can say that their NFT is part of a famous one. */
  collection: SolanaAddress | null;
  /** Rules that a programmable NFT follows. */
  rules: SolanaAddress | null;
};

/** Numbers of Metaplex for kinds of tokens. */
const [SEVERAL, ORDINARY_TOKEN, PROGRAMMABLE, PROGRAMMABLE_EDITION] = [1, 2, 4, 5];
export const isProgrammable = ({ kind }: Pick<Metadata, "kind">) => kind === PROGRAMMABLE || kind === PROGRAMMABLE_EDITION;
/** One is like the other, so it is no NFT, even if there is only one of them so far. */
export const isFungible = ({ kind }: Pick<Metadata, "kind">) => kind === SEVERAL || kind === ORDINARY_TOKEN;

const METADATA_PAGE = 4;

/** Reads the page of a token at Metaplex. Null if it is something else. */
export const readMetadata = (bytes: Uint8Array): Metadata | null =>
  orNull(() => {
    const read = openBytes(bytes);
    if (read.small() !== METADATA_PAGE) return null;
    read.skip(64);
    const [name, symbol, page] = [read.text(), read.text(), read.text()];
    // The pages got longer over the years, and old ones end somewhere in here.
    const rest = orNull(() => {
      read.skip(2);
      read.maybe(() => read.skip(read.middle() * 34));
      read.skip(2);
      read.maybe(read.small);
      const kind = read.maybe(read.small);
      const collection = read.maybe(() => ({ isAgreed: read.small() === 1, address: read.address() }));
      read.maybe(() => read.skip(17));
      read.maybe(() => read.skip(9));
      const rules = read.maybe(() => (read.skip(1), read.maybe(read.address)));
      return { kind, collection: collection?.isAgreed ? collection.address : null, rules };
    });
    return { name, symbol, page, ...(rest ?? { kind: null, collection: null, rules: null }) };
  });

export type CoreAsset = { owner: SolanaAddress; name: string; page: string; collection: SolanaAddress | null };

const [CORE_ASSET, CORE_COLLECTION] = [1, 5];
const [BY_NOBODY, BY_COLLECTION] = [0, 2];

/** Core keeps an NFT in a single account, together with who owns it. Null if it is something else. */
export const readCoreAsset = (bytes: Uint8Array): CoreAsset | null =>
  orNull(() => {
    const read = openBytes(bytes);
    if (read.small() !== CORE_ASSET) return null;
    const owner = read.address();
    const changedBy = read.small();
    const who = changedBy === BY_NOBODY ? null : read.address();
    return { owner, name: read.text(), page: read.text(), collection: changedBy === BY_COLLECTION ? who : null };
  });

export const readCoreCollection = (bytes: Uint8Array): { name: string } | null =>
  orNull(() => {
    const read = openBytes(bytes);
    if (read.small() !== CORE_COLLECTION) return null;
    read.skip(32);
    return { name: read.text() };
  });
