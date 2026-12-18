// Ask for the device's own lock (Windows Hello, Touch ID / Face ID, Android
// fingerprint or screen lock) before showing something private.
//
// Uses a WebAuthn platform credential that lives only on this device; the
// browser shows its native prompt and we check that the user was verified
// (UV flag). This is a local gate: it proves someone unlocked *this device*,
// it is not a sign-in and nothing is sent to the server. A web page has no
// other way to reach the fingerprint or face reader (the phone app uses the
// phone's own prompt), so whoever dislikes the browser's window can turn the
// lock off for this browser in Settings → Account.
//
// When the browser or device has no platform authenticator (e.g. most Linux
// desktops, insecure origins) there is nothing to check against, so the call
// resolves true and the app behaves as it did before.

const STORAGE_KEY = "connect.deviceUnlock.credentialId";
const FAILS_KEY = "connect.deviceUnlock.fails";
// After this many failed checks in a row the saved credential is treated as
// gone (removed from the device) and a new one is set up on the next try.
const MAX_FAILS = 2;
const UV_FLAG = 0x04;
// "Use this device's lock" (Settings → Account), on unless turned off here.
const OFF_KEY = "connect.deviceUnlock.off";

export class DeviceUnlockError extends Error {
  constructor(code, message) {
    super(message);
    this.name = "DeviceUnlockError";
    this.code = code; // "cancelled" | "failed"
  }
}

const storage = {
  get(key) {
    try {
      return window.localStorage.getItem(key);
    } catch {
      return null;
    }
  },
  set(key, value) {
    try {
      window.localStorage.setItem(key, value);
    } catch {
      /* private mode: the gate still works, it just re-registers */
    }
  },
  remove(key) {
    try {
      window.localStorage.removeItem(key);
    } catch {
      /* ignore */
    }
  },
};

const toBase64Url = (buffer) => {
  const bytes = new Uint8Array(buffer);
  let binary = "";
  for (let i = 0; i < bytes.length; i += 1) binary += String.fromCharCode(bytes[i]);
  return window.btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
};

const fromBase64Url = (value) => {
  const base64 = String(value).replace(/-/g, "+").replace(/_/g, "/");
  const binary = window.atob(base64 + "===".slice((base64.length + 3) % 4));
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) bytes[i] = binary.charCodeAt(i);
  return bytes;
};

const randomBytes = (length) => {
  const bytes = new Uint8Array(length);
  window.crypto.getRandomValues(bytes);
  return bytes;
};

// authenticatorData: rpIdHash (32 bytes) then the flags byte.
const userVerified = (authenticatorData) => {
  if (!authenticatorData) return false;
  const bytes = new Uint8Array(authenticatorData);
  return bytes.length > 32 && (bytes[32] & UV_FLAG) === UV_FLAG;
};

// Remembered once it is yes, so the prompt opens without asking the browser
// again first. A no is asked again: a lock can be added at any time.
let knownAvailable = false;

/** True when this browser can show a device-lock prompt. */
export const isDeviceUnlockAvailable = async () => {
  if (knownAvailable) return true;
  try {
    if (typeof window === "undefined" || !window.isSecureContext) return false;
    const PKC = window.PublicKeyCredential;
    if (!PKC || typeof PKC.isUserVerifyingPlatformAuthenticatorAvailable !== "function") {
      return false;
    }
    if (!navigator.credentials?.create || !navigator.credentials?.get) return false;
    knownAvailable = Boolean(await PKC.isUserVerifyingPlatformAuthenticatorAvailable());
    return knownAvailable;
  } catch {
    return false;
  }
};

const register = async () => {
  const credential = await navigator.credentials.create({
    publicKey: {
      challenge: randomBytes(32),
      rp: { name: "Connect" },
      user: {
        id: randomBytes(16),
        name: "Connect device lock",
        displayName: "Connect device lock",
      },
      pubKeyCredParams: [
        { type: "public-key", alg: -7 },
        { type: "public-key", alg: -257 },
      ],
      authenticatorSelection: {
        authenticatorAttachment: "platform",
        userVerification: "required",
        residentKey: "discouraged",
      },
      // This device's own reader; no choosing between phones and USB keys.
      hints: ["client-device"],
      attestation: "none",
      timeout: 60000,
    },
  });
  if (!credential) throw new DeviceUnlockError("cancelled", "Device unlock was cancelled");
  // Browsers without getAuthenticatorData() still enforced
  // userVerification "required" for a platform authenticator.
  const authData = credential.response?.getAuthenticatorData?.();
  if (authData && !userVerified(authData)) {
    throw new DeviceUnlockError("failed", "Your device didn't confirm it was you");
  }
  storage.set(STORAGE_KEY, toBase64Url(credential.rawId));
};

