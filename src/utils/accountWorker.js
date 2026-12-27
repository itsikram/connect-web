import { activeUserId, readAccounts } from "./accountVault";

// What the page and the service worker (public/sw.js) tell each other about
// the accounts signed in on this browser.

// Same names as in public/sw.js.
export const SESSION_CACHE = "connect-session-v1";
const ACCOUNTS_URL = "/__accounts";
const TICKET_URL = "/__account-ticket";
export const TICKET_PARAM = "account_ticket";
const CALL_TICKET_URL = "/__call-ticket";
const CALL_TICKET_PARAM = "call_ticket";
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

// The service worker leaves a one-time ticket and puts its number in the
// address it opens. A link from anywhere else can't have one.
const takeTicket = async (param, storedAt) => {
  const url = new URL(window.location.href);
  const ticket = url.searchParams.get(param);
  if (!ticket) return null;
  url.searchParams.delete(param);
  window.history.replaceState(window.history.state, "", `${url.pathname}${url.search}${url.hash}`);
  if (typeof caches === "undefined") return null;
  const cache = await caches.open(SESSION_CACHE);
  const saved = await cache.match(storedAt);
  if (!saved) return null;
  const { ticket: expected, at, ...rest } = await saved.json();
  await cache.delete(storedAt);
  return ticket === expected && Date.now() - at <= TICKET_MAX_AGE_MS ? rest : null;
};

/** The profile id a tapped notification asks to switch to. */
export const takeAccountTicket = async () => (await takeTicket(TICKET_PARAM, TICKET_URL))?.accountId || null;

/** The channel of the call whose notification opened this page. */
export const takeCallTicket = async () => (await takeTicket(CALL_TICKET_PARAM, CALL_TICKET_URL))?.channelName || null;
