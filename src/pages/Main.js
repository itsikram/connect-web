import { driveChatFile, fetchDriveChatFile } from "../utils/privateChatFiles";
import React, {
  Fragment,
  useEffect,
  useState,
  useRef,
  useCallback,
  lazy,
  Suspense,
} from "react";
import { ToastContainer, Slide } from "react-toastify";
import {
  Routes,
  Route,
  useParams,
  useLocation,
  useNavigate,
  Navigate,
} from "react-router-dom";
import NProgress from "nprogress";
import {
  showMessageToast,
  showLudoInviteToast,
  showChessInviteToast,
  dismissToast,
} from "../utils/toastUtils";
import {
  markInviteHandled,
  shouldShowLudoInviteAlert,
  resolveLudoInviteNotifications,
} from "../utils/ludoInviteUtils";
import {
  isUserInChessGame,
  markChessInviteHandled,
  setActiveChessGameId,
  shouldShowChessInviteAlert,
  resolveChessInviteNotifications,
} from "../utils/chessInviteUtils";
import { getNotificationLink } from "../utils/notificationUtils";
import {
  chatMessagePreview,
  chatNotificationIcon,
  chatNotificationName,
  isViewingChatWith,
} from "../utils/messagePreview";
import "react-toastify/dist/ReactToastify.css";
import "../components/Toast/CustomToast.css";
import webNotificationService from "../services/webNotificationService";
import EnablePushBanner from "../components/EnablePushBanner";
import { initIncomingCallPushBridge } from "../utils/incomingCallFromPush";
import socket from "../common/socket";
import Header from "../partials/header/Header";
import useIsMobile from "../utils/useIsMobile";
import ProtectedRoute from "../components/ProtectedRoute.js";
import ProfileSkeleton from "../skletons/profile/ProfileSkeleton";
import { useAuth } from "../hooks/useAuth";
import Home from "./Home";
import Login from "./Login.js";
import SignUP from "./SignUp.js";
import ForgotPassword from "./ForgotPassword.js";
import ResetPassword from "./ResetPassword.js";
import MinimizedCallBar from "../components/MinimizedCallBar/MinimizedCallBar.js";
import StickyChatBoxContainer from "../components/Message/StickyChatBoxContainer.js";
import config from "../config/config.json";
import BrandLogo from "../partials/header/BrandLogo";
import audioPreloader from "../utils/audioPreloader";
import { resolveMessageSoundSrc } from "../utils/connectSounds";
import { playBumpSound, resumeAudioFromGesture } from "../utils/audioUnlock";
import IosAddToHomeScreen from "../components/IosAddToHomeScreen";
import WatchPipPlayer from "../components/watch/WatchPipPlayer";
import { useDispatch, useSelector, useStore } from "react-redux";
import api from "../api/api";
import Wallet from "./Wallet";
import ConnectCacheManager from "../utils/connectCacheManager";
import {
  fetchChatListCached,
  fetchProfileCached,
  invalidateCachedResource,
  peekCachedResource,
  primeCachedResource,
} from "../utils/requestCache";
import {
  CONVERSATION_DELETED_EVENT,
  clearConversationCaches,
} from "../utils/deleteConversation";
import { BOOT_OWNER_ID } from "../utils/bootCache";
import { clearAllState } from "../services/actions/authActions";
import {
  getCachedProfile,
  getPorfileReq,
  getProfileFailed,
  getProfileSuccess,
} from "../services/actions/profileActions";
import {
  addNotification,
  addNotifications,
} from "../services/actions/notificationActions.js";
import {
  addMessages,
  allMessagesRead,
  conversationDeleted,
  messageDeleted,
  messageEdited,
  messageStatusChanged,
  newMessage,
} from "../services/actions/messageActions.js";
import {
  applyMessageEdit,
  emitChatMessage,
  idOf,
  otherContactId,
} from "../utils/optimisticMessage";
import MessageCacheManager from "../utils/messageCacheManager";
import { setBodyHeight, setLoading } from "../services/actions/optionAction";
import { loadSettings } from "../services/actions/settingsActions.js";
import { applyThemeMode } from "../utils/applyThemeMode";
import { prefetchNavigationTarget } from "../utils/routePrefetch";
import { speakMessageText } from "../utils/speakMessage";
import { isCallBusy, onCallBusyChange } from "../utils/callSession";
import useShakeDetector from "../hooks/useShakeDetector";
import { clearLocalStoragePreservingDevicePrefs } from "../utils/storageUtils";
import { otherUsableAccounts, updateAccount, activeUserId } from "../utils/accountVault";
import MobileBottomNav from "../partials/MobileBottomNav/MobileBottomNav";
import OfflineBanner from "../components/OfflineBanner/OfflineBanner";
import useOnlineStatus from "../hooks/useOnlineStatus";
import { startPresence } from "../utils/presence";
import ContactCacheManager from "../utils/contactCacheManager";
import { applyRelationshipToContacts } from "../utils/requestContacts";
// Saved media must open with no connection, so keep these pages in the main
// bundle instead of lazy chunks that might be missing from the offline cache.
import SavedVideos from "./SavedVideos.js";
import SingleVideo from "../components/downloads/SingleVideo.js";
import FeatureGate from "../components/FeatureGate.js";

// How old a remembered chat list may be and still be painted at start-up
// while the current one loads.
const CHAT_LIST_STALE_MS = 3 * 24 * 60 * 60 * 1000;

const Profile = lazy(() => import("./Profile"));
const Connects = lazy(() => import("./Connects"));
const Video = lazy(() => import("./Video.js"));
const Marketplace = lazy(() => import("./Marketplace"));
const EmotionDetector = lazy(() => import("./EmotionDetector.js"));
const Groups = lazy(() => import("./Groups"));
const Menu = lazy(() => import("./Menu"));
const DownloadApp = lazy(() => import("./DownloadApp"));
const PrivacyPolicy = lazy(() => import("./legal/PrivacyPolicy"));
const TermsOfService = lazy(() => import("./legal/TermsOfService"));
const DeleteAccount = lazy(() => import("./legal/DeleteAccount"));
const ChildSafety = lazy(() => import("./legal/ChildSafety"));
const YtDownload = lazy(() => import("./YtDownload.js"));
const Message = lazy(() => import("./Message"));
const Story = lazy(() => import("./Story"));
const StoryReacts = lazy(() => import("../components/story/StoryReacts.js"));
const StoryComments = lazy(() => import("../components/story/StoryComments.js"));
const SingleStory = lazy(() => import("../components/story/SingleStory"));
const SingleWatch = lazy(() => import("../components/watch/SingleWatch.js"));
const ProfileAbout = lazy(() => import("../components/Profile/ProfileAbout"));
const PorfilePosts = lazy(() => import("../components/Profile/PorfilePosts"));
const ProfileConnects = lazy(() => import("../components/Profile/ProfileConnects"));
const ProfileImages = lazy(() => import("../components/Profile/ProfileImages.js"));
const ProfileVideos = lazy(() => import("../components/Profile/ProfileVideos.js"));
const VideoCall = lazy(() => import("../components/VideoCall/VideoCall.js"));
const AudioCall = lazy(() => import("../components/AudioCall/AudioCall.js"));
const ScreenShareRequests = lazy(() => import("../components/ScreenShare/ScreenShareRequests.js"));
const WalkieTalkie = lazy(() => import("../walkie/WalkieTalkie.js"));
const NearbyPeople = lazy(() => import("../components/NearbyPeople/NearbyPeople.js"));
const SinglePost = lazy(() => import("../components/post/SinglePost.js"));
const SearchResults = lazy(() => import("./SearchResults"));
const NotificationTest = lazy(() => import("../components/NotificationTest.js"));
const PostComments = lazy(() => import("../components/post/PostComments.js"));
const PostReacts = lazy(() => import("../components/post/PostReacts.js"));
const PortfolioContainer = lazy(() => import("./portfolio/PortfolioContainer.js"));
const LandingPage = lazy(() => import("../components/LandingPage"));
const AboutConnect = lazy(() => import("./AboutConnect"));
const PublicProfile = lazy(() => import("./PublicProfile"));
const PortfolioContact = lazy(() => import("./portfolio/PortfolioContact.js"));
const PortfolioHome = lazy(() => import("./portfolio/PortfolioHome.js"));
const PortfolioAbout = lazy(() => import("./portfolio/PortfolioAbout.js"));
const PortfolioBlog = lazy(() => import("./portfolio/PortfolioBlog.js"));
const PortfolioResume = lazy(() => import("./portfolio/PortfolioResume.js"));
const ConnectRequests = lazy(() => import("../components/connect/ConnectRequests"));
const ConnectSentRequests = lazy(() => import("../components/connect/ConnectSentRequests"));
const ConnectSuggest = lazy(() => import("../components/connect/ConnectSuggest"));
const ConnectHome = lazy(() => import("../components/connect/ConnectHome"));
const PlacesNearYou = lazy(() => import("../components/connect/PlacesNearYou"));
const Settings = lazy(() => import("./Settings"));
const ProfileSetting = lazy(() => import("../components/setting/ProfileSetting.js"));
const AccountSetting = lazy(() => import("../components/setting/AccountSetting.js"));
const PrivacySetting = lazy(() => import("../components/setting/PrivacySetting.js"));
const NotificationSetting = lazy(() => import("../components/setting/NotificationSetting.js"));
const StorageSetting = lazy(() => import("../components/setting/StorageSetting"));
const FeedSetting = lazy(() => import("../components/setting/FeedSetting"));
const MessageSetting = lazy(() => import("../components/setting/MessageSetting.js"));
const PreferenceSetting = lazy(() => import("../components/setting/PreferenceSetting.js"));
const PermissionsSetting = lazy(() => import("../components/setting/PermissionsSetting.js"));
const Youtebe = lazy(() => import("./Youtebe.js"));
const LudoGame = lazy(() => import("./ludo"));
const ChessGame = lazy(() => import("./ChessGame"));
const MediaPlayer = lazy(() => import("./MediaPlayer.js"));

// The Media Player used to live at /video-player. Old links (bookmarks, the
// pop-out player, AI agent) keep working and carry their state/query along.
const LegacyVideoPlayerRedirect = () => {
  const location = useLocation();
  return (
    <Navigate
      to={{ pathname: "/media-player", search: location.search, hash: location.hash }}
      state={location.state}
      replace
    />
  );
};
const Notes = lazy(() => import("./Notes.js"));
const Tasks = lazy(() => import("./Tasks.js"));
const FocusTimer = lazy(() => import("./FocusTimer.js"));
const Flashcards = lazy(() => import("./Flashcards.js"));
const Calendar = lazy(() => import("./Calendar.js"));
const Habits = lazy(() => import("./Habits.js"));
const HeartRate = lazy(() => import("./HeartRate.js"));
const BloodPressure = lazy(() => import("./BloodPressure.js"));
const WalkieTalkiePage = lazy(() => import("./WalkieTalkiePage.js"));
const CallRecordingsPage = lazy(() => import("./CallRecordingsPage.js"));
const Health = lazy(() => import("./Health.js"));
const Rehab = lazy(() => import("./recovery/RecoveryRoutes"));
const Camera = lazy(() => import("./Camera.js"));
const ExpoConsole = lazy(() => import("./ExpoConsole.js"));
const AIAgentModal = lazy(() =>
  import("../components/modal/AIAgentModal/AIAgentModal"),
);

const RouteFallback = () => {
  useEffect(() => () => NProgress.done(), []);

  return (
    <div id="site-loader" className="route-fallback">
      <div className="loader-logo-container">
        <BrandLogo busy />
      </div>
    </div>
  );
};

// import MicRecorder from 'mic-recorder-to-mp3';
// const recorder = new MicRecorder({ bitRate: 128 });
// recorder.start().then(() => {
//   console.log("Recording...");
// });

// // Stop and send to backend
// recorder.stop().getMp3().then(([buffer, blob]) => {
//   const file = new File(buffer, 'voice.mp3');
//   const reader = new FileReader();
//   reader.onload = () => {
//     const audioBase64 = reader.result.split(',')[1];
//     socket.emit('audio', audioBase64); // send base64 audio
//   };
//   reader.readAsDataURL(file);
// });

// Helper function to truncate text to maximum 10 words
const truncateToTenWords = (text) => {
  if (!text) return "";
  const words = String(text).trim().split(/\s+/);
  if (words.length > 10) {
    return words.slice(0, 10).join(" ") + "...";
  }
  return words.join(" ");
};

