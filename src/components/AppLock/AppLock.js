// App lock: when it's on (Settings → Account), Connect covers the page until
// the device's own lock (Windows Hello, Touch ID / Face ID, Android screen
// lock) confirms the user: when the site opens and when the tab comes back
// after a while hidden. Off by default.
//
// Calls are never blocked: while a call rings or runs the lock steps aside,
// and comes back once the call ends.
import React, { useCallback, useContext, useEffect, useRef, useState } from "react";
import { AuthContext } from "../../contexts/AuthContext";
import { isCallBusy, onCallBusyChange } from "../../utils/callSession";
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

const AppLock = () => {
  const auth = useContext(AuthContext);
  const signedIn = Boolean(auth?.isAuthenticated);
  const authLoading = Boolean(auth?.loading);
  const [enabled, setEnabled] = useState(getAppLockEnabled);
  const [available, setAvailable] = useState(null);
  const [locked, setLocked] = useState(false);
  const [inCall, setInCall] = useState(isCallBusy);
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
    const stopCalls = onCallBusyChange((busy) => setInCall(Boolean(busy)));
    return () => {
      alive = false;
      unsubscribe();
      stopCalls();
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
  const show = Boolean(enabled && signedIn && locked && !inCall && available !== false);
  if (!show) return null;

  // The prompt needs a click (Safari requires one), so it isn't started
  // automatically.
  return (
    <div className="app-lock" role="dialog" aria-modal="true" aria-label="Connect is locked">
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
