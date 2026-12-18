import { activateAccount, activeUserId, findAccountByProfile } from "./accountVault";
import { claimAccountData } from "./accountData";
import { leaveSwitchNotice } from "./accountNotice";
import { TICKET_PARAM, takeAccountTicket } from "./accountWorker";

const hasTicket = () => new URLSearchParams(window.location.search).has(TICKET_PARAM);

const followTicket = async () => {
  try {
    const profileId = await takeAccountTicket();
    const account = profileId && findAccountByProfile(profileId);
    if (!account || account.userId === activeUserId()) return;
    if (activateAccount(account.userId)) leaveSwitchNotice(account.name);
  } catch (error) {
    console.warn("Could not open the notification's account:", error);
  }
};

/**
 * Settles which account this page load is for. Has to happen before the app's
 * own code loads, because that reads the stored session and data right away.
 * Returns a promise only when there is something to wait for.
 */
export const prepareAccount = () => {
  const claim = () => claimAccountData(activeUserId());
  return hasTicket() ? followTicket().then(claim) : claim();
};
