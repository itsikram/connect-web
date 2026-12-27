// App lock: when it's on (Settings → Account), Connect covers the page until
// the device's own lock (Windows Hello, Touch ID / Face ID, Android screen
// lock) confirms the user: when the site opens and when the tab comes back
// after a while hidden. Off by default.
//
// Calls are never blocked: the call screen lies on top of the cover, without
// its button back to the page (AppLock.css).
import React, { useCallback, useContext, useEffect, useRef, useState } from "react";
import { AuthContext } from "../../contexts/AuthContext";
import {
  getAppLockEnabled,
  isDeviceUnlockAvailable,
  requireDeviceUnlock,
  subscribeAppLock,
} from "../../utils/deviceUnlock";
import { isUnlockedSwitch } from "../../utils/accountNotice";
import "./AppLock.css";

// Coming back sooner than this doesn't lock again.
export const APP_LOCK_GRACE_MS = 2 * 60 * 1000;

// The cover itself, and what belongs to a call. AppLock.css lifts the same
// parts above the cover.
const USABLE_WHILE_LOCKED =
  ".app-lock, .cs-root, .minimized-call-bar, .ssr-layer, .crec-ask-backdrop";

const AppLock = () => {
  const auth = useContext(AuthContext);
  const signedIn = Boolean(auth?.isAuthenticated);
  const authLoading = Boolean(auth?.loading);
  const [enabled, setEnabled] = useState(getAppLockEnabled);
  const [available, setAvailable] = useState(null);
  const [locked, setLocked] = useState(false);
  const [unlocking, setUnlocking] = useState(false);
  const [error, setError] = useState("");
  const hiddenAt = useRef(null);
  // Switching accounts loads the page again; whoever did it was already past
  // this lock.
  const lockedOnce = useRef(isUnlockedSwitch());

  useEffect(() => {
    let alive = true;
    isDeviceUnlockAvailable().then((value) => alive && setAvailable(value));
    const unsubscribe = subscribeAppLock((value) => {
      setEnabled(value);
      // Turning it on doesn't lock the page the user is on.
      if (!value) setLocked(false);
    });
    return () => {
      alive = false;
      unsubscribe();
    };
  }, []);

  // Someone who just signed in has already proved who they are.
  useEffect(() => {
    if (!authLoading && !signedIn) lockedOnce.current = true;
  }, [authLoading, signedIn]);

  useEffect(() => {
    if (enabled && signedIn && !lockedOnce.current) {
      lockedOnce.current = true;
      setLocked(true);
    }
    if (!signedIn) setLocked(false);
  }, [enabled, signedIn]);

  useEffect(() => {
    const onVisibility = () => {
      if (document.visibilityState === "hidden") {
        if (hiddenAt.current == null) hiddenAt.current = Date.now();
        return;
      }
      const since = hiddenAt.current;
      hiddenAt.current = null;
      if (since != null && Date.now() - since >= APP_LOCK_GRACE_MS) setLocked(true);
    };
    document.addEventListener("visibilitychange", onVisibility);
    return () => document.removeEventListener("visibilitychange", onVisibility);
  }, []);

  const unlock = useCallback(async () => {
    setUnlocking(true);
    setError("");
    try {
      await requireDeviceUnlock();
      setLocked(false);
    } catch (e) {
      if (e?.code !== "cancelled") setError(e?.message || "Couldn't unlock");
    } finally {
      setUnlocking(false);
    }
  }, []);

  // A browser or device without a device lock has nothing to ask for.
  const show = Boolean(enabled && signedIn && locked && available !== false);

  // Behind the cover nothing can be used either: no Tab, no typing, no copying.
  const cover = useRef(null);
  useEffect(() => {
    if (!show) return undefined;
    const page = document.documentElement;
    page.classList.add("app-locked");
    const keepFocus = ({ target }) => {
      if (target?.closest?.(USABLE_WHILE_LOCKED)) return;
      target?.blur?.();
      cover.current?.querySelector("button")?.focus();
    };
    keepFocus({ target: document.activeElement });
    document.addEventListener("focusin", keepFocus);
    return () => {
      page.classList.remove("app-locked");
      document.removeEventListener("focusin", keepFocus);
    };
  }, [show]);

  if (!show) return null;

  // The prompt needs a click (Safari requires one), so it isn't started
  // automatically.
  return (
    <div ref={cover} className="app-lock" role="dialog" aria-modal="true" aria-label="Connect is locked">
      <div className="app-lock-card">
        <span className="app-lock-badge" aria-hidden="true">
          <i className="fas fa-lock"></i>
        </span>
        <h2 className="app-lock-title">Connect is locked</h2>
        <p className="app-lock-body">
          Use Windows Hello, Touch ID, your fingerprint or your device PIN to continue.
        </p>
        {error ? <p className="app-lock-error">{error}</p> : null}
        <button
          type="button"
          className="app-lock-button"
          onClick={unlock}
          disabled={unlocking || available == null}
          autoFocus
        >
          {unlocking ? "Waiting for your device…" : "Unlock"}
        </button>
      </div>
    </div>
  );
};

export default AppLock;
