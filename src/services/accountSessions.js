import axios from "axios";
import { getServerAddress } from "../utils/offlineUtils";
import {
  markExpired,
  otherUsableAccounts,
  readAccounts,
  replaceToken,
  updateAccount,
} from "../utils/accountVault";
import { rememberFaceDevice } from "../utils/faceDevices";

// Requests made for a stored account rather than for the one in use. They
// carry that account's own token, so they can't go through api/api.js, which
// always sends the token of the account in use. `accountSync` tells the server
// not to count them as the person being active on that account.

const REQUEST_TIMEOUT_MS = 15000;
const RENEW_EVERY_MS = 24 * 60 * 60 * 1000;
const PUSH_EVERY_MS = 24 * 60 * 60 * 1000;
const SUMMARY_EVERY_MS = 30 * 1000;

const request = async (token, method, path, data) => {
  try {
    const response = await axios({
      method,
      url: `${getServerAddress()}/api/${path}`,
      params: { accountSync: 1 },
      data,
      headers: { Authorization: token },
      timeout: REQUEST_TIMEOUT_MS,
    });
    return response.data;
  } catch (error) {
    if (error?.response?.status === 401) markExpired(token);
    throw error;
  }
};

const cardFrom = (account) => ({
  name: account.name || "",
  username: account.username || "",
  avatar: account.profilePic || "",
  profileId: account.profileId || "",
  unread: (Number(account.unreadMessages) || 0) + (Number(account.unseenNotifications) || 0),
});

/**
 * Keeps stored accounts signed in: each one's token is replaced by a fresh one
 * about once a day. Also brings its name, picture and unread count up to date.
 */
export const renewAccounts = async ({ now = Date.now() } = {}) => {
  const due = readAccounts().filter(
    (account) => !account.expired && now - (account.renewedAt || 0) >= RENEW_EVERY_MS,
  );
  // One after the other: this runs while the app is starting.
  for (const account of due) {
    const { accessToken: token } = account.session;
    try {
      // eslint-disable-next-line no-await-in-loop
      const data = await request(token, "post", "auth/session/renew", {});
      if (data?.accessToken) replaceToken(account.userId, token, data.accessToken);
      rememberFaceDevice(account.userId, data?.faceDevice);
      updateAccount(account.userId, {
        renewedAt: now,
        ...(data?.account ? cardFrom(data.account) : {}),
      });
    } catch (error) {
      // Offline, or a server without this yet: tried again next time.
    }
  }
};

let lastSummaryAt = 0;

/** Names, pictures and unread counts of the accounts that are not in use. */
export const refreshAccountSummaries = async ({ force = false, now = Date.now() } = {}) => {
  if (!force && now - lastSummaryAt < SUMMARY_EVERY_MS) return;
  lastSummaryAt = now;
  await Promise.all(
    otherUsableAccounts().map(async (account) => {
      try {
        const data = await request(account.session.accessToken, "get", "auth/session");
        if (data?.account) updateAccount(account.userId, cardFrom(data.account));
      } catch (error) {
        // Keeps what it last knew.
      }
    }),
  );
};

const readPushSubscription = async () => {
  if (typeof navigator === "undefined" || !navigator.serviceWorker) return null;
  const registration = await navigator.serviceWorker.getRegistration("/");
  return (await registration?.pushManager?.getSubscription()) || null;
};

/**
 * This browser has one push address. Registers it for the accounts that are
 * not in use too, so their messages and calls still arrive.
 */
export const registerAccountsForPush = async (browserId, { now = Date.now() } = {}) => {
  const subscription = await readPushSubscription().catch(() => null);
  if (!subscription) return;
  const { endpoint, keys } = subscription.toJSON();
  await Promise.all(
    otherUsableAccounts().map(async (account) => {
      const fresh = account.pushEndpoint === endpoint && now - (account.pushAt || 0) < PUSH_EVERY_MS;
      if (fresh) return;
      try {
        await request(account.session.accessToken, "post", "web-notification/subscribe", {
          profileId: account.profileId,
          browserId,
          userAgent: navigator.userAgent,
          subscription: { endpoint, keys: { p256dh: keys?.p256dh, auth: keys?.auth } },
        });
        updateAccount(account.userId, { pushEndpoint: endpoint, pushAt: now });
      } catch (error) {
        // Tried again on the next start.
      }
    }),
  );
};

/**
 * An account is being logged out while others stay: stop its notifications
 * here, but leave the browser's push address to the others.
 */
export const endAccountNotifications = async (session, profileId, browserId) => {
  const token = session?.accessToken;
  if (!token) return;
  const subscription = await readPushSubscription().catch(() => null);
  const quietly = (promise) => promise.catch(() => {});
  await Promise.all([
    subscription &&
      quietly(
        request(token, "post", "web-notification/unsubscribe", { profileId, endpoint: subscription.endpoint }),
      ),
    browserId &&
      quietly(request(token, "post", "web-notification/unregister-browser", { profileId, browserId })),
  ]);
};
