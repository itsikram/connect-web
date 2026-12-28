import React, {
  createContext,
  useState,
  useEffect,
  useCallback,
  useRef,
} from "react";
import { useNavigate } from "react-router-dom";
import { jwtDecode } from "jwt-decode";
import axios from "axios";
import { useDispatch } from "react-redux";
import { clearAllState } from "../services/actions/authActions";
import {
  getUserFromStorage,
  setUserInStorage,
  removeStorageItem,
} from "../utils/storageUtils";
import { forgetCachedResources } from "../utils/requestCache";
import { forgetMyProfile } from "../offline/myProfileCache";
import { BOOT_SLICES, removeBootCache } from "../utils/bootCache";
import ProfileCacheManager from "../utils/profileCacheManager";
import MessageCacheManager from "../utils/messageCacheManager";
import ContactCacheManager from "../utils/contactCacheManager";
import { getServerAddress } from "../utils/offlineUtils";
import { forgetRecentUnlock } from "../utils/deviceUnlock";
import { isCallBusy } from "../utils/callSession";
import { leavePage } from "../utils/pageNavigation";
import { claimAccountData } from "../utils/accountData";
import { leaveSwitchNotice } from "../utils/accountNotice";
import { publishAccounts } from "../utils/accountWorker";
import { faceDeviceTokens, rememberFaceDevice } from "../utils/faceDevices";
import { isForeignSession, setTabAccount } from "../utils/sessionGuard";
import {
  ACCOUNTS_CHANGED_EVENT,
  MAX_ACCOUNTS,
  activateAccount,
  activeUserId,
  findAccount,
  forgetAccount,
  hasRoomFor,
  markExpired,
  otherUsableAccounts,
  readAccounts,
  rememberSession,
  sessionIds,
} from "../utils/accountVault";
import { endAccountNotifications } from "../services/accountSessions";
// Import socket lazily to avoid circular dependency at module load time
const getSocket = () => {
  // Dynamic import to break circular dependency
  return require("../common/socket").default;
};

export const AuthContext = createContext(null);

const AUTH_STORAGE_KEY = "user";
// Logging one account out while others stay: how long the page waits for the
// server to stop that account's notifications before it opens the next one.
const LOGOUT_WAIT_MS = 2500;

const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const TOO_MANY_ACCOUNTS = `You can stay logged in to ${MAX_ACCOUNTS} accounts here. Log out of one first.`;

