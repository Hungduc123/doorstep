import { SYSTEM_PROGRAM_ADDRESS } from "@solana-program/system";
import { ASSOCIATED_TOKEN_PROGRAM_ADDRESS } from "@solana-program/token";
import { AccountRole, address, getAddressEncoder, getU32Encoder, getU64Encoder, type Instruction } from "@solana/kit";
import { type SolanaAddress, toSolanaAddress } from "../address";
import type { SolanaDraft } from "../transfer";
import { type Account, amountIn, bytesIn, COMMITMENT, readAccounts, readHoldings, TOKEN_PROGRAMS } from "./accounts";
import {
  BUBBLEGUM,
  CORE,
  findCompressed,
  findMetadata,
  findTokenRecord,
  findTreeSettings,
  isProgrammable,
  type Metadata,
  openBytes,
  readCoreAsset,
  readMetadata,
  TOKEN_METADATA,
} from "./programs";
import type { SolanaRpc } from "./rpc";
import { findPlace, HOLDING_SIZE, type Way, wayForToken } from "./ways";

const { READONLY, WRITABLE, READONLY_SIGNER, WRITABLE_SIGNER } = AccountRole;

/**
 * Solana has four kinds of NFTs, and each moves in its own way. The network
 * itself says which kind this is, so that no list has to be believed.
 */
export async function wayForNft(rpc: SolanaRpc, draft: SolanaDraft, nft: SolanaAddress, account: Account | null): Promise<Way> {
  if (account === null) return wayForCompressed(rpc, draft, nft);
  if (account.owner === CORE) return wayForCore(draft, nft, account);
  if (!TOKEN_PROGRAMS.includes(account.owner)) throw new Error("Solana does not know this NFT.");
  const [page] = await readAccounts(rpc, [await findMetadata(nft)]);
  const metadata = readMetadata(bytesIn(page));
  return metadata && isProgrammable(metadata)
    ? wayForProgrammable(rpc, draft, nft, account.owner, metadata)
    : { ...(await wayForToken(rpc, draft, nft, account.owner)), refusals: { [FROZEN]: "locked" } };
}

/** Number of the token programs for a place that somebody has frozen. */
const FROZEN = 17;

const RULES_PROGRAM = address("auth9SigNpDKz4sJJ1DfCTuZrZNSAgh9sFD3rboVmgg");
const INSTRUCTIONS = address("Sysvar1nstructions1111111111111111111111111");
const TOKEN_RECORD_SIZE = 80n;

/**
 * These are always frozen, and only Metaplex can move them. That way it can
 * insist on the rules of whoever made them.
 */
async function wayForProgrammable(
  rpc: SolanaRpc,
  { from, to, amount }: SolanaDraft,
  mint: SolanaAddress,
  tokenProgram: SolanaAddress,
  { rules }: Metadata,
): Promise<Way> {
  const [[own], theirs] = await Promise.all([readHoldings(rpc, from, mint), findPlace(rpc, to, mint, tokenProgram)]);
  if (!own) return { moves: [], before: { sender: 0n, recipient: theirs.amount }, watched: [], after: null, opens: [] };
  const [page, edition, record, theirRecord] = await Promise.all([
    findMetadata(mint),
    findMetadata(mint, "edition"),
    findTokenRecord(mint, own.address),
    findTokenRecord(mint, theirs.address),
  ]);
  const [knownRecord] = await readAccounts(rpc, [theirRecord]);

  const move: Instruction = {
    programAddress: TOKEN_METADATA,
    accounts: [
      { address: own.address, role: WRITABLE },
      { address: from, role: READONLY },
      { address: theirs.address, role: WRITABLE },
      { address: to, role: READONLY },
      { address: mint, role: READONLY },
      { address: page, role: WRITABLE },
      { address: edition, role: READONLY },
      { address: record, role: WRITABLE },
      { address: theirRecord, role: WRITABLE },
      { address: from, role: READONLY_SIGNER },
      { address: from, role: WRITABLE_SIGNER },
      { address: SYSTEM_PROGRAM_ADDRESS, role: READONLY },
      { address: INSTRUCTIONS, role: READONLY },
      { address: tokenProgram, role: READONLY },
      { address: ASSOCIATED_TOKEN_PROGRAM_ADDRESS, role: READONLY },
      // The program's own address means that there is none.
      { address: rules ? RULES_PROGRAM : TOKEN_METADATA, role: READONLY },
      { address: rules ?? TOKEN_METADATA, role: READONLY },
    ],
    // Transfer, in its first version, of so many, without extra permits.
    data: join([49, 0], getU64Encoder().encode(amount), [0]),
  };
  return {
    moves: [move],
    before: { sender: own.amount, recipient: theirs.amount },
    watched: [theirs.address, theirRecord, own.address],
    after: (find) => ({ sender: amountIn(find(own.address)), recipient: amountIn(find(theirs.address)) }),
    opens: [
      ...(theirs.isNew ? [{ address: theirs.address, size: HOLDING_SIZE }] : []),
      ...(knownRecord === null ? [{ address: theirRecord, size: TOKEN_RECORD_SIZE }] : []),
    ],
    // For sale, or staked.
    refusals: { [FROZEN]: "locked", 147: "locked", 155: "locked" },
  };
}

