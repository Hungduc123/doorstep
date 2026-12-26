import { createServer, type IncomingMessage } from "node:http";
import type { AddressInfo } from "node:net";

/** Looks like a key, so that a test can search for it in everything a browser receives. */
export const TEST_KEY = "test-key-that-must-stay-on-the-server";

/** `body` as text is sent as it is, letter by letter. */
type Answer = { status?: number; body: unknown };
export type Ask = {
  kind: "tokens" | "rpc" | "nfts";
  network: string | null;
  key: string;
  /** Only for NFTs, where the method is a part of the address. */
  method?: string;
  /** What was asked. For a GET request that is the query. */
  // eslint-disable-next-line @typescript-eslint/no-explicit-any -- tests look inside the body
  body: any;
};

/** Stands in for Alchemy. It uses the same paths and refuses a wrong key, like the real one. */
export async function startFakeAlchemy(answer: (ask: Ask) => Answer | Promise<Answer>, port = 0) {
  const asked: Ask[] = [];
  const server = createServer(async (request, response) => {
    const send = ({ status = 200, body }: Answer) => {
      response.writeHead(status, { "content-type": "application/json" });
      response.end(typeof body === "string" ? body : JSON.stringify(body));
    };
    // One of /data/v1/{key}/assets/tokens/by-address, /rpc/{network}/v2/{key} and /nft/{network}/v3/{key}/{method}.
    const { pathname, searchParams } = new URL(request.url!, "http://localhost");
    const [, area, second, third, fourth, method] = pathname.split("/");
    const body = (await readJson(request)) ?? Object.fromEntries(searchParams);
    const ask: Ask =
      area === "data"
        ? { kind: "tokens", network: null, key: third, body }
        : area === "nft"
          ? { kind: "nfts", network: second, key: fourth, method, body }
          : { kind: "rpc", network: second, key: fourth, body };
    asked.push(ask);
    if (ask.key !== TEST_KEY) return send({ status: 401, body: { error: { message: `Must be authenticated! ${ask.key}` } } });
    try {
      send(await answer(ask));
    } catch (error) {
      send({ status: 500, body: { error: { message: String(error) } } });
    }
  });
  await new Promise<void>((resolve) => server.listen(port, "127.0.0.1", resolve));
  const url = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;

  return {
    asked,
    /** Settings that make the app talk to this server. */
    env: {
      ALCHEMY_API_KEY: TEST_KEY,
      ALCHEMY_DATA_URL: `${url}/data/v1`,
      ALCHEMY_RPC_URL: `${url}/rpc/{network}/v2`,
      ALCHEMY_NFT_URL: `${url}/nft/{network}/v3`,
    },
    stop: () => new Promise((resolve) => server.close(resolve)),
  };
}

async function readJson(request: IncomingMessage): Promise<unknown> {
  const chunks: Buffer[] = [];
  for await (const chunk of request) chunks.push(chunk as Buffer);
  return JSON.parse(Buffer.concat(chunks).toString() || "null");
}
