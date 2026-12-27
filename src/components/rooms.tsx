import type { ComponentType } from "react";
import type { House } from "@/state/use-house";
import { type Address, findKnown, isNobody } from "@/wallet/address";
import { otherSide } from "@/wallet/history";
import { HistoryPanel } from "./history-panel";
import { NftPanel } from "./nft-panel";
import { NftView } from "./nft-view";
import { PeoplePanel } from "./people-panel";
import type { RoomId } from "./room-ids";
import { SendPanel } from "./send-panel";
import { TokenPanel } from "./token-panel";
import { TransferPanel } from "./transfer-panel";

type Owner = { address: Address; name: string };

type Room = {
  name: string;
  /** Your side: what you have, to pick something from. */
  List: ComponentType;
  /** The other side: what you can do with what you picked. */
  Action: ComponentType;
  /** Whose floor the other side stands on. */
  whose(house: House): Owner | null;
  /** What is written on that floor as long as it belongs to nobody. */
  nobody(house: House): string;
  /** Picking something lays a new floor. In the others it takes a change in the form. */
  laysFloor: boolean;
};

const nameFor = (house: House, address: Address | null, unknown: string): Owner | null =>
  address && { address, name: findKnown(address, house.known)?.name ?? (isNobody(address) ? "Nobody" : unknown) };

const sending = {
  Action: SendPanel,
  whose: (house: House) => nameFor(house, house.sending.draft?.to ?? house.form.recipient, "New address"),
  nobody: () => "Who is it for?",
  laysFloor: false,
};

/**
 * The parts of the app. A new one needs a name in room-ids.ts, and here a list
 * and something to do with what is in it. It then has its own address and its
 * place in the navigation, on a phone as well.
 */
export const rooms: Record<RoomId, Room> = {
  tokens: { name: "Tokens", List: TokenPanel, ...sending },
  nfts: {
    name: "NFTs",
    List: NftPanel,
    Action: NftView,
    // Anybody can copy a picture and a name, but not the address of the contract, and so not its tiles.
    whose(house) {
      if (house.isSendingNft) return sending.whose(house);
      if (!house.nft) return null;
      const { contract, group, collection, name } = house.nft;
      // On Solana a collection has an address of its own, and an NFT without one stands for itself.
      return { address: group ?? contract, name: group === null ? name : collection };
    },
    nobody: ({ isSendingNft }) => (isSendingNft ? sending.nobody() : "Nothing here yet"),
    laysFloor: true,
  },
  people: { name: "People", List: PeoplePanel, ...sending },
  history: {
    name: "History",
    List: HistoryPanel,
    Action: TransferPanel,
    whose: (house) => nameFor(house, house.transfer && otherSide(house.transfer, house.mine), "No name"),
    nobody: () => "Nobody yet",
    laysFloor: true,
  },
};
