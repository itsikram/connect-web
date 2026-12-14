/**
 * Loads the Media player's upcoming tracks ahead of time, so the next one
 * starts at once (also with the screen locked or the connection gone).
 *
 * Wi-Fi: every track still to come. Mobile data: only the next one. Only
 * Chrome on Android tells a page which of the two it is on; anywhere else just
 * the next track is loaded.
 *
 * Tracks are fetched whole and played from a blob: URL when their turn comes.
 * The players keep using the original URL as the track's identity (queue,
 * pop-out, resume); only the media element's source changes. Nothing is kept
 * after the page closes, except the thumbnails.
 *
 * In audio mode videos on our own server are loaded without their picture
 * (audioOnlyUrl), usually a fraction of the size. Those copies are kept under
 * that URL, apart from full ones.
 */
import { useCallback, useEffect, useMemo, useState } from "react";
import { isCallBusy, onCallBusyChange } from "./callSession";
import { prepareCover } from "./mediaCover";
import { saveThumbnails } from "./mediaThumbnails";

// Room all preloaded tracks may use, and the biggest single one worth holding.
export const MAX_CACHE_BYTES = 500 * 1024 ** 2;
export const MAX_TRACK_BYTES = 300 * 1024 ** 2;
// Leaving the Media page closes its player just before the pop-out opens, so
// with no player left a running download goes on for a moment, and the tracks
// already here are kept a little longer.
export const HANDOVER_MS = 1000;
export const RELEASE_AFTER_MS = 60 * 1000;
const MAX_ATTEMPTS = 2;

const plans = new Map(); // owner -> { current, upcoming, playing, audioOnly }
const tracks = new Map(); // url -> { src, size, savedAt }
// Failed tries, and tracks there was no room for, since the current track or
// the connection last changed.
const attempts = new Map();
const noRoom = new Set();
// Answered with something too big or not playable; always streamed.
const unusable = new Set();
let mode = "none";
let job = null;
let pumpQueued = false;
let stopListening = null;
let idleTimer = null;

const getConnection = () =>
  typeof navigator === "undefined"
    ? null
    : navigator.connection ||
      navigator.mozConnection ||
      navigator.webkitConnection ||
      null;

/** "all", "next" or "none" for the connection the browser reports. */
export const preloadModeFor = ({ onLine, connection } = {}) => {
  if (onLine === false || connection?.type === "none") return "none";
  const onWifi =
    connection?.type === "wifi" || connection?.type === "ethernet";
  return onWifi && !connection.saveData ? "all" : "next";
};

/** Tracks after `index` in playing order; a repeating list wraps around. */
const upcomingTracks = (playlist, index, looping) => {
  const rest = playlist.slice(index + 1);
  if (looping) rest.push(...playlist.slice(0, Math.max(0, index)));
  return rest.filter((item) => item?.url);
};

export const upcomingUrls = (playlist, index, looping) =>
  upcomingTracks(playlist, index, looping).map((item) => item.url);

/** Files already on this device, live streams and YouTube pages can't be. */
export const canPreload = (url) => {
  let parsed;
  try {
    parsed = new URL(url, window.location.href);
  } catch (_) {
    return false;
  }
  return (
    /^https?:$/.test(parsed.protocol) &&
    !/\.(m3u8|mpd)$/i.test(parsed.pathname) &&
    !/(^|\.)(youtube\.com|youtu\.be|youtube-nocookie\.com)$/i.test(
      parsed.hostname,
    )
  );
};

/**
 * Just the sound of a video stored on our server, else the URL itself. Files
 * the server can't split are redirected to the normal video.
 */
export const audioOnlyUrl = (url) => {
  let parsed;
  try {
    parsed = new URL(url, window.location.href);
  } catch (_) {
    return url;
  }
  return /^https?:$/.test(parsed.protocol) &&
    /\/api\/media\/[\w-]+\/[\w-]{10,}(\/[^/]*)?$/.test(parsed.pathname) &&
    !/\.(mp3|m4a|aac|wav|ogg|opus|flac)$/i.test(parsed.pathname) &&
    !parsed.search
    ? `${url.split("#")[0]}?audio=1`
    : url;
};

/** What can play a track, best first: copies already here, then streaming. */
const sourcesFor = (url, audioOnly) => {
  const light = audioOnly ? audioOnlyUrl(url) : url;
  const sources = [tracks.get(light)?.src, tracks.get(url)?.src, light, url];
  return [...new Set(sources.filter(Boolean))];
};

/** The preloaded copy of a track when there is one, else its own URL. */
export const getPlayableSrc = (url, audioOnly = false) =>
  sourcesFor(url, audioOnly)[0];