/** Core keeps an NFT in one account, and changes the owner in there. */
function wayForCore({ from, to }: SolanaDraft, nft: SolanaAddress, account: Account): Way {
  const asset = readCoreAsset(bytesIn(account));
  const sidesOf = (owner: SolanaAddress | undefined) => ({ sender: owner === from ? 1n : 0n, recipient: owner === to ? 1n : 0n });
  const move: Instruction = {
    programAddress: CORE,
    accounts: [
      { address: nft, role: WRITABLE },
      { address: asset?.collection ?? CORE, role: READONLY },
      { address: from, role: WRITABLE_SIGNER },
      { address: from, role: READONLY_SIGNER },
      { address: to, role: READONLY },
      { address: SYSTEM_PROGRAM_ADDRESS, role: READONLY },
      { address: CORE, role: READONLY },
    ],
    // Transfer, of one that is not compressed.
    data: Uint8Array.from([14, 0]),
  };
  return {
    moves: [move],
    before: sidesOf(asset?.owner),
    watched: [nft],
    after: (find) => sidesOf(readCoreAsset(bytesIn(find(nft)))?.owner),
    opens: [],
    // A part of the NFT, such as a lock for staking, said no.
    refusals: { 9: "locked", 10: "locked", 26: "locked" },
  };
}

/** What Alchemy knows about a compressed NFT. All of it is checked by the network. */
type Described = {
  burnt?: boolean;
  compression?: Partial<Record<"tree" | "data_hash" | "creator_hash" | "asset_data_hash", string>> & {
    leaf_id?: number | bigint;
    flags?: number | bigint | null;
  };
  ownership?: { owner?: string; delegate?: string | null };
  grouping?: { group_key?: string; group_value?: string }[];
};
type Proof = { root: string; proof: string[]; node_index: number | bigint };
type AssetRpc = Record<"getAsset" | "getAssetProof", (id: SolanaAddress) => { send(): Promise<unknown> }>;

/** The two programs that keep trees, each with one that it writes its log with. */
const FIRST = { trees: address("cmtDvXumGCrqC1Age74AVPhSRVXJMd8PJS91L8KbNCK"), log: address("noopb9bkMVfRPU8AsbpTUg8AQkHtKwMYZiFUjNRtMmV") };
const SECOND = { trees: address("mcmt6YrQEMKw8Mw43FmpRLmf7BqRnFMKmAcbxE3xkAW"), log: address("mnoopTCrg4p8ry25e4bcWA9XZjbNjMTfgYVGGEdRsf3") };

/**
 * A compressed NFT is only a line in a long list, and the network keeps nothing
 * but a fingerprint of that list (a Merkle tree). Whoever moves one has to show
 * the way from the line up to the fingerprint.
 */
