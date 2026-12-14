// Media player mode: "video", or "audio" with the cover art in its place.
// Shared by the Media page and its pop-out, and remembered on this device.
import { useSyncExternalStore } from "react";

export const PLAYER_MODE_KEY = "connect.mediaPlayer.mode";

const read = () => {
  try {
    return window.localStorage.getItem(PLAYER_MODE_KEY) === "audio" ? "audio" : "video";
  } catch (_) {
    return "video";
  }
};

let mode = null;
const listeners = new Set();

export const getPlayerMode = () => {
  if (mode === null) mode = read();
  return mode;
};

export const setPlayerMode = (next) => {
  const value = next === "audio" ? "audio" : "video";
  if (value === getPlayerMode()) return;
  mode = value;
  try {
    window.localStorage.setItem(PLAYER_MODE_KEY, value);
  } catch (_) {}
  listeners.forEach((listener) => listener());
};

const subscribe = (listener) => {
  listeners.add(listener);
  return () => listeners.delete(listener);
};

export const usePlayerMode = () => useSyncExternalStore(subscribe, getPlayerMode);
