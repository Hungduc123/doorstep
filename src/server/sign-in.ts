import "server-only";
import {
  type Address as KitAddress,
  getBase58Encoder,
  getPublicKeyFromAddress,
  getUtf8Encoder,
  isAddress as isSolanaAddress,
  isSignature,
  type SignatureBytes,
  verifySignature,
} from "@solana/kit";
import { type Address, createPublicClient, custom, getAddress, type Hex, isHex, RpcRequestError, verifyMessage } from "viem";
import { parseSiweMessage, validateSiweMessage } from "viem/siwe";
import { type EvmId, isNetworkId, isSolana, networkById } from "@/wallet/networks";
import { signInText } from "@/wallet/sign-in";
import { askNetwork } from "./alchemy";
import type { RpcCall } from "./rpc-policy";
import { SESSION_LASTS, type Session } from "./session";

type SignIn = {
  message: string;
  signature: string;
  /** What this server gave out for this sign-in. */
  nonce: string;
  site: URL;
};

/**
 * Checks a signed message (EIP-4361) and says whose it is. The message has to
 * name this site and carry the nonce, so that a signature made for another site,
 * or used before, is worth nothing.
 */
export async function checkSignIn(attempt: SignIn): Promise<Session | null> {
  const isForSolana = attempt.message.startsWith(`${attempt.site.host} wants you to sign in with your Solana account:`);
  return isForSolana ? checkSolana(attempt) : checkEthereum(attempt);
}

const lasting = (accounts: Session["accounts"], ends: number | undefined): Session => {
  const until = Date.now() + SESSION_LASTS;
  return { accounts, until: Math.min(until, ends || until) };
};

/** Reads the parts of the message, and then writes it again with them. Only the exact same text is good. */
async function checkSolana({ message, signature, nonce, site }: SignIn): Promise<Session | null> {
  const [, address, , words] = message.split("\n");
  // The sentence for the person can be left out.
  const statement = words?.startsWith("URI: ") ? undefined : words;
  const field = (name: string) => new RegExp(`^${name}: (.+)$`, "m").exec(message)?.[1] ?? "";
  const [issuedAt, expirationTime] = [field("Issued At"), field("Expiration Time")];
  const expected = signInText({
    domain: site.host,
    accountAddress: address,
    statement,
    uri: site.origin,
    version: "1",
    chainId: "solana:",
    nonce,
    issuedAt,
    expirationTime,
  });
  if (message !== expected || !isSolanaAddress(address) || !isSignature(signature)) return null;
  const [start, end] = [Date.parse(issuedAt), Date.parse(expirationTime)];
  if (Number.isNaN(start) || !(end > Date.now())) return null;
  return (await isSignedOnSolana(address, message, signature)) ? lasting({ solana: address }, end) : null;
}

async function isSignedOnSolana(address: KitAddress, message: string, signature: string): Promise<boolean> {
  const key = await getPublicKeyFromAddress(address);
  const bytes = getBase58Encoder().encode(signature) as SignatureBytes;
  return verifySignature(key, bytes, getUtf8Encoder().encode(message));
}

async function checkEthereum({ message, signature, nonce, site }: SignIn): Promise<Session | null> {
  const fields = parseSiweMessage(message);
  if (!validateSiweMessage({ message: fields, domain: site.host, nonce })) return null;
  if (!fields.address || !fields.uri || URL.parse(fields.uri)?.origin !== site.origin || !isHex(signature)) return null;

  const address = getAddress(fields.address);
  if (!(await isSignedBy(address, fields.chainId, message, signature))) return null;
  return lasting({ evm: address }, fields.expirationTime?.getTime());
}

async function isSignedBy(address: Address, chainId: number | undefined, message: string, signature: Hex) {
  if (await verifyMessage({ address, message, signature }).catch(() => false)) return true;

  // An account that is a contract has no key of its own. Only its network can say whether it agrees.
  if (!chainId || !isNetworkId(chainId) || isSolana(chainId)) return false;
  const chain = networkById(chainId) as Extract<ReturnType<typeof networkById>, { id: EvmId }>;
  let id = 0;
  const client = createPublicClient({
    chain,
    transport: custom({
      async request({ method, params }: Pick<RpcCall, "method" | "params">) {
        const call: RpcCall = { jsonrpc: "2.0", id: ++id, method, params };
        const { result, error } = (await askNetwork(chain.id, call)) as { result?: unknown; error?: { code: number; message: string } };
        if (error) throw new RpcRequestError({ body: call, error, url: "" });
        return result;
      },
    }),
  });
  return client.verifyMessage({ address, message, signature });
}
