import type { ComponentType } from "react";
import type { House } from "@/state/use-house";
import { otherSide } from "@/wallet/history";
import type { Address } from "viem";
import { HistoryPanel } from "./history-panel";
import { PeoplePanel } from "./people-panel";
import type { RoomId } from "./room-ids";
import { SendPanel } from "./send-panel";
import { TokenPanel } from "./token-panel";
import { TransferPanel } from "./transfer-panel";

type Room = {
  name: string;
  /** Your side: what you have, to pick something from. */
  List: ComponentType;
  /** The other side: what you can do with what you picked. */
  Action: ComponentType;
  /** Whose floor the other side stands on. */
  whose(house: House): Address | null;
};

const recipient = (house: House) => house.sending.draft?.to ?? house.form.recipient;

/**
 * The parts of the app. A new one needs a name in room-ids.ts, and here a list
 * and something to do with what is in it. It then has its own address and its
 * place in the navigation, on a phone as well.
 */
export const rooms: Record<RoomId, Room> = {
  tokens: { name: "Tokens", List: TokenPanel, Action: SendPanel, whose: recipient },
  people: { name: "People", List: PeoplePanel, Action: SendPanel, whose: recipient },
  history: {
    name: "History",
    List: HistoryPanel,
    Action: TransferPanel,
    whose: ({ transfer, open }) => transfer && otherSide(transfer, open.wallet.address),
  },
};
