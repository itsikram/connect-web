// People nearby: a popup when someone new on Connect is close.
//
// While the site is open and the feature is on, it tells the server where
// this browser is every few minutes. The server answers with a person only
// when someone the user does not know yet (and who also has the feature on)
// is close; the same answer can arrive over the socket when the other person
// is the one who just came near. Positions are not stored and the other
// person never learns where anyone is, only "nearby".
//
// Nothing here asks the browser for the location permission by itself: that
// only happens when the person turns the feature on (askForLocation).
import api from "../api/api";

export const NEARBY_EVENT = "nearby:person";
export const NEARBY_SETTINGS_URL = "/settings/privacy#nearbyPeople";
export const REPORT_EVERY_MS = 3 * 60 * 1000;
// Coming back to the tab reports again, but not more often than this.
export const REPORT_MIN_GAP_MS = 60 * 1000;
// The question "turn on People nearby?" waits until the person has settled in.
export const INTRO_DELAY_MS = 25 * 1000;
// Closed without an answer: ask again after this long.
export const INTRO_SNOOZE_MS = 7 * 24 * 60 * 60 * 1000;
const POSITION_TIMEOUT_MS = 15000;
const POSITION_MAX_AGE_MS = 60000;

const snoozeKey = (profileId) => `connect.nearby.introSnooze.${profileId}`;
const LOCATED_KEY = "connect.nearby.located";

const storage = () => {
  try {
    return typeof window !== "undefined" ? window.localStorage : null;
  } catch {
    return null;
  }
};

/** 'on' | 'off' | 'ask' | null (not known yet, or a server that has no such setting). */
export const modeOf = (value) => {
  if (value === true || value === "on") return "on";
  if (value === false || value === "off") return "off";
  if (value === "ask") return "ask";
  return null;
};

export const isIntroSnoozed = (profileId, now = Date.now()) => {
  const until = Number(storage()?.getItem(snoozeKey(profileId)) || 0);
  return until > now;
};

export const snoozeIntro = (profileId, now = Date.now()) => {
  try {
    storage()?.setItem(snoozeKey(profileId), String(now + INTRO_SNOOZE_MS));
  } catch {
    /* private mode: it will simply ask again next time */
  }
};

/** The server's current answer, not the cached settings. */
export const fetchMode = async () => {
  const { data } = await api.get("/nearby");
  return modeOf(data?.mode);
};

/**
 * Saved with the other settings, so the remembered copy of the settings is
 * dropped too and the Settings page shows the new choice at once.
 */
export const saveMode = async (mode) => {
  const { data } = await api.post("/setting/update", { nearbyPeople: mode === "on" });
  return modeOf(data?.nearbyPeople) || mode;
};

/**
 * Where this browser is: { lat, lon, acc }, or { error } with error.code as
 * the Geolocation API gives it (1 = not allowed). Asks for permission when
 * the browser has not been asked yet, so call it only after a click.
 */
export const askForLocation = () =>
  new Promise((resolve) => {
    if (typeof navigator === "undefined" || !navigator.geolocation) {
      resolve({ error: { code: 0, message: "unsupported" } });
      return;
    }
    navigator.geolocation.getCurrentPosition(
      (position) => {
        try {
          storage()?.setItem(LOCATED_KEY, "1");
        } catch {
          /* ignore */
        }
        resolve({
          lat: position.coords.latitude,
          lon: position.coords.longitude,
          acc: position.coords.accuracy,
        });
      },
      (error) => resolve({ error: { code: error?.code || 0, message: error?.message || "" } }),
      { enableHighAccuracy: true, timeout: POSITION_TIMEOUT_MS, maximumAge: POSITION_MAX_AGE_MS },
    );
  });

/** True when reading the location will not put a permission question on screen. */
export const canLocateQuietly = async () => {
  if (typeof navigator === "undefined" || !navigator.geolocation) return false;
  try {
    const status = await navigator.permissions.query({ name: "geolocation" });
    return status.state === "granted";
  } catch {
    // Browsers that cannot say: only when it worked here before.
    return storage()?.getItem(LOCATED_KEY) === "1";
  }
};

/** Tells the server where this browser is. Answers the person to show, or null. */
export const reportHere = async (position) => {
  const { data } = await api.post("/nearby/here", {
    lat: position.lat,
    lon: position.lon,
    acc: position.acc,
  });
  return { mode: modeOf(data?.mode), person: cleanPerson(data?.person) };
};

/** The popup about this person is on screen: the server never sends them again. */
export const confirmSeen = (profileId) =>
  api.post("/nearby/seen", { profileId: String(profileId) }).catch(() => {});

export const leaveNearby = () => api.post("/nearby/leave", {}).catch(() => {});

/** Keeps only what the popup shows; null when it is not a usable person. */
export function cleanPerson(person) {
  const id = person?._id || person?.id;
  if (!id) return null;
  return {
    _id: String(id),
    fullName: String(person.fullName || "Connect user"),
    username: String(person.username || ""),
    profilePic: String(person.profilePic || ""),
    bio: String(person.bio || ""),
    isVerified: Boolean(person.isVerified),
    mutualConnects: Math.max(0, Number(person.mutualConnects) || 0),
  };
}
