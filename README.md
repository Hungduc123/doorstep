# Doorstep

A small wallet for the browser, for Ethereum, the networks that work like it, and Solana. It shows your tokens, your NFTs and your history, sends tokens and NFTs, and tries out every transfer before you sign it.

**[Open Doorstep](https://doorstep.ducpham6966.workers.dev)**, or go straight to [the example wallet](https://doorstep.ducpham6966.workers.dev/example), which needs no wallet of your own.

![Your tokens on the left, the person you send to on the right. Each side has its own floor tiles.](docs/doorstep.png)

## Every address has its own tiles

Many old houses in Vietnam have patterned cement tiles on the floor, called _gạch bông_. You know a friend's house by the tiles at the door.

Doorstep does the same for addresses. It draws a tile from a hash of the whole address, so the same address always has the same tiles. Your side of the screen takes its colours from your tiles. The other side takes them from the person you send to.

This helps against a common scam. Wallets shorten addresses to their first and last characters. Scammers make addresses that match there, and hope that you copy the wrong one from your history. In Doorstep half of the screen then looks different, and the app shows which characters do not match.

![A warning that the address only looks like Mai's, with both addresses under each other](docs/look-alike.png)

## Run it yourself

You need Node.js 22.12 or newer.

```sh
npm install
npm run dev
```

Open http://localhost:3000. You can look around in an example wallet that cannot reach any network. Its **Try** menu has five transfers, and four of them have something wrong with them.

To use your own wallet:

1. Copy `.env.example` to `.env.local`.
2. Put your [Alchemy](https://dashboard.alchemy.com) key in it.
3. Start the app again, press **Connect wallet** and sign the message.

If a network is missing, open your app in the Alchemy dashboard and check that the network is switched on there. Leave its list of allowed domains empty. The requests come from the server and not from a page, so Alchemy would refuse them.

Sending works on test networks only, unless you set `NEXT_PUBLIC_ALLOW_MAINNET=true`. They are hidden at the start, and the settings show them. Test ETH is free at the [Alchemy faucets](https://www.alchemy.com/faucets), and test SOL at the [Solana faucet](https://faucet.solana.com).

## Networks

| Main network | Its test network |
| --- | --- |
| Ethereum | Sepolia |
| Base | Base Sepolia |
| Arbitrum One | Arbitrum Sepolia |
| OP Mainnet | OP Sepolia |
| Polygon | Polygon Amoy |
| Robinhood Chain | Robinhood Chain Testnet |
| Solana | Solana Devnet |

- **Pick one** above the list, and all rooms are about that network only: tokens, NFTs, history and sending. **All networks** brings the rest back.
- **Show or hide them** in the settings, one by one. The main networks are on at the start and the test networks are off. Doorstep does not even ask about a network that is off. Your browser remembers the choice.
- **Solana needs an account of its own.** Sign in with either kind, and add the other one in the settings. Both are then on the same screen, and the header and your tiles belong to the one that works on the network you picked. Doorstep only offers people and addresses that fit the network you send on.

A new network needs a line in [`networks.ts`](src/wallet/networks.ts), its name at Alchemy in [`alchemy.ts`](src/server/alchemy.ts), and an icon.

## How it is laid out

The left side is yours. You pick something there, and the right side turns into what you can do with it.

| Room | On the left | On the right |
| --- | --- | --- |
| Tokens | What you have, on the networks you picked | Send this token |
| NFTs | Your NFTs, as a wall of pictures | More about this one, how it came to you, and sending it |
| People | Everybody whose address you saved | Send to this person |
| History | What came in and went out | This transfer, and send to them again |

A new room needs a name in [`room-ids.ts`](src/components/room-ids.ts), and a list and an action in [`rooms.tsx`](src/components/rooms.tsx). It then has its own address and its place in the navigation, on a phone as well.

- Tokens worth less than $0.01 stay out of the list until you switch them on.
- The book next to **To** has everybody you saved, with the ones you sent to last on top. You can also type a part of the name. It does not need the accents: `duc` finds _Đức_.
- NFTs that Alchemy lists as spam are kept apart, on the wall and in the history. Doorstep does not show what they say, and does not offer to send them. For Solana there is no such list, so Doorstep [looks at the names](src/server/solana-spam.ts): a web address or a prize makes an NFT an advert. That can be wrong, so those can still be sent.
- Transfers from an address that imitates somebody you know are kept apart, so that you do not copy it by mistake.

## What it checks

| Before you sign | What Doorstep does |
| --- | --- |
| The transfer would fail | Does not send it, and gives the reason of the token contract |
| There is not enough ETH, POL or SOL for the fee | Does not send it, and says how much is missing |
| Nobody owns the address, or it is the token's own contract, or a program on Solana | Does not send it |
| It would leave less SOL in an account than Solana allows | Does not send it, and says why |
| The address is a contract that does not take NFTs | Does not send the NFT |
| The NFT is locked on Solana, because it is staked or for sale | Does not send it, and says so |
| The address only looks like one you know | Shows the difference and offers the right address |
| The token keeps a part of every transfer | Shows how much arrives, and asks if that is fine |
| The address is a contract that you have not saved | Asks if it accepts this token |
| The other person has no place for this token on Solana yet | Opens one, and shows what that costs next to the fee |
| The address was never used, it is your own, or you have no ETH left after this | Tells you |

The balances before and after come from the network. [`readFacts`](src/wallet/facts.ts) runs the transfer with `eth_simulateV1`, which nobody has to sign, and reads both balances in the same call. If a network does not have that method, Doorstep makes a normal call instead and says that the balances are an estimate.

On Solana, [the same check](src/wallet/solana/facts.ts) uses `simulateTransaction`. Your wallet only signs there. Doorstep then sends the transaction itself, to the network that it was checked on.

NFTs go through the same check. For one of a kind (ERC-721) it asks the contract who owns it before and after, and for the others (ERC-1155) how many each of you has. They are sent with `safeTransferFrom`, which asks a contract first if it takes NFTs.

Solana has four kinds of NFTs, and [each moves in its own way](src/wallet/solana/nft-ways.ts): those that are a token, programmable ones that only Metaplex can move, Core NFTs, and compressed ones, which are a line in a long list and need a proof. The network says which kind it is, and tries the transfer before you sign.

The wallet gets [the same request](src/wallet/transfer.ts) that was checked. Right before that, Doorstep checks once more. If something got worse, your wallet does not open and you see the new result.

## Decisions

**Connecting is not signing in.** [AppKit](https://docs.reown.com/appkit/overview) connects the wallet, through wagmi. After that you sign a message ([EIP-4361](https://eips.ethereum.org/EIPS/eip-4361)). [The server checks it](src/server/sign-in.ts) and keeps the session in a sealed cookie called `doorstep`, which scripts on the page cannot read. The message has to name this site and carry a number that works once. Accounts that are contracts can sign in too. An account on Solana signs a message of the same form, and one session can hold one account of each kind.

**The Alchemy key never leaves the server.** The browser asks [the API routes](src/app/api) of this site. They only answer whoever is signed in, only about their own addresses, and only pass on [methods that read](src/server/rpc-policy.ts). The one exception is a signed transaction on Solana, and that has to be one that the same person pays for.

**The page runs no strange scripts.** A strict [security policy](src/proxy.ts) blocks scripts that do not belong to it, and requests to sites that neither the app nor AppKit needs.

**Names of tokens are not trusted.** Anyone can make a token with any name. Doorstep removes invisible characters, and puts tokens without a price in a separate list. Logos come from Alchemy or from [Trust Wallet's public list](https://github.com/trustwallet/assets), always by contract address. A fake USDC gets the letter U.

**Pictures of NFTs come from Alchemy's copies.** The original can be on any site, and that site would learn who looks at it. So the app only takes [the copies that Alchemy keeps](src/wallet/picture.ts), and your browser gets them from this site. An NFT without one shows its name.

For Solana there are no such copies. [This server](src/server/pictures.ts) gets the original instead, and hands it on without saying who asked. It only does that for addresses that it has sealed itself, on public sites, and only if the answer really is a picture. Many of these are on IPFS and Arweave, which can be slow.

**NFTs are read network by network.** Alchemy has one request for all networks, but it goes through them one after the other, so the first page can be full of NFTs from a single one. Reading them costs 480 units per network, and a free plan gets 500 a second. [The server](src/server/nfts.ts) waits for its turn, so the wall can take a few seconds when you switch rooms quickly.

**On Solana the wall can have gaps, and says so.** Alchemy has a separate service that knows all four kinds. When it does not answer, [the server](src/server/solana-nfts.ts) asks the network itself, which only knows the NFTs that are tokens. The wall then says that Core and compressed ones may be missing.

**A tile is not proof.** There are about four million of them. That makes a good fake much harder to find, not impossible. For this reason the app always compares the full address too.

**One screen, two wallets.** The example and a connected wallet implement [the same interface](src/wallet/source.ts). They go through the same check and the same steps, so what you see in the example is what you get with your own wallet.

## Tests

```sh
npm test            # logic, server routes, and real transfers on a local network
npm run test:e2e    # the finished app in Chrome, with a wallet
npm run check       # all of it, plus lint and types
```

- The network tests run on [Anvil](https://getfoundry.sh/anvil/overview), a real EVM on your machine, with tokens that misbehave in the ways real tokens do.
- The browser tests use a wallet that announces itself like any other, signs in, and really sends. The same is done for Solana, with SOL and with an NFT, and a stand-in for its network. They also cover speeding up, cancelling, switching networks and accounts, a locked wallet, and closing the page halfway.
- Reown's servers are replaced in the tests, so connecting a phone through WalletConnect is not covered.
- Every browser test fails if the page logs an error, contacts a site it should not, or receives the Alchemy key.
- Install the browser once with `npx playwright install chromium`.

## Putting it online

Set these on the server, next to `ALCHEMY_API_KEY`:

- `SESSION_SECRET`: at least 32 random characters. `openssl rand -base64 32` makes them.
- `APP_URL`: the address of the site, such as `https://doorstep.example`. Signing in needs it, and so does the picture that others see when somebody shares a link. On Vercel it is known already.
- `NEXT_PUBLIC_REOWN_PROJECT_ID`: your own project from the [Reown dashboard](https://dashboard.reown.com). The one that is built in only works on localhost. Email login, swaps and the like are switched on and off there too.

## Not included

- Compressed NFTs whose proof does not fit into one transaction. Doorstep says so before you sign.
- Names such as `mai.eth`, and swaps
- Sending several NFTs at once, and the few old collections that have no `safeTransferFrom`, such as CryptoKitties
- A rate limit for the API routes, which a public site should have

## Built with

Next.js 16, React 19, Reown AppKit 2, wagmi 3, viem 2, Solana Kit 8 and TanStack Query. The headings use Phudu by Dương Trần, which is inspired by the hand-lettered signs of old Vietnam. The other two typefaces are Familjen Grotesk and Atkinson Hyperlegible Mono.

Network icons are from [web3icons](https://github.com/0xa3k5/web3icons), token logos from [Trust Wallet's assets](https://github.com/trustwallet/assets), both MIT. The logos belong to their projects.

Portions © 2025 Reown, Inc. All Rights Reserved. AppKit has [its own licence](docs/reown-appkit-license.md), with a limit on free use.

[MIT licence](LICENSE)