export const AuthProvider = ({ children }) => {
  const dispatch = useDispatch();
  const [user, setUser] = useState(null);
  const [token, setToken] = useState(null);
  const [refreshToken, setRefreshToken] = useState(null);
  const [loading, setLoading] = useState(true);
  const [isAuthenticated, setIsAuthenticated] = useState(false);
  const [authError, setAuthError] = useState(null);
  const tokenRefreshTimeoutRef = useRef(null);
  // The account being opened, while the page is about to load again for it.
  const [switchingTo, setSwitchingTo] = useState(null);
  const isAuthenticatedRef = useRef(false);
  isAuthenticatedRef.current = isAuthenticated;

  // Initialize auth state from localStorage
  useEffect(() => {
    initializeAuth();
  }, []);

  const initializeAuth = useCallback(() => {
    try {
      const userData = getUserFromStorage();
      if (userData && userData.accessToken) {
        const isExpired = checkTokenExpiration(userData.accessToken);

        if (!isExpired) {
          setToken(userData.accessToken);
          setRefreshToken(userData.refreshToken);
          setUser(userData);
          setIsAuthenticated(true);
          scheduleTokenRefresh(userData.accessToken);
          // Also how a session from before there were several accounts, or a
          // token another tab renewed, gets into the list.
          rememberSession(userData);
          setTabAccount(sessionIds(userData).userId);
        } else {
          // Token expired, try to refresh or logout
          console.log("Token expired on initialization");
          markExpired(userData.accessToken);
          // handleLogout();
        }
      }
    } catch (error) {
      console.error("Error initializing auth:", error);
      // handleLogout();
    } finally {
      setLoading(false);
    }
  }, []);

  // Check if token is expired
  const checkTokenExpiration = (token) => {
    try {
      const decoded = jwtDecode(token);
      const currentTime = Date.now() / 1000;
      return decoded.exp < currentTime;
    } catch (error) {
      console.error("Error decoding token:", error);
      return true;
    }
  };

  // Get token expiration time
  const getTokenExpirationTime = (token) => {
    try {
      const decoded = jwtDecode(token);
      return decoded.exp * 1000; // Convert to milliseconds
    } catch (error) {
      console.error("Error getting token expiration:", error);
      return null;
    }
  };

  // Schedule token refresh before it expires
  const scheduleTokenRefresh = useCallback((accessToken) => {
    if (tokenRefreshTimeoutRef.current) {
      clearTimeout(tokenRefreshTimeoutRef.current);
    }

    const expirationTime = getTokenExpirationTime(accessToken);
    if (expirationTime) {
      // Refresh token 5 minutes before it expires
      const refreshTime = expirationTime - Date.now() - 5 * 60 * 1000;

      if (refreshTime > 0) {
        tokenRefreshTimeoutRef.current = setTimeout(() => {
          refreshAuthToken();
        }, refreshTime);
      } else {
        // Token is about to expire or already expired
        refreshAuthToken();
      }
    }
  }, []);

  // Refresh authentication token
  const refreshAuthToken = useCallback(async () => {
    try {
      if (!refreshToken) {
        console.log("No refresh token available");
        // handleLogout();
        return;
      }

      const response = await axios.post(
        `${getServerAddress()}/api/auth/refresh`,
        {
          refreshToken,
        },
      );

      if (response.data.accessToken) {
        const userData = {
          ...user,
          accessToken: response.data.accessToken,
          refreshToken: response.data.refreshToken || refreshToken,
        };

        setUserInStorage(userData);
        setToken(response.data.accessToken);
        setRefreshToken(response.data.refreshToken || refreshToken);
        setUser(userData);
        scheduleTokenRefresh(response.data.accessToken);

        console.log("Token refreshed successfully");
      }
    } catch (error) {
      console.error("Error refreshing token:", error);
      // handleLogout();
    }
  }, [refreshToken, user]);

  // Disconnects first, so nothing more arrives for the account being left.
  const openAccount = useCallback((account, url = "/", { unlocked = true } = {}) => {
    setSwitchingTo(account);
    forgetRecentUnlock();
    try {
      getSocket().disconnect();
    } catch (error) {
      console.warn("Could not disconnect before switching:", error);
    }
    leaveSwitchNotice(account.name, { unlocked });
    return leavePage(url);
  }, []);

  // Every way to sign in ends here. Signing in to another account while one is
  // in use adds it and opens it; the one in use stays signed in.
  const startSession = useCallback(
    async ({ faceDevice, ...userData }) => {
      const { userId } = sessionIds(userData);
      rememberFaceDevice(userId, faceDevice);
      const currentId = activeUserId();
      if (!hasRoomFor(userId)) {
        setAuthError(TOO_MANY_ACCOUNTS);
        return { success: false, error: TOO_MANY_ACCOUNTS };
      }
      rememberSession(userData);
      if (currentId && currentId !== userId && isAuthenticatedRef.current) {
        if (activateAccount(userId)) await openAccount(findAccount(userId));
      }

      const isStored = setUserInStorage(userData);
      if (!isStored) {
        console.error("Error storing user data in storage");
      }
      claimAccountData(userId);
      setTabAccount(userId);
      // Google Tag Manager runs for visitors only (public/index.html). A fresh
      // page leaves it behind, so it never sees chats or other private screens.
      if (isStored && window.__tagManagerOn) return leavePage("/");
      setToken(userData.accessToken);
      setRefreshToken(userData.refreshToken);
      setUser(userData);
      setIsAuthenticated(true);
      scheduleTokenRefresh(userData.accessToken);
      return { success: true, data: userData };
    },
    [openAccount, scheduleTokenRefresh],
  );

  // Handle login
  const handleLogin = useCallback(async (credentials) => {
    setLoading(true);
    setAuthError(null);

    try {
      const response = await axios.post(
        `${getServerAddress()}/api/auth/login`,
        credentials,
      );

      if (response.status === 202 && response.data.accessToken) {
        return await startSession(response.data);
      } else {
        const errorMsg = response.data.message || "Login failed";
        setAuthError(errorMsg);
        return { success: false, error: errorMsg };
      }
    } catch (error) {
      console.error("Login error:", error);
      const errorMsg =
        error.response?.data?.message || "Login failed. Please try again.";
      setAuthError(errorMsg);
      return { success: false, error: errorMsg };
    } finally {
      setLoading(false);
    }
  }, [startSession]);

  const handleFaceLogin = useCallback(async (frames) => {
    setLoading(true);
    setAuthError(null);

    try {
      const response = await axios.post(
        `${getServerAddress()}/api/auth/face/login`,
        { frames, faceDevices: faceDeviceTokens() },
      );

      if (response.status === 202 && response.data.accessToken) {
        return await startSession(response.data);
      }

      const errorMsg = response.data.message || "Face login failed";
      setAuthError(errorMsg);
      return { success: false, error: errorMsg };
    } catch (error) {
      const errorMsg =
        error.response?.data?.message ||
        "Couldn't verify — please make sure you're a live person in front of the camera and try again";
      // The camera panel shows face-check failures itself and retries a
      // missed blink on its own, so only keep the code for it.
      const code = error.response?.data?.code;
      if (code !== "liveness_failed" && code !== "no_face") setAuthError(errorMsg);
      return { success: false, error: errorMsg, code };
    } finally {
      setLoading(false);
    }
  }, [startSession]);

  // Handle Google OAuth login
  const handleGoogleLogin = useCallback(async (googleData) => {
    setLoading(true);
    setAuthError(null);

    try {
      const response = await axios.post(
        `${getServerAddress()}/api/auth/google-signin`,
        googleData,
      );

      if (
        (response.status === 201 || response.status === 202) &&
        response.data.accessToken
      ) {
        return await startSession(response.data);
      } else {
        const errorMsg = response.data.message || "Google sign-in failed";
        setAuthError(errorMsg);
        return { success: false, error: errorMsg };
      }
    } catch (error) {
      console.error("Google login error:", error);
      const errorMsg =
        error.response?.data?.message ||
        "Google sign-in failed. Please try again.";
      setAuthError(errorMsg);
      return { success: false, error: errorMsg };
    } finally {
      setLoading(false);
    }
  }, [startSession]);

  // Handle signup
  const handleSignup = useCallback(async (signupData) => {
    setLoading(true);
    setAuthError(null);

    try {
      const response = await axios.post(
        `${getServerAddress()}/api/auth/signup`,
        signupData,
      );

      if (response.status === 201 && response.data.accessToken) {
        return await startSession(response.data);
      } else {
        const errorMsg = response.data.message || "Signup failed";
        setAuthError(errorMsg);
        return { success: false, error: errorMsg };
      }
    } catch (error) {
      console.error("Signup error:", error);
      const errorMsg =
        error.response?.data?.message || "Signup failed. Please try again.";
      setAuthError(errorMsg);
      return { success: false, error: errorMsg };
    } finally {
      setLoading(false);
    }
  }, [startSession]);

  const handleForgotPassword = useCallback(async (email) => {
    setAuthError(null);
    try {
      const response = await axios.post(
        `${getServerAddress()}/api/auth/forgot-password`,
        {
          email: String(email || "")
            .trim()
            .toLowerCase(),
        },
      );

      return {
        success: response.status === 200,
        message:
          response.data?.message ||
          "Password reset link sent if account exists.",
      };
    } catch (error) {
      const errorMsg =
        error.response?.data?.message ||
        "Failed to send reset link. Please try again.";
      setAuthError(errorMsg);
      return { success: false, error: errorMsg };
    }
  }, []);

  const handleResetPassword = useCallback(
    async (token, password, confirmPassword) => {
      setAuthError(null);
      try {
        const response = await axios.post(
          `${getServerAddress()}/api/auth/reset-password/${token}`,
          { password, confirmPassword },
        );

        return {
          success: response.status === 200,
          message: response.data?.message || "Password reset successful.",
        };
      } catch (error) {
        const errorMsg =
          error.response?.data?.message ||
          "Failed to reset password. Please try again.";
        setAuthError(errorMsg);
        return { success: false, error: errorMsg };
      }
    },
    [],
  );

  // Logs out of the account in use. When another one is signed in, that one is
  // opened (the page loads again) and is returned as `switchedTo`; callers then
  // must not navigate anywhere themselves. `all` logs out of every account.
  // `expired`: the server ended this session, so nobody chose to leave. The
  // login page then offers the other accounts instead of one just opening.
  const handleLogout = useCallback(({ all = false, expired = false } = {}) => {
    console.log("🚪 Logging out user...");
    forgetRecentUnlock();
    const session = getUserFromStorage() || user;
    const { userId, profileId: ownProfileId } = sessionIds(session);
    const others = otherUsableAccounts(userId);
    const next = all || expired ? null : others[0] || null;
    if (all) {
      // Their notifications stop too. Not awaited: the tokens are read now.
      others.forEach((account) => {
        endAccountNotifications(account.session, account.profileId, null);
      });
      readAccounts().forEach((account) => {
        forgetMyProfile(account.profileId);
        forgetAccount(account.userId);
      });
    } else if (userId && !expired) {
      forgetAccount(userId);
    }

    // The profile kept for offline use belongs to this login.
    forgetMyProfile(ownProfileId);

    // What this account has seen must not wait here for the next person. All of
    // it is on the server; what exists only in this browser stays (accountData).
    try {
      forgetCachedResources();
      Object.values(BOOT_SLICES).forEach(removeBootCache);
      if (typeof caches !== "undefined") caches.delete("connect-images-v1").catch(() => {});
    } catch (error) {
      console.warn("Warning: Could not clear cached pages:", error);
    }

    // Remove web push + browser registration so this device stops getting alerts
    try {
      const profileId = user?.profile || user?.profileId;
      if (profileId) {
        ProfileCacheManager.clearCache();
        const api = require("../api/api").default;
        const webNotificationService =
          require("../services/webNotificationService").default;
        // Read now: the stored session is removed below, before these
        // requests go out.
        const accessToken =
          user?.accessToken || getUserFromStorage()?.accessToken || null;
        // With another account signed in, the browser keeps its push address
        // and only this account is taken off it (see below).
        if (all || others.length === 0) {
          webNotificationService
            .cleanup(profileId, api, { removePush: true, token: accessToken })
            .catch(() => {});
        }
      }
    } catch (error) {
      console.warn("Warning: Could not cleanup web notifications:", error);
    }
    try {
      MessageCacheManager.clearAllMessageCache();
    } catch (error) {
      console.warn("Warning: Could not clear message cache:", error);
    }
    // Chat-list copies (MessageList's contactsData_<id> and
    // ContactCacheManager's cached_message_contacts_<id> / active connects).
    try {
      ContactCacheManager.clearCache();
      Object.keys(localStorage).forEach((key) => {
        if (key.startsWith("contactsData_")) localStorage.removeItem(key);
      });
    } catch (error) {
      console.warn("Warning: Could not clear contact cache:", error);
    }

    // Disconnect socket connection (lazy import to avoid circular dependency)
    try {
      const socket = getSocket();
      if (socket && socket.connected) {
        socket.disconnect();
        console.log("🔌 Socket disconnected");
      }
    } catch (error) {
      console.warn("Warning: Could not disconnect socket:", error);
    }

    // Clear token refresh timeout
    if (tokenRefreshTimeoutRef.current) {
      clearTimeout(tokenRefreshTimeoutRef.current);
    }

    if (next && activateAccount(next.userId)) {
      setSwitchingTo(next);
      const browserId = require("../services/webNotificationService").default.getBrowserId();
      Promise.race([
        endAccountNotifications(session, ownProfileId, browserId),
        wait(LOGOUT_WAIT_MS),
      ]).finally(() => openAccount(next));
      return { switchedTo: next };
    }
    setTabAccount("");

    // Clear all Redux state
    dispatch(clearAllState());

    // Clear state FIRST
    setToken(null);
    setRefreshToken(null);
    setUser(null);
    setIsAuthenticated(false);
    setAuthError(null);
    setLoading(false);

    // Clear storage
    try {
      removeStorageItem(AUTH_STORAGE_KEY);
      // Clear any other app-specific storage
      removeStorageItem("lastPostId");
      removeStorageItem("download_app_modal_dismissed");
    } catch (error) {
      console.warn("Warning: Could not clear storage:", error);
    }

    console.log(
      "✅ User logged out successfully - All data cleared from Redux store",
    );
    return { switchedTo: null };
  }, [dispatch, openAccount, user]);

  // Opens another account that is signed in on this browser.
  const switchAccount = useCallback(
    async (userId, { to = "/", unlocked = true } = {}) => {
      if (isCallBusy()) {
        return { success: false, code: "call", error: "Finish your call before switching accounts." };
      }
      const target = findAccount(userId);
      if (!target || target.expired) {
        return { success: false, code: "expired", error: "Log in again to use this account." };
      }
      if (!activateAccount(target.userId)) {
        return { success: false, code: "storage", error: "Couldn't switch accounts. Please try again." };
      }
      return openAccount(target, to, { unlocked });
    },
    [openAccount],
  );

  // Logs out of an account that is not in use. The one in use: logout().
  const removeAccount = useCallback((userId) => {
    const account = findAccount(userId);
    if (!account || account.userId === activeUserId()) return false;
    if (!account.expired) {
      const browserId = require("../services/webNotificationService").default.getBrowserId();
      endAccountNotifications(account.session, account.profileId, browserId);
    }
    forgetMyProfile(account.profileId);
    return forgetAccount(account.userId);
  }, []);

  // Another tab may switch accounts or log out, and the Back button may bring
  // back a page of the account used before. This page is then out of date.
  useEffect(() => {
    if (!isAuthenticated) return undefined;
    const followSession = () => {
      if (isForeignSession()) leavePage("/");
    };
    const onStorage = (event) => {
      if (event.key !== AUTH_STORAGE_KEY && event.key !== null) return;
      if (!activeUserId()) leavePage("/login"); // logged out in another tab
      else followSession();
    };
    window.addEventListener("storage", onStorage);
    window.addEventListener("pageshow", followSession);
    document.addEventListener("visibilitychange", followSession);
    return () => {
      window.removeEventListener("storage", onStorage);
      window.removeEventListener("pageshow", followSession);
      document.removeEventListener("visibilitychange", followSession);
    };
  }, [isAuthenticated]);

  // A stored token was renewed, or an account came or went.
  useEffect(() => {
    const onAccountsChanged = () => {
      publishAccounts();
      const stored = getUserFromStorage();
      if (!stored?.accessToken || isForeignSession()) return;
      const { accessToken } = stored;
      setToken((current) => (current ? accessToken : current));
      setUser((current) =>
        current && current.accessToken !== accessToken ? { ...current, accessToken } : current,
      );
    };
    onAccountsChanged();
    window.addEventListener(ACCOUNTS_CHANGED_EVENT, onAccountsChanged);
    return () => window.removeEventListener(ACCOUNTS_CHANGED_EVENT, onAccountsChanged);
  }, [isAuthenticated]);

  // Update user data (for profile updates, etc.)
  const updateUser = useCallback((userData) => {
    try {
      const currentUser = getUserFromStorage() || {};
      const updatedUser = { ...currentUser, ...userData };

      setUserInStorage(updatedUser);
      rememberSession(updatedUser);
      setUser(updatedUser);

      return { success: true };
    } catch (error) {
      console.error("Error updating user:", error);
      return { success: false, error: "Failed to update user data" };
    }
  }, []);

  // Get current token (useful for API calls)
  const getToken = useCallback(() => {
    return token;
  }, [token]);

  // Check if user is authenticated
  const checkAuth = useCallback(() => {
    if (!token) return false;
    return !checkTokenExpiration(token);
  }, [token]);

  // Clear auth error
  const clearError = useCallback(() => {
    setAuthError(null);
  }, []);

  // Cleanup on unmount
  useEffect(() => {
    return () => {
      if (tokenRefreshTimeoutRef.current) {
        clearTimeout(tokenRefreshTimeoutRef.current);
      }
    };
  }, []);

  const value = {
    // State
    user,
    token,
    isAuthenticated,
    loading,
    authError,

    // Methods
    login: handleLogin,
    faceLogin: handleFaceLogin,
    googleLogin: handleGoogleLogin,
    signup: handleSignup,
    forgotPassword: handleForgotPassword,
    resetPassword: handleResetPassword,
    logout: handleLogout,
    switchAccount,
    removeAccount,
    switchingTo,
    updateUser,
    getToken,
    checkAuth,
    clearError,
    refreshToken: refreshAuthToken,
  };

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
};
