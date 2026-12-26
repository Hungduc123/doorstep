import { createServer, type IncomingMessage } from "node:http";
import type { AddressInfo } from "node:net";

/** Looks like a key, so that a test can search for it in everything a browser receives. */
export const TEST_KEY = "test-key-that-must-stay-on-the-server";

type Answer = { status?: number; body: unknown };
// eslint-disable-next-line @typescript-eslint/no-explicit-any -- tests look inside the body
export type Ask = { kind: "tokens" | "rpc"; network: string | null; key: string; body: any };

/** Stands in for Alchemy. It uses the same paths and refuses a wrong key, like the real one. */
export async function startFakeAlchemy(answer: (ask: Ask) => Answer | Promise<Answer>, port = 0) {
  const asked: Ask[] = [];
  const server = createServer(async (request, response) => {
    const send = ({ status = 200, body }: Answer) => {
      response.writeHead(status, { "content-type": "application/json" });
      response.end(JSON.stringify(body));
    };
    // Either /data/v1/{key}/assets/tokens/by-address or /rpc/{network}/v2/{key}.
    const [, area, second, third, fourth] = request.url!.split("/");
    const body = await readJson(request);
    const ask: Ask =
      area === "data" ? { kind: "tokens", network: null, key: third, body } : { kind: "rpc", network: second, key: fourth, body };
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
    },
    stop: () => new Promise((resolve) => server.close(resolve)),
  };
}

async function readJson(request: IncomingMessage): Promise<unknown> {
  const chunks: Buffer[] = [];
  for await (const chunk of request) chunks.push(chunk as Buffer);
  return JSON.parse(Buffer.concat(chunks).toString() || "null");
}
