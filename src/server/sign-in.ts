import "server-only";
import { type Address, createPublicClient, custom, getAddress, type Hex, isHex, RpcRequestError, verifyMessage } from "viem";
import { parseSiweMessage, validateSiweMessage } from "viem/siwe";
import { isNetworkId, networkById } from "@/wallet/networks";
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
export async function checkSignIn({ message, signature, nonce, site }: SignIn): Promise<Session | null> {
  const fields = parseSiweMessage(message);
  if (!validateSiweMessage({ message: fields, domain: site.host, nonce })) return null;
  if (!fields.address || !fields.uri || URL.parse(fields.uri)?.origin !== site.origin || !isHex(signature)) return null;

  const address = getAddress(fields.address);
  if (!(await isSignedBy(address, fields.chainId, message, signature))) return null;
  const until = Date.now() + SESSION_LASTS;
  return { address, until: Math.min(until, fields.expirationTime?.getTime() ?? until) };
}

async function isSignedBy(address: Address, chainId: number | undefined, message: string, signature: Hex) {
  if (await verifyMessage({ address, message, signature }).catch(() => false)) return true;

  // An account that is a contract has no key of its own. Only its network can say whether it agrees.
  if (!chainId || !isNetworkId(chainId)) return false;
  const chain = networkById(chainId);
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
