import { activeUserId, readAccounts } from "./accountVault";

// What the page and the service worker (public/sw.js) tell each other about
// the accounts signed in on this browser.

// Same names as in public/sw.js.
export const SESSION_CACHE = "connect-session-v1";
const ACCOUNTS_URL = "/__accounts";
const TICKET_URL = "/__account-ticket";
export const TICKET_PARAM = "account_ticket";
const TICKET_MAX_AGE_MS = 5 * 60 * 1000;

/**
 * Tells the service worker whose pages are open and who else is signed in, so
 * it can say who a notification is for. Ids and names only, never a token.
 */
export const publishAccounts = async () => {
  if (typeof caches === "undefined") return;
  try {
    const accounts = readAccounts().filter((account) => !account.expired);
    const active = accounts.find((account) => account.userId === activeUserId());
    const cache = await caches.open(SESSION_CACHE);
    await cache.put(
      ACCOUNTS_URL,
      new Response(
        JSON.stringify({
          active: active?.profileId || "",
          names: Object.fromEntries(accounts.map((account) => [account.profileId, account.name])),
        }),
        { headers: { "Content-Type": "application/json" } },
      ),
    );
  } catch (error) {
    // Notifications then look like they did with one account.
  }
};

/**
 * The profile id a tapped notification asks to switch to. The service worker
 * leaves a one-time ticket and puts its number in the address, so that a link
 * from anywhere else can't make this browser change accounts.
 */
export const takeAccountTicket = async () => {
  const url = new URL(window.location.href);
  const ticket = url.searchParams.get(TICKET_PARAM);
  if (!ticket) return null;
  url.searchParams.delete(TICKET_PARAM);
  window.history.replaceState(window.history.state, "", `${url.pathname}${url.search}${url.hash}`);
  if (typeof caches === "undefined") return null;
  const cache = await caches.open(SESSION_CACHE);
  const saved = await cache.match(TICKET_URL);
  if (!saved) return null;
  const { ticket: expected, accountId, at } = await saved.json();
  await cache.delete(TICKET_URL);
  if (ticket !== expected || Date.now() - at > TICKET_MAX_AGE_MS) return null;
  return accountId || null;
};
