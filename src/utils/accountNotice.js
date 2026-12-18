// "You're now using Connect as ..." after the page has loaded again, and the
// note that this was a switch made inside the app.
const NOTICE_KEY = "connect.accountSwitched";
const FRESH_MS = 20 * 1000;

const read = () => {
  try {
    const notice = JSON.parse(sessionStorage.getItem(NOTICE_KEY) || "null");
    return notice && Date.now() - notice.at < FRESH_MS ? notice : null;
  } catch (error) {
    return null;
  }
};

/** `unlocked`: switched from inside the open app, so App lock was already passed. */
export const leaveSwitchNotice = (name, { unlocked = false } = {}) => {
  try {
    sessionStorage.setItem(NOTICE_KEY, JSON.stringify({ name, unlocked, at: Date.now() }));
  } catch (error) {
    // Only a message is lost.
  }
};

const startedFromSwitch = Boolean(read()?.unlocked);
/** True when this page load is the second half of a switch made in the app. */
export const isUnlockedSwitch = () => startedFromSwitch;

export const takeSwitchNotice = () => {
  const notice = read();
  try {
    sessionStorage.removeItem(NOTICE_KEY);
  } catch (error) {
    // ignore
  }
  return notice?.name || "";
};
