import { type ChildProcess, spawn } from "node:child_process";
import { fileURLToPath } from "node:url";
import { type Abi, type Address, createTestClient, getAddress, type Hex, http, publicActions, walletActions } from "viem";
import { baseSepolia } from "viem/chains";
import { testUSD } from "./contracts";

/** Accounts that Anvil always creates, each with 10,000 ETH. Never send real money to them. */
export const people = {
  owner: "0xf39Fd6e51aad88F6F4ce6aB8827279cffFb92266",
  alice: "0x70997970C51812dc3A010C7d01b50e0d17dc79C8",
  bob: "0x3C44CdDdB6a900fa2b585dd299e03d12FA4293BC",
  carol: "0x90F79bf6EB2c4f870365E785982E1f101E93b906",
} satisfies Record<string, Address>;

export type Chain = Awaited<ReturnType<typeof startChain>>;

/** A real EVM network on this machine. It calls itself Base Sepolia, so the app accepts it. */
export async function startChain(port: number) {
  const process_ = spawn(
    process.execPath,
    [
      fileURLToPath(new URL("../../node_modules/@foundry-rs/anvil/bin.mjs", import.meta.url)),
      ...["--port", String(port), "--chain-id", String(baseSepolia.id), "--silent"],
    ],
    { stdio: "ignore" },
  );
  const url = `http://127.0.0.1:${port}`;
  const client = createTestClient({
    chain: { ...baseSepolia, contracts: undefined },
    mode: "anvil",
    account: people.owner,
    transport: http(url),
    pollingInterval: 50,
    cacheTime: 0,
  })
    .extend(publicActions)
    .extend(walletActions);

  await untilReady(process_, () => client.getChainId());

  const deploy = async ({ abi, bytecode }: { abi: Abi | readonly unknown[]; bytecode: Hex }): Promise<Address> => {
    const hash = await client.deployContract({ abi: abi as Abi, bytecode, args: [] });
    return getAddress((await client.waitForTransactionReceipt({ hash })).contractAddress!);
  };
  const write = async (address: Address, functionName: string, args: unknown[], abi: Abi | readonly unknown[] = testUSD.abi) => {
    const hash = await client.writeContract({ address, abi: abi as Abi, functionName, args });
    await client.waitForTransactionReceipt({ hash });
  };

  return { url, client, deploy, write, stop: () => process_.kill() };
}

async function untilReady(process_: ChildProcess, ask: () => Promise<unknown>) {
  for (let attempt = 0; attempt < 100; attempt++) {
    if (process_.exitCode !== null) throw new Error("Anvil stopped before it was ready");
    if (await ask().catch(() => false)) return;
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
  throw new Error("Anvil did not start");
}
