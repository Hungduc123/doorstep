import type { Metadata } from "next";
import { cookies } from "next/headers";
import { notFound, redirect } from "next/navigation";
import { isRoom } from "@/components/room-ids";
import { WalletScreen } from "@/components/wallet-screen";
import { readSession } from "@/server/session";
import { accountsIn } from "@/wallet/address";

export const metadata: Metadata = { title: "Your wallet, Doorstep" };

export default async function WalletPage({ params }: PageProps<"/wallet/[[...room]]">) {
  if (!isRoom((await params).room)) notFound();
  const session = await readSession(await cookies());
  if (!session) redirect("/");
  // A new key throws away the form. A transfer that was filled in for one
  // account can never be sent from another.
  return <WalletScreen key={accountsIn(session.accounts).join()} accounts={session.accounts} />;
}