async function wayForCompressed(rpc: SolanaRpc, { from, to }: SolanaDraft, nft: SolanaAddress): Promise<Way> {
  const assets = rpc as unknown as AssetRpc;
  const [asset, path] = (await Promise.all([assets.getAsset(nft).send(), assets.getAssetProof(nft).send()])) as [Described, Proof];
  const { compression = {}, ownership, grouping } = asset;
  const tree = toSolanaAddress(compression.tree);
  const owner = toSolanaAddress(ownership?.owner);
  const number = BigInt(compression.leaf_id ?? -1);
  if (!tree || !owner || number < 0n || (await findCompressed(tree, number)) !== nft) throw new Error("Solana does not know this NFT.");

  const { canopy, program } = await readTree(rpc, tree);
  const isSecond = program === SECOND.trees;
  const { trees, log } = isSecond ? SECOND : FIRST;
  const delegate = toSolanaAddress(ownership?.delegate) ?? owner;
  const collection = toSolanaAddress(grouping?.find(({ group_key }) => group_key === "collection")?.group_value);
  const place = Number(BigInt(path.node_index) - (1n << BigInt(path.proof.length)));
  // The tree knows its upper part by heart, so nobody has to show that.
  const steps = path.proof.slice(0, Math.max(0, path.proof.length - canopy)).map((step) => ({ address: address(step), role: READONLY }));

  const settings = await findTreeSettings(tree);
  const proof = [hash(path.root), hash(compression.data_hash), hash(compression.creator_hash)];
  const position = [getU64Encoder().encode(number), getU32Encoder().encode(place)];
  const move: Instruction = {
    programAddress: BUBBLEGUM,
    accounts: [
      { address: settings, role: isSecond ? WRITABLE : READONLY },
      ...(isSecond
        ? [
            { address: from, role: WRITABLE_SIGNER },
            // The one who pays is also the one who decides.
            { address: BUBBLEGUM, role: READONLY },
          ]
        : []),
      { address: owner, role: owner === from ? READONLY_SIGNER : READONLY },
      { address: delegate, role: READONLY },
      { address: to, role: READONLY },
      { address: tree, role: WRITABLE },
      ...(isSecond ? [{ address: collection ?? BUBBLEGUM, role: READONLY }] : []),
      { address: log, role: READONLY },
      { address: trees, role: READONLY },
      { address: SYSTEM_PROGRAM_ADDRESS, role: READONLY },
      ...steps,
    ],
    data: isSecond
      ? join([119, 40, 6, 235, 234, 221, 248, 49], ...proof, ...optional(compression.asset_data_hash, hash), ...optional(compression.flags, (flags) => [Number(flags)]), ...position)
      : join([163, 52, 200, 231, 140, 3, 69, 186], ...proof, ...position),
  };
  const isMine = owner === from && !asset.burnt;
  return {
    moves: [move],
    before: { sender: isMine ? 1n : 0n, recipient: owner === to && !asset.burnt ? 1n : 0n },
    watched: [],
    after: null,
    opens: [],
    // Frozen, never made to move, or its whole collection is frozen. The first comes from the tree itself.
    refusals: { 6001: "old-proof", 6045: "locked", 6046: "locked", 6048: "locked" },
  };
}

/** The first bytes of a tree say how large it is. */
const TREE_HEAD = 56;

/** How many levels the tree keeps itself. That is what it has more room for than it needs. */
async function readTree(rpc: SolanaRpc, tree: SolanaAddress): Promise<{ canopy: number; program: SolanaAddress | undefined }> {
  // Some trees have megabytes.
  const { value } = await rpc
    .getAccountInfo(tree, { encoding: "base64", commitment: COMMITMENT, dataSlice: { offset: 0, length: TREE_HEAD } })
    .send();
  if (!value) throw new Error("Solana does not know this NFT.");
  const read = openBytes(bytesIn(value));
  read.skip(2);
  const [changes, depth] = [read.middle(), read.middle()];
  const room = Number(value.space) - TREE_HEAD - 24 - (changes + 1) * (40 + 32 * depth);
  return { canopy: Math.max(0, Math.floor(Math.log2(room / 32 + 2)) - 1), program: value.owner };
}

/** Hashes are written like addresses, and have the same length. */
const hash = (text: unknown) => getAddressEncoder().encode(address(String(text)));
const optional = <T>(value: T | null | undefined, encode: (value: T) => ArrayLike<number>) =>
  value === null || value === undefined ? [[0]] : [[1], encode(value)];
const join = (...parts: ArrayLike<number>[]) => Uint8Array.from(parts.flatMap((part) => Array.from(part)));
