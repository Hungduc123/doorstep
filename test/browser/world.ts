import { type Address, erc20Abi, erc721Abi, type Hex, isAddressEqual, toHex, zeroAddress } from "viem";
import { type Chain, startChain } from "../support/chain";
import { testLanterns, testUSD } from "../support/contracts";
import { type Ask, startFakeAlchemy, TEST_KEY } from "../support/fake-alchemy";
import { startDevnet } from "./devnet";

/**
 * Everything around the app: a real EVM network on this machine that plays
 * Base Sepolia, and a stand-in for Alchemy that reads from it. Solana Devnet is a
 * stand-in too. The app itself is the production build, with nothing in it replaced.
 */
const ALCHEMY_PORT = 8622;
export const CHAIN_PORT = 8621;
export const APP_URL = "http://localhost:3210";
export const env = {
  ALCHEMY_API_KEY: TEST_KEY,
  ALCHEMY_DATA_URL: `http://127.0.0.1:${ALCHEMY_PORT}/data/v1`,
  ALCHEMY_RPC_URL: `http://127.0.0.1:${ALCHEMY_PORT}/rpc/{network}/v2`,
  ALCHEMY_NFT_URL: `http://127.0.0.1:${ALCHEMY_PORT}/nft/{network}/v3`,
  SESSION_SECRET: "a-secret-that-only-the-tests-use-0123456789",
  // Set here, so that nothing depends on the .env.local of whoever runs the tests.
  NEXT_PUBLIC_ALLOW_MAINNET: "false",
  NEXT_PUBLIC_REOWN_PROJECT_ID: "",
  NEXT_TELEMETRY_DISABLED: "1",
};

/** The first contract of Anvil's first account always gets this address. */
export const USDC: Address = "0x5FbDB2315678afecb367f032d93F642f64180aa3";
/** And this is the address of the second one. */
export const LANTERNS: Address = "0xe7f1725E7734CE288F8367e1Bb143E90bb3F0512";

/** Base has a contract at this address that says what the second part of the fee is. This one always says 5 gwei. */
const GAS_PRICE_ORACLE: Address = "0x420000000000000000000000000000000000000F";
const ALWAYS_FIVE_GWEI: Hex = "0x64012a05f20060005260206000f3";

export default async function start() {
  const chain = await startChain(CHAIN_PORT);
  try {
    const alchemy = await prepare(chain);
    return async () => {
      await alchemy.stop();
      chain.stop();
    };
  } catch (error) {
    chain.stop();
    throw error;
  }
}

