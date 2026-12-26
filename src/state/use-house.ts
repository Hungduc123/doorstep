"use client";

import { usePathname } from "next/navigation";
import { createContext, useCallback, useContext, useMemo, useRef, useState } from "react";
import { accountsIn, type Address, type KnownAddress, kindOfAddress } from "@/wallet/address";
import { combineHistory, isBait, peopleSentTo, type Transfer } from "@/wallet/history";
import { isSolana, type Kind, kindOf, type NetworkId } from "@/wallet/networks";
import { arrangeNfts, type Nft, nftKey } from "@/wallet/nft";
import { logoOf } from "@/icons";
import { arrangeTokens, isSmall, type Token, tokenKey } from "@/wallet/token";
import { showSmall } from "@/wallet/sent";
import { shownNetworks } from "@/wallet/shown";
import { ROOM_IDS, type RoomId } from "@/components/room-ids";
import { YOU } from "@/components/words";
import type { OpenWallet } from "./open-wallet";
import { useHistory, useNfts, useSeenHistory, useTokens } from "./use-reading";
import { useSending } from "./use-sending";
import { useStore } from "./use-store";
import { useTransferForm } from "./use-transfer-form";

const NO_TOKENS: Token[] = [];

/**
 * Goes to the top of the form, where you see what was just picked. A phone
 * scrolls the page for that, to the button that only a phone shows. On a wide
 * screen the right side stays in place, and only its own content can have moved.
 */
function showTheirs() {
  document.getElementById("back")?.scrollIntoView({ block: "start" });
  document.getElementById("action")?.scrollTo({ top: 0 });
}

export type House = ReturnType<typeof useMakeHouse>;

const HouseContext = createContext<House | null>(null);
export const HouseProvider = HouseContext.Provider;

/** Everything that both sides of the screen share. The rooms take what they need from here. */
export function useHouse(): House {
  const house = useContext(HouseContext);
  if (!house) throw new Error("useHouse only works inside <TwoSides>");
  return house;
}

