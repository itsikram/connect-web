/* The bug button: on or off on this device, where it stands, and how to call it. */
const ON_KEY = "connect_bug_button";
const PLACE_KEY = "connect_bug_button_place";
export const REPORTER_CHANGED = "connect:bug-button";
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

export const isBugButtonOn = () => read(ON_KEY) === "1";
export const setBugButtonOn = (on) => {
  write(ON_KEY, on ? "1" : "0");
  window.dispatchEvent(new Event(REPORTER_CHANGED));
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
