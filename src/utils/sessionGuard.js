import { activeUserId } from "./accountVault";

// Every tab shares one stored session. When another tab switches accounts,
// this tab still shows the previous one, and must not send anything in the new
// account's name. It remembers whose page it is and reloads when that changed.

let tabUserId = "";

export const setTabAccount = (userId) => {
  tabUserId = String(userId || "");
};

/** True when the stored session belongs to another account than this page. */
export const isForeignSession = () => {
  if (!tabUserId) return false;
  const stored = activeUserId();
  return Boolean(stored) && stored !== tabUserId;
};
