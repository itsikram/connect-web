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
import { invalidateCachedResource } from "../utils/requestCache";
import ProfileCacheManager from "../utils/profileCacheManager";
import MessageCacheManager from "../utils/messageCacheManager";
import ContactCacheManager from "../utils/contactCacheManager";
import { getServerAddress } from "../utils/offlineUtils";
import { forgetRecentUnlock } from "../utils/deviceUnlock";
// Import socket lazily to avoid circular dependency at module load time
const getSocket = () => {
  // Dynamic import to break circular dependency
  return require("../common/socket").default;
};

export const AuthContext = createContext(null);

const AUTH_STORAGE_KEY = "user";

export const AuthProvider = ({ children }) => {
  const dispatch = useDispatch();
  const [user, setUser] = useState(null);
  const [token, setToken] = useState(null);
  const [refreshToken, setRefreshToken] = useState(null);
  const [loading, setLoading] = useState(true);
  const [isAuthenticated, setIsAuthenticated] = useState(false);
  const [authError, setAuthError] = useState(null);
  const tokenRefreshTimeoutRef = useRef(null);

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
        } else {
          // Token expired, try to refresh or logout
          console.log("Token expired on initialization");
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
        const userData = response.data;

        console.log("📦 Login response data:", {
          hasAccessToken: !!userData.accessToken,
          hasProfile: !!userData.profile,
          tokenLength: userData.accessToken?.length,
        });

        // Store in storage with fallback
        const stored = setUserInStorage(userData);
        if (stored) {
          // Immediate verification
          const verification = getUserFromStorage();

          console.log("✅ Login Success - Stored in storage");
          console.log(
            "✅ Token:",
            userData.accessToken?.substring(0, 30) + "...",
          );
          console.log("✅ Can read back:", !!verification);
          console.log(
            "✅ Parsed token matches:",
            verification?.accessToken === userData.accessToken,
          );
        } else {
          console.error("❌ Error storing user data in storage");
        }

        // Update context state
        setToken(userData.accessToken);
        setRefreshToken(userData.refreshToken);
        setUser(userData);
        setIsAuthenticated(true);
        setLoading(false);
        scheduleTokenRefresh(userData.accessToken);

        return { success: true, data: userData };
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
  }, []);

  const handleFaceLogin = useCallback(async (frames) => {
    setLoading(true);
    setAuthError(null);

    try {
      const response = await axios.post(
        `${getServerAddress()}/api/auth/face/login`,
        { frames },
      );

      if (response.status === 202 && response.data.accessToken) {
        const userData = response.data;
        setUserInStorage(userData);
        setToken(userData.accessToken);
        setRefreshToken(userData.refreshToken);
        setUser(userData);
        setIsAuthenticated(true);
        scheduleTokenRefresh(userData.accessToken);
        return { success: true, data: userData };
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
  }, [scheduleTokenRefresh]);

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
        const userData = response.data;

        setUserInStorage(userData);
        setToken(userData.accessToken);
        setRefreshToken(userData.refreshToken);
        setUser(userData);
        setIsAuthenticated(true);
        scheduleTokenRefresh(userData.accessToken);

        return { success: true, data: userData };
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
  }, []);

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
        const userData = response.data;

        setUserInStorage(userData);
        setToken(userData.accessToken);
        setRefreshToken(userData.refreshToken);
        setUser(userData);
        setIsAuthenticated(true);
        scheduleTokenRefresh(userData.accessToken);

        return { success: true, data: userData };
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
  }, []);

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

  // Handle logout
  const handleLogout = useCallback(() => {
    console.log("🚪 Logging out user...");
    forgetRecentUnlock();

    // Remove web push + browser registration so this device stops getting alerts
    try {
      const profileId = user?.profile || user?.profileId;
      if (profileId) {
        invalidateCachedResource(`profile:${profileId}`);
        invalidateCachedResource(`profileLite:${profileId}`);
        invalidateCachedResource(`chatList:${profileId}`);
        invalidateCachedResource(`homeStories:${profileId}`);
        ProfileCacheManager.clearCache();
        const api = require("../api/api").default;
        const webNotificationService =
          require("../services/webNotificationService").default;
        // Read now: the stored session is removed below, before these
        // requests go out.
        const accessToken =
          user?.accessToken || getUserFromStorage()?.accessToken || null;
        webNotificationService
          .cleanup(profileId, api, { removePush: true, token: accessToken })
          .catch(() => {});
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
  }, [dispatch, user]);

  // Update user data (for profile updates, etc.)
  const updateUser = useCallback((userData) => {
    try {
      const currentUser = getUserFromStorage() || {};
      const updatedUser = { ...currentUser, ...userData };

      setUserInStorage(updatedUser);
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
    updateUser,
    getToken,
    checkAuth,
    clearError,
    refreshToken: refreshAuthToken,
  };

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
};
