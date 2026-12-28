// Whether the profile page is showing saved copies: the browser says it is
// offline, or a request of the page got no answer (Wi-Fi with no internet).
import { useEffect, useState } from "react";

const failed = new Set();
const listeners = new Set();
const tell = () => listeners.forEach((listener) => listener());

export const setSectionOffline = (part, offline) => {
  if (offline === failed.has(part)) return;
  if (offline) failed.add(part);
  else failed.delete(part);
  tell();
};

const offlineNow = () => (typeof navigator !== "undefined" && navigator.onLine === false) || failed.size > 0;

export const useProfileOffline = () => {
  const [offline, setOffline] = useState(offlineNow);
  useEffect(() => {
    const update = () => setOffline(offlineNow());
    listeners.add(update);
    window.addEventListener("online", update);
    window.addEventListener("offline", update);
    update();
    return () => {
      listeners.delete(update);
      window.removeEventListener("online", update);
      window.removeEventListener("offline", update);
    };
  }, []);
  return offline;
};
