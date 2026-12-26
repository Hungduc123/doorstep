/** The first one has the shortest address: /wallet. The others are below it, such as /wallet/history. */
export const ROOM_IDS = ["tokens", "nfts", "people", "history"] as const;

export type RoomId = (typeof ROOM_IDS)[number];

/** `path`: what comes after /wallet or /example, for the server. */
export const isRoom = (path: string[] | undefined) =>
  !path || (path.length === 1 && ROOM_IDS.some((id, index) => index > 0 && id === path[0]));
