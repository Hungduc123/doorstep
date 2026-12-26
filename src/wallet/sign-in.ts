type SignIn = {
  domain: string;
  accountAddress: string;
  statement?: string;
  uri: string;
  version: string;
  /** Such as "eip155:1" or "solana:5eykt4UsFv8P8NJdTREpY1vzqKqZKvdp". */
  chainId: string;
  nonce: string;
  issuedAt?: string;
  expirationTime?: string;
};

/**
 * The message that the wallet shows, in the form of EIP-4361. Wallets know this
 * form, and warn if the site in it is not the one that asks. Those for Solana
 * know the same form with another word in the first line.
 *
 * viem can write it too, but it needs a real address. AppKit also asks for the
 * text with a placeholder, when somebody signs in by email.
 */
export function signInText({ domain, accountAddress, statement, uri, version, chainId, nonce, issuedAt, expirationTime }: SignIn): string {
  const [kind, network] = chainId.split(":");
  return [
    `${domain} wants you to sign in with your ${kind === "solana" ? "Solana" : "Ethereum"} account:`,
    accountAddress,
    "",
    ...(statement ? [statement, ""] : []),
    `URI: ${uri}`,
    `Version: ${version}`,
    `Chain ID: ${kind === "solana" ? "mainnet" : network}`,
    `Nonce: ${nonce}`,
    `Issued At: ${issuedAt}`,
    ...(expirationTime ? [`Expiration Time: ${expirationTime}`] : []),
  ].join("\n");
}