const verify = async (credentialId) => {
  const assertion = await navigator.credentials.get({
    publicKey: {
      challenge: randomBytes(32),
      allowCredentials: [
        { type: "public-key", id: fromBase64Url(credentialId), transports: ["internal"] },
      ],
      userVerification: "required",
      hints: ["client-device"],
      timeout: 60000,
    },
  });
  if (!assertion) throw new DeviceUnlockError("cancelled", "Device unlock was cancelled");
  if (!userVerified(assertion.response?.authenticatorData)) {
    throw new DeviceUnlockError("failed", "Your device didn't confirm it was you");
  }
};

export const getDeviceLockEnabled = () => storage.get(OFF_KEY) !== "1";

// One unlock covers the next few secure actions, as in the app. Leaving the
// page ends it.
let lastUnlockAt = 0;
export const forgetRecentUnlock = () => {
  lastUnlockAt = 0;
};
if (typeof document !== "undefined") {
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "hidden") forgetRecentUnlock();
  });
}

/**
 * Resolves true once the device owner is verified (or when the device has no
 * lock to check, or its lock is turned off for this browser). Rejects with
 * DeviceUnlockError when the prompt is cancelled or fails. `reuseWithinMs`
 * skips the prompt when the user unlocked that recently on this page.
 */
export const requireDeviceUnlock = async ({ reuseWithinMs = 0 } = {}) => {
  if (!getDeviceLockEnabled()) return true;
  if (reuseWithinMs > 0 && Date.now() - lastUnlockAt < reuseWithinMs) return true;
  return askDevice();
};

let pending = null;

/** The prompt itself. Concurrent calls share one. */
const askDevice = () => {
  if (pending) return pending;
  pending = (async () => {
    if (!(await isDeviceUnlockAvailable())) return true;
    const saved = storage.get(STORAGE_KEY);
    try {
      if (saved) await verify(saved);
      else await register();
      storage.remove(FAILS_KEY);
      lastUnlockAt = Date.now();
      return true;
    } catch (error) {
      if (saved) {
        const fails = Number(storage.get(FAILS_KEY) || 0) + 1;
        if (fails >= MAX_FAILS) {
          storage.remove(STORAGE_KEY);
          storage.remove(FAILS_KEY);
        } else {
          storage.set(FAILS_KEY, String(fails));
        }
      }
      if (error instanceof DeviceUnlockError) throw error;
      const cancelled = error?.name === "NotAllowedError" || error?.name === "AbortError";
      throw new DeviceUnlockError(
        cancelled ? "cancelled" : "failed",
        cancelled ? "Device unlock was cancelled" : "Couldn't use your device's lock",
      );
    }
  })().finally(() => {
    pending = null;
  });
  return pending;
};

/**
 * For sensitive actions: asks for the device lock and resolves whether the
 * action may go ahead. A dismissed prompt resolves false quietly; any other
 * failure is shown as a toast-style message through onError.
 */
export const confirmWithDeviceLock = async (onError) => {
  try {
    await requireDeviceUnlock();
    return true;
  } catch (error) {
    if (error?.code !== "cancelled") {
      onError?.(error?.message || "Couldn't verify it's you on this device");
    }
    return false;
  }
};

// "Lock Connect with this device's lock" (Settings → Account). Kept in this
// browser only: the device lock belongs to the device, not the account.
const APP_LOCK_KEY = "connect.appLock.enabled";
const appLockListeners = new Set();

export const getAppLockEnabled = () => storage.get(APP_LOCK_KEY) === "1";

export const setAppLockEnabled = (enabled) => {
  if (enabled) storage.set(APP_LOCK_KEY, "1");
  else storage.remove(APP_LOCK_KEY);
  appLockListeners.forEach((listener) => listener(Boolean(enabled)));
};

/**
 * Turns the device lock on or off for this browser, after asking for it: only
 * its owner may stop it, and turning it on shows that it works. Off also turns
 * off the app lock, which has nothing left to ask for.
 */
export const setDeviceLockEnabled = async (enabled) => {
  await askDevice();
  if (enabled) storage.remove(OFF_KEY);
  else {
    storage.set(OFF_KEY, "1");
    forgetRecentUnlock();
    if (getAppLockEnabled()) setAppLockEnabled(false);
  }
};

export const subscribeAppLock = (listener) => {
  appLockListeners.add(listener);
  return () => appLockListeners.delete(listener);
};
