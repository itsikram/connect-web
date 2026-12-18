import { jwtDecode } from "jwt-decode";
import {
  ACCOUNTS_STORAGE_KEY,
  getStorageItem,
  getUserFromStorage,
  setStorageItem,
  setUserInStorage,
} from "./storageUtils";

// The accounts signed in on this browser.
//
// The account in use is, as always, the session under "user"; every request,
// the socket and the pages read that one. The vault keeps a copy of each
// account's session so it can be put there again without a password.
// Switching is therefore: copy the current "user" back into the vault, put
// another account's session in its place, and load the page again.

export const MAX_ACCOUNTS = 5;
export const ACCOUNTS_CHANGED_EVENT = "connect:accounts";

const idOf = (value) => {
  if (!value) return "";
  if (typeof value === "object") return String(value._id || value.id || "");
  return String(value);
};

const decode = (token) => {
  try {
    return jwtDecode(token) || {};
  } catch (error) {
    return {};
  }
};

/** Who a session belongs to. The token is what the server goes by, so it wins. */
export const sessionIds = (session) => ({
  userId: idOf(decode(session?.accessToken).user_id || session?.user_id || session?._id),
  profileId: idOf(session?.profile || session?.profileId),
});

export const isSessionUsable = (session, now = Date.now()) => {
  if (!session?.accessToken) return false;
  const { exp } = decode(session.accessToken);
  return Boolean(exp) && exp * 1000 > now;
};

const isAccount = (entry) => Boolean(entry && typeof entry === "object" && entry.userId && entry.session);

/** Every stored account, in the order they were added. */
export const readAccounts = () => {
  try {
    const parsed = JSON.parse(getStorageItem(ACCOUNTS_STORAGE_KEY) || "null");
    const list = Array.isArray(parsed?.accounts) ? parsed.accounts.filter(isAccount) : [];
    return list.map((entry) => ({ ...entry, expired: !isSessionUsable(entry.session) }));
  } catch (error) {
    return [];
  }
};

const writeAccounts = (accounts) => {
  const saved = setStorageItem(
    ACCOUNTS_STORAGE_KEY,
    JSON.stringify({ v: 1, accounts: accounts.map(({ expired, ...entry }) => entry) }),
  );
  window.dispatchEvent(new CustomEvent(ACCOUNTS_CHANGED_EVENT));
  return saved;
};

export const findAccount = (userId) =>
  readAccounts().find((account) => account.userId === String(userId || "")) || null;

export const findAccountByProfile = (profileId) =>
  readAccounts().find((account) => account.profileId && account.profileId === String(profileId || "")) || null;

export const activeUserId = () => {
  const session = getUserFromStorage();
  return session?.accessToken ? sessionIds(session).userId : "";
};

/** The other accounts that can be used right now, most recently used first. */
export const otherUsableAccounts = (userId = activeUserId()) =>
  readAccounts()
    .filter((account) => account.userId !== userId && !account.expired)
    .sort((a, b) => (b.usedAt || 0) - (a.usedAt || 0));

/** False when the account is new here and every place is taken. */
export const hasRoomFor = (userId) => {
  const accounts = readAccounts();
  if (accounts.some((account) => account.userId === String(userId || ""))) return true;
  // An account that has to sign in again anyway makes room for a new one.
  return accounts.filter((account) => !account.expired).length < MAX_ACCOUNTS;
};

/** Adds an account, or refreshes the stored copy of one. */
export const rememberSession = (session, { now = Date.now() } = {}) => {
  const { userId, profileId } = sessionIds(session);
  if (!userId || !session?.accessToken) return false;
  const accounts = readAccounts();
  const existing = accounts.find((account) => account.userId === userId);
  const name = [session.firstName, session.surname].filter(Boolean).join(" ");
  if (existing) {
    return writeAccounts(
      accounts.map((account) =>
        account === existing
          ? {
              ...account,
              session,
              profileId: profileId || account.profileId,
              name: account.name || name,
              usedAt: now,
            }
          : account,
      ),
    );
  }
  if (!hasRoomFor(userId)) return false;
  let kept = accounts;
  if (accounts.length >= MAX_ACCOUNTS) {
    const oldestExpired = accounts
      .filter((account) => account.expired)
      .sort((a, b) => (a.usedAt || 0) - (b.usedAt || 0))[0];
    kept = accounts.filter((account) => account !== oldestExpired);
  }
  return writeAccounts([
    ...kept,
    { userId, profileId, name, username: "", avatar: "", unread: 0, session, addedAt: now, usedAt: now },
  ]);
};

/** Changes what is stored about an account (name, picture, unread count...). */
export const updateAccount = (userId, patch) => {
  const accounts = readAccounts();
  const account = accounts.find((entry) => entry.userId === String(userId || ""));
  if (!account) return false;
  const changed = Object.keys(patch).some((key) => account[key] !== patch[key]);
  if (!changed) return true;
  return writeAccounts(accounts.map((entry) => (entry === account ? { ...entry, ...patch } : entry)));
};

/**
 * Puts a renewed token in place of the one it was made from, wherever that one
 * is still in use. A sign-in that happened meanwhile is left alone.
 */
export const replaceToken = (userId, oldToken, accessToken) => {
  const account = findAccount(userId);
  if (account && account.session.accessToken === oldToken) {
    updateAccount(userId, { session: { ...account.session, accessToken } });
  }
  const current = getUserFromStorage();
  if (current?.accessToken === oldToken) setUserInStorage({ ...current, accessToken });
};

export const forgetAccount = (userId) =>
  writeAccounts(readAccounts().filter((account) => account.userId !== String(userId || "")));

/** The server refused this token: the account stays listed but must sign in again. */
export const markExpired = (token) => {
  const account = readAccounts().find((entry) => entry.session.accessToken === token);
  if (!account) return false;
  return updateAccount(account.userId, { session: { ...account.session, accessToken: "" }, unread: 0 });
};

/**
 * Makes a stored account the one in use. The page must be loaded again right
 * after. The account being left keeps its latest session (a password change,
 * for one, gives it a new token).
 */
export const activateAccount = (userId) => {
  const target = findAccount(userId);
  if (!target || target.expired) return false;
  const current = getUserFromStorage();
  if (current?.accessToken) {
    const currentId = sessionIds(current).userId;
    if (currentId === target.userId) return true;
    // Only if it is still listed: logging out removes it first.
    if (findAccount(currentId)) updateAccount(currentId, { session: current });
  }
  if (!setUserInStorage(target.session)) return false;
  updateAccount(target.userId, { usedAt: Date.now(), unread: 0 });
  return true;
};
