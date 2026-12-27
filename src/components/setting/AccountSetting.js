import React, { useCallback, useState, useEffect, useRef, useContext } from "react";
import { useDispatch, useSelector } from "react-redux";
import api, { invalidateGetCache } from "../../api/api";
import { showSuccessToast, showErrorToast } from "../../utils/toastUtils";
import { getProfileSuccess } from "../../services/actions/profileActions";
import FaceCapture from "../face/FaceCapture";
import AccountsCard from "./AccountsCard";
import { AuthContext } from "../../contexts/AuthContext";
import {
  getUserFromStorage,
  setUserInStorage,
} from "../../utils/storageUtils";
import { sessionIds } from "../../utils/accountVault";
import { rememberFaceDevice } from "../../utils/faceDevices";
import webNotificationService from "../../services/webNotificationService";
import { SettingCard, SettingRow, SwitchRow, TextRow } from "./settingUi";
import {
  confirmWithDeviceLock,
  getAppLockEnabled,
  getDeviceLockEnabled,
  isDeviceUnlockAvailable,
  setAppLockEnabled,
  setDeviceLockEnabled,
  subscribeAppLock,
} from "../../utils/deviceUnlock";

const getProfileEmail = (profile) => {
  const user = profile?.user;
  if (!user || typeof user === "string") return "";
  return user.email || "";
};

const isValidEmail = (email) =>
  /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(String(email || "").trim());

const NO_PASSWORDS = { currentPassword: "", newPassword: "", confirmPassword: "" };
const MIN_PASSWORD_LENGTH = 6;
// The server wants to see the owner before it changes the email or deletes the
// account: the password, or a sign-in a few minutes ago.
const OWNER_TIP =
  "Shows that it's you. If you sign in with Google and never made a password, leave this empty.";