function showNotification(msg, chatWithId) {
  // If Web Push is active, the service worker already shows the system notification.
  // Showing another page Notification causes duplicates on iOS installed web apps.
  if (webNotificationService.hasActivePushSubscription()) {
    return;
  }
  if (typeof Notification === "undefined" || Notification.permission !== "granted") {
    return;
  }
  // Previously the click target was never passed and opened /message/undefined.
  const openChatId = chatWithId || msg?.senderId;

  const titleText =
    (msg?.title && String(msg.title).trim()) ||
    chatNotificationName(msg) ||
    "New Message";
  const rawBodyText =
    (msg?.message && String(msg.message).trim()) ||
    (msg?.text && String(msg.text).trim()) ||
    "You have a new message";
  const bodyText = truncateToTenWords(rawBodyText);

  const notification = new Notification(titleText, {
    body: bodyText,
    icon: chatNotificationIcon(msg) || config?.logo || undefined,
    // One OS notification per conversation, matching the Web Push tag.
    tag: openChatId ? `chat-${openChatId}` : `msg-${msg?._id || Date.now()}`,
  });

  notification.onclick = () => {
    window.focus();
    if (openChatId) window.location.href = `/message/${openChatId}`;
    notification.close();
  };
}

const speakText = (textOrMsg) => {
  const text =
    typeof textOrMsg === "string"
      ? textOrMsg
      : typeof textOrMsg?.message === "string"
        ? textOrMsg.message
        : "";

  if (!text || !text.trim()) return;

  speakMessageText(text);
};

const isAudioAttachmentUrl = (url) => {
  if (!url || typeof url !== "string") return false;
  const lower = url.toLowerCase();
  return (
    driveChatFile(url)?.[2] === "voice" ||
    lower.includes(".mp3") ||
    lower.includes(".wav") ||
    lower.includes(".ogg") ||
    lower.includes(".webm") ||
    lower.includes(".m4a") ||
    lower.includes("/audio/") ||
    lower.includes("voice-")
  );
};

// Track message notifications to prevent duplicate toasts across page reloads
// Store message IDs and last notification time for persistence
const DEDUP_STORAGE_KEY = "notifiedMessageIds"; // Store set of notified message IDs
const DEDUP_NOTIFICATIONS_KEY = "notifiedNotificationIds"; // Store set of notified notification IDs
const LAST_NOTIFICATION_FETCH_KEY = "lastNotificationFetchTime"; // Store last fetch timestamp
const DEDUP_WINDOW_MS = 24 * 60 * 60 * 1000; // Keep notified IDs for 24 hours, then auto-cleanup

const getNotifiedMessages = () => {
  try {
    const stored = localStorage.getItem(DEDUP_STORAGE_KEY);
    if (stored) {
      const parsed = JSON.parse(stored);
      // Clean up very old entries (more than 24 hours old)
      const now = Date.now();
      const cleaned = Object.fromEntries(
        Object.entries(parsed).filter(
          ([, timestamp]) => now - timestamp < DEDUP_WINDOW_MS,
        ),
      );
      return cleaned;
    }
  } catch (error) {
    console.error("Error loading notified messages:", error);
  }
  return {};
};

const saveNotifiedMessages = (obj) => {
  try {
    localStorage.setItem(DEDUP_STORAGE_KEY, JSON.stringify(obj));
  } catch (error) {
    console.error("Error saving notified messages:", error);
  }
};

const getLastNotificationFetchTime = () => {
  try {
    const stored = localStorage.getItem(LAST_NOTIFICATION_FETCH_KEY);
    return stored ? parseInt(stored, 10) : 0;
  } catch (error) {
    console.error("Error loading last notification fetch time:", error);
    return 0;
  }
};

const saveLastNotificationFetchTime = (timestamp) => {
  try {
    localStorage.setItem(LAST_NOTIFICATION_FETCH_KEY, String(timestamp));
  } catch (error) {
    console.error("Error saving last notification fetch time:", error);
  }
};

const getNotifiedNotifications = () => {
  try {
    const stored = localStorage.getItem(DEDUP_NOTIFICATIONS_KEY);
    if (stored) {
      const parsed = JSON.parse(stored);
      // Clean up very old entries (more than 24 hours old)
      const now = Date.now();
      const cleaned = Object.fromEntries(
        Object.entries(parsed).filter(
          ([, timestamp]) => now - timestamp < DEDUP_WINDOW_MS,
        ),
      );
      return cleaned;
    }
  } catch (error) {
    console.error("Error loading notified notifications:", error);
  }
  return {};
};

const saveNotifiedNotifications = (obj) => {
  try {
    localStorage.setItem(DEDUP_NOTIFICATIONS_KEY, JSON.stringify(obj));
  } catch (error) {
    console.error("Error saving notified notifications:", error);
  }
};

// Store message IDs that have been notified with their timestamps
// Using object {messageId: timestamp} instead of Set for persistence across reloads
const notifiedMessageIds = getNotifiedMessages();
// Only toast unseen messages from the last few minutes when catching up via
// HTTP, so opening the site on a new browser doesn't replay old messages.
const RECENT_MESSAGE_TOAST_MS = 10 * 60 * 1000;
// Used by the legacy `notification` socket handler (were never defined).
const recentMessageToasts = new Map(); // messageId -> timestamp
const TOAST_DEDUP_WINDOW = 5000;
const notifiedNotificationIds = getNotifiedNotifications();
let lastNotificationFetchTime = getLastNotificationFetchTime(); // Timestamp of last fetch

