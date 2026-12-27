import "server-only";

const WEB_ADDRESS = /https?:|www\.|\b[a-z0-9-]{2,}\.(com|net|org|io|xyz|app|fun|gg|gift|gifts|live|site|online|club|info|link|pro|top|win|vip|lol|cc|co|me|us|claims?|finance|network|space|store|shop|website|events?|digital)\b/i;
const PROMISE = /\b(claim(able|s)?|air\s?drops?|rewards?|vouchers?|giveaways?|free mint|winners?|bonus|prizes?|redeem)\b|\$\s?\d[\d,.]*\s?k?\b/i;

/**
 * For Solana nobody gives us a list of makers that send NFTs to people who
 * never asked. Those NFTs are adverts, and their names show it: a web address,
 * or a prize. A description can honestly have one of the two, but hardly both.
 */
export const looksLikeSpam = (names: readonly string[], description = ""): boolean =>
  names.some((name) => WEB_ADDRESS.test(name) || PROMISE.test(name)) || (WEB_ADDRESS.test(description) && PROMISE.test(description));
