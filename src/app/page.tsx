import { connection } from "next/server";
import { Screen } from "@/components/screen";
import { Providers } from "@/state/providers";

export default async function Page() {
  // The security policy (see proxy.ts) needs a new nonce for every visit.
  await connection();
  return (
    <Providers>
      <Screen />
    </Providers>
  );
}
