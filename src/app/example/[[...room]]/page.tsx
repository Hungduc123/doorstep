import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { connection } from "next/server";
import { ExampleScreen } from "@/components/example-screen";
import { isRoom } from "@/components/room-ids";
import { DataProvider } from "@/state/data-provider";

export const metadata: Metadata = { title: "Example wallet, Doorstep" };

export default async function ExamplePage({ params }: PageProps<"/example/[[...room]]">) {
  // The security policy (see proxy.ts) needs a new nonce for every visit.
  await connection();
  if (!isRoom((await params).room)) notFound();
  return (
    <DataProvider>
      <ExampleScreen />
    </DataProvider>
  );
}