const Main = () => {
  const dispatch = useDispatch();
  const store = useStore();
  const { token, user, isAuthenticated, logout, loading: authLoading } = useAuth();
  // Logged-out, online visitors (and search crawlers) get the public landing
  // page and public profiles; offline visitors fall through to
  // ProtectedRoute's redirect to saved downloads.
  const isPublicVisitor =
    !authLoading &&
    !isAuthenticated &&
    !(typeof navigator !== "undefined" && navigator.onLine === false);
  const isLoading = useSelector((state) => state.option.isLoading);
  const myProfile = useSelector((state) => state.profile);
  // const settings = useSelector(state => state.setting)
  const params = useParams();
  const location = useLocation();
  const navigate = useNavigate();
  const isOnline = useOnlineStatus();
  const audioElement = useRef(null);
  const speakAudioElement = useRef(null);
  const pendingSpeakPayloadRef = useRef(null);
  const speakPlayPromiseRef = useRef(null);
  const speakPlayGenerationRef = useRef(0);
  const lastSpeakKeyRef = useRef({ key: "", at: 0 });
  const privateSpeakUrl = useRef(null);
  const navigationProgressTimeoutRef = useRef(null);
  const [audioReady, setAudioReady] = useState(false);

  const seoPages = [
    {
      match: /^\/$/,
      title: "Connect BD – Free Social Media & Video Call App by Ikramul",
      description:
        "Connect BD is a free social media app by Ikramul. Chat, make video and voice calls, share posts and stories, and join communities on web, Android and iPhone.",
    },
    {
      match: /^\/login$/,
      title: "Login | Connect BD by Ikramul",
      description:
        "Sign in to Connect BD by Ikramul to chat, share moments, and stay connected with connects and communities in Bangladesh.",
    },
    {
      match: /^\/signup$/,
      title: "Sign Up | Connect BD by Ikramul",
      description:
        "Create your Connect BD account today and start building your network on the leading social media app for Bangladesh users.",
    },
    {
      match: /^\/forgot-password$/,
      title: "Reset Password | Connect BD",
      description:
        "Reset your Connect BD password and get back to messaging, sharing, and calling your connects on the Connect social media app.",
    },
    {
      match: /^\/download-app\/?$/,
      title: "Connect Download – Get the Connect App for Android & iPhone",
      description:
        "Connect Download: get the free Connect App (Connect BD) for Android, iPhone and iPad. Chat, HD video calls, posts and communities. Install in minutes.",
    },
    {
      match: /^\/about\/?$/,
      title: "About Connect – Connect BD Social Media App by Ikramul",
      description:
        "About Connect (Connect BD): the free social media app by Ikramul for chat, video calls, posts and communities. Learn who built the Connect App and how to use Connect online.",
    },
    {
      match: /^\/privacy(-policy)?\/?$/,
      path: "/privacy-policy",
      title: "Privacy Policy | Connect BD",
      description:
        "How Connect BD collects, uses, shares and protects your information when you use the Connect website and mobile apps.",
    },
    {
      match: /^\/terms(-of-service)?\/?$/,
      path: "/terms-of-service",
      title: "Terms of Service | Connect BD",
      description:
        "The terms and rules for using Connect BD, the social media app for messaging, video calls, sharing moments and communities.",
    },
    {
      match: /^\/delete-account\/?$/,
      title: "Delete your account | Connect BD",
      description:
        "How to delete your Connect BD account in the app or on the website, and what is deleted with it.",
    },
    {
      match: /^\/child-safety\/?$/,
      title: "Child safety standards | Connect BD",
      description:
        "Connect BD's standards against child sexual abuse and exploitation, how to report it, and what we do about it.",
    },
    // Keep in sync with PUBLIC_PAGES in server.js, which serves these per
    // route to crawlers and marks every other route noindex.
    // /portfolio/* SEO is owned by PortfolioSEO (name-focused Person schema)
  ];

  // Live online/offline statuses of connects (socket presence).
  useEffect(() => {
    startPresence();
  }, []);

  useEffect(() => {
    const pathname = location.pathname || "/";
    // Portfolio routes manage their own meta tags for name-search SEO
    if (pathname.startsWith("/portfolio")) return;

    const baseUrl = "https://connect-bd.online";
    const publicPage = seoPages.find((page) => page.match.test(pathname));
    const pageMeta = publicPage || seoPages[0];

    // Pages behind login stay out of the index (server.js sends the same).
    const robots = document.querySelector('meta[name="robots"]');
    if (robots) {
      robots.setAttribute(
        "content",
        publicPage
          ? "index, follow, max-image-preview:large, max-snippet:-1, max-video-preview:-1"
          : "noindex, follow"
      );
    }

    document.title = pageMeta.title;
    document.documentElement.lang = "en";

    const updateMeta = (selector, value) => {
      const element = document.querySelector(selector);
      if (element) {
        element.setAttribute("content", value);
      }
    };

    updateMeta('meta[name="description"]', pageMeta.description);
    updateMeta('meta[property="og:title"]', pageMeta.title);
    updateMeta('meta[property="og:description"]', pageMeta.description);
    updateMeta('meta[name="twitter:title"]', pageMeta.title);
    updateMeta('meta[name="twitter:description"]', pageMeta.description);
    // Alias URLs (e.g. /privacy) point at their main page.
    const canonicalUrl = `${baseUrl}${publicPage?.path || pathname}`;
    updateMeta('meta[property="og:url"]', canonicalUrl);

    const canonical = document.querySelector('link[rel="canonical"]');
    if (canonical) {
      canonical.setAttribute("href", canonicalUrl);
    }
  }, [location.pathname]);

  // Create audio element dynamically only when needed
  const getOrCreateAudioElement = () => {
    if (!audioElement.current) {
      const audio = document.createElement("audio");
      audio.preload = "none";
      audio.muted = true;
      audio.style.display = "none";
      document.body.appendChild(audio);
      audioElement.current = audio;
    }
    return audioElement.current;
  };

  const getOrCreateSpeakAudioElement = () => {
    if (!speakAudioElement.current) {
      const audio = document.createElement("audio");
      audio.preload = "auto";
      audio.muted = false;
      audio.volume = 1;
      audio.style.display = "none";
      audio.setAttribute("playsinline", "true");
      audio.setAttribute("webkit-playsinline", "true");
      audio.crossOrigin = "anonymous";
      document.body.appendChild(audio);
      audio.addEventListener("ended", () => {
        if (privateSpeakUrl.current) URL.revokeObjectURL(privateSpeakUrl.current);
        privateSpeakUrl.current = null;
      });
      speakAudioElement.current = audio;
    }
    return speakAudioElement.current;
  };

  const resolveSpeakSrc = (audioUrl) => {
    try {
      return new URL(audioUrl, window.location.href).href;
    } catch (_e) {
      return audioUrl;
    }
  };

  const playSpokenVoiceMessage = useCallback(async (payload = {}) => {
    // Never play a spoken message over a call (both sides would hear it).
    if (isCallBusy()) {
      pendingSpeakPayloadRef.current = null;
      return true;
    }
    const audioUrl = payload?.attachment;
    if (!audioUrl || !isAudioAttachmentUrl(audioUrl)) return false;

    const resolvedSrc = resolveSpeakSrc(audioUrl);
    const now = Date.now();
    const currentEl = speakAudioElement.current;
    if (
      lastSpeakKeyRef.current.key === resolvedSrc &&
      now - lastSpeakKeyRef.current.at < 400 &&
      currentEl &&
      !currentEl.paused
    ) {
      return true;
    }
    lastSpeakKeyRef.current = { key: resolvedSrc, at: now };

    const el = getOrCreateSpeakAudioElement();
    if (!el) return false;

    const generation = ++speakPlayGenerationRef.current;

    try {
      resumeAudioFromGesture();
    } catch (_e) {}

    // Wait for any in-flight play() to settle before pausing. Calling pause()
    // while play() is pending throws AbortError and sounds "blocked".
    const inFlight = speakPlayPromiseRef.current;
    speakPlayPromiseRef.current = null;
    if (inFlight) {
      try {
        await inFlight;
      } catch (_e) {}
    }

    if (generation !== speakPlayGenerationRef.current) return true;

    try {
      if (!el.paused) {
        el.pause();
      }
    } catch (_e) {}

    if (privateSpeakUrl.current) URL.revokeObjectURL(privateSpeakUrl.current);
    privateSpeakUrl.current = null;
    const currentSrc = el.currentSrc || el.src || "";
    if (driveChatFile(audioUrl)) {
      try {
        const { data } = await fetchDriveChatFile(audioUrl);
        if (generation !== speakPlayGenerationRef.current || isCallBusy()) return true;
        privateSpeakUrl.current = URL.createObjectURL(data);
        el.src = privateSpeakUrl.current;
      } catch {
        return false;
      }
    } else if (currentSrc !== resolvedSrc) {
      el.src = audioUrl;
    } else {
      try {
        el.currentTime = 0;
      } catch (_e) {}
    }

    el.muted = false;
    el.volume = 1;

    try {
      const playPromise = el.play();
      speakPlayPromiseRef.current = playPromise;
      if (playPromise) {
        await playPromise;
      }
      if (speakPlayPromiseRef.current === playPromise) {
        speakPlayPromiseRef.current = null;
      }
      if (generation !== speakPlayGenerationRef.current) return true;
      pendingSpeakPayloadRef.current = null;
      return true;
    } catch (error) {
      if (speakPlayPromiseRef.current) {
        speakPlayPromiseRef.current = null;
      }
      if (generation !== speakPlayGenerationRef.current) return true;
      if (error?.name === "AbortError") {
        return true;
      }
      pendingSpeakPayloadRef.current = payload;
      console.warn(
        "Background voice playback blocked by browser policy:",
        error,
      );
      return false;
    }
  }, []);

  const [isTabActive, setIsTabActive] = useState(!document.hidden);
  const isTabActiveRef = useRef(isTabActive);
  const notificationIntervalRef = useRef(null);
  const [pendingLudoInvites, setPendingLudoInvites] = useState([]);
  // Track shown ludo invite toasts to prevent duplicates
  const shownLudoInviteToastsRef = useRef(new Map()); // inviteKey -> timestamp
  // Track current active ludo invite toast ID (only one toast at a time)
  const currentLudoInviteToastIdRef = useRef(null);
  const [pendingChessInvites, setPendingChessInvites] = useState([]);
  const shownChessInviteToastsRef = useRef(new Map());
  const currentChessInviteToastIdRef = useRef(null);

  const profileId = user?.profile;

  // The store starts with the cached data of whoever was signed in when the
  // page loaded (see utils/bootCache.js). If a different account signs in
  // without a reload, drop all of it before that account's data loads.
  // Declared before the effects that fetch the signed-in account's data.
  const storeOwnerRef = useRef(BOOT_OWNER_ID);
  useEffect(() => {
    if (!isAuthenticated || !profileId) return;
    const owner = String(profileId);
    if (storeOwnerRef.current && storeOwnerRef.current !== owner) {
      dispatch(clearAllState());
    }
    storeOwnerRef.current = owner;
  }, [profileId, isAuthenticated, dispatch]);

  useEffect(() => {
    isTabActiveRef.current = isTabActive;
  }, [isTabActive]);

  useEffect(() => {
    if (!token || !profileId || !isAuthenticated) return;

    const abortController = new AbortController();

    api
      .get("setting", {
        params: {
          profileId,
        },
        signal: abortController.signal,
      })
      .then((res) => {
        if (res.status == 200) {
          dispatch(loadSettings(res.data));
          applyThemeMode(res.data?.themeMode);
        }
      })
      .catch((err) => {
        // Don't log aborted requests as errors
        if (err.code !== "ECONNABORTED" && err.name !== "CanceledError") {
          console.error("Error fetching settings:", err);
        }
      });

    return () => {
      abortController.abort();
    };
  }, [token, profileId, isAuthenticated, dispatch]);

  // Initialize web notifications (keep push subscription across remounts)
  useEffect(() => {
    if (profileId && token && isAuthenticated) {
      const initializeNotifications = async () => {
        try {
          const success = await webNotificationService.initialize(
            profileId,
            api,
          );
          if (success) {
            console.log("Web notifications initialized successfully");
          }
        } catch (error) {
          console.error("Failed to initialize web notifications:", error);
        }
      };

      initializeNotifications();
    }
    // Do NOT unsubscribe on unmount — that kills iOS background push
  }, [profileId, token, isAuthenticated]);

  // Restore incoming call UI when user opens a Web Push call notification (iOS PWA)
  useEffect(() => {
    return initIncomingCallPushBridge();
  }, []);

  // senderId: a chat message's sender, whose own message sound (chat → User
  // information → Sounds) plays instead of the default; null = Silent.
  const playSound = async (senderId = null) => {
    const state = store.getState();
    const soundSrc = senderId
      ? resolveMessageSoundSrc({
          userId: state.profile?._id,
          senderId,
          settings: state.setting,
        })
      : config?.defaultNotificationSound;
    if (!soundSrc) return;
    try {
      // Use preloaded audio for better performance and background playback
      await audioPreloader.playNotificationSound(soundSrc);
    } catch (e) {
      console.warn("Audio play error, falling back to legacy method:", e);
      // Fallback to legacy method if preloader fails
      try {
        const el = getOrCreateAudioElement();
        const targetSrc = soundSrc;
        if (!targetSrc) {
          console.warn("Notification sound URL not configured");
          return;
        }

        const currentSrc = el.src || "";
        if (
          !currentSrc ||
          currentSrc.includes("data:audio") ||
          currentSrc !== targetSrc
        ) {
          el.src = targetSrc;
          el.load();
        }

        el.currentTime = 0;
        el.muted = false;

        const playPromise = el.play();
        if (playPromise !== undefined) {
          playPromise.catch((error) => {
            if (!audioReady) {
              console.warn(
                "Notification sound blocked, attempting to unlock...",
              );
              const tryUnlock = async () => {
                try {
                  const silentAudio = new Audio(
                    "data:audio/wav;base64,UklGRigAAABXQVZFZm10IBAAAAABAAEAQB8AAEAfAAABAAgAZGF0YQAAAAA=",
                  );
                  silentAudio.muted = true;
                  await silentAudio.play();
                  silentAudio.pause();
                  setAudioReady(true);
                  el.play().catch((err) => {
                    console.warn(
                      "Failed to play notification sound after unlock:",
                      err,
                    );
                  });
                } catch (unlockError) {
                  console.warn("Failed to unlock audio:", unlockError);
                }
              };
              tryUnlock();
            } else {
              console.warn("Failed to play notification sound:", error);
            }
          });
        }
      } catch (fallbackError) {
        console.warn("Fallback audio play also failed:", fallbackError);
      }
    }
  };
  const notify = (text, senderName, senderPP, link, senderId = null) => {
    playSound(senderId);
    showMessageToast(text, senderName, senderPP, link);
  };

  useEffect(() => {
    // Wait for both profileId AND token to be available
    if (!profileId || !token || !isAuthenticated) {
      console.log("⏳ Waiting for auth...", {
        profileId: !!profileId,
        token: !!token,
        isAuthenticated,
      });
      return;
    }

    console.log("✅ Fetching initial data with auth");

    const abortController = new AbortController();

    // Paint the last known chat list at once (only into an empty list, so a
    // re-run never rolls back live updates), then always load the current one:
    // messages may have arrived while the app was closed.
    const chatListKey = `chatList:${profileId}`;
    const currentContacts = store.getState().message;
    if (!Array.isArray(currentContacts) || currentContacts.length === 0) {
      const lastKnownContacts = peekCachedResource(chatListKey, CHAT_LIST_STALE_MS);
      if (Array.isArray(lastKnownContacts) && lastKnownContacts.length > 0) {
        dispatch(addMessages(lastKnownContacts, true));
      }
    }

    // Not cancellable like the request below: drop a late answer for a
    // session that has ended (logout / another account). An empty list is a
    // real answer and replaces the painted one.
    let cancelled = false;
    fetchChatListCached(profileId, { forceRefresh: true })
      .then((contacts) => {
        if (cancelled || !Array.isArray(contacts)) return;
        dispatch(addMessages(contacts, true));
      })
      .catch((err) => {
        if (err.code !== "ECONNABORTED" && err.name !== "CanceledError") {
          console.error("Error fetching messages:", err);
        }
      });

    api
      .get("notification/", {
        params: {
          profileId,
          limit: 50,
        },
        signal: abortController.signal,
      })
      .then((res) => {
        console.log("oldNotifications", res.data);
        dispatch(addNotifications(res?.data, true));
      })
      .catch((err) => {
        // Don't log aborted requests as errors
        if (err.code !== "ECONNABORTED" && err.name !== "CanceledError") {
          console.error("Error fetching notifications:", err);
        }
      });

    return () => {
      cancelled = true;
      abortController.abort();
    };
  }, [profileId, token, isAuthenticated, dispatch, store]);

  // Unlock audio on first user interaction (autoplay policy)
  useEffect(() => {
    const unlock = () => {
      const tryUnlock = async () => {
        try {
          // Create audio element dynamically only when unlocking
          const el = getOrCreateAudioElement();
          // Use silent audio data URL for unlocking (prevents downloading notification sound)
          // Generate a valid WAV file with proper headers and sample data
          const sampleRate = 44100;
          const duration = 0.1; // 100ms
          const numSamples = Math.floor(sampleRate * duration);
          const numChannels = 1;
          const bitsPerSample = 16;
          const bytesPerSample = bitsPerSample / 8;
          const dataSize = numSamples * numChannels * bytesPerSample;

          // WAV file structure
          const buffer = new ArrayBuffer(44 + dataSize);
          const view = new DataView(buffer);

          // RIFF header
          const writeString = (offset, string) => {
            for (let i = 0; i < string.length; i++) {
              view.setUint8(offset + i, string.charCodeAt(i));
            }
          };

          writeString(0, "RIFF");
          view.setUint32(4, 36 + dataSize, true); // File size - 8
          writeString(8, "WAVE");

          // fmt chunk
          writeString(12, "fmt ");
          view.setUint32(16, 16, true); // fmt chunk size
          view.setUint16(20, 1, true); // Audio format (PCM)
          view.setUint16(22, numChannels, true);
          view.setUint32(24, sampleRate, true);
          view.setUint32(28, sampleRate * numChannels * bytesPerSample, true); // Byte rate
          view.setUint16(32, numChannels * bytesPerSample, true); // Block align
          view.setUint16(34, bitsPerSample, true);

          // data chunk
          writeString(36, "data");
          view.setUint32(40, dataSize, true);
          // Data is already zeros (silence) since ArrayBuffer initializes to 0

          // Convert to base64
          const bytes = new Uint8Array(buffer);
          let binary = "";
          for (let i = 0; i < bytes.length; i++) {
            binary += String.fromCharCode(bytes[i]);
          }
          const base64 = btoa(binary);
          const silentAudio = `data:audio/wav;base64,${base64}`;
          el.src = silentAudio;
          el.muted = true;
          el.currentTime = 0;
          await el.play();
          el.pause();
          el.currentTime = 0;
          el.muted = false;
          // Clear src after unlock so notification sound can be lazy loaded
          el.removeAttribute("src");
          setAudioReady(true);
          console.log("🔊 Notification audio unlocked");
        } catch (e) {
          console.warn("Audio unlock attempt failed:", e);
        }
      };
      tryUnlock();
    };
    window.addEventListener("click", unlock, { once: true });
    window.addEventListener("keydown", unlock, { once: true });
    window.addEventListener("touchstart", unlock, { once: true });
    return () => {
      window.removeEventListener("click", unlock);
      window.removeEventListener("keydown", unlock);
      window.removeEventListener("touchstart", unlock);
    };
  }, []);

  // Retry pending voice speak-message playback when media becomes unlocked or
  // when the app regains foreground.
  useEffect(() => {
    const retryPendingSpeak = () => {
      if (document.hidden) return;
      if (speakPlayPromiseRef.current) return;
      const el = speakAudioElement.current;
      if (el && !el.paused) return;
      const payload = pendingSpeakPayloadRef.current;
      if (!payload) return;
      playSpokenVoiceMessage(payload);
    };

    if (audioReady) {
      retryPendingSpeak();
    }

    window.addEventListener("focus", retryPendingSpeak);
    document.addEventListener("click", retryPendingSpeak);
    document.addEventListener("touchstart", retryPendingSpeak, {
      passive: true,
    });

    return () => {
      window.removeEventListener("focus", retryPendingSpeak);
      document.removeEventListener("click", retryPendingSpeak);
      document.removeEventListener("touchstart", retryPendingSpeak);
    };
  }, [audioReady, playSpokenVoiceMessage]);

  // HTTP-based notification polling - memoized to prevent recreation on every render
  const fetchNotifications = useCallback(async () => {
    if (!profileId) return;

    // Skip fetch if tab is not active (optimization for background tabs)
    if (!isTabActiveRef.current) return;

    try {
      const response = await api.get("/notification/new", {
        params: { profileId },
      });

      if (
        response.data.notifications &&
        response.data.notifications.length > 0
      ) {
        response.data.notifications.forEach((notification) => {
          dispatch(addNotification(notification));

          const notificationId =
            notification._id?.toString() || notification._id;

          // Skip if this notification was already shown before
          if (notifiedNotificationIds[notificationId]) {
            console.log("⏭️ Skipping duplicate notification:", notificationId);
            return;
          }

          // Skip toast and browser notification for message types
          if (notification.type !== "message") {
            // Mark as notified
            notifiedNotificationIds[notificationId] = Date.now();
            saveNotifiedNotifications(notifiedNotificationIds);

            console.log("📢 Showing notification:", notificationId);
            const notificationLink = getNotificationLink(notification);
            notify(
              notification.text,
              false,
              notification.icon,
              notificationLink,
            );

            // Mark notification as seen on backend (prevent re-showing on reload)
            api
              .post("/notification/view", { notificationId })
              .catch((err) =>
                console.warn("Failed to mark notification as seen:", err),
              );

            // Skip page Notification when Web Push is subscribed (SW already shows it)
            if (
              webNotificationService.isPermissionGranted &&
              !webNotificationService.hasActivePushSubscription()
            ) {
              const browserNotification = new Notification(
                notification.title || "Connect",
                {
                  body: truncateToTenWords(notification.text),
                  icon: notification.icon || "/apple-touch-icon.png",
                  tag: `notification_${notification._id || Date.now()}`,
                  data: {
                    url: notificationLink,
                    notificationId: notification._id,
                  },
                },
              );

              browserNotification.onclick = () => {
                window.open(notificationLink, "_self");
                browserNotification.close();
              };

              setTimeout(() => {
                browserNotification.close();
              }, 5000);
            }
          }
        });
      }
    } catch (error) {
      console.error("Error fetching notifications:", error);
    }
  }, [profileId, dispatch]);

  // HTTP-based message polling - memoized to prevent recreation on every render
  const fetchNewMessages = useCallback(async () => {
    if (!profileId) return;
    if (typeof document !== "undefined" && document.hidden) return;

    try {
      const response = await api.get("/message/new-messages", {
        params: { profileId },
      });

      if (response.data.messages && response.data.messages.length > 0) {
        const fetchTime = Date.now();

        response.data.messages.forEach((updatedMessage) => {
          // Validate message has required fields (senderId or receiverId)
          if (!updatedMessage.senderId && !updatedMessage.receiverId) {
            console.warn(
              "Skipping invalid message - missing senderId and receiverId:",
              updatedMessage._id,
            );
            return;
          }

          // Always dispatch to update state (for message history/storage)
          dispatch(newMessage(updatedMessage, profileId));

          const messageId =
            updatedMessage._id?.toString() || updatedMessage._id;

          // Only show notification if message has NOT been notified before
          if (notifiedMessageIds[messageId]) {
            // Message was already notified, skip
            console.log(
              "⏭️ Skipping duplicate notification for message:",
              messageId,
            );
            return;
          }

          // Mark this message as notified with timestamp
          notifiedMessageIds[messageId] = Date.now();
          saveNotifiedMessages(notifiedMessageIds);

          console.log(
            "📬 API: Showing notification for message:",
            messageId,
            "from:",
            updatedMessage.senderId,
          );

          // Update sender's online status
          if (updatedMessage.senderId) {
            const connectOnlineEvent = new CustomEvent("connect_online_client", {
              detail: { profileId: updatedMessage.senderId },
            });
            window.dispatchEvent(connectOnlineEvent);
          }

          const sentAt = new Date(updatedMessage.timestamp || 0).getTime();
          const isRecent =
            Number.isFinite(sentAt) && fetchTime - sentAt < RECENT_MESSAGE_TOAST_MS;
          const isQuietCallLog =
            updatedMessage.messageType === "call" &&
            updatedMessage.callEvent !== "missed";
          if (
            isRecent &&
            !isQuietCallLog &&
            !isViewingChatWith(updatedMessage.senderId)
          ) {
            const senderName = updatedMessage.senderName || "Connect";
            const senderPP = updatedMessage.senderPP || config?.defaultProfile;
            notify(
              truncateToTenWords(chatMessagePreview(updatedMessage)),
              senderName,
              senderPP,
              "/message/" + updatedMessage.senderId,
              updatedMessage.senderId,
            );
          }

          // Note: Do NOT open sticky chat here - socket handler will handle it
          // This prevents duplicate sticky chat boxes from API polling
        });

        // Update the last fetch time
        lastNotificationFetchTime = fetchTime;
        saveLastNotificationFetchTime(fetchTime);
      }
    } catch (error) {
      console.error("Error fetching new messages:", error);
    }
  }, [profileId, dispatch]);

  useEffect(() => {
    if (!profileId) {
      // Clear interval if profileId is not available
      if (notificationIntervalRef.current) {
        clearInterval(notificationIntervalRef.current);
        notificationIntervalRef.current = null;
      }
      return;
    }

    // Clear any existing interval before creating a new one
    if (notificationIntervalRef.current) {
      clearInterval(notificationIntervalRef.current);
      notificationIntervalRef.current = null;
    }

    fetchNotifications();
    fetchNewMessages();

    notificationIntervalRef.current = setInterval(() => {
      fetchNotifications();
    }, 90000);

    // Listen for new messages via socket instead of polling
    const handleNewMessageToUser = (data) => {
      console.log("Main received new message via socket:", data);
      if (
        data.updatedMessage &&
        idOf(data.updatedMessage.receiverId) === idOf(profileId)
      ) {
        // Process the message for notifications and UI updates
        const updatedMessage = data.updatedMessage;

        // Validate message has required fields
        if (!updatedMessage.senderId) {
          console.warn(
            "Skipping socket message - missing senderId:",
            updatedMessage._id,
          );
          return;
        }

        // Update sender's online status
        if (updatedMessage.senderId) {
          const connectOnlineEvent = new CustomEvent("connect_online_client", {
            detail: { profileId: updatedMessage.senderId },
          });
          window.dispatchEvent(connectOnlineEvent);
        }

        // Client-side deduplication: skip if already notified
        const messageId = updatedMessage._id?.toString() || updatedMessage._id;

        if (notifiedMessageIds[messageId]) {
          // Message was already notified before
          console.log(
            "⏭️ Skipping duplicate socket notification for message:",
            messageId,
          );
          return;
        }

        // Mark this message as notified with timestamp
        notifiedMessageIds[messageId] = Date.now();
        saveNotifiedMessages(notifiedMessageIds);

        console.log(
          "📬 Socket: Showing notification for message:",
          messageId,
          "from:",
          updatedMessage.senderId,
        );

        // "Call ended" logs are informational; only missed calls alert.
        const isQuietCallLog =
          updatedMessage.messageType === "call" &&
          updatedMessage.callEvent !== "missed";
        const senderName = data.senderName || "Connect";
        const senderPP = data.senderPP || config?.defaultProfile;
        const preview = chatMessagePreview(updatedMessage);

        // Voice / photo / video messages used to produce no alert at all
        // (only non-empty text did), and the chat on screen still toasted.
        if (!isQuietCallLog && !isViewingChatWith(updatedMessage.senderId)) {
          if (document.visibilityState === "visible") {
            notify(
              truncateToTenWords(preview),
              senderName,
              senderPP,
              "/message/" + updatedMessage.senderId,
              updatedMessage.senderId,
            );
          } else {
            // Background tab without Web Push: fall back to a page
            // Notification (showNotification is a no-op when Web Push is on,
            // because the service worker already displays it).
            playSound(updatedMessage.senderId);
            showNotification(
              {
                _id: updatedMessage._id,
                senderId: updatedMessage.senderId,
                messageType: updatedMessage.messageType,
                senderName,
                senderPP,
                message: preview,
              },
              updatedMessage.senderId,
            );
          }
        }

        // Handle sticky chat opening
        const isOnMessagePage = window.location.pathname.startsWith("/message");
        if (!isOnMessagePage && updatedMessage.senderId && !isQuietCallLog) {
          let isChatOpen = false;
          try {
            isChatOpen =
              typeof window.isStickyChatOpen === "function"
                ? window.isStickyChatOpen(updatedMessage.senderId)
                : false;
          } catch (error) {
            console.warn("Error checking if chat is open:", error);
            isChatOpen = false;
          }

          if (!isChatOpen) {
            console.log(
              "💬 Dispatching openStickyChat for:",
              updatedMessage.senderId,
            );
            const openChatEvent = new CustomEvent("openStickyChat", {
              detail: { profileId: updatedMessage.senderId },
            });
            window.dispatchEvent(openChatEvent);
          } else {
            console.log("✅ Chat already open for:", updatedMessage.senderId);
          }
        } else {
          console.log(
            "📄 On message page or no senderId, skipping sticky chat",
          );
        }

        // Update last notification fetch time for persistence
        lastNotificationFetchTime = Date.now();
        saveLastNotificationFetchTime(lastNotificationFetchTime);

        // Dispatch message for Redux state
        dispatch(newMessage(updatedMessage, profileId));
        emitChatMessage(updatedMessage);
      }
    };

    socket.on("newMessageToUser", handleNewMessageToUser);

    // Messages that arrived while the socket was disconnected (sleep, network
    // switch, server restart) never reach the realtime handler; poll once on
    // reconnect and when the tab becomes visible. Already-alerted ids are
    // skipped by notifiedMessageIds.
    const catchUpMissedMessages = () => {
      fetchNewMessages();
    };
    const handleVisibleCatchUp = () => {
      if (document.visibilityState === "visible") catchUpMissedMessages();
    };
    socket.on("connect", catchUpMissedMessages);
    document.addEventListener("visibilitychange", handleVisibleCatchUp);

    return () => {
      socket.off("connect", catchUpMissedMessages);
      document.removeEventListener("visibilitychange", handleVisibleCatchUp);
      // Clean up interval
      if (notificationIntervalRef.current) {
        clearInterval(notificationIntervalRef.current);
        notificationIntervalRef.current = null;
      }
      socket.off("newMessageToUser", handleNewMessageToUser);
    };
  }, [profileId, fetchNotifications, fetchNewMessages, dispatch]);

  // A message edited by either participant (on any device): update chat-list
  // previews and that conversation's cached history, even if it isn't open.
  useEffect(() => {
    if (!profileId) return undefined;

    const handleMessageEdited = (payload) => {
      if (!payload) return;
      dispatch(messageEdited(payload));
      const connectId = otherContactId(payload, profileId);
      if (!connectId) return;
      const cached = MessageCacheManager.getCachedMessages(profileId, connectId);
      if (!Array.isArray(cached) || cached.length === 0) return;
      const next = applyMessageEdit(cached, payload);
      if (next !== cached) {
        MessageCacheManager.setCachedMessages(profileId, connectId, next);
      }
    };

    socket.on("messageEdited", handleMessageEdited);
    return () => {
      socket.off("messageEdited", handleMessageEdited);
    };
  }, [profileId, dispatch]);

  // Message status (server utils/messageStatus.js) for the chat list and the
  // header / tab badges: my messages delivered or seen, messages I read on
  // another device, and "mark all as read" done anywhere.
  useEffect(() => {
    if (!profileId) return undefined;

    const handleDelivered = (data) =>
      dispatch(messageStatusChanged("delivered", data, profileId));
    const handleSeen = (data) =>
      dispatch(messageStatusChanged("seen", data, profileId));
    const handleAllSeen = (data) => {
      if (data?.receiverId && idOf(data.receiverId) !== idOf(profileId)) return;
      dispatch(allMessagesRead(profileId, data?.connectId ? [data.connectId] : null));
      // Their chat notifications are read too (same tag the chat page clears).
      const senderIds = Array.isArray(data?.senderIds) ? data.senderIds : [];
      if (!senderIds.length || typeof navigator === "undefined") return;
      navigator.serviceWorker?.ready
        ?.then((registration) =>
          Promise.all(
            senderIds.map((id) =>
              registration.getNotifications({ tag: `chat-${idOf(id)}` }),
            ),
          ),
        )
        .then((groups) => {
          (groups || []).flat().forEach((notification) => notification.close());
        })
        .catch(() => {});
    };
    // A message reached this open tab: delivered (the sender's double check).
    const handleIncoming = (data) => {
      const message = data?.updatedMessage;
      const messageId = idOf(message?._id);
      if (!messageId || messageId.startsWith("temp-")) return;
      if (idOf(message.receiverId) !== idOf(profileId)) return;
      if (idOf(message.senderId) === idOf(profileId)) return;
      if (message.isDelivered || message.isSeen) return;
      socket.emit("markDelivered", { messageIds: [messageId] });
    };

    socket.on("messagesDelivered", handleDelivered);
    socket.on("messageSeen", handleSeen);
    socket.on("seenMessage", handleSeen);
    socket.on("allMessagesSeen", handleAllSeen);
    socket.on("newMessageToUser", handleIncoming);
    return () => {
      socket.off("messagesDelivered", handleDelivered);
      socket.off("messageSeen", handleSeen);
      socket.off("seenMessage", handleSeen);
      socket.off("allMessagesSeen", handleAllSeen);
      socket.off("newMessageToUser", handleIncoming);
    };
  }, [profileId, dispatch]);

  // Deleted conversations / messages leave the header and tab badges and
  // previews (socket for either participant, window event for this tab).
  useEffect(() => {
    if (!profileId) return undefined;

    const handleConversationDeleted = (data) => {
      const payload = data?.detail || data || {};
      if (!payload.connectId || idOf(payload.profileId) !== idOf(profileId)) return;
      clearConversationCaches(profileId, payload.connectId);
      dispatch(conversationDeleted(payload.connectId));
    };
    const handleMessageDeleted = (messageId) => {
      if (!messageId) return;
      invalidateCachedResource(`chatList:${profileId}`);
      dispatch(messageDeleted(messageId));
    };

    socket.on("conversationDeleted", handleConversationDeleted);
    window.addEventListener(CONVERSATION_DELETED_EVENT, handleConversationDeleted);
    socket.on("deleteMessage", handleMessageDeleted);
    return () => {
      socket.off("conversationDeleted", handleConversationDeleted);
      window.removeEventListener(CONVERSATION_DELETED_EVENT, handleConversationDeleted);
      socket.off("deleteMessage", handleMessageDeleted);
    };
  }, [profileId, dispatch]);

  useEffect(() => {
    const handleVisibilityChange = () => {
      setIsTabActive(!document.hidden);
    };

    document.addEventListener("visibilitychange", handleVisibilityChange);

    return () => {
      document.removeEventListener("visibilitychange", handleVisibilityChange);
    };
  }, []);

  useEffect(() => {
    const handleNotification = (msg, senderName, senderPP) => {
      if (isTabActive == true) {
        // Client-side deduplication: Check if we've already shown a toast for this message
        const messageId =
          msg._id?.toString() ||
          msg._id ||
          `${msg.senderId}_${msg.message?.substring(0, 50)}`;
        const now = Date.now();
        const lastToastTime = recentMessageToasts.get(messageId);

        if (lastToastTime && now - lastToastTime < TOAST_DEDUP_WINDOW) {
          console.log(
            `Skipping duplicate toast for notification message ${messageId} (shown ${now - lastToastTime}ms ago)`,
          );
          return; // Skip showing duplicate toast
        }

        // Mark this message as having shown a toast
        recentMessageToasts.set(messageId, now);

        // Clean up old entries
        for (const [msgId, timestamp] of recentMessageToasts.entries()) {
          if (now - timestamp > TOAST_DEDUP_WINDOW) {
            recentMessageToasts.delete(msgId);
          }
        }

        // notify() plays the sound (calling playSound() here too played it twice).
        notify(
          truncateToTenWords(msg.message),
          senderName,
          senderPP,
          "/message/" + msg.senderId,
          msg.senderId,
        );
        dispatch(newMessage(msg));
      } else {
        if (Notification && Notification.permission === "granted") {
          showNotification(msg);
        } else if (Notification.permission !== "denied") {
          Notification.requestPermission().then((permission) => {
            if (permission === "granted") {
              showNotification(msg);
            }
          });
        }
      }
    };

    const handleSpeakMessage = async (payload = {}) => {
      if (isCallBusy()) return;
      const isAudioSpeakRequest =
        payload?.messageType === "audio" ||
        isAudioAttachmentUrl(payload?.attachment);

      if (isAudioSpeakRequest) {
        await playSpokenVoiceMessage(payload);
        return;
      }

      speakText(payload);
    };

    socket.on("notification", handleNotification);
    socket.on("speak_message", handleSpeakMessage);

    return () => {
      socket.off("notification", handleNotification);
      socket.off("speak_message", handleSpeakMessage);
    };
  }, [socket, isTabActive, dispatch, playSpokenVoiceMessage]);

  // Incoming bump: play sound even when this tab is unfocused
  useEffect(() => {
    if (!profileId || !isAuthenticated) return;

    const playIncomingBump = async (payload = {}) => {
      const sender = payload.myProfileData || {};
      const senderId = String(
        payload.senderId || sender._id || payload.from || "",
      );
      if (senderId && senderId === String(profileId)) return;

      const dedupeKey = senderId || "unknown";
      const now = Date.now();
      if (now - (playIncomingBump._last?.[dedupeKey] || 0) < 3000) return;
      playIncomingBump._last = playIncomingBump._last || {};
      playIncomingBump._last[dedupeKey] = now;

      playBumpSound();

      const senderName = sender.fullName || payload.senderName || "Someone";
      const senderPic = sender.profilePic || payload.senderPic || false;
      const chatLink = senderId ? `/message/${senderId}` : "/message";

      if (!document.hidden) {
        showMessageToast("bumped you", senderName, senderPic, chatLink, {
          toastId: `bump-${dedupeKey}`,
        });
      } else if (
        Notification.permission === "granted" &&
        !webNotificationService.hasActivePushSubscription?.()
      ) {
        try {
          const notification = new Notification("You were bumped!", {
            body: `${senderName} bumped you`,
            icon: senderPic || config?.logo || "/logo192.png",
            tag: `bump-${senderId || Date.now()}`,
            silent: true,
          });
          notification.onclick = () => {
            window.focus();
            if (senderId) window.location.href = chatLink;
            notification.close();
          };
        } catch (_e) {}
      }
    };

    const handleBumpUser = (payload) => {
      playIncomingBump(payload);
    };

    const handleSwMessage = (event) => {
      const msg = event.data || {};
      if (msg.type === "PLAY_BUMP") {
        playIncomingBump(msg.data || msg);
      }
    };

    socket.on("bumpUser", handleBumpUser);
    navigator.serviceWorker?.addEventListener?.("message", handleSwMessage);

    return () => {
      socket.off("bumpUser", handleBumpUser);
      navigator.serviceWorker?.removeEventListener?.(
        "message",
        handleSwMessage,
      );
    };
  }, [profileId, isAuthenticated]);

  // Refresh the authenticated profile immediately after a relationship changes.
  // Profile pages derive the Connect/Confirm/Cancel button from this Redux value.
  useEffect(() => {
    if (!profileId || !isAuthenticated) return;

    const handleRelationshipUpdate = (event) => {
      // The message list's stored copies, for when it is opened next.
      invalidateCachedResource(`chatList:${profileId}`);
      const stored = ContactCacheManager.getCachedContacts(profileId);
      const contacts = applyRelationshipToContacts(stored || [], event, profileId);
      if (stored && contacts !== stored) {
        ContactCacheManager.setCachedContacts(profileId, contacts);
        try {
          localStorage.setItem(`contactsData_${profileId}`, JSON.stringify(contacts));
        } catch (_e) {
          /* storage full: the list loads from the server anyway */
        }
      }

      if (event?.status !== "connects" && event?.status !== "none") return;
      if (
        String(event?.actorId) !== String(profileId) &&
        String(event?.targetId) !== String(profileId)
      ) return;

      fetchProfileCached(profileId, {
        forceRefresh: true,
        ttlMs: 0,
        storageTtlMs: 300000,
      })
        .then((profileData) => {
          if (profileData) {
            dispatch(getProfileSuccess(profileData));
            primeCachedResource(`profile:${profileId}`, profileData);
          }
        })
        .catch((error) => {
          console.error("Failed to refresh profile after connect update:", error);
        });
    };

    socket.on("connectRelationshipUpdate", handleRelationshipUpdate);
    return () => socket.off("connectRelationshipUpdate", handleRelationshipUpdate);
  }, [profileId, isAuthenticated, dispatch]);

  // Realtime in-app notification feed (bell menu)
  useEffect(() => {
    if (!profileId || !isAuthenticated) return;

    const handleNewNotification = (notification) => {
      if (!notification?._id) return;
      dispatch(addNotification(notification));

      // Skip message types — they already toast via the message channel
      if (notification.type === "message") return;

      if (document.visibilityState === "visible") {
        const notificationLink = getNotificationLink(notification);
        notify(
          truncateToTenWords(notification.text),
          false,
          notification.icon,
          notificationLink,
        );
      }
    };

    socket.on("newNotification", handleNewNotification);
    return () => {
      socket.off("newNotification", handleNewNotification);
    };
  }, [profileId, isAuthenticated, dispatch]);

  // Keep connect request/suggestion caches synchronized while the app is open.
  useEffect(() => {
    if (!profileId || !isAuthenticated) return;

    const handleConnectCacheUpdate = async (event) => {
      if (String(event?.profileId) !== String(profileId)) return;
      const list = event?.list === "requests" || event?.list === "suggestions" || event?.list === "sentRequests"
        ? event.list
        : null;
      if (!list) return;

      if (event.action === "remove" && event.targetProfileId) {
        ConnectCacheManager.removeProfile(profileId, list, event.targetProfileId);
        return;
      }

      if (event.action === "refresh") {
        const response = list === "requests"
          ? await api.get("/connects/getRequest/")
          : list === "sentRequests"
            ? await api.get("/connects/getSentRequest/", { params: { profileId, _t: Date.now() } })
            : await api.get("/connects/getSuggetions/", { params: { profile: profileId, _t: Date.now() } });
        const items = Array.isArray(response.data) ? response.data : [];
        if (list === "requests") {
          ConnectCacheManager.setCachedRequests(profileId, items);
        } else if (list === "sentRequests") {
          ConnectCacheManager.setCachedSentRequests(profileId, items);
        } else {
          ConnectCacheManager.setCachedSuggestions(profileId, items);
        }
      }
    };

    socket.on("connectCacheUpdate", handleConnectCacheUpdate);
    return () => socket.off("connectCacheUpdate", handleConnectCacheUpdate);
  }, [profileId, isAuthenticated]);

  // Global Ludo invites. The server hosts every game and keeps each player's
  // open invites (until accepted, declined or withdrawn): `ludo:invites` is
  // the full list, `ludo:invite` a new one. The Ludo page handles its own
  // invites, so no toasts while it is open.
  useEffect(() => {
    if (!profileId || !myProfile?._id || !isAuthenticated) return;

    const dismissInviteToast = () => {
      if (currentLudoInviteToastIdRef.current !== null) {
        try {
          dismissToast(currentLudoInviteToastIdRef.current);
        } catch (_e) {}
        currentLudoInviteToastIdRef.current = null;
      }
    };

    const normalize = (x) => ({
      from: x.by ?? x.from,
      name: x.name,
      avatar: x.avatar,
      cover: x.cover,
      gameId: x.gameId,
      slotIndex: x.slotIndex,
      playerCount: x.playerCount,
      reinvite: x.reinvite === true,
      inviteId: x.inviteId,
      ts: x.ts || Date.now(),
    });

    const removePendingInvite = (gameId) => {
      setPendingLudoInvites((prev) =>
        prev.filter((inv) => String(inv.gameId) !== String(gameId)),
      );
    };

    const acceptLudoInvite = (invite) => {
      if (!invite?.gameId) return;
      dismissInviteToast();
      markInviteHandled(invite.gameId, invite.from);
      removePendingInvite(invite.gameId);
      resolveLudoInviteNotifications(invite.gameId, invite.from);
      navigate(`/ludo-game/${encodeURIComponent(invite.gameId)}`, {
        state: { acceptInvite: { slotIndex: invite.slotIndex } },
      });
    };

    const declineLudoInvite = (invite) => {
      if (!invite?.gameId) return;
      markInviteHandled(invite.gameId, invite.from);
      removePendingInvite(invite.gameId);
      resolveLudoInviteNotifications(invite.gameId, invite.from);
      dismissInviteToast();
      try {
        socket?.emit("ludo:invites:dismiss", {
          gameId: invite.gameId,
          by: invite.from,
        });
      } catch (_e) {}
    };

    window.acceptLudoInviteFromHeader = acceptLudoInvite;
    window.declineLudoInviteFromHeader = declineLudoInvite;

    const onLudoPage = () =>
      window.location.pathname.startsWith("/ludo-game");

    const announce = (invite) => {
      if (onLudoPage()) return;
      if (!shouldShowLudoInviteAlert(invite.gameId, invite.from, invite)) return;
      const inviteKey = invite.inviteId || `${invite.gameId}:${invite.from}`;
      const now = Date.now();
      const lastShown = shownLudoInviteToastsRef.current.get(inviteKey);
      if (lastShown && now - lastShown < 30000) return;
      shownLudoInviteToastsRef.current.set(inviteKey, now);
      for (const [key, ts] of shownLudoInviteToastsRef.current.entries()) {
        if (now - ts > 60000) shownLudoInviteToastsRef.current.delete(key);
      }
      dismissInviteToast();
      const toastId = showLudoInviteToast(
        invite.name || "A connect",
        invite.avatar,
        () => acceptLudoInvite(invite),
        () => {
          declineLudoInvite(invite);
          if (currentLudoInviteToastIdRef.current === toastId) {
            currentLudoInviteToastIdRef.current = null;
          }
        },
      );
      currentLudoInviteToastIdRef.current = toastId;
    };

    const onInvite = (payload) => {
      if (!payload?.gameId) return;
      if (payload.to && String(payload.to) !== String(myProfile._id)) return;
      const invite = normalize(payload);
      setPendingLudoInvites((prev) =>
        [invite, ...prev.filter((i) => String(i.gameId) !== String(invite.gameId))].slice(0, 20),
      );
      announce(invite);
    };

    const onInvites = (payload) => {
      const list = (Array.isArray(payload?.invites) ? payload.invites : [])
        .map(normalize)
        .filter((inv) => inv.gameId);
      setPendingLudoInvites(list.slice(0, 20));
      // An invite that is no longer open: drop its toast.
      if (!list.length) dismissInviteToast();
      if (list[0]) announce(list[0]);
    };

    if (socket) {
      socket.on("ludo:invite", onInvite);
      socket.on("ludo:invites", onInvites);
      if (socket.connected) {
        try {
          socket.emit("ludo:invites:get", {});
        } catch (_e) {}
      }
    }

    return () => {
      delete window.acceptLudoInviteFromHeader;
      delete window.declineLudoInviteFromHeader;
      if (socket) {
        socket.off("ludo:invite", onInvite);
        socket.off("ludo:invites", onInvites);
      }
    };
  }, [profileId, myProfile?._id, isAuthenticated, navigate]);

  // Global chess game invitation handlers - work throughout the entire app
  useEffect(() => {
    if (!profileId || !myProfile?._id || !isAuthenticated) return;

    const dismissInviteToast = () => {
      if (currentChessInviteToastIdRef.current !== null) {
        try {
          dismissToast(currentChessInviteToastIdRef.current);
        } catch (_e) {}
        currentChessInviteToastIdRef.current = null;
      }
    };

    const removePendingInvite = (gameId, from) => {
      setPendingChessInvites((prev) =>
        prev.filter(
          (inv) =>
            !(
              String(inv.gameId) === String(gameId) &&
              String(inv.from) === String(from)
            ),
        ),
      );
    };

    const upsertPendingInvite = (invite) => {
      if (!invite?.gameId || !invite?.from) return;
      setPendingChessInvites((prev) => {
        const exists = prev.some(
          (item) =>
            String(item.gameId) === String(invite.gameId) &&
            String(item.from) === String(invite.from),
        );
        if (exists) {
          return [
            invite,
            ...prev.filter(
              (item) =>
                !(
                  String(item.gameId) === String(invite.gameId) &&
                  String(item.from) === String(invite.from)
                ),
            ),
          ].slice(0, 20);
        }
        return [invite, ...prev].slice(0, 20);
      });
    };

    const acceptChessInvite = (invite) => {
      if (!invite?.gameId) return;
      try {
        dismissInviteToast();
        markChessInviteHandled(invite.gameId, invite.from);
        setActiveChessGameId(invite.gameId);
        removePendingInvite(invite.gameId, invite.from);
        resolveChessInviteNotifications(invite.gameId, invite.from);

        try {
          if (socket && socket.connected) {
            socket.emit("chess:invites:dismiss", {
              gameId: invite.gameId,
              by: invite.from,
            });
          }
        } catch (_e) {}

        const inviteData = {
          from: invite.from,
          name: invite.name,
          avatar: invite.avatar,
          cover: invite.cover,
          gameId: invite.gameId,
          reinvite: invite.reinvite === true,
          inviteId: invite.inviteId,
          ts: invite.ts || Date.now(),
          autoAccept: true,
          source: "notification-menu",
        };
        localStorage.setItem("chess_pending_invite", JSON.stringify(inviteData));
        try {
          window.dispatchEvent(
            new CustomEvent("chess:pendingInviteUpdated", {
              detail: inviteData,
            }),
          );
        } catch (_e) {}
        navigate("/chess-game");
      } catch (error) {
        console.error("[CHESS_INVITE] Error accepting invite:", error);
      }
    };

    const declineChessInvite = (invite) => {
      if (!invite?.gameId) return;
      try {
        markChessInviteHandled(invite.gameId, invite.from);
        removePendingInvite(invite.gameId, invite.from);
        resolveChessInviteNotifications(invite.gameId, invite.from);
        if (socket && socket.connected) {
          socket.emit("chess:invites:dismiss", {
            gameId: invite.gameId,
            by: invite.from,
          });
        }
        if (currentChessInviteToastIdRef.current !== null) {
          dismissInviteToast();
        }
      } catch (_e) {
        console.error("[CHESS_INVITE] Error declining invite:", _e);
      }
    };

    window.acceptChessInviteFromHeader = acceptChessInvite;
    window.declineChessInviteFromHeader = declineChessInvite;

    const onInvite = (payload) => {
      try {
        if (!payload) return;
        if (location.pathname.includes("/chess-game")) {
          try {
            const activeInvite = localStorage.getItem("chess_pending_invite");
            const parsedInvite = activeInvite ? JSON.parse(activeInvite) : null;
            const samePendingGame =
              parsedInvite?.gameId &&
              String(parsedInvite.gameId) === String(payload.gameId);
            if (samePendingGame || isUserInChessGame(payload.gameId)) {
              if (socket && socket.connected) {
                socket.emit("chess:invites:dismiss", {
                  gameId: payload.gameId,
                  by: payload.by,
                });
              }
              return;
            }
          } catch (_e) {}
        }
        if (payload.to && String(payload.to) !== String(myProfile._id)) return;

        if (!payload.reinvite && isUserInChessGame(payload.gameId)) {
          try {
            if (socket && socket.connected) {
              socket.emit("chess:invites:dismiss", {
                gameId: payload.gameId,
                by: payload.by,
              });
            }
          } catch (_e) {}
          return;
        }

        if (!shouldShowChessInviteAlert(payload.gameId, payload.by, payload)) {
          return;
        }

        const inviteKey = payload.inviteId || `${payload.gameId}:${payload.by}`;
        const now = Date.now();
        const lastShownTime = shownChessInviteToastsRef.current.get(inviteKey);
        if (lastShownTime && now - lastShownTime < 30000) {
          return;
        }

        shownChessInviteToastsRef.current.set(inviteKey, now);
        for (const [key, timestamp] of shownChessInviteToastsRef.current.entries()) {
          if (now - timestamp > 60000) {
            shownChessInviteToastsRef.current.delete(key);
          }
        }

        const invite = {
          from: payload.by,
          name: payload.name,
          avatar: payload.avatar,
          cover: payload.cover,
          gameId: payload.gameId,
          reinvite: payload.reinvite === true,
          inviteId: payload.inviteId,
          ts: payload.ts || now,
        };

        upsertPendingInvite(invite);
        dismissInviteToast();

        const toastId = showChessInviteToast(
          payload.name || "A connect",
          payload.avatar,
          () => {
            acceptChessInvite(invite);
          },
          () => {
            declineChessInvite(invite);
            if (currentChessInviteToastIdRef.current === toastId) {
              currentChessInviteToastIdRef.current = null;
            }
          },
        );
        currentChessInviteToastIdRef.current = toastId;
      } catch (error) {
        console.error("[CHESS_INVITE] Error handling invite:", error);
      }
    };

    const onInvites = (payload) => {
      try {
        const arr = Array.isArray(payload?.invites) ? payload.invites : [];
        const normalized = arr.map((x) => ({
          from: x.by ?? x.from,
          name: x.name,
          avatar: x.avatar,
          cover: x.cover,
          gameId: x.gameId,
          reinvite: x.reinvite === true,
          inviteId: x.inviteId,
          ts: x.ts || Date.now(),
        }));

        const filteredNormalized = normalized.filter((inv) => {
          if (!inv.reinvite && isUserInChessGame(inv.gameId)) {
            try {
              if (socket && socket.connected) {
                socket.emit("chess:invites:dismiss", {
                  gameId: inv.gameId,
                  by: inv.from,
                });
              }
            } catch (_e) {}
            return false;
          }
          if (location.pathname.includes("/chess-game")) {
            try {
              const activeInvite = localStorage.getItem("chess_pending_invite");
              const parsedInvite = activeInvite
                ? JSON.parse(activeInvite)
                : null;
              const samePendingGame =
                parsedInvite?.gameId &&
                String(parsedInvite.gameId) === String(inv.gameId);
              if (samePendingGame) {
                if (socket && socket.connected) {
                  socket.emit("chess:invites:dismiss", {
                    gameId: inv.gameId,
                    by: inv.from,
                  });
                }
                return false;
              }
            } catch (_e) {}
          }
          return shouldShowChessInviteAlert(inv.gameId, inv.from, inv);
        });

        filteredNormalized.forEach(upsertPendingInvite);

        const now = Date.now();
        const newInvites = filteredNormalized.filter((inv) => {
          const inviteKey = inv.inviteId || `${inv.gameId}:${inv.from}`;
          const lastShownTime = shownChessInviteToastsRef.current.get(inviteKey);
          if (lastShownTime && now - lastShownTime < 30000) {
            return false;
          }
          shownChessInviteToastsRef.current.set(inviteKey, now);
          return true;
        });

        for (const [key, timestamp] of shownChessInviteToastsRef.current.entries()) {
          if (now - timestamp > 60000) {
            shownChessInviteToastsRef.current.delete(key);
          }
        }

        dismissInviteToast();

        if (newInvites.length > 0) {
          const inv = newInvites[0];
          const toastId = showChessInviteToast(
            inv.name || "A connect",
            inv.avatar,
            () => {
              acceptChessInvite(inv);
            },
            () => {
              declineChessInvite(inv);
              if (currentChessInviteToastIdRef.current === toastId) {
                currentChessInviteToastIdRef.current = null;
              }
            },
          );
          currentChessInviteToastIdRef.current = toastId;
        }
      } catch (error) {
        console.error("[CHESS_INVITES] Error handling invites:", error);
      }
    };

    const onState = (payload) => {
      try {
        if (!payload?.gameId) return;
        const pid = myProfile?._id ? String(myProfile._id) : "";
        const isPlayer =
          (payload.whitePlayer && String(payload.whitePlayer) === pid) ||
          (payload.blackPlayer && String(payload.blackPlayer) === pid);
        if (!isPlayer) return;

        setActiveChessGameId(payload.gameId);
        markChessInviteHandled(payload.gameId, payload.from);
        resolveChessInviteNotifications(payload.gameId, payload.from);
        setPendingChessInvites((prev) =>
          prev.filter((inv) => String(inv.gameId) !== String(payload.gameId)),
        );
        dismissInviteToast();
      } catch (error) {
        console.error("[CHESS_STATE] Error handling state event:", error);
      }
    };

    if (socket) {
      socket.on("chess:invite", onInvite);
      socket.on("chess:invites", onInvites);
      socket.on("chess:state", onState);

      const requestInvites = () => {
        try {
          socket.emit("chess:invites:get", {});
        } catch (_e) {}
      };
      if (socket.connected) {
        requestInvites();
      }
      socket.on("connect", requestInvites);

      return () => {
        delete window.acceptChessInviteFromHeader;
        delete window.declineChessInviteFromHeader;
        socket.off("chess:invite", onInvite);
        socket.off("chess:invites", onInvites);
        socket.off("chess:state", onState);
        socket.off("connect", requestInvites);
      };
    }

    return () => {
      delete window.acceptChessInviteFromHeader;
      delete window.declineChessInviteFromHeader;
    };
  }, [
    profileId,
    myProfile?._id,
    isAuthenticated,
    navigate,
    socket,
    location.pathname,
  ]);

  useEffect(() => {
    dispatch(setBodyHeight(window.innerHeight));
    dispatch(setLoading(false));

    if (!token || !profileId || !isAuthenticated) return;

    // Show the signed-in account's cached profile (the store usually already
    // starts with it), then always load the current one from the server.
    const shownProfileId = String(store.getState().profile?._id || "");
    if (shownProfileId !== String(profileId)) {
      const cachedProfile = getCachedProfile(profileId);
      if (cachedProfile?._id) {
        dispatch(getProfileSuccess(cachedProfile));
      } else {
        dispatch(getPorfileReq());
      }
    }

    fetchProfileCached(profileId, { forceRefresh: true })
      .then((profileData) => {
        if (profileData) {
          dispatch(getProfileSuccess(profileData));
          primeCachedResource(`profile:${profileId}`, profileData);
        }
      })
      .catch((e) => {
        dispatch(getProfileFailed(e));
      });

    if (window.location.pathname !== "/") {
      dispatch(setLoading(false));
    }

    // Do not depend on `useParams()` object — it is often a new reference each render and would re-POST /profile endlessly.
  }, [token, profileId, isAuthenticated, dispatch, store]);

  useEffect(() => {
    if (!isAuthenticated || !profileId) return undefined;
    const timer = window.setTimeout(() => {
      import("../components/VideoCall/VideoCall.js");
      import("../components/AudioCall/AudioCall.js");
    }, 400);
    return () => window.clearTimeout(timer);
  }, [isAuthenticated, profileId]);

  // The account switcher shows this account with its current name and picture.
  useEffect(() => {
    if (!isAuthenticated || !myProfile?._id || String(myProfile._id) !== String(profileId)) return;
    updateAccount(activeUserId(), {
      name:
        myProfile.fullName ||
        [myProfile.user?.firstName, myProfile.user?.surname].filter(Boolean).join(" ") ||
        "",
      username: myProfile.username || "",
      avatar: myProfile.profilePic || "",
      profileId: String(myProfile._id),
    });
  }, [
    isAuthenticated,
    profileId,
    myProfile?._id,
    myProfile?.fullName,
    myProfile?.username,
    myProfile?.profilePic,
    myProfile?.user?.firstName,
    myProfile?.user?.surname,
  ]);

  // Listen for auth logout events from API interceptor
  useEffect(() => {
    // Clear browser storage, caches, indexedDB and service workers
    const clearAllClientCaches = async () => {
      try {
        // Clear synchronous storages
        try {
          clearLocalStoragePreservingDevicePrefs();
        } catch (e) {
          console.warn("Failed to clear localStorage:", e);
        }
        try {
          sessionStorage.clear();
        } catch (e) {
          console.warn("Failed to clear sessionStorage:", e);
        }

        // Clear CacheStorage (registered service worker caches)
        if (typeof caches !== "undefined" && caches.keys) {
          try {
            const cacheKeys = await caches.keys();
            await Promise.all(cacheKeys.map((key) => caches.delete(key)));
          } catch (e) {
            console.warn("Failed to clear CacheStorage:", e);
          }
        }

        // Delete all IndexedDB databases (when supported)
        if (typeof indexedDB !== "undefined") {
          try {
            if (indexedDB.databases) {
              const dbs = await indexedDB.databases();
              await Promise.all(
                dbs
                  .filter((d) => d && d.name)
                  .map(
                    (d) =>
                      new Promise((res) => {
                        const req = indexedDB.deleteDatabase(d.name);
                        req.onsuccess = () => res();
                        req.onerror = () => res();
                        req.onblocked = () => res();
                      }),
                  ),
              );
            }
          } catch (e) {
            console.warn("Failed to clear IndexedDB databases:", e);
          }
        }

        // Unregister service workers (best-effort)
        if (navigator?.serviceWorker?.getRegistrations) {
          try {
            const regs = await navigator.serviceWorker.getRegistrations();
            await Promise.all(regs.map((r) => r.unregister().catch(() => {})));
          } catch (e) {
            console.warn("Failed to unregister service workers:", e);
          }
        }
      } catch (err) {
        console.warn("Error while clearing client caches:", err);
      }
    };

    const handleAuthLogout = async () => {
      console.log("🔄 Auth logout event received, logging out user...");
      try {
        // Try to disconnect socket to stop realtime events immediately
        try {
          if (socket && typeof socket.disconnect === "function") {
            socket.disconnect();
          }
        } catch (_e) {
          // ignore
        }

        // Other accounts are signed in here: their sessions, saved videos and
        // notifications must survive this one's end. logout() below still
        // removes the cached messages and profile.
        if (otherUsableAccounts().length === 0) await clearAllClientCaches();

        // Clear in-memory deduplication caches
        try {
          Object.keys(notifiedMessageIds).forEach(
            (k) => delete notifiedMessageIds[k],
          );
        } catch (e) {}
        try {
          Object.keys(notifiedNotificationIds).forEach(
            (k) => delete notifiedNotificationIds[k],
          );
        } catch (e) {}
        try {
          lastNotificationFetchTime = 0;
        } catch (e) {}
      } catch (e) {
        console.warn("Error during logout cleanup:", e);
      }

      if (logout) {
        try {
          logout({ expired: true });
        } catch (e) {
          console.warn("logout() threw an error:", e);
        }
      }

      // Redirect to login page
      try {
        window.location.href = "/login";
      } catch (e) {
        console.warn("Failed to redirect after logout:", e);
      }
    };

    window.addEventListener("auth:logout", handleAuthLogout);

    return () => {
      window.removeEventListener("auth:logout", handleAuthLogout);
    };
  }, [logout]);

  useEffect(() => {
    NProgress.configure({ showSpinner: false });
  }, []);

  const finishNavigationProgress = useCallback(() => {
    if (navigationProgressTimeoutRef.current) {
      window.clearTimeout(navigationProgressTimeoutRef.current);
      navigationProgressTimeoutRef.current = null;
    }
    NProgress.done();
  }, []);

  const startNavigationProgress = useCallback(() => {
    NProgress.start();

    if (navigationProgressTimeoutRef.current) {
      window.clearTimeout(navigationProgressTimeoutRef.current);
    }

    navigationProgressTimeoutRef.current = window.setTimeout(() => {
      navigationProgressTimeoutRef.current = null;
      finishNavigationProgress();
    }, 90000);
  }, [finishNavigationProgress]);

  useEffect(() => {
    return () => {
      if (navigationProgressTimeoutRef.current) {
        window.clearTimeout(navigationProgressTimeoutRef.current);
      }
      finishNavigationProgress();
    };
  }, [finishNavigationProgress]);

  // Fetch route chunks before a click whenever the user hovers or touches a link.
  useEffect(() => {
    document.addEventListener("pointerover", prefetchNavigationTarget);
    document.addEventListener("touchstart", prefetchNavigationTarget, { passive: true });

    return () => {
      document.removeEventListener("pointerover", prefetchNavigationTarget);
      document.removeEventListener("touchstart", prefetchNavigationTarget);
    };
  }, []);

  // Start progress before React Router handles the click so navigation feedback
  // is visible while route data and lazy chunks are loading.
  useEffect(() => {
    const startLinkNavigationProgress = (event) => {
      if (event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) {
        return;
      }

      const target = event.target instanceof Element
        ? event.target.closest("a[href]")
        : null;

      if (!target) {
        return;
      }

      const link = new URL(target.href, window.location.href);
      if (
        link.origin !== window.location.origin ||
        link.pathname === location.pathname &&
        link.search === location.search &&
        link.hash === location.hash ||
        target.target === "_blank" ||
        target.hasAttribute("download")
      ) {
        return;
      }

      startNavigationProgress();
    };

    document.addEventListener("click", startLinkNavigationProgress, true);
    return () => {
      document.removeEventListener("click", startLinkNavigationProgress, true);
    };
  }, [location.hash, location.pathname, location.search, startNavigationProgress]);

  useEffect(() => {
    startNavigationProgress();
    const completeRenderedRoute = () => {
      if (!document.querySelector(".route-fallback")) {
        finishNavigationProgress();
      }
    };
    const frame = window.requestAnimationFrame(completeRenderedRoute);
    return () => {
      window.cancelAnimationFrame(frame);
    };
  }, [
    location.pathname,
    location.search,
    location.hash,
    finishNavigationProgress,
    startNavigationProgress,
  ]);

  // Stop all audio elements on route change to prevent stuck ringtones
  useEffect(() => {
    const stopAllAudio = () => {
      const audioElements = document.querySelectorAll("audio");
      audioElements.forEach((audio) => {
        audio.pause();
        audio.currentTime = 0;
      });
    };
    stopAllAudio();
  }, [location.pathname]);

  // Opened with no connection (e.g. the iOS home-screen app on a plane):
  // the feed and login cannot work, so start on the on-device saved media.
  useEffect(() => {
    if (navigator.onLine !== false) return;
    if (location.pathname === "/" || location.pathname === "/login") {
      navigate("/downloads", { replace: true });
    }
    // Only on launch; later offline transitions keep the current page.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const isHeaderHiddenRoute =
    location.pathname.startsWith("/portfolio") ||
    location.pathname.startsWith("/youtube") ||
    location.pathname.startsWith("/camera") ||
    location.pathname.startsWith("/media-player") ||
    location.pathname.startsWith("/expo");

  // Phones get a full-screen chat with its own back-button top bar instead
  // of the site header.
  const isMobileViewport = useIsMobile();
  const isMobileChatRoute =
    isMobileViewport && location.pathname.startsWith("/message");

  // AI Agent Modal State
  const [isAIAgentModalOpen, setIsAIAgentModalOpen] = useState(false);
  // Mirrors the Expo app: a plain open shows the full agent (and restores it
  // if minimized); shake / long-press open it minimized and start hands-free
  // voice right away.
  const [agentAutoVoice, setAgentAutoVoice] = useState(false);
  const [agentVoiceRequest, setAgentVoiceRequest] = useState(0);
  const [agentExpandRequest, setAgentExpandRequest] = useState(0);

  const openAIAgent = useCallback(() => {
    setAgentAutoVoice(false);
    setAgentExpandRequest((n) => n + 1);
    setIsAIAgentModalOpen(true);
  }, []);

  const openAIAgentVoice = useCallback(() => {
    setAgentAutoVoice(true);
    setAgentVoiceRequest((n) => n + 1);
    setIsAIAgentModalOpen(true);
    try {
      navigator.vibrate?.(30);
    } catch (_) {}
  }, []);

  const closeAIAgent = useCallback(() => {
    setIsAIAgentModalOpen(false);
    setAgentAutoVoice(false);
  }, []);

  useEffect(() => {
    window.addEventListener("openAIAgent", openAIAgent);
    return () => window.removeEventListener("openAIAgent", openAIAgent);
  }, [openAIAgent]);

  // Shaking the phone during a call (walking, picking it up) must not open
  // hands-free talk and take the call's microphone.
  const onShake = useCallback(() => {
    if (isCallBusy()) return;
    openAIAgentVoice();
  }, [openAIAgentVoice]);

  useShakeDetector(onShake, {
    enabled: isAuthenticated && !isHeaderHiddenRoute,
  });

  // A call started: stop any spoken message that is playing.
  useEffect(
    () =>
      onCallBusyChange((busy) => {
        if (!busy) return;
        pendingSpeakPayloadRef.current = null;
        speakPlayGenerationRef.current += 1;
        try {
          speakAudioElement.current?.pause();
        } catch (_e) {}
        try {
          window.speechSynthesis?.cancel();
        } catch (_e) {}
      }),
    [],
  );

  // Cleanup audio elements on unmount
  useEffect(() => {
    return () => {
      if (audioElement.current) {
        audioElement.current.pause();
        if (audioElement.current.parentNode) {
          audioElement.current.parentNode.removeChild(audioElement.current);
        }
        audioElement.current = null;
      }
      if (speakAudioElement.current) {
        speakAudioElement.current.pause();
        if (speakAudioElement.current.parentNode) {
          speakAudioElement.current.parentNode.removeChild(
            speakAudioElement.current,
          );
        }
        speakAudioElement.current = null;
      }
      if (privateSpeakUrl.current) URL.revokeObjectURL(privateSpeakUrl.current);
      privateSpeakUrl.current = null;
      pendingSpeakPayloadRef.current = null;
      speakPlayPromiseRef.current = null;
      speakPlayGenerationRef.current += 1;
    };
  }, []);

  return (
    <Fragment>
      {isLoading && (
        <div id="site-loader">
          <div className="loader-logo-container">
            <BrandLogo busy />
          </div>
        </div>
      )}

      {!isHeaderHiddenRoute && !isMobileChatRoute && isAuthenticated && (
        <Header
          pendingLudoInvites={pendingLudoInvites}
          pendingChessInvites={pendingChessInvites}
          onAIAgentOpen={openAIAgent}
          onAIAgentVoice={openAIAgentVoice}
        />
      )}

      <div id="main-container" className={isLoading ? "loading" : ""}>
        {/* <Face /> */}

        <Suspense fallback={<RouteFallback />}>
        <Routes>
          <Route path="/">
            <Route path="menu" element={<Menu />}></Route>
            <Route path="wallet" element={<ProtectedRoute><Wallet /></ProtectedRoute>}></Route>
            <Route path="youtube" element={<Youtebe />}></Route>
            <Route path="expo" element={<ExpoConsole />}></Route>
            <Route path="download-app" element={<DownloadApp />}></Route>
            <Route path="privacy" element={<PrivacyPolicy />}></Route>
            <Route path="about" element={<AboutConnect />}></Route>
            <Route path="privacy-policy" element={<PrivacyPolicy />}></Route>
            <Route path="terms" element={<TermsOfService />}></Route>
            <Route path="terms-of-service" element={<TermsOfService />}></Route>
            <Route path="delete-account" element={<DeleteAccount />}></Route>
            <Route path="child-safety" element={<ChildSafety />}></Route>
            <Route path="downloads" element={<SavedVideos />}></Route>
            <Route path="downloads/:videoId" element={<SingleVideo />}></Route>
            <Route
              path="search"
              element={
                <ProtectedRoute>
                  <SearchResults />
                </ProtectedRoute>
              }
            ></Route>
            <Route path="login" element={<Login />}></Route>
            <Route path="signup" element={<SignUP />}></Route>
            <Route path="forgot-password" element={<ForgotPassword />}></Route>
            <Route
              path="reset-password/:token"
              element={<ResetPassword />}
            ></Route>
            {/* <Route path="face" element={<ProtectedRoute><Face /></ProtectedRoute>}></Route> */}

            <Route
              index
              element={
                isPublicVisitor ? (
                  <LandingPage />
                ) : (
                  <ProtectedRoute>
                    <Home />
                  </ProtectedRoute>
                )
              }
            ></Route>

            <Route path="/portfolio/" element={<PortfolioContainer />}>
              <Route index element={<PortfolioHome />} />
              <Route path="about" element={<PortfolioAbout />} />
              <Route path="resume" element={<PortfolioResume />}></Route>
              <Route path="blogs" element={<PortfolioBlog />}></Route>
              <Route path="contact" element={<PortfolioContact />}></Route>
            </Route>

            <Route
              path="/:profile/"
              element={
                isPublicVisitor ? (
                  <PublicProfile />
                ) : (
                  <ProtectedRoute>
                    <Suspense fallback={<ProfileSkeleton />}>
                      <Profile />
                    </Suspense>
                  </ProtectedRoute>
                )
              }
            >
              <Route index element={<PorfilePosts />} />
              <Route path="about" element={<ProfileAbout />} />
              <Route path="connects" element={<ProfileConnects />}></Route>
              <Route path="images" element={<ProfileImages />}></Route>
              <Route path="videos" element={<ProfileVideos />}></Route>
            </Route>
            <Route
              path="/story/"
              element={
                <ProtectedRoute>
                  <Story />
                </ProtectedRoute>
              }
            >
              {" "}
            </Route>

            <Route path="/story/:storyId">
              <Route
                index
                element={
                  <ProtectedRoute>
                    <SingleStory />
                  </ProtectedRoute>
                }
              ></Route>
              <Route
                path="comments/"
                element={
                  <ProtectedRoute>
                    <StoryComments />
                  </ProtectedRoute>
                }
              ></Route>
              <Route
                path="reacts/"
                element={
                  <ProtectedRoute>
                    <StoryReacts />
                  </ProtectedRoute>
                }
              ></Route>
            </Route>

            <Route path="/post/">
              <Route
                path=":postId"
                element={
                  <ProtectedRoute>
                    <SinglePost />
                  </ProtectedRoute>
                }
              />
              <Route
                path=":postId/edit"
                element={
                  <ProtectedRoute>
                    <SinglePost />
                  </ProtectedRoute>
                }
              />
              <Route path=":postId/comments" element={<PostComments />} />
              <Route path=":postId/reacts" element={<PostReacts />} />
            </Route>

            <Route
              path="/connects/"
              element={
                <ProtectedRoute>
                  <Connects />
                </ProtectedRoute>
              }
            >
              <Route index element={<ConnectHome />}></Route>
              <Route path="requests" element={<ConnectRequests />}></Route>
              <Route path="sent" element={<ConnectSentRequests />}></Route>
              <Route path="suggestions" element={<ConnectSuggest />}></Route>
              <Route path="places" element={<PlacesNearYou />}></Route>
            </Route>
            <Route
              path="/watch"
              element={
                <ProtectedRoute>
                  <Video />
                </ProtectedRoute>
              }
            >
              {" "}
            </Route>

            <Route path="/watch/:watchId">
              <Route
                index
                element={
                  <ProtectedRoute>
                    <SingleWatch />
                  </ProtectedRoute>
                }
              ></Route>
            </Route>

            <Route path="/message" element={<Message />}>
              <Route path=":profile/" element={<Profile />}></Route>
            </Route>

            {/* /ludo-game is the Ludo menu; /ludo-game/:gameId opens a game. */}
            <Route path="/ludo-game/*" element={<LudoGame />} />
            <Route path="/chess-game" element={<ChessGame />}>
              {" "}
            </Route>
            <Route
              path="/media-player"
              element={
                <ProtectedRoute>
                  <MediaPlayer />
                </ProtectedRoute>
              }
            >
              {" "}
            </Route>
            <Route path="/video-player" element={<LegacyVideoPlayerRedirect />} />
            {/* <Route path="/call" element={<Call />}> </Route> */}
            <Route
              path="/marketplace"
              element={
                <ProtectedRoute>
                  <Marketplace />
                </ProtectedRoute>
              }
            >
              {" "}
            </Route>

            <Route path="/groups" element={<Groups />}>
              {" "}
            </Route>
            <Route
              path="/yt-download"
              element={
                <FeatureGate flag="ytDownloadEnabled" title="YouTube downloads are turned off">
                  <YtDownload />
                </FeatureGate>
              }
            >
              {" "}
            </Route>
            <Route
              path="/camera"
              element={
                <ProtectedRoute>
                  <Camera />
                </ProtectedRoute>
              }
            >
              {" "}
            </Route>
            <Route
              path="/notes"
              element={
                <ProtectedRoute>
                  <Notes />
                </ProtectedRoute>
              }
            >
              {" "}
            </Route>
            <Route
              path="/tasks"
              element={
                <ProtectedRoute>
                  <Tasks />
                </ProtectedRoute>
              }
            >
              {" "}
            </Route>
            <Route
              path="/timer"
              element={
                <ProtectedRoute>
                  <FocusTimer />
                </ProtectedRoute>
              }
            >
              {" "}
            </Route>
            <Route
              path="/flashcards"
              element={
                <ProtectedRoute>
                  <Flashcards />
                </ProtectedRoute>
              }
            >
              {" "}
            </Route>
            <Route
              path="/calendar"
              element={
                <ProtectedRoute>
                  <Calendar />
                </ProtectedRoute>
              }
            >
              {" "}
            </Route>
            <Route
              path="/habits"
              element={
                <ProtectedRoute>
                  <Habits />
                </ProtectedRoute>
              }
            >
              {" "}
            </Route>
            <Route
              path="/emotion-detector"
              element={
                <ProtectedRoute>
                  <EmotionDetector />
                </ProtectedRoute>
              }
            />
            <Route
              path="/heart-rate"
              element={
                <ProtectedRoute>
                  <HeartRate />
                </ProtectedRoute>
              }
            />
            <Route
              path="/walkie-talkie"
              element={
                <ProtectedRoute>
                  <WalkieTalkiePage />
                </ProtectedRoute>
              }
            />
            <Route
              path="/call-recordings"
              element={
                <ProtectedRoute>
                  <CallRecordingsPage />
                </ProtectedRoute>
              }
            />
            <Route
              path="/blood-pressure"
              element={
                <ProtectedRoute>
                  <BloodPressure />
                </ProtectedRoute>
              }
            />
            <Route
              path="/health/*"
              element={
                <ProtectedRoute>
                  <Health />
                </ProtectedRoute>
              }
            >
              {" "}
            </Route>
            <Route
              path="/rehab/*"
              element={
                <ProtectedRoute>
                  <Rehab />
                </ProtectedRoute>
              }
            >
              {" "}
            </Route>
            <Route
              path="/settings"
              element={
                <ProtectedRoute>
                  <Settings />
                </ProtectedRoute>
              }
            >
              {/* Phones show the list of sections here, wide screens the profile. */}
              <Route index element={<ProfileSetting />} />
              <Route path="profile" element={<ProfileSetting />} />
              <Route path="account" element={<AccountSetting />} />
              <Route path="privacy" element={<PrivacySetting />} />
              <Route path="notification" element={<NotificationSetting />} />
              <Route path="message" element={<MessageSetting />} />
              <Route path="preference" element={<PreferenceSetting />} />
              <Route path="sound" element={<Navigate to="/settings/preference" replace />} />
              <Route path="storage" element={<StorageSetting />} />
              <Route path="feed" element={<FeedSetting />} />
              <Route path="cache" element={<Navigate to="/settings/storage" replace />} />
              <Route path="permissions" element={<PermissionsSetting />} />
              <Route path="expressions" element={<Navigate to="/emotion-detector" replace />} />
            </Route>

            <Route
              path="/test-notifications"
              element={
                <ProtectedRoute>
                  <NotificationTest />
                </ProtectedRoute>
              }
            />
          </Route>
        </Routes>
        </Suspense>
      </div>

      {isAuthenticated && profileId ? (
        <Suspense fallback={null}>
          <VideoCall myId={profileId}></VideoCall>
          <AudioCall myId={profileId}></AudioCall>
          <ScreenShareRequests myId={profileId} />
          <WalkieTalkie myId={profileId} />
          <NearbyPeople myId={profileId} />
        </Suspense>
      ) : null}
      {isAuthenticated && profileId ? <StickyChatBoxContainer /> : null}
      {isAuthenticated && !isHeaderHiddenRoute && <MobileBottomNav />}
      {isAIAgentModalOpen && (
        <Suspense fallback={null}>
          <AIAgentModal
            isOpen
            autoStartVoice={agentAutoVoice}
            voiceStartRequest={agentVoiceRequest}
            expandRequest={agentExpandRequest}
            onClose={closeAIAgent}
          />
        </Suspense>
      )}
      <ToastContainer
        position="top-center"
        autoClose={5000}
        hideProgressBar={true}
        newestOnTop
        closeOnClick
        rtl={false}
        pauseOnFocusLoss={false}
        draggable
        draggablePercent={40}
        pauseOnHover={false}
        theme="light"
        className="custom-toast-container"
        icon={false}
        closeButton={false}
        toastClassName="custom-toast-item"
        transition={Slide}
        limit={4}
        style={{ zIndex: 10050 }}
      />
      <MinimizedCallBar />
      <WatchPipPlayer />
      <IosAddToHomeScreen />
      {isAuthenticated && profileId && isOnline ? (
        <EnablePushBanner profileId={profileId} api={api} />
      ) : null}
      {!isOnline && !isHeaderHiddenRoute && <OfflineBanner />}
    </Fragment>
  );
};

export default Main;
