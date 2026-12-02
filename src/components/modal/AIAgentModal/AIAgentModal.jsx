import React, { useState, useRef, useEffect, useCallback, useContext } from "react";
import { motion, AnimatePresence } from "framer-motion";
import { useSelector } from "react-redux";
import { useNavigate } from "react-router-dom";
import "./AIAgentModal.css";
import "./agentExpo.css";
import ChatArea from "./ChatArea";
import ModalHeader from "./ModalHeader";
import {
  sendToGeminiStream,
  looksLikeAgentPlan,
  parseAgentPlan,
  extractStreamingPlanReply,
  answerFromAppData,
  PLANNER_CONFIRM_ACTIONS,
} from "../../../services/geminiService";
import {
  parseIntent,
  searchConnectsByName,
  splitConnectNames,
  getConnectDisplayName,
  getActionResponseMode,
  CONNECT_REQUIRED_ACTIONS,
  NO_CONNECT_ACTIONS,
  findStaticRoute,
  stripCommandFiller,
} from "./agentIntentParser";
import { executeAction, getActionMeta, searchConnectUsers } from "./agentActions";
import {
  matchRelationConnects,
  matchSpokenChoice,
  stripHonorifics,
} from "./agentRelations";
import {
  LOOKUP_ACTIONS,
  DIRECTORY_LOOKUP_ACTIONS,
  resolveCatalogRoute,
  getMissingIntentSlots,
  getSlotQuestion,
  mergeFollowUpIntent,
  isCancelFollowUp,
  isAffirmativeFollowUp,
  looksLikeQuestion,
  isFastLocalIntent,
} from "./agentCatalog";
import {
  rememberUserText,
  rememberActionResult,
  applyMemoryToIntent,
  getMemoryPromptBlock,
  clearAgentMemory,
} from "./agentMemory";
import api from "../../../api/api";
import { fetchLatestAIChat, saveAIChat, deleteAIChat } from "../../../services/aiChatService";
import {
  getResolvedAgentSettings,
  subscribeAgentSettings,
} from "../../../services/aiAgentSettings";
import {
  completeChat,
  fetchAiProviderStatus,
  warmupCursorProvider,
} from "../../../services/llmClient";
import AgentSettingsPanel from "./AgentSettingsPanel";
import {
  describeUpcomingAction,
  getInstantAgentReply,
} from "./agentFastPath";
import { detectAgentLanguage } from "./banglish";
import { pickBestYoutubeMatch } from "./agentActionHelpers";
import useAgentSpeech from "../../../hooks/useAgentSpeech";
import { isCallBusy, onCallBusyChange } from "../../../utils/callSession";
import { AuthContext } from "../../../contexts/AuthContext";
import {
  AI_PROVIDERS,
  getAvailableProviders,
  saveAgentSettings,
} from "../../../services/aiAgentSettings";
import {
  getNativeActionDefinition,
  getNativeActionLabel,
} from "./nativeAgentActions";
import { preloadListenCue, stopListenCue } from "./listenCue";

const createId = () => Date.now() + Math.random();

// Page scroll lock while the full agent is open (see AIAgentModal.css).
export const BODY_LOCK_CLASS = "ai-agent-open";
export const HTML_LOCK_CLASS = "ai-agent-open-html";

/** True when this browser can turn speech into text in some way. */
export const canTranscribeSpeech = () => {
  if (typeof window === "undefined") return false;
  if (window.SpeechRecognition || window.webkitSpeechRecognition) return true;
  return Boolean(
    window.WebSocket &&
      navigator?.mediaDevices?.getUserMedia &&
      (window.AudioContext || window.webkitAudioContext),
  );
};

// After these the page plays video/audio: hands-free talk pauses so the agent
// does not transcribe the media (or itself) as new commands.
const MEDIA_ACTIONS = new Set(["OPEN_VIDEO_PLAYER", "DOWNLOAD_YOUTUBE"]);
const MEDIA_ROUTES = ["/watch", "/youtube", "/video-player", "/downloads"];
const startsMedia = (intent) =>
  MEDIA_ACTIONS.has(intent?.action) ||
  (intent?.action === "NAVIGATE" &&
    MEDIA_ROUTES.some((route) =>
      String(intent?.targetRoute || "").startsWith(route),
    ));

