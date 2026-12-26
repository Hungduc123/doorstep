import { cookies, headers } from "next/headers";
import { redirect } from "next/navigation";
import { Login } from "@/components/login";
import { readSession } from "@/server/session";
import { siteAddress, siteProblem } from "@/server/site";

export default async function LoginPage() {
  if (await readSession(await cookies())) redirect("/wallet");
  const host = (await headers()).get("host");
  return <Login problem={siteProblem(host)} site={siteAddress(host)?.origin ?? null} />;
}
