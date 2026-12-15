// "Repeat playlist" for the Media page and its pop-out: after the last song
// the list starts again from the first one. On unless it is turned off, and
// remembered on this device.
import { useSyncExternalStore } from "react";

export const PLAYER_REPEAT_KEY = "connect.mediaPlayer.repeat";

const read = () => {
  try {
    return window.localStorage.getItem(PLAYER_REPEAT_KEY) !== "off";
  } catch (_) {
    return true;
  }
};

let repeat = null;
const listeners = new Set();

export const getRepeatPlaylist = () => {
  if (repeat === null) repeat = read();
  return repeat;
};

export const setRepeatPlaylist = (next) => {
  const value = !!next;
  if (value === getRepeatPlaylist()) return;
  repeat = value;
  try {
    window.localStorage.setItem(PLAYER_REPEAT_KEY, value ? "on" : "off");
  } catch (_) {}
  listeners.forEach((listener) => listener());
};

const subscribe = (listener) => {
  listeners.add(listener);
  return () => listeners.delete(listener);
};

export const useRepeatPlaylist = () =>
  useSyncExternalStore(subscribe, getRepeatPlaylist);