async function prepare(chain: Chain) {
  const usdc = await chain.deploy(testUSD);
  const lanterns = await chain.deploy(testLanterns);
  if (usdc !== USDC || lanterns !== LANTERNS) {
    throw new Error(`The test contracts are at ${usdc} and ${lanterns}. Is another test run still open?`);
  }
  await chain.client.setCode({ address: GAS_PRICE_ORACLE, bytecode: ALWAYS_FIVE_GWEI });

  const token = (network: string, tokenAddress: Address | null, balance: bigint, symbol: string, decimals: number, usd?: string) => ({
    network,
    tokenAddress,
    tokenBalance: toHex(balance),
    tokenMetadata: { symbol, name: symbol, decimals, logo: null },
    tokenPrices: usd ? [{ currency: "usd", value: usd }] : [],
  });

  const listTokens = async ({ body }: Ask) => {
    const [{ address, networks }] = body.addresses as { address: Address; networks: string[] }[];
    const tokens = [];
    if (networks.includes("eth-mainnet")) {
      tokens.push(token("eth-mainnet", null, 5n * 10n ** 17n, "ETH", 18, "3000"));
      tokens.push(token("eth-mainnet", zeroAddress.replace(/0$/, "1") as Address, 10n ** 24n, "FREE", 18));
    }
    if (networks.includes("base-sepolia")) {
      const [eth, usdcBalance] = await Promise.all([
        chain.client.getBalance({ address }),
        chain.client.readContract({ address: USDC, abi: erc20Abi, functionName: "balanceOf", args: [address] }),
      ]);
      tokens.push(token("base-sepolia", null, eth, "ETH", 18), token("base-sepolia", USDC, usdcBalance, "USDC", 6));
    }
    return { body: { data: { tokens } } };
  };

  /** Alchemy's own methods, answered from what the network has recorded. */
  type Wanted = { fromAddress?: Address; toAddress?: Address; category: string[] };
  const listTransfers = async ({ fromAddress, toAddress, category }: Wanted) => {
    const filter = { eventName: "Transfer", args: { from: fromAddress, to: toAddress }, fromBlock: 0n } as const;
    const [moved, given] = await Promise.all([
      category.includes("erc20") ? chain.client.getContractEvents({ ...filter, address: USDC, abi: erc20Abi }) : [],
      chain.client.getContractEvents({ ...filter, address: LANTERNS, abi: erc721Abi }),
    ]);
    const what = [
      ...moved.map((event) => ({
        event,
        about: { asset: "USDC", category: "erc20", rawContract: { value: toHex(event.args.value!), address: USDC, decimal: "0x6" } },
      })),
      ...given.map((event) => ({
        event,
        about: { asset: null, category: "erc721", tokenId: toHex(event.args.tokenId!), rawContract: { value: null, address: LANTERNS, decimal: null } },
      })),
    ].sort((a, b) => Number(b.event.blockNumber - a.event.blockNumber));
    const transfers = await Promise.all(
      what.map(async ({ event: { args, blockNumber, transactionHash, logIndex }, about }) => ({
        uniqueId: `${transactionHash}:log:${logIndex}`,
        hash: transactionHash,
        from: args.from,
        to: args.to,
        ...about,
        metadata: { blockTimestamp: new Date(Number((await chain.client.getBlock({ blockNumber })).timestamp) * 1000).toISOString() },
      })),
    );
    return { transfers };
  };

  const describeNft = (contract: Address, tokenId: string, name: string, more: object = {}) => ({
    contract: { address: contract, name: "Lanterns", isSpam: false },
    tokenId,
    tokenType: "ERC721",
    name,
    balance: "1",
    image: null,
    ...more,
  });
  /** Everybody has two of these on Ethereum. They come on two pages, and only the first has a picture. */
  const mainPages: Record<string, object> = {
    "": {
      ownedNfts: [
        describeNft("0x793D72c6A720F2539e26460642dD7AC93dF2670C", "3", "Round Lantern", {
          image: { thumbnailUrl: "https://nft2-cdn.alchemy.com/eth-mainnet/small", pngUrl: "https://nft2-cdn.alchemy.com/eth-mainnet/large" },
        }),
      ],
      pageKey: "page-2",
    },
    "page-2": {
      ownedNfts: [
        describeNft("0xfA461988bf7947483409A51131DC36ab4AB041EE", "1", "Claim your prize", {
          contract: { address: "0xfA461988bf7947483409A51131DC36ab4AB041EE", name: "Prizes", isSpam: true },
        }),
      ],
    },
  };
  const answerNfts = async ({ network, method, body }: Ask) => {
    if (method === "getNFTMetadataBatch") {
      const { tokens } = body as { tokens: { contractAddress: Address; tokenId: string }[] };
      return { body: { nfts: tokens.map(({ contractAddress, tokenId }) => describeNft(contractAddress, tokenId, `Lantern ${tokenId}`)) } };
    }
    const { owner, pageKey = "" } = body as { owner: Address; pageKey?: string };
    if (network === "eth-mainnet") return { body: mainPages[pageKey] };
    if (network !== "base-sepolia") return { body: { ownedNfts: [] } };
    const got = await chain.client.getContractEvents({ address: LANTERNS, abi: erc721Abi, eventName: "Transfer", args: { to: owner }, fromBlock: 0n });
    const ids = [...new Set(got.map(({ args }) => args.tokenId!))];
    const owners = await Promise.all(
      ids.map((id) => chain.client.readContract({ address: LANTERNS, abi: erc721Abi, functionName: "ownerOf", args: [id] })),
    );
    const held = ids.filter((_, index) => isAddressEqual(owners[index], owner));
    return { body: { ownedNfts: held.map((id) => describeNft(LANTERNS, String(id), `Lantern ${id}`)) } };
  };
  type Call = { id: number; method: string; params: never[] };
  const answerItself = async ({ id, method, params }: Call, network: string | null) => ({
    jsonrpc: "2.0",
    id,
    result:
      method === "alchemy_getTokenMetadata"
        ? { symbol: "USDC", name: "USDC", decimals: 6, logo: null }
        : network === "base-sepolia"
          ? await listTransfers(params[0])
          : { transfers: [] },
  });

  const devnet = startDevnet();
  const passOn = async ({ network, body }: Ask) => {
    if (network === "solana-devnet") return { body: await devnet(body) };
    if (Array.isArray(body) && (body as Call[])[0]?.method.startsWith("alchemy_")) {
      return { body: await Promise.all((body as Call[]).map((call) => answerItself(call, network))) };
    }
    if (network !== "base-sepolia") return { status: 500, body: {} };
    const response = await fetch(chain.url, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(body),
    });
    return { body: await response.json() };
  };

  const answers = { tokens: listTokens, nfts: answerNfts, rpc: passOn };
  return startFakeAlchemy((ask) => answers[ask.kind](ask), ALCHEMY_PORT);
}