// Phrases that end a hands-free (live talk) conversation.
const STOP_CONVERSATION =
  /^(stop|stop listening|bye|goodbye|that'?s all|nothing else|থামো|থামুন|থাক|বিদায়|আর কিছু না|আর কিছু লাগবে না|আপাতত এটুকুই|bas|ar kichu na)[.!।\s]*$/i;

// Same welcome line as the Connect app.
const INITIAL_MESSAGE = {
  id: 1,
  type: "agent",
  meta: "welcome",
  content:
    "Hi! I am Connect AI Agent. Ask me to search, navigate, or help with Connect.",
  timestamp: new Date(),
};

const isWelcomeMessage = (message) =>
  message?.meta === "welcome" ||
  (message?.type === "agent" &&
    /^Hi! I(?:'m your| am Connect) AI Agent/.test(String(message.content || "")));

// Provider names as the app's provider menu shows them.
const PROVIDER_LABELS = {
  gemini: "Gemini",
  openai: "OpenAI",
  cursor: "Cursor",
  grok: "Grok",
  groq: "Groq Cloud",
  ollama: "Ollama (Local)",
};

const VOICE_OPTIONS = [
  { mode: "auto", label: "Auto" },
  { mode: "bn", label: "বাংলা" },
  { mode: "en", label: "English" },
];

// Profile fields sent to the model, like the app (large lists as counts).
const toProfileContext = (profile) => {
  if (!profile || typeof profile !== "object") return null;
  return Object.entries(profile).reduce((result, [key, value]) => {
    if (Array.isArray(value) && value.length > 20) {
      result[`${key}Count`] = value.length;
    } else {
      result[key] = value;
    }
    return result;
  }, {});
};

const toKnownConnect = (connect) => {
  const nested = connect?.user && typeof connect.user === "object" ? connect.user : {};
  return {
    id: String(connect?._id || connect?.userId || nested._id || ""),
    name: getConnectDisplayName(connect),
    username: String(connect?.username || nested.username || "") || undefined,
    bio: String(connect?.bio || nested.bio || "") || undefined,
    profilePic: String(connect?.profilePic || nested.profilePic || "") || undefined,
    relationshipTypes: Array.isArray(connect?.relationshipTypes)
      ? connect.relationshipTypes
      : [],
    gender: String(connect?.gender || nested.gender || "") || undefined,
  };
};

/** Name shown for an intent: the app's action label when it came from there. */
const intentLabel = (intent) =>
  intent?.nativeAction
    ? getNativeActionLabel(intent.nativeAction)
    : getActionMeta(intent?.action)?.label || "";

/** One-line summary under a suggested action, like the app's action tray. */
const describePendingIntent = (intent) => {
  const params = intent?.params || {};
  return (
    [
      intent?.targetName,
      intent?.messageText || params.caption || params.title || params.name,
      intent?.searchQuery,
      params.date,
    ]
      .map((value) => String(value || "").trim())
      .filter(Boolean)
      .filter((value, index, list) => list.indexOf(value) === index)
      .join(" · ") || "Tap Run to continue"
  );
};

const toLlmHistory = (messages = [], limit = 4, clip = 140) =>
  messages
    .filter((item) => {
      if (isWelcomeMessage(item)) return false;
      if (!["user", "agent", "action-result"].includes(item?.type)) return false;
      return typeof item.content === "string" && item.content.trim();
    })
    .slice(-limit)
    .map((item) => ({
      role: item.type === "user" ? "user" : "assistant",
      content:
        item.content.length > clip ? `${item.content.slice(0, clip - 1)}…` : item.content,
    }));

const hydrateIntent = (intent) => {
  if (!intent) return null;
  if (intent.action !== "NAVIGATE" || intent.targetRoute) return intent;
  const found =
    findStaticRoute(intent.label || intent.searchQuery || "") ||
    resolveCatalogRoute(intent.label || intent.searchQuery || "");
  if (!found) return intent;
  return {
    ...intent,
    targetRoute: found.route,
    label: intent.label || found.label,
  };
};

const AUTO_RUN_ACTIONS_STORAGE_KEY = "ai_agent_auto_run_actions";

const getInitialAutoRunActions = () => {
  if (typeof window === "undefined") return false;
  try {
    // Auto (run actions right away) by default, like the app.
    return window.localStorage.getItem(AUTO_RUN_ACTIONS_STORAGE_KEY) !== "false";
  } catch (_) {
    return true;
  }
};

const getSingleMessageAction = (message) => {
  if (message?.type === "connect-picker" && message.connects?.length === 1) {
    return () => message.onAction?.(message.connects[0]);
  }

  if (message?.type === "search-results") {
    if (message.users?.length === 1 && typeof message.onOpenUser === "function") {
      return () => message.onOpenUser(message.users[0]);
    }
    if (message.videos?.length === 1 && typeof message.onPlay === "function") {
      return () => message.onPlay(message.videos[0]);
    }
  }

  if (message?.type === "video-results" && message.source === "youtube") {
    if (!message.videos?.length || typeof message.onDownload !== "function") {
      return null;
    }
    return () => {
      const best = pickBestYoutubeMatch(message.videos, message.query);
      if (!best) return undefined;
      return message.onDownload(best, {
        postAsWatch: message.defaultPostAsWatch !== false,
        audioOnly: message.audioOnly,
        quality: message.quality,
      });
    };
  }

  if (message?.type === "video-results" && message.videos?.length === 1) {
    return () => message.onPlay?.(message.videos[0]);
  }

  if (message?.actions?.length === 1) {
    const [action] = message.actions;
    const handler = action?.onClick || action?.onAction;
    if (typeof handler === "function") return handler;
  }

  return null;
};

const AIAgentModal = ({
  isOpen,
  onClose,
  autoStartVoice = false,
  voiceStartRequest = 0,
  expandRequest = 0,
}) => {
  const myProfile = useSelector((state) => state.profile);
  const preferredLanguage = useSelector(
    (state) => state.setting?.language || "eng",
  );
  const navigate = useNavigate();

  const [messages, setMessages] = useState([INITIAL_MESSAGE]);
  const [inputValue, setInputValue] = useState("");
  const [isLoading, setIsLoading] = useState(false);
  const [autoRunActions, setAutoRunActions] = useState(
    getInitialAutoRunActions,
  );
  const [modalInteractionVersion, setModalInteractionVersion] = useState(0);
  const messagesEndRef = useRef(null);
  const autoRunMessageIdsRef = useRef(new Set());
  const autoRunActionsRef = useRef(autoRunActions);
  const pendingIntentRef = useRef(null);
  const skipSaveRef = useRef(false);
  // Messages waiting for the debounced save (flushed when the agent closes).
  const unsavedMessagesRef = useRef(null);
  const sendGenerationRef = useRef(0);
  const connectsCacheRef = useRef([]);
  const messagesRef = useRef(messages);
  const streamAbortRef = useRef(null);
  const streamRafRef = useRef(0);
  const streamPendingRef = useRef(null);
  const [isFetchingHistory, setIsFetchingHistory] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [llmInfo, setLlmInfo] = useState(() => getResolvedAgentSettings());
  const [liveTalkOn, setLiveTalkOn] = useState(false);
  const [isMinimized, setIsMinimized] = useState(false);
  // Speak replies out loud (always on in hands-free talk), like the app's
  // speaker toggle.
  const [speakReplies, setSpeakReplies] = useState(false);
  // Label of the action currently running ("Create note"), for the status.
  const [runningLabel, setRunningLabel] = useState("");
  // Ask mode: actions wait here until the user taps Run (the app's tray).
  const [pendingActions, setPendingActions] = useState([]);
  const [providerMenuOpen, setProviderMenuOpen] = useState(false);
  const [availableProviders, setAvailableProviders] = useState(() =>
    getAvailableProviders(),
  );
  // Mic state reported by the composer (drives header, mini pill, status).
  const [isListening, setIsListening] = useState(false);
  const [voiceRefining, setVoiceRefining] = useState(false);
  const [voiceMode, setVoiceMode] = useState("auto");
  const [miniLanguageMenuOpen, setMiniLanguageMenuOpen] = useState(false);
  const voiceControlRef = useRef(null);
  const handleSendMessageRef = useRef(null);
  const clearChatNowRef = useRef(null);
  // Read directly: the agent must also render outside the auth provider.
  const { logout } = useContext(AuthContext) || {};
  const logoutRef = useRef(logout);
  logoutRef.current = logout;
  const {
    supported: speechSupported,
    speaking: isAgentSpeaking,
    speak: speakText,
    feed: feedSpeech,
    flush: flushSpeech,
    cancel: cancelSpeech,
  } = useAgentSpeech();
  const liveTalkOnRef = useRef(false);
  const unmountedRef = useRef(false);
  // Set while a plan's own spoken reply already announced the action.
  const skipAnnounceRef = useRef(false);
  const spokenMessageIdsRef = useRef(new Set());

  // Fetch chat history from database
  const fetchChatHistory = useCallback(async () => {
    const openGeneration = sendGenerationRef.current;
    setIsFetchingHistory(true);
    try {
      const chatData = await fetchLatestAIChat();
      if (sendGenerationRef.current !== openGeneration) return;
      if (chatData?.messages && Array.isArray(chatData.messages) && chatData.messages.length > 0) {
        setMessages(chatData.messages);
      } else {
        setMessages([
          { ...INITIAL_MESSAGE, id: createId(), timestamp: new Date() },
        ]);
      }
    } catch (error) {
      console.error("Failed to load chat history:", error);
      if (sendGenerationRef.current !== openGeneration) return;
      setMessages([
        { ...INITIAL_MESSAGE, id: createId(), timestamp: new Date() },
      ]);
    } finally {
      if (sendGenerationRef.current === openGeneration) {
        setIsFetchingHistory(false);
      }
    }
  }, []);

  useEffect(() => {
    messagesRef.current = messages;
  }, [messages]);

  // Kept in step during render (not in an effect), so a call or a hidden tab
  // right after hands-free talk starts still sees it as on.
  liveTalkOnRef.current = liveTalkOn;

  // Closing (Main unmounts the agent) ends everything it started: requests
  // still in flight must not add messages, speak, navigate or start a call
  // after the agent is gone.
  useEffect(() => {
    return () => {
      unmountedRef.current = true;
      sendGenerationRef.current += 1;
      streamAbortRef.current?.abort();
      if (streamRafRef.current) {
        cancelAnimationFrame(streamRafRef.current);
        streamRafRef.current = 0;
      }
      stopListenCue();
    };
  }, []);

  // Reset the composer and load chat history whenever the agent opens.
  useEffect(() => {
    if (isOpen) {
      setInputValue("");
      setModalInteractionVersion(0);
      setIsMinimized(autoStartVoice);
      fetchChatHistory();
    }
    // autoStartVoice only decides the state the agent opens in.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isOpen, fetchChatHistory]);

  // Lock page scroll while the full agent is shown. The agent uses its own
  // classes: react-modal reference-counts "app-modal-open", so removing that
  // one here unlocked any other dialog still open underneath.
  useEffect(() => {
    if (!isOpen || isMinimized) return undefined;
    document.body.classList.add(BODY_LOCK_CLASS);
    document.documentElement.classList.add(HTML_LOCK_CLASS);
    return () => {
      document.body.classList.remove(BODY_LOCK_CLASS);
      document.documentElement.classList.remove(HTML_LOCK_CLASS);
    };
  }, [isOpen, isMinimized]);

  useEffect(() => {
    const local = Array.isArray(myProfile?.connects) ? myProfile.connects : [];
    if (local.length) connectsCacheRef.current = local;
  }, [myProfile?.connects]);

  useEffect(() => {
    if (!isOpen || !myProfile?._id) return undefined;
    let cancelled = false;
    api
      .get("/connects/getConnects", { params: { profile: myProfile._id } })
      .then((response) => {
        if (cancelled || !Array.isArray(response.data)) return;
        connectsCacheRef.current = response.data;
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [isOpen, myProfile?._id]);

  // Scroll to latest message
  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: "auto" });
  }, [messages]);



  useEffect(() => {
    autoRunActionsRef.current = autoRunActions;
    try {
      window.localStorage.setItem(
        AUTO_RUN_ACTIONS_STORAGE_KEY,
        String(autoRunActions),
      );
    } catch (_) {}
  }, [autoRunActions]);

  useEffect(() => {
    if (!isOpen) {
      pendingIntentRef.current = null;
      setPendingActions([]);
      setProviderMenuOpen(false);
      setMiniLanguageMenuOpen(false);
      setSettingsOpen(false);
      setIsMinimized(false);
      streamAbortRef.current?.abort();
      setLiveTalkOn(false);
      cancelSpeech();
    }
  }, [isOpen, cancelSpeech]);

  useEffect(() => {
    const expandAgent = () => setIsMinimized(false);
    window.addEventListener("openAIAgent", expandAgent);
    return () => window.removeEventListener("openAIAgent", expandAgent);
  }, []);

  useEffect(() => {
    setLlmInfo(getResolvedAgentSettings());
    fetchAiProviderStatus().then(() => {
      warmupCursorProvider();
    });
    return subscribeAgentSettings(() => {
      setLlmInfo(getResolvedAgentSettings());
      setAvailableProviders(getAvailableProviders());
    });
  }, []);

  useEffect(() => {
    if (!isOpen) return undefined;
    warmupCursorProvider();
    preloadListenCue();
    return undefined;
  }, [isOpen]);

  const chooseProvider = useCallback((provider) => {
    setProviderMenuOpen(false);
    saveAgentSettings({ provider });
  }, []);



  /** Runs an app action while the header/voice panel shows what it is doing. */
  const runAction = useCallback(async (args) => {
    setRunningLabel(getActionMeta(args?.action)?.label || "");
    try {
      return await executeAction(args);
    } finally {
      setRunningLabel("");
    }
  }, []);

  // ── Message helpers ─────────────────────────────────────────────────────────
  const addMessage = useCallback((msg) => {
    setMessages((prev) => [
      ...prev,
      { id: createId(), timestamp: new Date(), ...msg },
    ]);
  }, []);

  const announceUpcomingAction = useCallback(
    async (intent, connect = null, langHint = "") => {
      if (!liveTalkOnRef.current || skipAnnounceRef.current) return;
      const language = detectAgentLanguage(langHint);
      const line = describeUpcomingAction(intent, {
        connectName: getConnectDisplayName(connect) || intent?.targetName || "",
        lang: language,
      });
      if (!line) return;
      addMessage({
        type: "agent",
        content: line,
        skipSpeech: true,
      });
      speakText(line, { lang: language });
    },
    [addMessage, speakText],
  );

  const handleMinimize = useCallback(() => {
    setSettingsOpen(false);
    setProviderMenuOpen(false);
    setIsMinimized(true);
  }, []);

  const handleExpand = useCallback(() => {
    setMiniLanguageMenuOpen(false);
    setIsMinimized(false);
  }, []);

  // A plain open request (header / menu) restores a minimized agent.
  const lastExpandRequestRef = useRef(expandRequest);
  useEffect(() => {
    if (lastExpandRequestRef.current === expandRequest) return;
    lastExpandRequestRef.current = expandRequest;
    if (isOpen) setIsMinimized(false);
  }, [expandRequest, isOpen]);

  const handleClose = useCallback(() => {
    setIsMinimized(false);
    setLiveTalkOn(false);
    streamAbortRef.current?.abort();
    sendGenerationRef.current += 1;
    setIsLoading(false);
    cancelSpeech();
    onClose?.();
  }, [cancelSpeech, onClose]);

  useEffect(() => {
    // Skip saving if still loading or only initial message
    if (
      isFetchingHistory ||
      skipSaveRef.current ||
      messages.length <= 1 ||
      messages.some((item) => item?.streaming)
    ) {
      // Nothing worth keeping (cleared or fresh chat): never resurrect an
      // older snapshot on close.
      if (skipSaveRef.current || messages.length <= 1) {
        unsavedMessagesRef.current = null;
      }
      return;
    }

    unsavedMessagesRef.current = messages;
    const timer = setTimeout(async () => {
      unsavedMessagesRef.current = null;
      try {
        await saveAIChat(messages);
      } catch (error) {
        console.error("Failed to save chat to database:", error);
      }
    }, 1500); // Debounce: save after 1.5 seconds of no changes

    return () => clearTimeout(timer);
  }, [messages, isFetchingHistory]);

  // Closing within the debounce window used to drop the last turn: save it
  // now instead.
  useEffect(
    () => () => {
      const unsaved = unsavedMessagesRef.current;
      unsavedMessagesRef.current = null;
      if (!unsaved || skipSaveRef.current) return;
      saveAIChat(unsaved).catch(() => {});
    },
    [],
  );

  // ── Execute after connect resolved ───────────────────────────────────────────
  const handlePlayVideo = useCallback(
    async (video) => {
      if (!video?._id) return;
      const lastUser = [...(messagesRef.current || [])]
        .reverse()
        .find((item) => item?.type === "user");
      await announceUpcomingAction(
        {
          action: "PLAY_VIDEO",
          searchQuery: video.title || video.name || "",
        },
        null,
        lastUser?.content || "",
      );
      navigate(`/watch/${video._id}`, { state: { autoplay: true } });
      // The video plays with sound now; stop listening until the user asks.
      setLiveTalkOn(false);
      handleMinimize();
    },
    [announceUpcomingAction, handleMinimize, navigate],
  );

  const handleDownloadYoutube = useCallback(
    async (
      video,
      { postAsWatch = true, audioOnly = false, quality } = {},
    ) => {
      const url = video?.url;
      if (!url) return;
      const lastUser = [...(messagesRef.current || [])]
        .reverse()
        .find((item) => item?.type === "user");
      await announceUpcomingAction(
        {
          action: "DOWNLOAD_YOUTUBE",
          searchQuery: url,
        },
        null,
        lastUser?.content || "",
      );
      const result = await runAction({
        action: "DOWNLOAD_YOUTUBE",
        searchQuery: url,
        postAsWatch,
        audioOnly,
        quality,
        sourceText: lastUser?.content || "",
        myProfile,
        preferredLanguage,
        navigate,
        onClose: handleMinimize,
      });
      addMessage({
        type: "action-result",
        content: result.message,
        success: result.success,
        skipSpeech: liveTalkOnRef.current,
      });
      // The downloaded video plays with sound; stop listening until asked.
      if (result.success) setLiveTalkOn(false);
      rememberActionResult(myProfile?._id, {
        action: "DOWNLOAD_YOUTUBE",
        result,
        userText: lastUser?.content,
      });
    },
    [
      runAction,
      addMessage,
      announceUpcomingAction,
      handleMinimize,
      myProfile,
      navigate,
      preferredLanguage,
    ],
  );

  const handleConnectAction = useCallback(
    async (connect, action, intent) => {
      const result = await runAction({
        action,
        connect,
        extraConnects: intent?.extraConnects,
        targetName: intent?.targetName ?? null,
        targetRoute: intent?.targetRoute ?? null,
        subPath: intent?.subPath ?? null,
        label: intent?.label ?? null,
        messageText: intent?.messageText ?? null,
        searchQuery: intent?.searchQuery ?? null,
        queryType: intent?.queryType ?? null,
        sourceText: intent?.sourceText ?? null,
        myProfile,
        preferredLanguage,
        navigate,
        onClose: handleMinimize,
      });
      addMessage({
        type: "action-result",
        label: intentLabel(intent?.action ? intent : { action }),
        content: result.message,
        success: result.success,
        location: result.location || null,
        skipSpeech: liveTalkOnRef.current,
      });
      rememberActionResult(myProfile?._id, {
        action,
        connectName: getConnectDisplayName(connect),
        result,
      });
    },
    [myProfile, preferredLanguage, navigate, handleMinimize, addMessage, runAction],
  );

  // ── Core send handler ───────────────────────────────────────────────────────
  const handleSendMessage = useCallback(
    async (rawMessage, options = {}) => {
      // A suggested action (Run button / confirmation) runs without a new
      // user message and without asking the model again.
      const presetIntent = options?.presetIntent || null;
      const text = presetIntent
        ? String(presetIntent.sourceText || intentLabel(presetIntent) || presetIntent.action)
        : typeof rawMessage === "string"
          ? rawMessage
          : inputValue;
      if (!text || !text.trim()) return;

      streamAbortRef.current?.abort();
      if (streamRafRef.current) {
        cancelAnimationFrame(streamRafRef.current);
        streamRafRef.current = 0;
      }
      streamPendingRef.current = null;
      cancelSpeech();
      setMessages((prev) => [
        ...prev
          .filter((msg) => !(msg.streaming && !String(msg.content || "").trim()))
          .map((msg) =>
            msg.streaming ? { ...msg, streaming: false } : msg,
          ),
        ...(presetIntent
          ? []
          : [
              {
                id: createId(),
                timestamp: new Date(),
                type: "user",
                content: text,
              },
            ]),
      ]);
      if (!presetIntent) setInputValue("");
      setIsLoading(true);
      const generation = ++sendGenerationRef.current;
      const originalText = text.trim();
      if (!presetIntent) rememberUserText(myProfile?._id, originalText);
      const stillCurrent = () => generation === sendGenerationRef.current;

      // The app sends the last eight turns in full.
      const history = toLlmHistory(messagesRef.current, 8, 2000);

      let streamPrimed = 0;
      const flushStreamMessage = (id, content, streaming) => {
        streamPendingRef.current = { id, content, streaming };
        if (streaming) {
          if (streamPrimed < 8) {
            streamPrimed += 1;
            setMessages((prev) =>
              prev.map((msg) =>
                msg.id === id ? { ...msg, content, streaming: true } : msg,
              ),
            );
            return;
          }
          if (streamRafRef.current) return;
          streamRafRef.current = requestAnimationFrame(() => {
            streamRafRef.current = 0;
            const pending = streamPendingRef.current;
            if (!pending || generation !== sendGenerationRef.current) return;
            setMessages((prev) =>
              prev.map((msg) =>
                msg.id === pending.id
                  ? {
                      ...msg,
                      content: pending.content,
                      streaming: pending.streaming,
                    }
                  : msg,
              ),
            );
          });
          return;
        }
        if (streamRafRef.current) {
          cancelAnimationFrame(streamRafRef.current);
          streamRafRef.current = 0;
        }
        setMessages((prev) =>
          prev.map((msg) =>
            msg.id === id ? { ...msg, content, streaming: false } : msg,
          ),
        );
      };

      const streamAgentReply = async (userText, chatHistory) => {
        const streamId = createId();
        let inserted = false;
        const abort = new AbortController();
        streamAbortRef.current = abort;
        const liveWatchdog = liveTalkOnRef.current
          ? setTimeout(() => {
              if (!stillCurrent()) return;
              abort.abort();
            }, 12000)
          : 0;

        const pushDelta = (next, streaming) => {
          if (!inserted) {
            inserted = true;
            streamPrimed = 1;
            setMessages((prev) => [
              ...prev,
              {
                id: streamId,
                type: "agent",
                content: next,
                streaming,
                timestamp: new Date(),
              },
            ]);
            return;
          }
          flushStreamMessage(streamId, next, streaming);
        };

        try {
          const chat = await sendToGeminiStream(userText, chatHistory, {
            onDelta: (next) => {
              if (!stillCurrent()) {
                abort.abort();
                return;
              }
              if (typeof next !== "string" || !next) return;
              // An action plan streams as JSON: show (and speak) only its
              // "reply" as it arrives, never the raw JSON.
              if (looksLikeAgentPlan(next)) {
                const spoken = extractStreamingPlanReply(next);
                if (spoken) pushDelta(spoken, true);
                return;
              }
              pushDelta(next, true);
            },
            signal: abort.signal,
            voice: liveTalkOnRef.current,
            userName: getConnectDisplayName(myProfile),
            memory: getMemoryPromptBlock(myProfile?._id),
            // In Auto voice, answer in the language the user just used.
            preferredLanguage:
              detectAgentLanguage(userText) !== "en" ? "bn" : preferredLanguage,
            allowActions: true,
            profile: toProfileContext(myProfile),
            agentMemory: (() => {
              const remembered = getMemoryPromptBlock(myProfile?._id) || {};
              const active = remembered.connect
                ? { name: String(remembered.connect) }
                : undefined;
              return {
                activeUser: active,
                activeProfile: active,
                knownConnects: (connectsCacheRef.current || [])
                  .map(toKnownConnect)
                  .filter((item) => item.id && item.name),
              };
            })(),
          });
          if (!stillCurrent()) return;
          const rawFinal = String(chat?.response || "").trim();
          const plan = chat?.success
            ? parseAgentPlan(rawFinal, userText)
            : { reply: rawFinal, intents: [], isPlan: false };
          if (plan.intents.length) {
            const bangla = detectAgentLanguage(userText) !== "en";
            // The reply stays as the lead line, like the app.
            const lead =
              plan.reply ||
              (bangla ? "ঠিক আছে, কাজটি করছি।" : "Got it. I’m taking care of that now.");
            if (!autoRunActionsRef.current && !liveTalkOnRef.current) {
              // Ask mode: show the actions with Run buttons instead.
              const content = `${lead}\nReview the suggested actions below.`;
              if (inserted) flushStreamMessage(streamId, content, false);
              else pushDelta(content, false);
              setPendingActions(
                plan.intents.map((intent) => ({
                  ...intent,
                  sourceText: intent.sourceText || userText,
                })),
              );
              return;
            }
            if (inserted) flushStreamMessage(streamId, lead, false);
            else pushDelta(lead, false);
            // The lead line already told the user what is happening.
            skipAnnounceRef.current = true;
            try {
              await runPlannedIntents(plan);
            } finally {
              skipAnnounceRef.current = false;
            }
            return;
          }
          const finalText = plan.isPlan
            ? plan.reply ||
              "I couldn't turn that into an app action. Could you rephrase it?"
            : rawFinal;
          if (!inserted) {
            pushDelta(
              finalText ||
                "I didn't catch that. Try a short command like “open settings”.",
              false,
            );
            return;
          }
          flushStreamMessage(
            streamId,
            finalText ||
              "I didn't catch that. Try a short command like “open settings”.",
            false,
          );
        } catch (error) {
          if (!stillCurrent()) return;
          if (error?.name === "AbortError") {
            if (inserted) {
              setMessages((prev) =>
                prev.map((msg) =>
                  msg.id === streamId ? { ...msg, streaming: false } : msg,
                ),
              );
            } else if (liveTalkOnRef.current) {
              addMessage({
                type: "agent",
                content: "I missed that. Say it again.",
              });
            }
            return;
          }
          const errText = error?.message
            ? `Sorry, something went wrong: ${error.message}`
            : "Sorry, something went wrong. Please try again.";
          if (inserted) flushStreamMessage(streamId, errText, false);
          else addMessage({ type: "agent", content: errText });
        } finally {
          if (liveWatchdog) clearTimeout(liveWatchdog);
        }
      };

      // "Stop / bye / থামো" ends a hands-free conversation politely.
      if (
        !presetIntent &&
        liveTalkOnRef.current &&
        STOP_CONVERSATION.test(originalText)
      ) {
        const bangla = detectAgentLanguage(originalText) !== "en";
        const goodbye = bangla
          ? "ঠিক আছে। দরকার হলে আবার ডাকবেন।"
          : "Okay. Call me whenever you need me.";
        setLiveTalkOn(false);
        addMessage({ type: "agent", content: goodbye, skipSpeech: true });
        speakText(goodbye, { lang: bangla ? "bn" : "en" });
        setIsLoading(false);
        return;
      }

      // Answering "which person?" out loud ("দ্বিতীয়জন", "the first one",
      // or a name) picks from the latest person list.
      const lastPicker = messagesRef.current[messagesRef.current.length - 1];
      if (
        !presetIntent &&
        lastPicker?.type === "connect-picker" &&
        Array.isArray(lastPicker.connects) &&
        lastPicker.connects.length > 1 &&
        typeof lastPicker.onAction === "function"
      ) {
        const chosen = matchSpokenChoice(
          originalText,
          lastPicker.connects.map((connect) => ({
            name: getConnectDisplayName(connect),
            username: connect?.username,
            raw: connect,
          })),
        );
        if (chosen) {
          try {
            await lastPicker.onAction(chosen.raw);
          } finally {
            if (stillCurrent()) setIsLoading(false);
          }
          return;
        }
      }

      // A spoken/typed "yes"/"no" answers the latest confirmation prompt.
      const latestMessage = messagesRef.current[messagesRef.current.length - 1];
      // Voice transcripts often end with "।" (Bangla full stop).
      const shortAnswer = originalText.replace(/[।.!?\s]+$/u, "");
      if (
        !presetIntent &&
        latestMessage?.confirmPrompt &&
        Array.isArray(latestMessage.actions) &&
        (isAffirmativeFollowUp(shortAnswer) || isCancelFollowUp(shortAnswer))
      ) {
        const choice = isAffirmativeFollowUp(shortAnswer)
          ? latestMessage.actions[0]
          : latestMessage.actions[latestMessage.actions.length - 1];
        setMessages((prev) =>
          prev.map((msg) =>
            msg.id === latestMessage.id ? { ...msg, confirmPrompt: false } : msg,
          ),
        );
        try {
          await choice?.onClick?.();
        } finally {
          if (stillCurrent()) setIsLoading(false);
        }
        return;
      }

      if (!presetIntent && pendingIntentRef.current && isCancelFollowUp(originalText)) {
        pendingIntentRef.current = null;
        addMessage({
          type: "agent",
          content: "Okay, I cancelled that.",
        });
        setIsLoading(false);
        return;
      }

      if (!presetIntent && !pendingIntentRef.current) {
        const instantReply = getInstantAgentReply(originalText);
        if (instantReply) {
          addMessage({ type: "agent", content: instantReply });
          setIsLoading(false);
          return;
        }
      }

      const presentResult = async (result, replyOverride, intent = null) => {
        if (!result || !stillCurrent()) return;
        if (result.success && startsMedia(intent)) setLiveTalkOn(false);
        rememberActionResult(myProfile?._id, {
          action: intent?.action,
          connectName: intent?.targetName,
          result,
          userText: originalText,
        });

        if (result.type === "created-post") {
          addMessage({
            type: "action-result",
            content: result.message,
            success: result.success,
          });
          return;
        }

        if (result.type === "query-data") {
          // Answer like a person, in the user's language, from the real data.
          let answer = "";
          if (result.success && result.data) {
            try {
              answer = await answerFromAppData({
                question: originalText,
                data: result.data,
                conversationHistory: history,
              });
            } catch (_) {
              answer = "";
            }
          }
          if (!stillCurrent()) return;
          addMessage({
            type: "action-result",
            content: answer || replyOverride || result.message,
            success: result.success,
          });
          return;
        }

        if (result.type === "video-results") {
          addMessage({
            type: "video-results",
            content: replyOverride || result.message,
            videos: result.videos,
            query: result.query,
            source: result.source,
            defaultPostAsWatch: result.defaultPostAsWatch !== false,
            audioOnly: result.audioOnly,
            quality: result.quality,
            success: result.success,
            onPlay: handlePlayVideo,
            onDownload: (video, opts) =>
              handleDownloadYoutube(video, {
                ...opts,
                audioOnly: result.audioOnly,
                quality: result.quality,
              }),
          });
          return;
        }

        if (result.type === "search-results") {
          addMessage({
            type: "search-results",
            content: replyOverride || result.message,
            users: result.users || [],
            posts: result.posts || [],
            videos: result.videos || [],
            success: result.success,
            onPlay: handlePlayVideo,
            onOpenUser: async (user) => {
              await speakUpcomingAction(
                { action: "VIEW_PROFILE" },
                user,
              );
              handleConnectAction(user, "VIEW_PROFILE", {
                action: "VIEW_PROFILE",
              });
            },
            onOpenPost: (post) => {
              if (post?._id) {
                navigate(`/post/${post._id}`);
                handleMinimize();
              }
            },
          });
          return;
        }

        let content = result.success
          ? replyOverride || result.message
          : result.message || replyOverride;
        // Explain failures kindly in Bangla when the user spoke Bangla, like
        // a person reporting back (the technical message stays in English).
        // Fitness/recovery summaries are also read back in Bangla.
        const healthReport = result.success && result.type === "health-report";
        if ((!result.success || healthReport) && detectAgentLanguage(originalText) !== "en") {
          try {
            const explained = await completeChat({
              system: healthReport
                ? "Report these fitness/recovery numbers back to the user in Bangla (Bengali script), warmly, in two or three short spoken sentences with the key numbers. No markdown."
                : "Explain briefly and kindly, in Bangla (Bengali script), what went wrong and what the user can do next. One or two short spoken sentences. No markdown.",
              messages: [
                {
                  role: "user",
                  content: healthReport
                    ? `Request: ${originalText}\nData:\n${result.message}`
                    : `Request: ${originalText}\nProblem: ${result.message}`,
                },
              ],
              temperature: 0.3,
              maxTokens: 120,
              operationLabel: "Failure report",
            });
            if (explained && stillCurrent()) content = String(explained).trim();
          } catch (_) {}
        }
        if (!stillCurrent()) return;
        addMessage({
          type: "action-result",
          label: intent ? intentLabel(intent) : undefined,
          content,
          success: result.success,
          location: result.location || null,
        });
      };

      const resolveConnects = async (intent) => {
        const localConnects = Array.isArray(myProfile?.connects)
          ? myProfile.connects
          : [];
        const cached = Array.isArray(connectsCacheRef.current)
          ? connectsCacheRef.current
          : [];
        const connects = cached.length >= localConnects.length ? cached : localConnects;
        // The planner may name the person by id (from the known connects).
        if (intent.targetId) {
          const byId = connects.find(
            (connect) => String(connect?._id || "") === String(intent.targetId),
          );
          if (byId) return { matched: [byId], searchableConnects: connects };
          if (!intent.targetName) return { matched: [], searchableConnects: connects };
        }
        // "my mom", "আম্মু", "baba": match the relationship tags on connects
        // (never a name search, which could find a stranger called "Momin").
        const related = matchRelationConnects(
          intent.targetName,
          connects.map((connect) => ({
            id: String(connect?._id || ""),
            name: getConnectDisplayName(connect),
            relationshipTypes: connect?.relationshipTypes,
            gender: connect?.gender || connect?.user?.gender,
            raw: connect,
          })),
        );
        if (related) {
          return {
            matched: related.matches.map((match) => match.raw),
            searchableConnects: connects,
            relation: related.relation,
          };
        }
        const wantedName = stripHonorifics(intent.targetName || "");
        let matched = searchConnectsByName(connects, wantedName);
        if (matched.length === 0) {
          const names = splitConnectNames(wantedName);
          if (names.length > 1) {
            const seen = new Set();
            matched = [];
            names.forEach((name) => {
              searchConnectsByName(connects, name).forEach((profile) => {
                const id = String(profile?._id || "");
                if (!id || seen.has(id)) return;
                seen.add(id);
                matched.push(profile);
              });
            });
          }
        }
        return { matched, searchableConnects: connects };
      };

      const pauseForInput = (intent, slots, question) => {
        if (!stillCurrent()) return;
        pendingIntentRef.current = {
          intent,
          missing: slots,
        };
        addMessage({
          type: "agent",
          content: question,
        });
      };

      const speakUpcomingAction = async (intent, connect = null) => {
        if (!stillCurrent()) return;
        await announceUpcomingAction(intent, connect, originalText);
      };

      const runIntent = async (intent, replyOverride = "", options = {}) => {
        // Stopped, closed or superseded: never act on a stale request.
        if (!stillCurrent()) return true;
        const hadTypedLudoInvitee =
          ["CREATE_LUDO", "INVITE_LUDO"].includes(intent?.action) &&
          splitConnectNames(intent?.targetName).length > 0;
        const nextIntent = applyMemoryToIntent(
          hydrateIntent({
            ...intent,
            sourceText: intent.sourceText || originalText || "",
          }),
          myProfile?._id,
        );
        if (!nextIntent?.action) return false;

        const autoRun = Boolean(
          options.forceExecute ||
            autoRunActionsRef.current ||
            liveTalkOnRef.current,
        );
        const missingSlots = getMissingIntentSlots(nextIntent);
        if (missingSlots.length > 0) {
          const question = looksLikeQuestion(replyOverride)
            ? replyOverride
            : getSlotQuestion(nextIntent, missingSlots);
          pauseForInput(nextIntent, missingSlots, question);
          return true;
        }

        // Ask mode: wait for the user's Run tap, like the app's action tray.
        if (!autoRun) {
          pendingIntentRef.current = null;
          setPendingActions((previous) => [...previous, nextIntent]);
          addMessage({
            type: "agent",
            content: replyOverride
              ? `${replyOverride}\nReview the suggested actions below.`
              : "Review the suggested actions below.",
          });
          return true;
        }

        if (nextIntent.action === "SPEAK_TEXT") {
          const line = String(nextIntent.messageText || replyOverride || "").trim();
          if (line) {
            addMessage({ type: "agent", content: line, skipSpeech: true });
            speakText(line, { lang: detectAgentLanguage(line) });
          }
          return true;
        }
        if (nextIntent.action === "CLEAR_AGENT_CHAT") {
          await clearChatNowRef.current?.();
          return true;
        }
        if (nextIntent.action === "LOGOUT") {
          onClose?.();
          logoutRef.current?.();
          return true;
        }

        const ludoInviteNames = ["CREATE_LUDO", "INVITE_LUDO"].includes(
          nextIntent.action,
        )
          ? splitConnectNames(nextIntent.targetName)
          : [];

        const needsConnect =
          CONNECT_REQUIRED_ACTIONS.has(nextIntent.action) ||
          (nextIntent.action === "CREATE_LUDO" && hadTypedLudoInvitee) ||
          (nextIntent.action === "QUERY_CONTENT" &&
            String(nextIntent.queryType || "").toLowerCase() === "user");

        if (needsConnect) {
          let { matched, relation } = await resolveConnects(nextIntent);
          const foundInConnects = matched.length > 0;
          const canSearchDirectory = DIRECTORY_LOOKUP_ACTIONS.has(
            nextIntent.action,
          );

          if (relation && !foundInConnects) {
            pauseForInput(
              { ...nextIntent, targetName: null },
              ["targetName"],
              `I couldn't find your ${relation.label} in your connects. Open their profile and set the relationship (for example Parent), or tell me their name.`,
            );
            return true;
          }

          if (!foundInConnects && canSearchDirectory) {
            matched = await searchConnectUsers(nextIntent.targetName, {
              excludeId: myProfile?._id,
            });
          }
          if (!stillCurrent()) return true;

          if (matched.length === 0) {
            const askedName = nextIntent.targetName || "that person";
            pauseForInput(
              { ...nextIntent, targetName: null },
              ["targetName"],
              canSearchDirectory
                ? `I couldn't find anyone named "${askedName}" on Connect. Try a username or full name.`
                : `I couldn't find "${askedName}" in your connects list. Who did you mean?`,
            );
            return true;
          }

          if (nextIntent.action === "ADD_CONNECT" && foundInConnects) {
            pendingIntentRef.current = null;
            if (matched.length === 1) {
              addMessage({
                type: "action-result",
                success: true,
                content: `You're already connects with ${getConnectDisplayName(matched[0])}.`,
              });
              return true;
            }
            addMessage({
              type: "connect-picker",
              content: `You're already connects with these people matching "${nextIntent.targetName}". Open a profile?`,
              connects: matched,
              action: "VIEW_PROFILE",
              actionLabel: "View Profile",
              intent: { ...nextIntent, action: "VIEW_PROFILE" },
              onAction: async (connect) => {
                pendingIntentRef.current = null;
                await speakUpcomingAction(
                  { ...nextIntent, action: "VIEW_PROFILE" },
                  connect,
                );
                handleConnectAction(connect, "VIEW_PROFILE", {
                  ...nextIntent,
                  action: "VIEW_PROFILE",
                });
              },
            });
            return true;
          }

          const isMultiLudoInvite =
            ["CREATE_LUDO", "INVITE_LUDO"].includes(nextIntent.action) &&
            ludoInviteNames.length > 1 &&
            matched.length > 1;

          if (isMultiLudoInvite) {
            pendingIntentRef.current = null;
            await speakUpcomingAction(nextIntent, matched[0]);
            if (!stillCurrent()) return true;
            const result = await runAction({
              ...nextIntent,
              connect: matched[0],
              extraConnects: matched.slice(1),
              hintText: replyOverride,
              sourceText: originalText,
              myProfile,
              preferredLanguage,
              navigate,
              onClose: handleMinimize,
            });
            await presentResult(result, replyOverride, nextIntent);
            return true;
          }

          const responseMode = getActionResponseMode(nextIntent.action);
          const shouldAutoExecuteSingleMatch =
            matched.length === 1 && (autoRun || responseMode !== "confirm");

          if (shouldAutoExecuteSingleMatch) {
            pendingIntentRef.current = null;
            await speakUpcomingAction(nextIntent, matched[0]);
            if (!stillCurrent()) return true;
            if (LOOKUP_ACTIONS.has(nextIntent.action)) {
              const result = await runAction({
                ...nextIntent,
                connect: matched[0],
                hintText: replyOverride,
                sourceText: originalText,
                myProfile,
                preferredLanguage,
                navigate,
                onClose: handleMinimize,
              });
              await presentResult(result, replyOverride, nextIntent);
              return true;
            }
            await handleConnectAction(
              matched[0],
              nextIntent.action,
              nextIntent,
            );
            return true;
          }

          pendingIntentRef.current = {
            intent: nextIntent,
            missing: matched.length > 1 ? ["targetName"] : [],
          };

          const meta = getActionMeta(nextIntent.action);
          const cardLabel =
            nextIntent.action === "NAVIGATE_PROFILE"
              ? `Go to ${nextIntent.subPath?.replace("/", "") || "profile"}`
              : meta.label;
          const previewText = nextIntent.messageText
            ? nextIntent.messageText.length > 100
              ? `${nextIntent.messageText.slice(0, 100)}…`
              : nextIntent.messageText
            : null;

          addMessage({
            type: "connect-picker",
            content:
              replyOverride && looksLikeQuestion(replyOverride)
                ? replyOverride
                : nextIntent.action === "SEND_MESSAGE_TO_USER"
                  ? matched.length === 1
                    ? `Ready to send "${previewText}" to ${getConnectDisplayName(matched[0])}. ${autoRun ? "Running now." : "Click below to send it."}`
                    : `Found ${matched.length} people matching "${nextIntent.targetName}". Which one should receive "${previewText}"?`
                  : matched.length === 1
                    ? `Found ${getConnectDisplayName(matched[0])}! ${autoRun ? "Running now." : "Click below to continue."}`
                    : `Found ${matched.length} people named "${nextIntent.targetName}". Which one?`,
            connects: matched,
            action: nextIntent.action,
            actionLabel: cardLabel,
            intent: nextIntent,
            onAction: async (connect) => {
              pendingIntentRef.current = null;
              await speakUpcomingAction(nextIntent, connect);
              handleConnectAction(connect, nextIntent.action, nextIntent);
            },
          });
          return true;
        }

        if (NO_CONNECT_ACTIONS.has(nextIntent.action)) {
          pendingIntentRef.current = null;
          await speakUpcomingAction(nextIntent);
          if (!stillCurrent()) return true;
          const result = await runAction({
            ...nextIntent,
            connect: null,
            hintText: replyOverride,
            sourceText: originalText,
            myProfile,
            preferredLanguage,
            navigate,
            onClose: handleMinimize,
          });
          await presentResult(result, replyOverride, nextIntent);
          return true;
        }

        return false;
      };

      // Runs actions the LLM planned for requests the local parser missed.
      const runPlannedIntents = async ({ reply, intents }) => {
        let handledAny = false;
        for (const intent of intents) {
          if (!stillCurrent()) return;
          // Irreversible actions always ask first, even in Auto (the app's
          // destructive actions plus deletes).
          if (
            PLANNER_CONFIRM_ACTIONS.has(intent.action) ||
            getNativeActionDefinition(intent.nativeAction)?.destructive
          ) {
            const label = intentLabel(intent);
            const detail = [intent.targetName, intent.messageText || intent.searchQuery]
              .map((value) => String(value || "").trim())
              .filter(Boolean)
              .join(" · ");
            const bangla = detectAgentLanguage(originalText) !== "en";
            addMessage({
              type: "agent",
              confirmPrompt: true,
              content: bangla
                ? `${detail ? `${detail} — ` : ""}এই কাজটি করব? করতে চাইলে হ্যাঁ চাপুন।`
                : `${label}${detail ? ` for ${detail}` : ""}. Should I do it? Tap Yes to confirm.`,
              // Two buttons on purpose: single-button messages auto-run.
              actions: [
                {
                  label: bangla ? "হ্যাঁ, করুন" : "Yes",
                  onClick: () =>
                    handleSendMessageRef.current?.(null, {
                      presetIntent: { ...intent, sourceText: originalText },
                    }),
                },
                {
                  label: bangla ? "না" : "Cancel",
                  onClick: () =>
                    addMessage({
                      type: "agent",
                      content: bangla ? "ঠিক আছে, যেমন ছিল তেমনই রাখলাম।" : "Okay, I left it as is.",
                    }),
                },
              ],
            });
            handledAny = true;
            continue;
          }
          // Empty replyOverride so real results (not the model's "on it")
          // are shown; a model question is still passed through.
          const handled = await runIntent(
            intent,
            looksLikeQuestion(reply) ? reply : "",
          );
          handledAny = handledAny || handled;
          // Later actions usually depend on a picker/answer for this one.
          if (pendingIntentRef.current) break;
        }
        if (!handledAny && stillCurrent()) {
          addMessage({
            type: "agent",
            content: reply || "I couldn't do that from here. Could you rephrase it?",
          });
        }
      };

      if (presetIntent) {
        try {
          await runIntent(presetIntent, "", { forceExecute: true });
        } catch (err) {
          console.error("[AIAgentModal]", err);
          if (stillCurrent()) {
            addMessage({
              type: "action-result",
              label: intentLabel(presetIntent),
              content: err?.message || "Action failed.",
              success: false,
            });
          }
        } finally {
          if (stillCurrent()) setIsLoading(false);
        }
        return;
      }

      try {
        const pendingSnapshot = pendingIntentRef.current;
        const autoRun = autoRunActionsRef.current;

        if (pendingSnapshot) {
          const switched = parseIntent(originalText);
          const switchedIntent = switched
            ? applyMemoryToIntent(hydrateIntent(switched), myProfile?._id)
            : null;
          const switchedTopics =
            switchedIntent?.action &&
            switchedIntent.action !== pendingSnapshot.intent?.action &&
            !isAffirmativeFollowUp(originalText) &&
            getMissingIntentSlots(switchedIntent).length === 0;

          if (switchedTopics) {
            pendingIntentRef.current = null;
            const handled = await runIntent(switchedIntent, "", {
              forceExecute: autoRun,
            });
            if (!stillCurrent()) return;
            if (handled) return;
          }

          const merged = mergeFollowUpIntent({
            pending: pendingSnapshot,
            followUpText: originalText,
            geminiIntents: switchedIntent ? [switchedIntent] : [],
          });
          if (merged) {
            const handled = await runIntent(merged, "", {
              forceExecute: autoRun || isAffirmativeFollowUp(originalText),
            });
            if (!stillCurrent()) return;
            if (handled) return;
          }
        }

        const localIntent =
          parseIntent(originalText) ||
          (() => {
            const stripped = stripCommandFiller(originalText);
            const route = findStaticRoute(stripped);
            if (!route?.route) return null;
            return {
              action: "NAVIGATE",
              targetName: null,
              messageText: null,
              searchQuery: null,
              targetRoute: route.route,
              subPath: null,
              label: route.label,
              params: {},
            };
          })();
        if (localIntent && isFastLocalIntent(localIntent, originalText)) {
          const handled = await runIntent(hydrateIntent(localIntent), "", {
            forceExecute: autoRun,
          });
          if (!stillCurrent()) return;
          if (handled) return;
        }

        await streamAgentReply(originalText, history);
        return;
      } catch (err) {
        console.error("[AIAgentModal]", err);
        if (!stillCurrent()) return;
        addMessage({
          type: "agent",
          content: "Sorry, something went wrong. Please try again.",
        });
      } finally {
        if (stillCurrent()) setIsLoading(false);
      }
    },
    [
      runAction,
      inputValue,
      myProfile,
      navigate,
      handleMinimize,
      addMessage,
      handleConnectAction,
      handlePlayVideo,
      handleDownloadYoutube,
      cancelSpeech,
      announceUpcomingAction,
      preferredLanguage,
      speakText,
      onClose,
    ],
  );
  handleSendMessageRef.current = handleSendMessage;

  /** Runs one suggested action from the Ask-mode tray. */
  const runPendingAction = useCallback(async (intent) => {
    setPendingActions((previous) => previous.filter((item) => item !== intent));
    await handleSendMessageRef.current?.(null, { presetIntent: intent });
  }, []);

  const runAllPendingActions = useCallback(async () => {
    const queue = [...pendingActions];
    // Sequential on purpose: later actions may depend on earlier ones.
    for (const intent of queue) {
      // eslint-disable-next-line no-await-in-loop
      await runPendingAction(intent);
    }
  }, [pendingActions, runPendingAction]);

  useEffect(() => {
    if (!isOpen || (!autoRunActions && !liveTalkOn) || messages.length === 0) {
      return;
    }

    const latestMessage = messages[messages.length - 1];
    if (autoRunMessageIdsRef.current.has(latestMessage.id)) return;

    const action = getSingleMessageAction(latestMessage);
    if (!action) return;

    autoRunMessageIdsRef.current.add(latestMessage.id);
    Promise.resolve(action()).catch((error) => {
      console.error("[AIAgentModal] Auto-run action failed:", error);
    });
  }, [messages, autoRunActions, liveTalkOn, isOpen]);

  useEffect(() => {
    if (!isOpen || !(liveTalkOn || speakReplies)) return;
    const latest = messages[messages.length - 1];
    if (!latest || latest.type === "user" || isWelcomeMessage(latest)) return;
    const content = String(latest.content || "").trim();
    if (!content) return;
    const latestUserMessage = [...messages]
      .reverse()
      .find((item) => item?.type === "user");
    const responseLanguage = detectAgentLanguage(latestUserMessage?.content);

    if (latest.skipSpeech) {
      spokenMessageIdsRef.current.add(latest.id);
      return;
    }
    if (latest.streaming) {
      feedSpeech(latest.id, content, responseLanguage);
      return;
    }

    if (spokenMessageIdsRef.current.has(latest.id)) return;
    spokenMessageIdsRef.current.add(latest.id);
    flushSpeech(latest.id, content, responseLanguage);
  }, [messages, liveTalkOn, speakReplies, isOpen, feedSpeech, flushSpeech]);

  const liveTalkStuck =
    Boolean(liveTalkOn) &&
    (isLoading || messages.some((item) => item?.streaming));

  useEffect(() => {
    if (!isOpen || !liveTalkStuck) return undefined;
    const timer = setTimeout(() => {
      streamAbortRef.current?.abort();
      setMessages((prev) =>
        prev.map((msg) =>
          msg.streaming ? { ...msg, streaming: false } : msg,
        ),
      );
      setIsLoading(false);
    }, 14000);
    return () => clearTimeout(timer);
  }, [isOpen, liveTalkStuck]);

  const handleToggleLiveTalk = useCallback(() => {
    setLiveTalkOn((on) => {
      const next = !on;
      liveTalkOnRef.current = next;
      if (next) {
        messagesRef.current.forEach((item) => {
          if (item?.id != null) spokenMessageIdsRef.current.add(item.id);
        });
        // Start listening at once: no spoken "I'm listening" to wait for,
        // just a short vibration where supported. Voice in -> voice out.
        try {
          navigator.vibrate?.(30);
        } catch (_) {}
        setSpeakReplies(true);
      } else {
        streamAbortRef.current?.abort();
        sendGenerationRef.current += 1;
        setIsLoading(false);
        setMessages((prev) =>
          prev.map((msg) =>
            msg.streaming ? { ...msg, streaming: false } : msg,
          ),
        );
        cancelSpeech();
      }
      return next;
    });
  }, [cancelSpeech]);

  /** Ends hands-free talk if it is on (safe to call more than once). */
  const stopHandsFreeTalk = useCallback(() => {
    if (!liveTalkOnRef.current) return;
    liveTalkOnRef.current = false;
    streamAbortRef.current?.abort();
    sendGenerationRef.current += 1;
    setIsLoading(false);
    setMessages((prev) =>
      prev.map((msg) => (msg.streaming ? { ...msg, streaming: false } : msg)),
    );
    cancelSpeech();
    setLiveTalkOn(false);
  }, [cancelSpeech]);

  const callBusyNotice = useCallback(() => {
    addMessage({
      type: "agent",
      content:
        "You're in a call, so voice talk is paused. You can still type to me.",
      skipSpeech: true,
    });
  }, [addMessage]);

  // Checks the mic, then turns hands-free talk on. Resolves false when the
  // microphone is unavailable.
  const startHandsFreeTalk = useCallback(async () => {
    if (liveTalkOnRef.current) return true;
    // A call holds the microphone; hands-free talk would cut it off.
    if (isCallBusy()) {
      callBusyNotice();
      return false;
    }
    // No speech recognition at all (older Firefox / iOS builds, or an
    // insecure page): say so instead of waiting in "listening" forever.
    if (!canTranscribeSpeech()) {
      addMessage({
        type: "agent",
        content:
          "Voice input isn't available in this browser. You can type to me instead.",
        skipSpeech: true,
      });
      return false;
    }
    // Skip the permission probe (a full mic open/close) once access was
    // already granted, so listening starts without delay.
    let alreadyGranted = false;
    try {
      const status = await navigator.permissions?.query?.({ name: "microphone" });
      alreadyGranted = status?.state === "granted";
    } catch (_) {}
    if (unmountedRef.current) return false;
    if (!alreadyGranted && navigator?.mediaDevices?.getUserMedia) {
      try {
        const stream = await navigator.mediaDevices.getUserMedia({
          audio: true,
        });
        stream.getTracks().forEach((track) => track.stop());
      } catch (_) {
        if (unmountedRef.current) return false;
        addMessage({
          type: "agent",
          content:
            "I couldn't access the microphone. Allow it in your browser, then shake again or tap the mic.",
          skipSpeech: true,
        });
        return false;
      }
    }
    // The agent closed, or a call started, while the permission prompt was up.
    if (unmountedRef.current) return false;
    if (isCallBusy()) {
      callBusyNotice();
      return false;
    }
    if (!liveTalkOnRef.current) handleToggleLiveTalk();
    return true;
  }, [addMessage, callBusyNotice, handleToggleLiveTalk]);

  // A call started (placed by me, by the agent, or incoming): end hands-free
  // talk so the call gets the microphone. Speech is cancelled by
  // useAgentSpeech.
  useEffect(
    () =>
      onCallBusyChange((busy) => {
        if (!busy) return;
        stopListenCue();
        stopHandsFreeTalk();
      }),
    [stopHandsFreeTalk],
  );

  // The tab went to the background (app switch, screen lock): give the
  // microphone back. Tap the mic to talk again.
  useEffect(() => {
    if (typeof document === "undefined") return undefined;
    const onVisibility = () => {
      if (document.visibilityState === "hidden") stopHandsFreeTalk();
    };
    document.addEventListener("visibilitychange", onVisibility);
    return () => document.removeEventListener("visibilitychange", onVisibility);
  }, [stopHandsFreeTalk]);

  // The composer could not open the microphone after several tries.
  const handleVoiceUnavailable = useCallback(() => {
    if (!liveTalkOnRef.current) return;
    stopHandsFreeTalk();
    setIsMinimized(false);
    addMessage({
      type: "agent",
      content: isCallBusy()
        ? "You're in a call, so voice talk is paused. You can still type to me."
        : "I couldn't start listening. Check the microphone permission or your connection, then tap the mic again — or just type to me.",
      skipSpeech: true,
    });
  }, [addMessage, stopHandsFreeTalk]);

  const handleMiniMicToggle = useCallback(() => {
    if (liveTalkOnRef.current) {
      handleToggleLiveTalk();
      return;
    }
    // From the pill: open the agent when voice can't start, to show why.
    startHandsFreeTalk().then((started) => {
      if (!started && !unmountedRef.current) setIsMinimized(false);
    });
  }, [handleToggleLiveTalk, startHandsFreeTalk]);

  // Shake / long-press: open minimized and start hands-free talk straight
  // away, like the Expo app. Each request number starts voice once.
  const voiceStartKeyRef = useRef(null);
  useEffect(() => {
    if (!isOpen || !autoStartVoice) {
      voiceStartKeyRef.current = null;
      return;
    }
    if (voiceStartKeyRef.current === voiceStartRequest) return;
    voiceStartKeyRef.current = voiceStartRequest;
    setSettingsOpen(false);
    setIsMinimized(true);
    // When voice cannot start (no mic, unsupported browser, in a call) open
    // the agent so the explanation is visible instead of a silent pill.
    startHandsFreeTalk().then((started) => {
      if (!started && !unmountedRef.current) setIsMinimized(false);
    });
  }, [isOpen, autoStartVoice, voiceStartRequest, startHandsFreeTalk]);

  /**
   * Stop button: cuts off thinking, speaking and the running action. In
   * hands-free talk the mic reopens straight after, like a person who stops
   * talking when interrupted.
   */
  const handleStopAgent = useCallback(() => {
    streamAbortRef.current?.abort();
    sendGenerationRef.current += 1;
    pendingIntentRef.current = null;
    setIsLoading(false);
    setRunningLabel("");
    setMessages((prev) =>
      prev
        .filter((msg) => !(msg.streaming && !String(msg.content || "").trim()))
        .map((msg) => (msg.streaming ? { ...msg, streaming: false } : msg)),
    );
    cancelSpeech();
  }, [cancelSpeech]);

  // Hands-free talk ends after 90 s without speech, with a short goodbye.
  useEffect(() => {
    if (!isOpen || !liveTalkOn || isLoading || isAgentSpeaking) return undefined;
    const timer = setTimeout(() => {
      const lastUser = [...messagesRef.current]
        .reverse()
        .find((item) => item?.type === "user");
      const bangla = detectAgentLanguage(lastUser?.content || "") !== "en";
      const goodbye = bangla
        ? "আমি একটু বিরতি নিচ্ছি। দরকার হলে মাইক চাপুন।"
        : "I'll pause for now. Tap the mic when you need me.";
      setLiveTalkOn(false);
      addMessage({ type: "agent", content: goodbye, skipSpeech: true });
      speakText(goodbye, { lang: bangla ? "bn" : "en" });
    }, 90000);
    return () => clearTimeout(timer);
  }, [isOpen, liveTalkOn, isLoading, isAgentSpeaking, inputValue, messages, addMessage, speakText]);

  const clearChatNow = useCallback(async () => {
    skipSaveRef.current = true;
    unsavedMessagesRef.current = null;
    setPendingActions([]);
    pendingIntentRef.current = null;
    setSettingsOpen(false);
    setLiveTalkOn(false);
    cancelSpeech();
    setMessages([
      { ...INITIAL_MESSAGE, id: createId(), timestamp: new Date() },
    ]);
    clearAgentMemory(myProfile?._id);
    try {
      await deleteAIChat();
    } catch (error) {
      console.error("Failed to delete saved AI chat:", error);
    } finally {
      skipSaveRef.current = false;
    }
  }, [myProfile?._id, cancelSpeech]);
  clearChatNowRef.current = clearChatNow;

  const handleClearChat = useCallback(async () => {
    if (isLoading) return;
    const hasChat = messages.some(
      (item) => item?.type === "user" || (item?.type === "agent" && !isWelcomeMessage(item)),
    );
    if (!hasChat) return;
    // Same question as the app's "Clear AI chat?" dialog.
    const confirmed =
      typeof window === "undefined" ||
      window.confirm("Clear AI chat?\n\nSaved AI chat history will be deleted.");
    if (!confirmed) return;
    await clearChatNow();
  }, [isLoading, messages, clearChatNow]);

  const lastStreaming = Boolean(messages[messages.length - 1]?.streaming);
  const thinking = Boolean(isLoading || lastStreaming);
  const agentBusy = Boolean(thinking || isAgentSpeaking || runningLabel);
  const bn = preferredLanguage === "bn";
  // Only the welcome message so far: show the start screen instead.
  const isFreshChat = messages.every((item) => isWelcomeMessage(item));
  // Header status line, worded like the app.
  const statusLabel = runningLabel
    ? `Running · ${runningLabel}`
    : voiceRefining
      ? "Understanding your voice…"
      : thinking
        ? "Thinking…"
        : isListening
          ? "Listening…"
          : liveTalkOn
            ? "Hands-free voice mode"
            : autoRunActions
              ? "Auto-runs actions"
              : "Asks before acting";
  const statusTone = thinking || runningLabel ? "busy" : isListening ? "live" : "ok";
  const miniStatus = runningLabel
    ? runningLabel || "Running…"
    : thinking
      ? "Thinking…"
      : isListening
        ? inputValue.trim() || "Listening…"
        : isAgentSpeaking
          ? "Speaking…"
          : "Tap to open";
  const selectedProvider = llmInfo.provider;
  const providerChoices = availableProviders.length
    ? availableProviders
    : [selectedProvider];

  // Tapping the pill restores the agent and starts listening, like the app.
  const restoreAndListen = useCallback(() => {
    handleExpand();
    setSpeakReplies(true);
    if (!liveTalkOnRef.current) startHandsFreeTalk().catch(() => {});
  }, [handleExpand, startHandsFreeTalk]);

  // ── Render ──────────────────────────────────────────────────────────────────
  return (
    <AnimatePresence>
      {isOpen && (
        <motion.div
          className={`ai-agent-modal-backdrop xa-shell${isMinimized ? " is-minimized" : ""}`}
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          onClick={isMinimized ? undefined : handleMinimize}
        >
          {isMinimized ? (
            <MiniPill
              status={miniStatus}
              working={Boolean(runningLabel || thinking)}
              canStop={agentBusy}
              listening={isListening}
              speakReplies={speakReplies || liveTalkOn}
              languageMenuOpen={miniLanguageMenuOpen}
              voiceMode={voiceMode}
              onOpen={restoreAndListen}
              onStop={handleStopAgent}
              onMic={() => {
                setMiniLanguageMenuOpen(false);
                handleMiniMicToggle();
              }}
              onMicLongPress={() => setMiniLanguageMenuOpen((open) => !open)}
              onChooseLanguage={(mode) => {
                setMiniLanguageMenuOpen(false);
                voiceControlRef.current?.chooseVoiceMode(mode);
              }}
              onSpeaker={() => {
                if (speakReplies || liveTalkOn) cancelSpeech();
                setSpeakReplies((value) => !(value || liveTalkOn));
              }}
            />
          ) : null}
          <motion.div
            className="ai-agent-modal-container xa-panel"
            initial={{ opacity: 0, y: 60, scale: 0.97 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: 40, scale: 0.97 }}
            transition={{ type: "spring", damping: 28, stiffness: 320 }}
            onClick={(e) => e.stopPropagation()}
            onPointerDownCapture={() =>
              setModalInteractionVersion((value) => value + 1)
            }
          >
            <ModalHeader
              onClose={handleClose}
              onMinimize={handleMinimize}
              autoRunActions={autoRunActions}
              onToggleAutoRun={() => setAutoRunActions((value) => !value)}
              speakReplies={speakReplies || liveTalkOn}
              onToggleSpeak={() => {
                if (speakReplies || liveTalkOn) cancelSpeech();
                setSpeakReplies((value) => !(value || liveTalkOn));
              }}
              onToggleProviderMenu={() => {
                setSettingsOpen(false);
                setProviderMenuOpen((value) => !value);
              }}
              providerMenuOpen={providerMenuOpen}
              showProviderCaret={providerChoices.length > 1}
              onClearChat={handleClearChat}
              canClearChat={!isLoading && !isFreshChat}
              providerLabel={
                PROVIDER_LABELS[selectedProvider] || llmInfo.meta?.shortLabel || "AI"
              }
              modelLabel={String(llmInfo.model || "").split("/").pop()}
              statusLabel={statusLabel}
              statusTone={statusTone}
            />

            {providerMenuOpen ? (
              <div className="xa-provider-menu" role="menu">
                {providerChoices.map((provider) => {
                  const selected = provider === selectedProvider;
                  const model =
                    selected
                      ? llmInfo.model
                      : llmInfo.stored?.models?.[provider] ||
                        AI_PROVIDERS[provider]?.defaultModel;
                  return (
                    <button
                      key={provider}
                      type="button"
                      role="menuitemradio"
                      aria-checked={selected}
                      className={`xa-provider-option${selected ? " is-selected" : ""}`}
                      onClick={() => chooseProvider(provider)}
                    >
                      <i className={`far ${selected ? "fa-dot-circle" : "fa-circle"}`} />
                      <span className="xa-provider-name">
                        {PROVIDER_LABELS[provider] || AI_PROVIDERS[provider]?.label || provider}
                      </span>
                      {model ? (
                        <span className="xa-provider-model">
                          {String(model).split("/").pop()}
                        </span>
                      ) : null}
                    </button>
                  );
                })}
                <button
                  type="button"
                  className="xa-provider-option is-more"
                  onClick={() => {
                    setProviderMenuOpen(false);
                    setSettingsOpen(true);
                  }}
                >
                  <i className="fas fa-sliders-h" />
                  <span className="xa-provider-name">AI settings…</span>
                </button>
              </div>
            ) : null}

            <div className="ai-agent-modal-body">
              {settingsOpen && (
                <div className="ai-agent-settings-overlay">
                  <AgentSettingsPanel onClose={() => setSettingsOpen(false)} />
                </div>
              )}
              <div className="ai-agent-main-content">
                <ChatArea
                  messages={messages}
                  isLoading={isLoading}
                  onSendMessage={handleSendMessage}
                  inputValue={inputValue}
                  onInputChange={setInputValue}
                  messagesEndRef={messagesEndRef}
                  userProfilePic={myProfile?.profilePic}
                  autoRunActions={autoRunActions}
                  modalInteractionVersion={modalInteractionVersion}
                  liveTalkOn={liveTalkOn}
                  onToggleLiveTalk={handleToggleLiveTalk}
                  onStartTalk={() => {
                    if (isLoading || lastStreaming || isAgentSpeaking) handleStopAgent();
                    startHandsFreeTalk();
                  }}
                  onInterruptSpeech={cancelSpeech}
                  onStop={handleStopAgent}
                  isSpeaking={isAgentSpeaking}
                  speechSupported={speechSupported}
                  onPlayVideo={handlePlayVideo}
                  onDownloadYoutube={handleDownloadYoutube}
                  isFreshChat={isFreshChat}
                  runningLabel={runningLabel}
                  bn={bn}
                  actionTray={
                    pendingActions.length > 0 ? (
                      <ActionTray
                        actions={pendingActions}
                        running={Boolean(runningLabel || isLoading)}
                        onRun={runPendingAction}
                        onRunAll={runAllPendingActions}
                        onDismiss={() => setPendingActions([])}
                      />
                    ) : null
                  }
                  voiceProps={{
                    onListeningChange: setIsListening,
                    onRefiningChange: setVoiceRefining,
                    onVoiceModeChange: setVoiceMode,
                    onVoiceUnavailable: handleVoiceUnavailable,
                    controlRef: voiceControlRef,
                  }}
                />
              </div>
            </div>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
};

/** Ask mode: the suggested actions with Run / Run all / Dismiss, like the app. */
const ActionTray = ({ actions, running, onRun, onRunAll, onDismiss }) => (
  <div className="xa-action-tray">
    <div className="xa-action-tray-header">
      <span className="xa-action-tray-title">
        {actions.length === 1 ? "Ready to run" : `${actions.length} actions ready`}
      </span>
      <span className="xa-action-tray-buttons">
        <button
          type="button"
          className="xa-action-tray-link"
          onClick={onDismiss}
          aria-label="Dismiss suggested actions"
        >
          Dismiss
        </button>
        {actions.length > 1 ? (
          <button
            type="button"
            className="xa-action-tray-link is-primary"
            onClick={onRunAll}
            disabled={running}
            aria-label="Run all suggested actions"
          >
            Run all
          </button>
        ) : null}
      </span>
    </div>
    {actions.map((intent, index) => (
      <div className="xa-action-card" key={`${intent.action}-${index}`}>
        <span className="xa-action-card-icon" aria-hidden="true">
          <i className="fas fa-bolt" />
        </span>
        <span className="xa-action-card-body">
          <span className="xa-action-card-title">{intentLabel(intent)}</span>
          <span className="xa-action-card-subtitle">{describePendingIntent(intent)}</span>
        </span>
        <button
          type="button"
          className="xa-run-button"
          onClick={() => onRun(intent)}
          disabled={running}
          aria-label={`Run ${intentLabel(intent)}`}
        >
          <i className="fas fa-play" />
          <span>Run</span>
        </button>
      </div>
    ))}
  </div>
);

/**
 * Minimized agent: the app's compact pill — orb, "AI Agent" and a live
 * status on the left, then Stop (while busy), mic and speaker. Drag it
 * anywhere; tap it to open and talk; long-press the mic for the language.
 */
const MiniPill = ({
  status,
  working,
  canStop,
  listening,
  speakReplies,
  languageMenuOpen,
  voiceMode,
  onOpen,
  onStop,
  onMic,
  onMicLongPress,
  onChooseLanguage,
  onSpeaker,
}) => {
  const [offset, setOffset] = useState({ x: 0, y: 0 });
  const pillRef = useRef(null);
  const dragRef = useRef(null);
  const longPressRef = useRef({ timer: 0, fired: false });

  const onPointerDown = (event) => {
    if (event.target.closest("button")) return;
    dragRef.current = {
      startX: event.clientX,
      startY: event.clientY,
      base: offset,
      moved: false,
    };
    event.currentTarget.setPointerCapture?.(event.pointerId);
  };
  const onPointerMove = (event) => {
    const drag = dragRef.current;
    if (!drag) return;
    const dx = event.clientX - drag.startX;
    const dy = event.clientY - drag.startY;
    if (Math.abs(dx) + Math.abs(dy) > 4) drag.moved = true;
    if (drag.moved) setOffset({ x: drag.base.x + dx, y: drag.base.y + dy });
  };
  const onPointerUp = () => {
    const drag = dragRef.current;
    dragRef.current = null;
    if (!drag) return;
    if (!drag.moved) {
      onOpen();
      return;
    }
    // Keep the pill fully on screen after a drag.
    const rect = pillRef.current?.getBoundingClientRect();
    if (!rect) return;
    const viewW = window.innerWidth;
    const viewH = window.innerHeight;
    let shiftX = 0;
    let shiftY = 0;
    if (rect.left < 8) shiftX = 8 - rect.left;
    else if (rect.right > viewW - 8) shiftX = viewW - 8 - rect.right;
    if (rect.top < 56) shiftY = 56 - rect.top;
    else if (rect.bottom > viewH - 96) shiftY = viewH - 96 - rect.bottom;
    if (shiftX || shiftY) {
      setOffset((current) => ({ x: current.x + shiftX, y: current.y + shiftY }));
    }
  };

  const startMicPress = () => {
    clearTimeout(longPressRef.current.timer);
    longPressRef.current.fired = false;
    longPressRef.current.timer = window.setTimeout(() => {
      longPressRef.current.fired = true;
      onMicLongPress();
    }, 500);
  };
  const cancelMicPress = () => clearTimeout(longPressRef.current.timer);
  useEffect(() => () => clearTimeout(longPressRef.current.timer), []);

  return (
    <div
      ref={pillRef}
      className="xa-mini"
      style={{ transform: `translate(${offset.x}px, ${offset.y}px)` }}
      onClick={(event) => event.stopPropagation()}
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={onPointerUp}
      onPointerCancel={() => {
        dragRef.current = null;
      }}
    >
      <div
        className="xa-mini-content"
        role="button"
        tabIndex={0}
        aria-label="Restore AI Agent"
        onKeyDown={(event) => {
          if (event.key === "Enter" || event.key === " ") {
            event.preventDefault();
            onOpen();
          }
        }}
      >
        <span className="xa-orb xa-mini-orb" aria-hidden="true">
          {working ? (
            <i className="fas fa-circle-notch fa-spin" />
          ) : (
            <i className="fas fa-magic" />
          )}
        </span>
        <span className="xa-mini-text">
          <span className="xa-mini-title">AI Agent</span>
          <span
            className={`xa-mini-status${listening ? " is-live" : working ? " is-working" : ""}`}
          >
            {status}
          </span>
        </span>
      </div>
      <span className="xa-mini-divider" aria-hidden="true" />
      <span className="xa-mini-controls">
        {canStop ? (
          <button
            type="button"
            className="xa-mini-btn is-stop"
            onClick={onStop}
            aria-label="Stop"
          >
            <i className="fas fa-stop" />
          </button>
        ) : null}
        <button
          type="button"
          className={`xa-mini-btn is-mic${listening ? " is-live" : ""}`}
          onPointerDown={startMicPress}
          onPointerUp={cancelMicPress}
          onPointerLeave={cancelMicPress}
          onContextMenu={(event) => {
            event.preventDefault();
            cancelMicPress();
            onMicLongPress();
          }}
          onClick={() => {
            if (longPressRef.current.fired) {
              longPressRef.current.fired = false;
              return;
            }
            onMic();
          }}
          aria-label="Voice input"
        >
          <i className={`fas ${listening ? "fa-microphone" : "fa-microphone-alt"}`} />
        </button>
        <button
          type="button"
          className={`xa-mini-btn${speakReplies ? " is-on" : ""}`}
          onClick={onSpeaker}
          aria-label={speakReplies ? "Turn speaking off" : "Turn speaking on"}
        >
          <i className={`fas ${speakReplies ? "fa-volume-up" : "fa-volume-mute"}`} />
        </button>
      </span>
      {languageMenuOpen ? (
        <div className="xa-mini-language-menu" role="menu">
          {VOICE_OPTIONS.map((option) => (
            <button
              key={option.mode}
              type="button"
              role="menuitemradio"
              aria-checked={voiceMode === option.mode}
              className={`xa-mini-menu-option${voiceMode === option.mode ? " is-on" : ""}`}
              onClick={() => onChooseLanguage(option.mode)}
            >
              {option.label}
            </button>
          ))}
        </div>
      ) : null}
    </div>
  );
};

export default AIAgentModal;
