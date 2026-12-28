// One list of a profile page (posts, connects, images, videos).
//
// On my own profile the saved copy is shown at once, then replaced by what the
// server says; without internet the saved copy stays, and it is tried again as
// soon as the internet is back. Someone else's profile loads as before.
import { useCallback, useEffect, useRef, useState } from "react";
import { getSessionProfileId } from "../utils/bootCache";
import { isOfflineError, readMyProfile, saveMyProfile } from "./myProfileCache";
import { setSectionOffline } from "./offlineState";

const RETRY_MS = 15000;

/**
 * `load()` resolves the list from the server. Returns the list, whether
 * anything is known yet (`ready`), and whether it could not be loaded for lack
 * of internet with nothing saved (`unavailable`).
 */
const useProfileSection = (part, profileId, load, deps = []) => {
  const own = Boolean(profileId) && String(profileId) === String(getSessionProfileId());
  const [state, setState] = useState({ id: profileId, items: [], ready: false, unavailable: false });
  const loadRef = useRef(load);
  loadRef.current = load;
  // Whose list the items are: only a known list is saved.
  const knownRef = useRef("");

  useEffect(() => {
    if (!profileId) return undefined;
    let active = true;
    let timer = null;
    let offline = false;

    const fetchNow = async () => {
      clearTimeout(timer);
      try {
        const data = await loadRef.current();
        if (!active) return;
        offline = false;
        knownRef.current = String(profileId);
        setState({ id: profileId, items: Array.isArray(data) ? data : [], ready: true, unavailable: false });
        setSectionOffline(part, false);
      } catch (error) {
        console.log(`Could not load ${part}:`, error?.message || error);
        if (!active) return;
        offline = isOfflineError(error);
        const known = knownRef.current === String(profileId);
        setState((current) => ({
          id: profileId,
          items: known ? current.items : [],
          ready: true,
          unavailable: !known && offline,
        }));
        if (own && offline) {
          setSectionOffline(part, true);
          timer = setTimeout(fetchNow, RETRY_MS);
        }
      }
    };

    const start = async () => {
      if (knownRef.current !== String(profileId)) {
        setState({ id: profileId, items: [], ready: false, unavailable: false });
        const saved = own ? await readMyProfile(profileId, part) : null;
        if (!active) return;
        if (Array.isArray(saved)) {
          knownRef.current = String(profileId);
          setState({ id: profileId, items: saved, ready: true, unavailable: false });
        }
      }
      fetchNow();
    };
    const back = () => {
      if (offline) fetchNow();
    };

    start();
    window.addEventListener("online", back);
    return () => {
      active = false;
      clearTimeout(timer);
      window.removeEventListener("online", back);
      setSectionOffline(part, false);
    };
  }, [part, profileId, own, ...deps]);

  useEffect(() => {
    if (!own || !state.ready || state.id !== profileId || knownRef.current !== String(profileId)) return;
    saveMyProfile(profileId, part, state.items);
  }, [own, part, profileId, state]);

  const setItems = useCallback(
    (next) =>
      setState((current) => ({
        ...current,
        items: typeof next === "function" ? next(current.items) : next,
      })),
    [],
  );

  const current = state.id === profileId;
  return {
    items: current ? state.items : [],
    setItems,
    ready: current && state.ready,
    unavailable: current && state.unavailable,
  };
};

export default useProfileSection;