/** `base` is the address of the first room. The others are one level below it. */
export function useMakeHouse(open: OpenWallet, base: string) {
  const { wallet, addresses, sent } = open;
  const { accounts } = wallet;
  const mine = useMemo(() => accountsIn(accounts), [accounts]);
  const path = usePathname();
  const pathOf = (id: RoomId) => (id === ROOM_IDS[0] ? base : `${base}/${id}`);
  const room = ROOM_IDS.find((id) => pathOf(id) === path) ?? ROOM_IDS[0];
  /** A phone shows one side at a time. */
  const [side, setSide] = useState<"mine" | "theirs">("mine");
  const [picked, setPicked] = useState<string | null>(null);
  const [pickedNft, setPickedNft] = useState<string | null>(null);
  const [settingsAreOpen, setSettingsAreOpen] = useState(false);

  const choice = useStore(open.networks);
  const pickedNetwork = useStore(open.network);
  const shown = useMemo(() => shownNetworks(choice), [choice]);
  /** The network that somebody looks at, or null for all that are shown. It can be hidden after it was picked. */
  const network = pickedNetwork !== null && shown.includes(pickedNetwork) ? pickedNetwork : null;
  /** The networks that can be read, because there is an account for them. */
  const readable = useMemo(() => shown.filter((id) => accounts[kindOf(id)]), [accounts, shown]);
  const inView = useMemo(() => (network === null ? readable : readable.filter((id) => id === network)), [network, readable]);
  /** The account in front. It gives your side its tiles, and goes along with the network. */
  const account = (network !== null && accounts[kindOf(network)]) || mine[0];
  /** The kinds of accounts that would show more than there is now. */
  const missingKinds = [...new Set((network === null ? shown : [network]).map(kindOf))].filter((kind) => !accounts[kind]);

  const saved = useStore(addresses);
  const sentHere = useStore(sent);
  const tokensQuery = useTokens(wallet, readable);
  const allTokens = tokensQuery.data?.tokens ?? NO_TOKENS;
  const tokens = useMemo(() => allTokens.filter(({ chainId }) => inView.includes(chainId)), [allTokens, inView]);
  const withSmall = useStore(showSmall);
  const listed = useMemo(() => {
    const all = arrangeTokens(tokens);
    const small = all.priced.filter(isSmall);
    return { ...all, priced: withSmall ? all.priced : all.priced.filter((token) => !isSmall(token)), small };
  }, [tokens, withSmall]);

  const withNfts = useMemo(() => inView.filter((id) => !isSolana(id)), [inView]);
  const nftsQuery = useNfts(wallet, withNfts, room === "nfts");
  const nfts = useMemo(() => arrangeNfts(nftsQuery.data?.pages ?? []), [nftsQuery.data]);
  const allNfts = useMemo(() => [...nfts.real, ...nfts.test, ...nfts.spam], [nfts]);

  const historyQuery = useHistory(wallet, inView, room === "history");
  const transfers = useMemo(() => {
    const sentInView = sentHere.filter(({ token }) => inView.includes(token.chainId));
    return combineHistory(historyQuery.data?.pages ?? [], sentInView, mine, allTokens);
  }, [allTokens, historyQuery.data, inView, mine, sentHere]);

  const seenHistory = useSeenHistory(wallet);
  const known = useMemo<KnownAddress[]>(() => {
    // Looking at one network must not make anybody a stranger that was known a moment ago.
    const seen = [...transfers, ...seenHistory().flatMap((page) => page.transfers)];
    const sentTo = [
      ...sentHere.filter(({ status }) => status === "confirmed").map(({ to }) => to),
      ...peopleSentTo(seen, mine, (token) => logoOf(token) !== null),
    ];
    return [
      ...mine.map((address) => ({ name: YOU, address })),
      ...saved,
      ...[...new Set(sentTo)].map((address) => ({ name: null, address })),
    ];
  }, [mine, saved, seenHistory, sentHere, transfers]);
  const [bait, spam, history] = useMemo(() => {
    const sortOf = (transfer: Transfer) => (isBait(transfer, mine, known) ? "bait" : transfer.nft?.isSpam ? "spam" : "real");
    return ["bait", "spam", "real"].map((sort) => transfers.filter((transfer) => sortOf(transfer) === sort));
  }, [known, mine, transfers]);

  const form = useTransferForm(open, { tokens, nfts: allNfts, listed, saved, known });
  const sending = useSending();
  /** An NFT that has left is not in the list any more, but the form still shows how it went. */
  const isSendingNft = form.fields.nft !== null && (form.nft !== null || sending.draft !== null);

  const nextField = useRef<"to" | "amount" | null>(null);

  /**
   * The form calls this as soon as it is on screen with the new values. Any later,
   * and the cursor could jump away from somebody who is already typing.
   */
  const placeCursor = useCallback(() => {
    // An NFT that there is only one of has no amount.
    const field = nextField.current && (document.getElementById(nextField.current) ?? document.getElementById("to"));
    if (!field) return;
    nextField.current = null;
    showTheirs();
    field.focus({ preventScroll: true });
  }, []);

  /** Puts the NFT back on the wall. The form is then about a token again. */
  const dropNft = () => {
    if (form.fields.nft === null || sending.isInWallet) return;
    sending.stop();
    form.change({ nft: null });
  };

  const goTo = (next: RoomId) => {
    nextField.current = null;
    if (next === "tokens") dropNft();
    window.history.pushState(null, "", pathOf(next));
    setSide("mine");
    window.scrollTo({ top: 0 });
  };

  /** Shows only what is on this network, or on all of them. */
  const pickNetwork = (next: NetworkId | null) => {
    open.network.set(() => next);
    if (next === null || sending.draft || form.token?.chainId === next) return;
    // The form goes on with the first token there. An amount of another one means nothing for it.
    form.change({ nft: null, amount: "", ...(form.recipient && kindOf(next) !== form.kind && { to: "" }) });
  };

  /** Somebody on Solana cannot get what is on another network, and the other way around. */
  const findTokenFor = (kind: Kind) => {
    const { priced, test } = arrangeTokens(allTokens);
    const fitting = [...priced, ...test].filter(({ chainId }) => kindOf(chainId) === kind);
    return fitting.find(form.canSend) ?? fitting[0];
  };

  /** Fills in one part of the form and shows it, with the cursor in the first field that is still empty. */
  const startSending = (part: { token?: Token; nft?: Nft; to?: Address }) => {
    setSide("theirs");
    if (sending.isInWallet) return;
    const { nft } = part;
    const kindOfTo = part.to && kindOfAddress(part.to);
    const token = part.token ?? (kindOfTo && kindOfTo !== form.kind ? findTokenFor(kindOfTo) : undefined);
    if (token && !inView.includes(token.chainId)) open.network.set(() => null);
    const nextKind = nft || token ? kindOf((nft ?? token)!.chainId) : form.kind;
    const to = part.to ?? (nextKind === form.kind ? form.recipient : null);
    const isOther = token && form.token && tokenKey(token) !== tokenKey(form.token);
    const amount = isOther ? "" : form.fields.amount;
    sending.stop();
    form.change({
      amount,
      ...(token && { token: tokenKey(token), nft: null }),
      ...(nft && { nft: nftKey(nft), count: "1" }),
      ...(part.to && { to: part.to, saveAs: "" }),
      ...(!to && nextKind !== form.kind && { to: "", saveAs: "" }),
    });
    if (nft) setPickedNft(nftKey(nft));
    nextField.current = to ? "amount" : "to";
  };

  const showPicked = () => {
    setSide("theirs");
    requestAnimationFrame(showTheirs);
  };

  return {
    open,
    /** Every address of this wallet. */
    mine,
    account,
    shown,
    network,
    pickNetwork,
    inView,
    withNfts,
    missingKinds,
    settingsAreOpen,
    setSettingsAreOpen,
    room,
    pathOf,
    goTo,
    side,
    setSide,
    saved,
    sentHere,
    known,
    tokensQuery,
    listed,
    withSmall,
    nftsQuery,
    nfts,
    /** The NFT on the right: the one that was picked, or else the first. */
    nft: allNfts.find((nft) => nftKey(nft) === pickedNft) ?? nfts.real[0] ?? nfts.test[0] ?? null,
    isSendingNft,
    dropNft,
    pickNft(nft: Nft) {
      dropNft();
      setPickedNft(nftKey(nft));
      showPicked();
    },
    historyQuery,
    history,
    /** Transfers from addresses that imitate somebody. They are kept apart. */
    bait,
    /** NFTs that nobody asked for. */
    spam,
    /** The transfer on the right: the one that was picked, or else the newest. */
    transfer: transfers.find(({ id }) => id === picked) ?? history[0] ?? null,
    pickTransfer(transfer: Transfer) {
      setPicked(transfer.id);
      showPicked();
    },
    form,
    sending,
    startSending,
    placeCursor,
  };
}