const dropTrack = (url) => {
  const track = tracks.get(url);
  if (!track) return;
  tracks.delete(url);
  try {
    URL.revokeObjectURL(track.src);
  } catch (_) {}
};

/** Forget a copy that would not play; the track streams from now on. */
export const discardPreloaded = (url) => {
  dropTrack(url);
  unusable.add(url);
};

const wantedUrls = () => {
  // A call needs the connection more than the next track does.
  if (mode === "none" || isCallBusy()) return [];
  const wanted = new Set();
  plans.forEach((plan) => {
    const upcoming =
      mode === "all" ? plan.upcoming : plan.upcoming.slice(0, 1);
    upcoming.filter(canPreload).forEach((url) => {
      // A full copy already here plays in audio mode too.
      wanted.add(plan.audioOnly && !tracks.has(url) ? audioOnlyUrl(url) : url);
    });
  });
  return [...wanted];
};

/**
 * Frees space for `url`: first tracks no longer in any list (oldest first),
 * then tracks that play later than `url`. False when it does not fit.
 */
const makeRoomFor = (url, size) => {
  const order = new Map();
  plans.forEach((plan) => {
    [plan.current, ...plan.upcoming].forEach((item, position) => {
      new Set([item, plan.audioOnly ? audioOnlyUrl(item) : item]).forEach(
        (key) => order.set(key, Math.min(position, order.get(key) ?? Infinity)),
      );
    });
  });
  const position = order.get(url) ?? Infinity;
  let used = 0;
  tracks.forEach((track) => {
    used += track.size;
  });
  const removable = [...tracks.entries()]
    .map(([key, track]) => ({ key, track, at: order.get(key) ?? Infinity }))
    .filter((item) => item.at > position)
    .sort((x, y) =>
      x.at === y.at ? x.track.savedAt - y.track.savedAt : y.at - x.at,
    );
  while (used + size > MAX_CACHE_BYTES) {
    const next = removable.shift();
    if (!next) return false;
    used -= next.track.size;
    dropTrack(next.key);
  }
  return true;
};

const isMediaType = (type) =>
  !type ||
  /^(video|audio)\/|^application\/(octet-stream|mp4|ogg)$/.test(type);

const download = async (url) => {
  const current = { url, controller: new AbortController(), cancelled: false };
  job = current;
  // Stops the transfer for a track that will not be kept.
  const giveUp = (reason) => {
    reason.add(url);
    current.controller.abort();
  };
  try {
    const response = await fetch(url, {
      signal: current.controller.signal,
      credentials: "omit",
      priority: "low",
    });
    if (response.status !== 200) throw new Error(`HTTP ${response.status}`);
    const type = (response.headers.get("content-type") || "")
      .split(";")[0]
      .trim()
      .toLowerCase();
    const expected = Number(response.headers.get("content-length")) || 0;
    if (!isMediaType(type) || expected > MAX_TRACK_BYTES) {
      giveUp(unusable);
      return;
    }
    if (!makeRoomFor(url, expected)) {
      giveUp(noRoom);
      return;
    }
    const blob = await response.blob();
    if (current.cancelled) return;
    if (!blob.size || blob.size < expected) throw new Error("Incomplete file");
    // Checked again: the size may not have been announced.
    if (blob.size > MAX_TRACK_BYTES) {
      unusable.add(url);
      return;
    }
    if (!makeRoomFor(url, blob.size)) {
      noRoom.add(url);
      return;
    }
    tracks.set(url, {
      src: URL.createObjectURL(blob),
      size: blob.size,
      savedAt: Date.now(),
    });
    attempts.delete(url);
  } catch (error) {
    // Also lands here when a site does not let other pages read its files.
    if (!current.cancelled) {
      attempts.set(url, (attempts.get(url) || 0) + 1);
      console.warn("Could not preload the next track", error);
    }
  } finally {
    job = null;
    queuePump();
  }
};

/** One download at a time, in playing order, so playback keeps its bandwidth. */
const pump = () => {
  pumpQueued = false;
  const wanted = wantedUrls();
  if (job) {
    if (!job.cancelled && !wanted.includes(job.url)) {
      job.cancelled = true;
      job.controller.abort();
    }
    return;
  }
  if (![...plans.values()].some((plan) => plan.playing)) return;
  const next = wanted.find(
    (url) =>
      !tracks.has(url) &&
      !unusable.has(url) &&
      !noRoom.has(url) &&
      (attempts.get(url) || 0) < MAX_ATTEMPTS,
  );
  if (next) download(next);
};

