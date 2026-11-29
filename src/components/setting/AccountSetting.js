import React, { useCallback, useState, useEffect, useRef, useContext } from "react";
import { useDispatch, useSelector } from "react-redux";
import api, { invalidateGetCache } from "../../api/api";
import { showSuccessToast, showErrorToast } from "../../utils/toastUtils";
import { getProfileSuccess } from "../../services/actions/profileActions";
import FaceCapture from "../face/FaceCapture";
import { AuthContext } from "../../contexts/AuthContext";
import {
  getUserFromStorage,
  setUserInStorage,
} from "../../utils/storageUtils";
import { refuseIfCallBusy } from "../../utils/callSession";
import {
  confirmWithDeviceLock,
  getAppLockEnabled,
  isDeviceUnlockAvailable,
  setAppLockEnabled,
  subscribeAppLock,
} from "../../utils/deviceUnlock";

const getProfileEmail = (profile) => {
  const user = profile?.user;
  if (!user || typeof user === "string") return "";
  return user.email || "";
};

const isValidEmail = (email) =>
  /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(String(email || "").trim());

const AccountSetting = () => {
  const dispatch = useDispatch();
  const myProfile = useSelector((state) => state.profile);
  const { user, updateUser, logout } = useContext(AuthContext);
  const currentEmail = getProfileEmail(myProfile);
  const emailFetchAttempted = useRef(false);
  const [data, setData] = useState({
    userEmail: currentEmail,
    currentPassword: "",
    newPassword: "",
    confirmPassword: "",
  });
  const [banglaName, setBanglaName] = useState(myProfile?.banglaName || "");
  const [isListening, setIsListening] = useState(false);
  const [editEmail, setEditEmail] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  const [isSavingBangla, setIsSavingBangla] = useState(false);
  const [isDeleting, setIsDeleting] = useState(false);
  const [voiceConfidence, setVoiceConfidence] = useState(null);
  const [showVoiceConfirmation, setShowVoiceConfirmation] = useState(false);
  const [pendingVoiceTranscript, setPendingVoiceTranscript] = useState("");
  const [isRegisteringFace, setIsRegisteringFace] = useState(false);
  const [isFaceRegistered, setIsFaceRegistered] = useState(
    Boolean(myProfile?.user?.faceLoginEnabled || user?.faceLoginEnabled),
  );
  const [showFaceCapture, setShowFaceCapture] = useState(false);
  const [isRemovingFace, setIsRemovingFace] = useState(false);

  useEffect(() => {
    setBanglaName(myProfile?.banglaName || "");
    if (!editEmail) {
      setData((prev) => ({ ...prev, userEmail: getProfileEmail(myProfile) }));
    }
  }, [myProfile?.banglaName, currentEmail, editEmail]);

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

  const handleInputChange = useCallback((e) => {
    const { id, value } = e.target;
    setData((prev) => ({ ...prev, [id]: value }));
  }, []);

  const handleFaceCapture = useCallback(async (frames) => {
    setIsRegisteringFace(true);
    try {
      // A failed face/liveness check must not be mistaken for an expired app
      // session by the global 401 interceptor.
      await api.post(
        "auth/face/register",
        { frames },
        // The face service can need extra time right after being idle.
        { skipAuthRefresh: true, timeout: 90000 },
      );
      setIsFaceRegistered(true);
      updateUser({ faceLoginEnabled: true });
      setShowFaceCapture(false);
      dispatch(getProfileSuccess({
        ...myProfile,
        user: { ...(myProfile?.user || {}), faceLoginEnabled: true },
      }));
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
  }, [dispatch, myProfile]);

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

  const handleAppLockToggle = useCallback(async (e) => {
    const next = e.target.checked;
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
      setIsFaceRegistered(false);
      updateUser({ faceLoginEnabled: false });
      setShowFaceCapture(false);
      dispatch(getProfileSuccess({
        ...myProfile,
        user: { ...(myProfile?.user || {}), faceLoginEnabled: false },
      }));
      showSuccessToast("Face login removed");
    } catch (error) {
      showErrorToast(error?.response?.data?.message || "Could not remove face login");
    } finally {
      setIsRemovingFace(false);
    }
  }, [dispatch, myProfile]);

  const handleBanglaNameChange = useCallback((e) => {
    setBanglaName(e.target.value);
  }, []);

  // Voice Recognition for Bengali name with confidence checking
  const startVoiceRecognition = useCallback(() => {
    const SpeechRecognition =
      window.SpeechRecognition || window.webkitSpeechRecognition;
    if (!SpeechRecognition) {
      showErrorToast("Voice recognition is not supported in your browser");
      return;
    }
    // The call owns the microphone.
    if (refuseIfCallBusy()) return;

    const recognition = new SpeechRecognition();
    recognition.lang = "bn-BD"; // Bengali (Bangladesh)
    recognition.interimResults = false;
    recognition.maxAlternatives = 3; // Get multiple alternatives to check confidence
    recognition.continuous = false;
    recognition.autoRestart = false;

    setIsListening(true);
    setVoiceConfidence(null);
    setShowVoiceConfirmation(false);
    setPendingVoiceTranscript("");

    recognition.onstart = () => {
      console.log("[Voice Recognition] Started");
    };

    recognition.onresult = (event) => {
      // Get the best result with confidence score
      if (event.results.length > 0) {
        const lastResult = event.results[event.results.length - 1];
        if (lastResult && lastResult.length > 0) {
          const transcript = lastResult[0].transcript || "";
          const confidence = lastResult[0].confidence || 0;

          console.log("[Voice Recognition] Result:", {
            transcript,
            confidence,
            isFinal: lastResult.isFinal,
          });

          // Only accept transcripts with confidence > 0.5
          // For critical data like names, require higher confidence
          const MIN_CONFIDENCE_THRESHOLD = 0.6;

          if (confidence < MIN_CONFIDENCE_THRESHOLD) {
            // Low confidence: show warning and ask for confirmation
            setPendingVoiceTranscript(transcript);
            setVoiceConfidence(confidence);
            setShowVoiceConfirmation(true);
            showErrorToast(
              `Low confidence (${(confidence * 100).toFixed(0)}%). Verify below before saving.`,
            );
            return;
          }

          // High confidence: set directly
          setBanglaName(transcript);
          setVoiceConfidence(confidence);
          setPendingVoiceTranscript("");
          setShowVoiceConfirmation(false);
          showSuccessToast(
            `Recognized: "${transcript}" (${(confidence * 100).toFixed(0)}% confident)`,
          );
        }
      }
    };

    recognition.onerror = (event) => {
      console.error("[Voice Recognition] Error:", event.error);
      setIsListening(false);
      setShowVoiceConfirmation(false);

      const errorMessages = {
        "no-speech": "No speech detected. Please speak clearly and try again.",
        "audio-capture": "No microphone found. Check your browser permissions.",
        network: "Network error. Check your connection.",
        aborted: "Voice recognition was cancelled.",
      };

      const errorMsg =
        errorMessages[event.error] || `Voice error: ${event.error}`;
      showErrorToast(errorMsg);
    };

    recognition.onend = () => {
      setIsListening(false);
      console.log("[Voice Recognition] Ended");
    };

    recognition.start();
  }, []);

  // Approve low-confidence transcription
  const approveVoiceTranscript = useCallback(() => {
    if (pendingVoiceTranscript.trim()) {
      setBanglaName(pendingVoiceTranscript);
      setPendingVoiceTranscript("");
      setShowVoiceConfirmation(false);
      showSuccessToast(`Bengali name set to: "${pendingVoiceTranscript}"`);
    }
  }, [pendingVoiceTranscript]);

  // Reject and retry
  const rejectVoiceTranscript = useCallback(() => {
    setPendingVoiceTranscript("");
    setShowVoiceConfirmation(false);
    setVoiceConfidence(null);
    showErrorToast("Discarded. Click microphone again to retry.");
  }, []);

  const handleSaveBanglaName = useCallback(
    async (e) => {
      e.preventDefault();

      // Validate Bengali name
      const trimmedName = banglaName.trim();
      if (!trimmedName) {
        showErrorToast("Bengali name cannot be empty");
        return;
      }

      // Check for common low-confidence transcription garbage
      // Examples: nonsensical long phrases, repeated characters, obvious misrecognitions
      const suspiciousPatterns = [
        /^[\u0980-\u09FF]{50,}$/, // Very long single block with no spaces
        /(.)\1{5,}/, // Character repeated 6+ times
        /[,.!?\-]{5,}/, // Excessive punctuation
      ];

      const isSuspicious = suspiciousPatterns.some((pattern) =>
        pattern.test(trimmedName),
      );

      if (isSuspicious && voiceConfidence !== null && voiceConfidence < 0.7) {
        const shouldContinue = window.confirm(
          `This name looks unusual (confidence: ${(voiceConfidence * 100).toFixed(0)}%). Are you sure you want to save it?\n\nName: "${trimmedName}"`,
        );
        if (!shouldContinue) return;
      }

      setIsSavingBangla(true);
      try {
        const res = await api.post("/profile/update/bangla-name", {
          banglaName: trimmedName,
        });

        if (res.status === 200) {
          // Keep the profile in sync so the Profile tab doesn't save the old name back.
          dispatch(getProfileSuccess({ ...myProfile, banglaName: trimmedName }));
          showSuccessToast("Bengali name updated successfully");
          setVoiceConfidence(null);
        }
      } catch (error) {
        console.error("Error updating Bengali name:", error);
        showErrorToast(
          error?.response?.data?.message || "Failed to update Bengali name",
        );
      } finally {
        setIsSavingBangla(false);
      }
    },
    [banglaName, voiceConfidence, dispatch, myProfile],
  );

  const handleSubmit = useCallback(
    async (e) => {
      e.preventDefault();

      // Prevent form submission while confirming voice input
      if (showVoiceConfirmation) {
        showErrorToast("Please approve or reject the voice input first.");
        return;
      }

      const nextEmail = String(data.userEmail || "").trim().toLowerCase();
      const emailChanged =
        Boolean(nextEmail) && nextEmail !== currentEmail.toLowerCase();
      const passwordTouched = Boolean(
        data.currentPassword || data.newPassword || data.confirmPassword,
      );

      if (!emailChanged && !passwordTouched) {
        showErrorToast("Nothing to update. Edit your email or fill in the password fields.");
        return;
      }

      if (emailChanged && !isValidEmail(nextEmail)) {
        showErrorToast("Please enter a valid email address");
        return;
      }

      if (passwordTouched) {
        if (!data.currentPassword || !data.newPassword || !data.confirmPassword) {
          showErrorToast("Please fill in all password fields");
          return;
        }
        if (data.newPassword.length < 6) {
          showErrorToast("New password must be at least 6 characters");
          return;
        }
        if (data.newPassword !== data.confirmPassword) {
          showErrorToast("Your new password and confirm password do not match");
          return;
        }
      }

      if (!(await confirmWithDeviceLock(showErrorToast))) return;

      setIsSaving(true);

      try {
        if (emailChanged) {

          const emailChangeRes = await api.post("auth/changeEmail", {
            email: nextEmail,
          });

          if (emailChangeRes.status === 200) {
            const savedEmail = emailChangeRes.data?.email || nextEmail;
            applyEmailToProfile(savedEmail, emailChangeRes.data);
            setData((prev) => ({ ...prev, userEmail: savedEmail }));
            setEditEmail(false);
            showSuccessToast("Email updated successfully");
          }
        }

        if (!passwordTouched) return;

        const res = await api.post("auth/changePass", {
          currentPassword: data.currentPassword,
          newPassword: data.newPassword,
          confirmPassword: data.confirmPassword,
        });

        if (res.status === 200 || res.status === 202) {
          // Only the token changes; keep the rest of the stored session.
          if (res.data?.accessToken) {
            updateUser({ accessToken: res.data.accessToken });
          }
          showSuccessToast("Password updated successfully");
          setData((prev) => ({
            ...prev,
            currentPassword: "",
            newPassword: "",
            confirmPassword: "",
          }));
        }
      } catch (error) {
        console.error("Account settings error:", error);
        showErrorToast(
          error?.response?.data?.message || "Failed to update account settings",
        );
      } finally {
        setIsSaving(false);
      }
    },
    [applyEmailToProfile, currentEmail, data, showVoiceConfirmation, updateUser],
  );

  const deleteAccount = useCallback(async (e) => {
    e.preventDefault();
    const confirmed = window.confirm(
      "Delete your account permanently? This cannot be undone.",
    );
    if (!confirmed) return;
    if (!(await confirmWithDeviceLock(showErrorToast))) return;

    setIsDeleting(true);
    try {
      const deletedAccountRes = await api.post("auth/delete");
      if (deletedAccountRes.status === 200) {
        showSuccessToast(deletedAccountRes.data.message || "Account deleted");
        logout();
        window.location.href = "/";
      }
    } catch (error) {
      console.error("Delete account error:", error);
      showErrorToast(
        error?.response?.data?.message || "Failed to delete account",
      );
    } finally {
      setIsDeleting(false);
    }
  }, [logout]);

  const handleEditEmailClick = useCallback(
    (e) => {
      e.preventDefault();
      setEditEmail((prev) => {
        if (!prev) {
          setData((current) => ({
            ...current,
            userEmail: current.userEmail || currentEmail,
          }));
        } else {
          setData((current) => ({ ...current, userEmail: currentEmail }));
        }
        return !prev;
      });
    },
    [currentEmail],
  );

  return (
    <div className="profile-setting">
      <div className="setting-field-container">
        <h3>Account Settings</h3>
        <p className="setting-section-desc">
          Manage your email, password, and Bengali name.
        </p>

        <div className="mb-4 pb-4" style={{ borderBottom: "1px solid #e0e0e0" }}>
          <h3 className="fs-4"><i className="fas fa-lock me-2"></i>Device Lock</h3>
          <p className="text-muted small">
            {appLockAvailable
              ? "Changing your email, password or face login, and opening secure messages, ask for this device's lock (Windows Hello, Touch ID, fingerprint or PIN)."
              : "This browser or device has no lock Connect can use (Windows Hello, Touch ID, fingerprint or PIN), so Connect works without it here."}
          </p>
          <div className="form-check form-switch">
            <input
              className="form-check-input"
              type="checkbox"
              role="switch"
              id="app-lock-toggle"
              checked={appLockOn}
              onChange={handleAppLockToggle}
              disabled={!appLockAvailable || appLockBusy}
            />
            <label className="form-check-label" htmlFor="app-lock-toggle">
              Lock Connect with this device's lock when it opens
            </label>
          </div>
        </div>

        <div className="mb-4 pb-4" style={{ borderBottom: "1px solid #e0e0e0" }}>
          <h3 className="fs-4"><i className="fas fa-user-shield me-2"></i>Face Login</h3>
          <p className="text-muted small">
            {isFaceRegistered ? "Face login is enabled for this account. Replace it any time with a new capture." : "Register your face to sign in without a password. Your face can only belong to one Connect account."}
          </p>
          <div className="d-flex flex-wrap gap-2 mt-3">
            <button type="button" className="btn btn-primary btn-sm" onClick={toggleFaceCapture} disabled={isRegisteringFace || isRemovingFace}>
              <i className={`fas ${isFaceRegistered ? "fa-sync-alt" : "fa-user-plus"} me-2`}></i>
              {showFaceCapture ? "Close face camera" : isFaceRegistered ? "Improve face login" : "Register face login"}
            </button>
            {isFaceRegistered && <button type="button" className="btn btn-outline-danger btn-sm" onClick={handleRemoveFace} disabled={isRegisteringFace || isRemovingFace}>
              <i className="fas fa-trash-alt me-2"></i>{isRemovingFace ? "Removing..." : "Remove face login"}
            </button>}
          </div>
          {showFaceCapture && <div className="mt-3"><FaceCapture mode="register" onCapture={handleFaceCapture} disabled={isRegisteringFace || isRemovingFace} actionLabel={isFaceRegistered ? "Update my face" : "Register my face"} /></div>}
        </div>

        {/* Bengali Name Section */}
        <div
          style={{
            marginBottom: "30px",
            paddingBottom: "20px",
            borderBottom: "1px solid #e0e0e0",
          }}
        >
          <h3 className="fs-4">Bengali Name (বাংলা নাম)</h3>
          <p className="text-muted small">
            Add your name in Bengali script to make it easier for Bengali
            speakers to find you.
          </p>

          <div className="form-group mb-3">
            <label htmlFor="banglaName" className="form-label">
              Bengali Name
            </label>
            <div className="input-group bengali-name-input-group">
              <input
                type="text"
                className="form-control"
                id="banglaName"
                value={banglaName}
                onChange={handleBanglaNameChange}
                placeholder="আপনার বাংলা নাম লিখুন"
                data-voice-input="false"
                dir="auto"
              />
              <button
                type="button"
                onClick={startVoiceRecognition}
                className={`btn bengali-voice-btn ${
                  isListening
                    ? "btn-danger"
                    : showVoiceConfirmation
                      ? "btn-warning"
                      : "is-idle"
                }`}
                disabled={
                  isListening || isSavingBangla || showVoiceConfirmation
                }
                title="Use voice to set Bengali name (requires clear speech)"
              >
                <i
                  className={`fas ${
                    isListening
                      ? "fa-microphone-alt-slash"
                      : showVoiceConfirmation
                        ? "fa-question-circle"
                        : "fa-microphone"
                  }`}
                />
                {isListening
                  ? " Listening..."
                  : showVoiceConfirmation
                    ? " Verify"
                    : " Voice"}
              </button>
            </div>

            {/* Voice Confidence Feedback */}
            {voiceConfidence !== null && (
              <div className="mt-2 mb-2">
                <small className="text-muted d-block">
                  Confidence:{" "}
                  <strong>{(voiceConfidence * 100).toFixed(0)}%</strong>
                  <div
                    className="progress mt-1"
                    style={{ height: "6px", backgroundColor: "#e9ecef" }}
                  >
                    <div
                      className="progress-bar bg-info"
                      role="progressbar"
                      style={{ width: `${voiceConfidence * 100}%` }}
                      aria-valuenow={voiceConfidence * 100}
                      aria-valuemin="0"
                      aria-valuemax="100"
                    />
                  </div>
                </small>
              </div>
            )}

            {/* Voice Confirmation Dialog */}
            {showVoiceConfirmation && pendingVoiceTranscript && (
              <div
                className="alert alert-warning mt-3 mb-3"
                style={{ borderRadius: "6px" }}
              >
                <div className="mb-2">
                  <strong>Please verify the recognized text:</strong>
                </div>
                <div
                  className="card mb-3"
                  style={{
                    backgroundColor: "#fff3cd",
                    border: "1px solid #ffc107",
                    padding: "12px",
                    borderRadius: "4px",
                  }}
                >
                  <p
                    className="mb-0"
                    style={{
                      fontSize: "16px",
                      fontWeight: "500",
                      direction: "auto",
                    }}
                  >
                    "{pendingVoiceTranscript}"
                  </p>
                  <small className="text-muted">
                    Confidence: {(voiceConfidence * 100).toFixed(0)}%
                  </small>
                </div>
                <div className="d-flex gap-2">
                  <button
                    type="button"
                    className="btn btn-sm btn-success"
                    onClick={approveVoiceTranscript}
                  >
                    <i className="fas fa-check me-1"></i>Approve
                  </button>
                  <button
                    type="button"
                    className="btn btn-sm btn-danger"
                    onClick={rejectVoiceTranscript}
                  >
                    <i className="fas fa-times me-1"></i>Reject & Retry
                  </button>
                  <button
                    type="button"
                    className="btn btn-sm btn-secondary"
                    onClick={() => setShowVoiceConfirmation(false)}
                  >
                    <i className="fas fa-edit me-1"></i>Edit Manually
                  </button>
                </div>
              </div>
            )}

            <small className="text-muted d-block mt-2">
              {isListening && (
                <span className="text-danger">
                  <i
                    className="fas fa-circle"
                    style={{ animation: "pulse 1s infinite" }}
                  ></i>{" "}
                  Microphone is active - speak your Bengali name clearly
                </span>
              )}
              {!isListening && banglaName && !showVoiceConfirmation && (
                <span className="text-success">
                  <i className="fas fa-check me-1"></i>✓ {banglaName}
                </span>
              )}
              {!isListening && !banglaName && !showVoiceConfirmation && (
                <span>
                  Type your name in Bengali or click the microphone icon to use
                  voice input. Speak clearly for best results.
                </span>
              )}
            </small>
          </div>

          <style>
            {`
              @keyframes pulse {
                0%, 100% { opacity: 1; }
                50% { opacity: 0.5; }
              }
            `}
          </style>

          <div className="d-flex gap-2">
            <button
              type="button"
              onClick={handleSaveBanglaName}
              className="btn btn-primary"
              disabled={
                isSavingBangla || !banglaName.trim() || showVoiceConfirmation
              }
            >
              <i className="fas fa-save me-2"></i>
              {isSavingBangla ? "Saving Bengali Name…" : "Save Bengali Name"}
            </button>
            {banglaName && (
              <button
                type="button"
                onClick={() => {
                  setBanglaName("");
                  setVoiceConfidence(null);
                  setPendingVoiceTranscript("");
                  setShowVoiceConfirmation(false);
                }}
                className="btn btn-outline-secondary"
                disabled={isSavingBangla}
                title="Clear the Bengali name field"
              >
                <i className="fas fa-trash me-2"></i>Clear
              </button>
            )}
          </div>
        </div>

        {/* Password and Email Section */}
        <form onSubmit={handleSubmit}>
          <h3 className="fs-4">Change Password & Email</h3>
          <div className="form-group mb-2">
            <label htmlFor="userEmail">Email</label>
            <div className="input-group email-input-group">
              <input
                onChange={handleInputChange}
                type="email"
                className="form-control"
                id="userEmail"
                readOnly={!editEmail}
                value={data.userEmail}
                placeholder="Email"
                autoComplete="email"
              />
              <button
                type="button"
                onClick={handleEditEmailClick}
                className="btn btn-danger email-edit-btn"
                aria-label={editEmail ? "Cancel email edit" : "Edit email"}
                title={editEmail ? "Cancel" : "Edit email"}
              >
                <i
                  className={`fas ${editEmail ? "fa-times" : "fa-pen"}`}
                  aria-hidden="true"
                />
              </button>
            </div>
          </div>
          <div className="form-group mb-2">
            <label htmlFor="currentPassword">Current Password</label>
            <input
              onChange={handleInputChange}
              type="password"
              className="form-control"
              id="currentPassword"
              value={data.currentPassword}
              placeholder="Current Password"
            />
          </div>
          <div className="form-group mb-2">
            <label htmlFor="newPassword">New Password</label>
            <input
              onChange={handleInputChange}
              type="password"
              className="form-control"
              id="newPassword"
              value={data.newPassword}
              placeholder="New Password"
            />
          </div>
          <div className="form-group mb-2">
            <label htmlFor="confirmPassword">Confirm Password</label>
            <input
              onChange={handleInputChange}
              type="password"
              className="form-control"
              id="confirmPassword"
              value={data.confirmPassword}
              placeholder="Confirm Password"
            />
          </div>

          <button type="submit" className="btn btn-primary" disabled={isSaving}>
            {isSaving ? "Saving…" : "Save Settings"}
          </button>
          <br />

          <button
            type="button"
            onClick={deleteAccount}
            className="btn btn-danger mt-3"
            disabled={isDeleting}
          >
            {isDeleting ? "Deleting…" : "Delete My Account"}
          </button>
        </form>
      </div>
    </div>
  );
};

export default AccountSetting;
