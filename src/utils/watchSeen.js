// Tells the server how much of each video was played, so the video feed can
// show a played video lower next time and learn what the person likes to
// watch (POST /feed/watch-seen).
//
// Reports are gathered and sent a few at a time: one request for several
// videos, never one per pause.
import { useEffect } from "react";
import api from "../api/api";

const SEND_AFTER_MS = 8000;
const SEND_AT = 5;
const MAX_KEPT = 50;
/** Less than this was played: nothing worth telling. */
const MIN_SECONDS = 0.5;
/** Two "timeupdate" events are never this far apart while a video plays. */
const MAX_STEP = 1.5;

const waiting = new Map();
let timer = null;

const clearTimer = () => {
  if (timer) clearTimeout(timer);
  timer = null;
};

/** Sends what is waiting now. Never throws: watch time is not worth an error. */
export const flushWatchViews = () => {
  clearTimer();
  if (!waiting.size) return Promise.resolve();
  const views = [...waiting.values()];
  waiting.clear();
  return api.post("/feed/watch-seen", { views }).catch(() => {});
};

/** Adds one video's numbers; the best of several reports for a video is kept. */
export const reportWatchView = ({ watchId, seconds, percent }) => {
  if (!watchId || !(seconds >= MIN_SECONDS)) return;
  const before = waiting.get(watchId);
  waiting.set(watchId, {
    watchId,
    seconds: Math.round(Math.max(before?.seconds || 0, seconds)),
    percent: Math.round(Math.max(before?.percent || 0, Math.min(100, percent || 0))),
  });
  if (waiting.size >= SEND_AT || waiting.size > MAX_KEPT) {
    flushWatchViews();
  } else if (!timer) {
    timer = setTimeout(flushWatchViews, SEND_AFTER_MS);
  }
};

/** Counts the seconds a <video> really played (seeking and stalls left out). */
export const createPlayMeter = () => {
  let played = 0;
  let last = null;
  let furthest = 0;
  let told = 0;
  return {
    tick(video) {
      if (!video) return;
      const at = Number(video.currentTime) || 0;
      if (last !== null && !video.paused && !video.seeking) {
        const step = at - last;
        if (step > 0 && step < MAX_STEP) played += step;
      }
      last = at;
      const length = Number(video.duration);
      if (length > 0 && Number.isFinite(length)) furthest = Math.max(furthest, (at / length) * 100);
    },
    /** The view to report, or null when nothing new was played since the last one. */
    take() {
      if (played < MIN_SECONDS || played - told < MIN_SECONDS) return null;
      told = played;
      return { seconds: played, percent: Math.min(100, furthest) };
    },
  };
};

/**
 * Reports the play time of the <video> in `videoRef` as video `watchId`.
 * `again` is anything that changes when the element is replaced (its URL).
 */
export const useWatchTime = (videoRef, watchId, { enabled = true, again } = {}) => {
  useEffect(() => {
    const video = videoRef?.current;
    if (!enabled || !watchId || !video) return undefined;
    const meter = createPlayMeter();
    const tick = () => meter.tick(video);
    const tell = () => {
      meter.tick(video);
      const view = meter.take();
      if (view) reportWatchView({ watchId, ...view });
    };
    const leaving = () => {
      tell();
      flushWatchViews();
    };
    const hidden = () => {
      if (document.hidden) leaving();
    };
    video.addEventListener("timeupdate", tick);
    video.addEventListener("pause", tell);
    video.addEventListener("ended", tell);
    window.addEventListener("pagehide", leaving);
    document.addEventListener("visibilitychange", hidden);
    return () => {
      video.removeEventListener("timeupdate", tick);
      video.removeEventListener("pause", tell);
      video.removeEventListener("ended", tell);
      window.removeEventListener("pagehide", leaving);
      document.removeEventListener("visibilitychange", hidden);
      tell();
    };
  }, [videoRef, watchId, enabled, again]);
};

/** For tests: forget what is waiting. */
export const resetWatchViews = () => {
  clearTimer();
  waiting.clear();
};
