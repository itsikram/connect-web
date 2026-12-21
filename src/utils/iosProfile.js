/**
 * Opens the iOS Web Clip configuration profile.
 * It must open as a normal Safari navigation (no download= attribute),
 * with Content-Type application/x-apple-aspen-config.
 */
import { toast } from "react-toastify";
import { getServerAddress } from "./offlineUtils";
import { showErrorToast, showInfoToast } from "./toastUtils";

const PROFILE_TYPE = "application/x-apple-aspen-config";
const TIMEOUT_MS = 12000;
const RETRY_PAUSES_MS = [0, 1500, 3000];
const PROGRESS_TOAST = "ios-profile-progress";

// Apps like Facebook open links in their own browser, which cannot hand a
// profile to the Settings app.
const IN_APP_BROWSER = /FBAN|FBAV|FB_IAB|Instagram|Snapchat|TikTok|musical_ly|LinkedInApp|\bLine\//i;

/**
 * Where the profile can come from, best first. The copy on the website itself
 * may be stored by the browser for a few minutes, so once it has been checked
 * Safari can open it without another trip over a weak connection.
 */
export const getIosProfileUrls = () => {
  const server = String(getServerAddress() || "").replace(/\/+$/, "");
  return [`${window.location.origin}/connect.mobileconfig`, `${server}/api/connect/ios-profile`];
};

/**
 * True when the iPhone link from the admin panel is this profile, not an app
 * file. It must then go through openIosProfile: a plain link has no check, no
 * second try and opens in a new tab.
 */
export const isIosProfileUrl = (url) => /\.mobileconfig$|\/ios-profile$/i.test(String(url || "").split(/[?#]/)[0]);

const pause = (ms) => new Promise((resolve) => { setTimeout(resolve, ms); });

/** True when the whole profile arrives from this address, not an error page. */
const deliversProfile = async (url) => {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);
  try {
    const response = await fetch(url, { cache: "reload", credentials: "omit", signal: controller.signal });
    if (!response.ok || !(response.headers.get("Content-Type") || "").includes(PROFILE_TYPE)) return false;
    const body = await response.text();
    // Plain profiles are XML and must be complete. Signed ones are binary (DER)
    // and start with byte 0x30, the character "0".
    return body.startsWith("<?xml") ? body.trimEnd().endsWith("</plist>") : body.startsWith("0");
  } catch (_) {
    return false;
  } finally {
    clearTimeout(timer);
  }
};

export const findIosProfile = async () => {
  for (const wait of RETRY_PAUSES_MS) {
    if (wait) await pause(wait);
    for (const url of getIosProfileUrls()) {
      if (await deliversProfile(url)) return url;
    }
  }
  return null;
};

let opening = false;

/** Open profile so Safari offers Settings → Profile Downloaded */
export const openIosProfile = async (_event, open = (url) => window.location.assign(url)) => {
  if (opening) return;
  if (IN_APP_BROWSER.test(window.navigator.userAgent)) {
    showErrorToast("Open this page in Safari to install Connect.", { autoClose: 10000 });
    return;
  }
  opening = true;
  // Stays until the download is settled: retries can take a while.
  showInfoToast("Getting the Connect profile…", { autoClose: false, toastId: PROGRESS_TOAST });
  try {
    const url = await findIosProfile();
    if (!url) {
      showErrorToast("Download failed. Check your internet and try again.", { autoClose: 8000 });
      return;
    }
    // Same-tab navigation is required on iOS Safari
    open(url);
    showInfoToast("Tap Allow, then Settings → Profile Downloaded → Install.", { autoClose: 12000 });
  } finally {
    toast.dismiss(PROGRESS_TOAST);
    opening = false;
  }
};
