import { useSyncExternalStore } from "react";
import api from "../api/api";

/*
 * The bug button: who gets it, on or off on this device, where it stands, and
 * how to call it. The people are chosen in the admin panel (Settings > Bug
 * button). For them it is on until they hide it; nobody else sees any of it.
 */
const ALLOWED_KEY = "connect_bug_button_for"; // the last account seen on the list
const ON_KEY = "connect_bug_button";
const PLACE_KEY = "connect_bug_button_place";
const ASK_AGAIN_MS = 5 * 60 * 1000;
export const REPORT_REQUEST = "connect:bug-report";

const read = (key) => {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
};
const write = (key, value) => {
  try {
    localStorage.setItem(key, value);
  } catch {
    /* private window */
  }
};

let state = { allowed: false, on: false };
let account = "";
let askedAt = 0;
const listeners = new Set();
const set = (next) => {
  state = { ...state, ...next };
  state.on = state.allowed && read(ON_KEY) !== "0";
  listeners.forEach((listener) => listener());
};
const subscribe = (listener) => {
  listeners.add(listener);
  return () => listeners.delete(listener);
};
const current = () => state;
/** { allowed, on } for the signed-in account. */
export const useReporterState = () => useSyncExternalStore(subscribe, current, current);

export const setBugButtonOn = (on) => {
  write(ON_KEY, on ? "1" : "0");
  set({});
};

/** Asks the server about the signed-in account; without an answer the last one stands. */
export const checkBugAccess = async ({ again = false } = {}) => {
  const asked = account;
  if (!asked || (!again && Date.now() - askedAt < ASK_AGAIN_MS)) return;
  askedAt = Date.now();
  try {
    const { data } = await api.get("/bug-reports/access");
    if (asked !== account || typeof data?.allowed !== "boolean") return;
    if (data.allowed) write(ALLOWED_KEY, asked);
    else if (read(ALLOWED_KEY) === asked) write(ALLOWED_KEY, "");
    set({ allowed: data.allowed });
  } catch {
    if (asked === account) askedAt = 0;
  }
};

export const setReporterAccount = (id) => {
  const next = String(id || "");
  if (next === account) return;
  account = next;
  set({ allowed: Boolean(next) && read(ALLOWED_KEY) === next });
  checkBugAccess({ again: true });
};

/** { side: "left" | "right", y: 0..1 } */
export const buttonPlace = () => {
  try {
    const place = JSON.parse(read(PLACE_KEY));
    if (place && Number.isFinite(place.y)) return { side: place.side === "left" ? "left" : "right", y: place.y };
  } catch {
    /* the default */
  }
  return { side: "right", y: 0.62 };
};
export const keepButtonPlace = (place) => write(PLACE_KEY, JSON.stringify(place));

/** kind: "picture", "video", "file" (with detail.file) or "edit" (with detail.report). */
export const requestBugReport = (kind, detail = {}) =>
  window.dispatchEvent(new CustomEvent(REPORT_REQUEST, { detail: { kind, ...detail } }));
