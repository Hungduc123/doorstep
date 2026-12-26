import "server-only";

/**
 * Where to go on in each of several lists that are read page by page. An empty
 * key is the start, and a list that is not here has ended.
 */
export type Cursor<List extends string> = Partial<Record<List, string>>;

/** Reads what the browser hands back. Null if it is not something that we gave it. */
export function readCursor<List extends string>(text: string | null, lists: readonly List[]): Cursor<List> | null {
  if (text === null) return Object.fromEntries(lists.map((list) => [list, ""])) as Cursor<List>;
  try {
    const entries = Object.entries(JSON.parse(text) as Record<string, unknown>);
    const isValid = entries.every(
      ([list, key]) => lists.includes(list as List) && typeof key === "string" && key.length < 200,
    );
    return isValid && entries.length > 0 ? (Object.fromEntries(entries) as Cursor<List>) : null;
  } catch {
    return null;
  }
}

export const writeCursor = (cursor: Cursor<string>) => (Object.keys(cursor).length > 0 ? JSON.stringify(cursor) : null);