const AccountSetting = () => {
  const dispatch = useDispatch();
  const myProfile = useSelector((state) => state.profile);
  const { user, updateUser, logout } = useContext(AuthContext);
  const currentEmail = getProfileEmail(myProfile);
  const emailFetchAttempted = useRef(false);
  const [email, setEmail] = useState(currentEmail);
  const [isSavingEmail, setIsSavingEmail] = useState(false);
  // One form at a time: "email", "password" or "delete".
  const [openForm, setOpenForm] = useState("");
  const [passwords, setPasswords] = useState(NO_PASSWORDS);
  const [showPasswords, setShowPasswords] = useState(false);
  const [isSavingPassword, setIsSavingPassword] = useState(false);
  const [isDeleting, setIsDeleting] = useState(false);
  const [isRegisteringFace, setIsRegisteringFace] = useState(false);
  const [isFaceRegistered, setIsFaceRegistered] = useState(
    Boolean(myProfile?.user?.faceLoginEnabled || user?.faceLoginEnabled),
  );
  const [showFaceCapture, setShowFaceCapture] = useState(false);
  const [isRemovingFace, setIsRemovingFace] = useState(false);

  useEffect(() => {
    if (openForm !== "email") setEmail(currentEmail);
  }, [currentEmail, openForm]);

  const showForm = (name) => {
    setOpenForm(name);
    setShowPasswords(false);
    setPasswords(NO_PASSWORDS);
  };

  useEffect(() => {
    setIsFaceRegistered(
      Boolean(myProfile?.user?.faceLoginEnabled || user?.faceLoginEnabled),
    );
  }, [myProfile?.user?.faceLoginEnabled, user?.faceLoginEnabled]);

  useEffect(() => {
    const profileId =
      myProfile?._id ||
      (typeof user?.profile === "string" ? user.profile : user?.profile?._id);
    if (!profileId || emailFetchAttempted.current) return;
    emailFetchAttempted.current = true;

    let cancelled = false;
    (async () => {
      try {
        invalidateGetCache("/profile");
        const response = await api.get("/profile", {
          params: { profileId, _ts: Date.now() },
        });
        const profileData = response.data?.profile || response.data;
        if (!cancelled && profileData) {
          setIsFaceRegistered(
            Boolean(profileData?.user?.faceLoginEnabled || user?.faceLoginEnabled),
          );
          dispatch(getProfileSuccess(profileData));
        }
      } catch (error) {
        console.error("Error loading account email:", error);
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [currentEmail, dispatch, myProfile?._id, user?.faceLoginEnabled, user?.profile]);

  const applyFaceLogin = useCallback(
    (faceLoginEnabled, faceDevice) => {
      setIsFaceRegistered(faceLoginEnabled);
      updateUser({ faceLoginEnabled });
      rememberFaceDevice(sessionIds(user).userId, faceDevice);
      setShowFaceCapture(false);
      dispatch(
        getProfileSuccess({ ...myProfile, user: { ...(myProfile?.user || {}), faceLoginEnabled } }),
      );
    },
    [dispatch, myProfile, updateUser, user],
  );

  const applyEmailToProfile = useCallback(
    (email, authPayload) => {
      dispatch(
        getProfileSuccess({
          ...myProfile,
          user: {
            ...(typeof myProfile?.user === "object" ? myProfile.user : {}),
            email,
          },
        }),
      );

      const storedUser = getUserFromStorage() || {};
      setUserInStorage({
        ...storedUser,
        email,
        ...(authPayload?.accessToken
          ? { accessToken: authPayload.accessToken }
          : {}),
      });
    },
    [dispatch, myProfile],
  );

  const handleFaceCapture = useCallback(async (frames) => {
    setIsRegisteringFace(true);
    try {
      // A failed face/liveness check must not be mistaken for an expired app
      // session by the global 401 interceptor.
      const res = await api.post(
        "auth/face/register",
        { frames },
        // The face service can need extra time right after being idle.
        { skipAuthRefresh: true, timeout: 90000 },
      );
      applyFaceLogin(true, res.data?.faceDevice);
      showSuccessToast("Face login registered successfully");
      return { success: true };
    } catch (error) {
      // Say what actually went wrong instead of blaming the capture.
      const status = error?.response?.status;
      const message =
        error?.response?.data?.message ||
        (!error?.response
          ? "Couldn't reach the server. Check your internet connection and try again."
          : `Face registration failed on the server (error ${status}). Please try again in a moment.`);
      const code = error?.response?.data?.code;
      // The camera panel shows blink / framing problems and retries them
      // itself; a toast on top of that is noise.
      if (code !== "liveness_failed" && code !== "no_face") showErrorToast(message);
      // Lets the camera panel show the reason and a retry in place.
      return { success: false, error: message, code };
    } finally {
      setIsRegisteringFace(false);
    }
  }, [applyFaceLogin]);

  const toggleFaceCapture = useCallback(async () => {
    if (showFaceCapture) {
      setShowFaceCapture(false);
      return;
    }
    if (await confirmWithDeviceLock(showErrorToast)) setShowFaceCapture(true);
  }, [showFaceCapture]);

  const [appLockOn, setAppLockOn] = useState(getAppLockEnabled);
  const [appLockAvailable, setAppLockAvailable] = useState(false);
  const [appLockBusy, setAppLockBusy] = useState(false);
  useEffect(() => {
    let alive = true;
    isDeviceUnlockAvailable().then((value) => alive && setAppLockAvailable(value));
    const unsubscribe = subscribeAppLock(setAppLockOn);
    return () => {
      alive = false;
      unsubscribe();
    };
  }, []);

  const [deviceLockOn, setDeviceLockOn] = useState(getDeviceLockEnabled);
  const handleDeviceLockToggle = async (next) => {
    if (appLockBusy) return;
    setAppLockBusy(true);
    try {
      await setDeviceLockEnabled(next);
      setDeviceLockOn(next);
      showSuccessToast(
        next ? "Connect uses this device's lock" : "Connect no longer uses this device's lock in this browser",
      );
    } catch (error) {
      if (error?.code !== "cancelled") {
        showErrorToast(error?.message || "Couldn't verify it's you on this device");
      }
    } finally {
      setAppLockBusy(false);
    }
  };

  const handleAppLockToggle = useCallback(async (next) => {
    if (appLockBusy) return;
    setAppLockBusy(true);
    try {
      if (await confirmWithDeviceLock(showErrorToast)) {
        setAppLockEnabled(next);
        showSuccessToast(next ? "App lock is on" : "App lock is off");
      }
    } finally {
      setAppLockBusy(false);
    }
  }, [appLockBusy]);

  const handleRemoveFace = useCallback(async () => {
    if (!window.confirm("Remove face login from this account?")) return;
    if (!(await confirmWithDeviceLock(showErrorToast))) return;
    setIsRemovingFace(true);
    try {
      await api.post("auth/face/remove", {}, { skipAuthRefresh: true });
      applyFaceLogin(false);
      showSuccessToast("Face login removed");
    } catch (error) {
      showErrorToast(error?.response?.data?.message || "Could not remove face login");
    } finally {
      setIsRemovingFace(false);
    }
  }, [applyFaceLogin]);

  const saveEmail = async (event) => {
    event.preventDefault();
    const nextEmail = email.trim().toLowerCase();
    if (nextEmail === currentEmail.toLowerCase()) {
      showForm("");
      return;
    }
    if (!isValidEmail(nextEmail)) {
      showErrorToast("Please enter a valid email address");
      return;
    }
    if (!(await confirmWithDeviceLock(showErrorToast))) return;

    setIsSavingEmail(true);
    try {
      const res = await api.post("auth/changeEmail", {
        email: nextEmail,
        currentPassword: passwords.currentPassword,
      });
      const savedEmail = res.data?.email || nextEmail;
      applyEmailToProfile(savedEmail, res.data);
      showForm("");
      showSuccessToast("Email changed");
    } catch (error) {
      console.error("Change email error:", error);
      showErrorToast(error?.response?.data?.message || "Your email didn't change. Please try again.");
    } finally {
      setIsSavingEmail(false);
    }
  };

  const savePassword = async (event) => {
    event.preventDefault();
    const { currentPassword, newPassword, confirmPassword } = passwords;
    if (!currentPassword || !newPassword || !confirmPassword) {
      showErrorToast("Please fill in all three password boxes");
      return;
    }
    if (newPassword.length < MIN_PASSWORD_LENGTH) {
      showErrorToast(`The new password needs at least ${MIN_PASSWORD_LENGTH} characters`);
      return;
    }
    if (newPassword !== confirmPassword) {
      showErrorToast("The two new passwords are not the same");
      return;
    }
    if (!(await confirmWithDeviceLock(showErrorToast))) return;

    setIsSavingPassword(true);
    try {
      // `pushAgain`: messages and calls stop on every device, this one registers again.
      const res = await api.post("auth/changePass", { ...passwords, pushAgain: true });
      // Only the token changes; keep the rest of the stored session.
      if (res.data?.accessToken) updateUser({ accessToken: res.data.accessToken });
      const profileId = myProfile?._id || sessionIds(user).profileId;
      webNotificationService.registerAgain(profileId, api).catch(() => {});
      const faceWasOn = isFaceRegistered;
      if (res.data?.faceLoginEnabled === false) applyFaceLogin(false);
      showForm("");
      showSuccessToast(
        faceWasOn && res.data?.faceLoginEnabled === false
          ? "Password changed. Set up face login again if you want to keep using it."
          : "Password changed",
      );
    } catch (error) {
      console.error("Change password error:", error);
      showErrorToast(error?.response?.data?.message || "Your password didn't change. Please try again.");
    } finally {
      setIsSavingPassword(false);
    }
  };

  const deleteAccount = async (e) => {
    e.preventDefault();
    if (!(await confirmWithDeviceLock(showErrorToast))) return;

    setIsDeleting(true);
    try {
      const deletedAccountRes = await api.post("auth/delete", { currentPassword: passwords.currentPassword });
      if (deletedAccountRes.status === 200) {
        showSuccessToast(deletedAccountRes.data.message || "Account deleted");
        if (!logout()?.switchedTo) window.location.href = "/";
      }
    } catch (error) {
      console.error("Delete account error:", error);
      showErrorToast(
        error?.response?.data?.message || "Failed to delete account",
      );
    } finally {
      setIsDeleting(false);
    }
  };

  const passwordRow = (id, label, autoComplete, tip) => (
    <TextRow
      id={id}
      label={label}
      tip={tip}
      type={showPasswords ? "text" : "password"}
      value={passwords[id]}
      autoComplete={autoComplete}
      data-voice-input="false"
      onChange={(event) => setPasswords((prev) => ({ ...prev, [id]: event.target.value }))}
    />
  );
  const ownerRow = () => passwordRow("currentPassword", "Current password", "current-password", OWNER_TIP);

  const faceBusy = isRegisteringFace || isRemovingFace;

  return (
    <>
      <AccountsCard />

      <SettingCard title="Sign in">
        {openForm === "email" ? (
          <form className="set-form" onSubmit={saveEmail}>
            <TextRow
              id="userEmail"
              label="New email"
              tip="You sign in with this address, and password resets go there."
              type="email"
              value={email}
              autoComplete="email"
              autoFocus
              data-voice-input="false"
              onChange={(event) => setEmail(event.target.value)}
            />
            {ownerRow()}
            <span className="set-btn-group">
              <button type="button" className="set-btn" onClick={() => showForm("")} disabled={isSavingEmail}>
                Cancel
              </button>
              <button type="submit" className="set-btn primary" disabled={isSavingEmail}>
                {isSavingEmail ? "Saving…" : "Save email"}
              </button>
            </span>
          </form>
        ) : (
          <SettingRow
            inputId="emailRow"
            label="Email"
            tip="You sign in with this address, and password resets go there."
            note={currentEmail || "Not set"}
            plain
          >
            <button type="button" className="set-btn" aria-label="Change email" onClick={() => showForm("email")}>
              Change
            </button>
          </SettingRow>
        )}

        {openForm === "password" ? (
          <form className="set-form" onSubmit={savePassword}>
            {passwordRow("currentPassword", "Current password", "current-password")}
            {passwordRow(
              "newPassword",
              "New password",
              "new-password",
              `At least ${MIN_PASSWORD_LENGTH} characters. A few words together are easy to remember and hard to guess.`,
            )}
            {passwordRow("confirmPassword", "New password again", "new-password")}
            <SwitchRow id="showPasswords" label="Show passwords" checked={showPasswords} onChange={setShowPasswords} />
            <span className="set-btn-group">
              <button type="button" className="set-btn" onClick={() => showForm("")} disabled={isSavingPassword}>
                Cancel
              </button>
              <button type="submit" className="set-btn primary" disabled={isSavingPassword}>
                {isSavingPassword ? "Saving…" : "Save password"}
              </button>
            </span>
          </form>
        ) : (
          <SettingRow
            inputId="passwordRow"
            label="Password"
            tip="You need your current password to change it. If you forgot it, sign out and choose Forgot password."
            plain
          >
            <button type="button" className="set-btn" aria-label="Change password" onClick={() => showForm("password")}>
              Change
            </button>
          </SettingRow>
        )}

        <SettingRow
          inputId="faceLogin"
          label="Face login"
          tip="Sign in by looking at your camera instead of typing a password. One face works for one Connect account only."
          plain
        >
          <span className="set-btn-group">
            {isFaceRegistered && !showFaceCapture ? (
              <button type="button" className="set-btn" aria-label="Remove face login" onClick={handleRemoveFace} disabled={faceBusy}>
                {isRemovingFace ? "Removing…" : "Remove"}
              </button>
            ) : null}
            <button type="button" className="set-btn" onClick={toggleFaceCapture} disabled={faceBusy}>
              {showFaceCapture ? "Close camera" : isFaceRegistered ? "Scan again" : "Set up"}
            </button>
          </span>
        </SettingRow>
        {showFaceCapture ? (
          <div className="set-face">
            <FaceCapture
              mode="register"
              onCapture={handleFaceCapture}
              disabled={faceBusy}
              actionLabel={isFaceRegistered ? "Update my face" : "Register my face"}
            />
          </div>
        ) : null}
      </SettingCard>

      <SettingCard id="deviceCard" title="This device">
        {appLockAvailable ? (
          <SwitchRow
            id="device-lock-toggle"
            label="Use this device's lock"
            tip="Asks for your fingerprint, face or PIN before secure messages and account changes. Websites can only do this through your browser's own passkey window. The Connect app for Android goes straight to your fingerprint. Turn this off to skip that window in this browser."
            checked={deviceLockOn}
            disabled={appLockBusy}
            onChange={handleDeviceLockToggle}
          />
        ) : null}
        <SwitchRow
          id="app-lock-toggle"
          label="Lock Connect"
          tip={
            !appLockAvailable
              ? "This browser has no fingerprint, face or PIN lock that Connect can use, so this can't be turned on here."
              : deviceLockOn
                ? "Connect asks for this device's own lock (fingerprint, face or PIN) each time it opens."
                : "Turn on “Use this device's lock” first."
          }
          checked={appLockOn}
          disabled={!appLockAvailable || !deviceLockOn || appLockBusy}
          onChange={handleAppLockToggle}
        />
      </SettingCard>

      <SettingCard danger>
        <SettingRow
          inputId="deleteAccount"
          label="Delete account"
          tip="Removes your profile, posts and chats for good. This can't be undone."
          note={openForm === "delete" ? "Your profile, posts and chats will be gone for good." : ""}
          plain
        >
          {openForm === "delete" ? null : (
            <button type="button" className="set-btn danger" aria-describedby="deleteAccount-tip" onClick={() => showForm("delete")}>
              Delete
            </button>
          )}
        </SettingRow>
        {openForm === "delete" ? (
          <form className="set-form" onSubmit={deleteAccount}>
            {ownerRow()}
            <span className="set-btn-group">
              <button type="button" className="set-btn" onClick={() => showForm("")} disabled={isDeleting}>
                Cancel
              </button>
              <button type="submit" className="set-btn danger" disabled={isDeleting}>
                {isDeleting ? "Deleting…" : "Delete my account"}
              </button>
            </span>
          </form>
        ) : null}
      </SettingCard>
    </>
  );
};

export default AccountSetting;
