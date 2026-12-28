// My own profile, kept in this browser so its page opens without internet.
//
// One entry per part (profile, posts, connects, images, videos) under the
// account's profile id, plus copies of the two pictures at the top. Saved as
// the page is used, so it is always the latest one seen; removed when that
// account logs out. Keyed by profile id, and only the signed-in account is
// ever saved, so one account never gets another's.
//
// The service worker (public/sw.js) serves the saved pictures from the same
// cache: keep the name in step.
import { getSessionProfileId } from "../utils/bootCache";

export const MY_PROFILE_CACHE = "connect-my-profile-v1";

const LIMITS = { posts: 40, connects: 200, videos: 40, images: 80 };
const PICTURES = "pictures";

const keyOf = (id, part) => `/__my-profile/${encodeURIComponent(id)}/${part}`;
const open = () => (typeof caches === "undefined" ? Promise.resolve(null) : caches.open(MY_PROFILE_CACHE));
const mine = (id) => Boolean(id) && String(id) === String(getSessionProfileId());

export const readMyProfile = async (profileId, part) => {
  if (!mine(profileId)) return null;
  try {
    const cache = await open();
    const saved = cache && (await cache.match(keyOf(profileId, part)));
    return saved ? (await saved.json()).data : null;
  } catch (error) {
    return null;
  }
};

export const saveMyProfile = async (profileId, part, data) => {
  if (!mine(profileId) || data === undefined || data === null) return false;
  try {
    const cache = await open();
    if (!cache) return false;
    const kept = Array.isArray(data) && LIMITS[part] ? data.slice(0, LIMITS[part]) : data;
    await cache.put(keyOf(profileId, part), new Response(JSON.stringify({ data: kept })));
    // Logged out while this was being written.
    if (!mine(profileId)) await cache.delete(keyOf(profileId, part));
    return true;
  } catch (error) {
    return false; // storage full or blocked: the page just needs the network
  }
};

/** Keeps a copy of a picture at the top of the page. `slot`: cover | avatar. */
export const saveMyProfilePicture = async (profileId, slot, url) => {
  if (!mine(profileId) || !/^https?:/i.test(url || "")) return false;
  try {
    const cache = await open();
    if (!cache) return false;
    const pictures = (await readMyProfile(profileId, PICTURES)) || {};
    if (pictures[slot] === url && (await cache.match(url))) return true;
    const response = await fetch(url, { mode: "cors", credentials: "omit", referrerPolicy: "no-referrer" });
    if (!response.ok || !mine(profileId)) return false;
    await cache.put(url, response);
    const old = pictures[slot];
    await saveMyProfile(profileId, PICTURES, { ...pictures, [slot]: url });
    if (old && old !== url) await cache.delete(old);
    return true;
  } catch (error) {
    return false;
  }
};

// Logging out reloads the page, which can cut the removal short: it is noted
// first and finished on the next load if need be.
const PENDING = "connect.myProfile.forget";
const pending = () => {
  try {
    const list = JSON.parse(localStorage.getItem(PENDING) || "[]");
    return Array.isArray(list) ? list : [];
  } catch (error) {
    return [];
  }
};
const setPending = (list) => {
  try {
    if (list.length) localStorage.setItem(PENDING, JSON.stringify(list));
    else localStorage.removeItem(PENDING);
  } catch (error) {
    // storage blocked: the removal below still runs
  }
};

/** That account logged out: its saved profile goes. */
export const forgetMyProfile = async (profileId) => {
  const id = String(profileId || "");
  if (!id) return;
  setPending([...pending().filter((entry) => entry !== id), id]);
  try {
    const cache = await open();
    if (!cache) return;
    const saved = await cache.match(keyOf(id, PICTURES));
    const pictures = saved ? (await saved.json()).data || {} : {};
    await Promise.all(Object.values(pictures).map((url) => cache.delete(url)));
    const prefix = `/__my-profile/${encodeURIComponent(id)}/`;
    const keys = await cache.keys();
    await Promise.all(
      keys
        .filter((request) => new URL(request.url, window.location.origin).pathname.startsWith(prefix))
        .map((request) => cache.delete(request)),
    );
    setPending(pending().filter((entry) => entry !== id));
  } catch (error) {
    // tried again on the next load
  }
};

/** Finishes removals a page reload interrupted. */
export const finishForgetting = () => Promise.all(pending().map(forgetMyProfile));
finishForgetting();

/** A request that never got an answer: no internet, or the server cannot be reached. */
export const isOfflineError = (error) =>
  Boolean(error) && !error.response && error.name !== "CanceledError" && Boolean(error.request || error.code || error.message);