// Runs after the current work, when every player has updated its plan.
function queuePump() {
  if (pumpQueued) return;
  pumpQueued = true;
  Promise.resolve().then(pump);
}

const retryFailed = () => {
  attempts.clear();
  noRoom.clear();
};

const readMode = () =>
  preloadModeFor({
    onLine: navigator.onLine,
    connection: getConnection(),
  });

const listen = () => {
  if (stopListening) return;
  mode = readMode();
  const onNetworkChange = () => {
    const next = readMode();
    if (next === mode) return;
    mode = next;
    retryFailed();
    queuePump();
  };
  const connection = getConnection();
  window.addEventListener("online", onNetworkChange);
  window.addEventListener("offline", onNetworkChange);
  connection?.addEventListener?.("change", onNetworkChange);
  const stopCallListener = onCallBusyChange(queuePump);
  stopListening = () => {
    window.removeEventListener("online", onNetworkChange);
    window.removeEventListener("offline", onNetworkChange);
    connection?.removeEventListener?.("change", onNetworkChange);
    stopCallListener();
    stopListening = null;
    mode = "none";
  };
};

const closeDown = () => {
  stopListening?.();
  pump(); // nothing is wanted any more, so this cancels a running download
  idleTimer = window.setTimeout(() => {
    [...tracks.keys()].forEach(dropTrack);
  }, RELEASE_AFTER_MS);
};

export const setPreloadPlan = (owner, plan) => {
  if (plan) {
    const previous = plans.get(owner);
    if (
      previous?.current !== plan.current ||
      !!previous?.audioOnly !== !!plan.audioOnly
    ) {
      retryFailed();
    }
    plans.set(owner, plan);
    listen();
  } else if (!plans.delete(owner)) {
    return;
  }
  window.clearTimeout(idleTimer);
  if (plans.size > 0) queuePump();
  else idleTimer = window.setTimeout(closeDown, HANDOVER_MS);
};

/** Keeps the tracks after `index` loading while `playing`. */
export const useTrackPreload = ({
  owner,
  playlist,
  index,
  looping,
  enabled,
  playing,
  audioOnly = false,
}) => {
  const current = playlist[index]?.url || "";
  // Compared as text: the list is rebuilt on every library refresh.
  const upcoming = useMemo(
    () => upcomingUrls(playlist, index, looping).join("\n"),
    [playlist, index, looping],
  );

  useEffect(() => {
    setPreloadPlan(
      owner,
      enabled && current
        ? {
            current,
            upcoming: upcoming ? upcoming.split("\n") : [],
            playing: !!playing,
            audioOnly,
          }
        : null,
    );
  }, [owner, current, upcoming, enabled, playing, audioOnly]);

  // Their pictures too: the next track's cover is ready before it starts, also
  // with the screen off.
  const thumbnails = useMemo(
    () =>
      [playlist[index], ...upcomingTracks(playlist, index, looping)]
        .map((item) => item?.thumbnail || "")
        .join("\n"),
    [playlist, index, looping],
  );
  useEffect(() => {
    if (!enabled || !playing) return;
    const [now, next, ...later] = thumbnails.split("\n");
    const wanted = readMode() === "all" ? [now, next, ...later] : [now, next];
    prepareCover(next)
      .then(() => saveThumbnails(wanted))
      .catch(() => {});
  }, [thumbnails, enabled, playing]);

  useEffect(() => () => setPreloadPlan(owner, null), [owner]);
};

/**
 * Source for the media element. Decided once per track and mode: switching to
 * the preloaded copy half-way would interrupt it.
 */
export const usePlayableSrc = (url, trackKey, audioOnly = false) => {
  const [broken, setBroken] = useState({ trackKey, sources: [] });
  // Every track starts afresh: what failed may have been the connection.
  if (broken.trackKey !== trackKey) setBroken({ trackKey, sources: [] });
  const sources = useMemo(
    () => (url ? sourcesFor(url, audioOnly) : []),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [url, trackKey, audioOnly],
  );
  const failed = broken.trackKey === trackKey ? broken.sources : [];
  const src = sources.find((item) => !failed.includes(item)) || url;

  /**
   * Call when the element fails: a broken copy falls back to streaming, and a
   * sound-only stream to the full video.
   */
  const onPlaybackError = useCallback(() => {
    if (!src || src === url) return;
    [url, audioOnlyUrl(url)].forEach((key) => {
      if (tracks.get(key)?.src === src) discardPreloaded(key);
    });
    setBroken((previous) => ({
      trackKey,
      sources:
        previous.trackKey === trackKey ? [...previous.sources, src] : [src],
    }));
  }, [url, src, trackKey]);

  return { src: src || undefined, onPlaybackError };
};
