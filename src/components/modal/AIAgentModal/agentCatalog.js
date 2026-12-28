/**
 * Canonical Connect AI Agent action + route catalog.
 * Gemini is instructed to pick from these action names only.
 */

import { parseProfilePatch, parseSettingsPatch } from "./agentActionHelpers";
import { PARLOR_AGENT } from "./parlorAgent";

export const QUERY_TYPES = [
  "search",
  "connects",
  "posts",
  "videos",
  "notes",
  "tasks",
  "notifications",
  "profile",
  "feed",
  "habits",
  "calendar",
  "user",
  "requests",
  "suggestions",
  "watch",
];

export const AGENT_ACTIONS = {
  // Social
  VIDEO_CALL: "VIDEO_CALL",
  AUDIO_CALL: "AUDIO_CALL",
  SEND_MESSAGE: "SEND_MESSAGE",
  SEND_MESSAGE_TO_USER: "SEND_MESSAGE_TO_USER",
  BUMP: "BUMP",
  BLOCK: "BLOCK",
  UNBLOCK: "UNBLOCK",
  ADD_CONNECT: "ADD_CONNECT",
  UNFRIEND: "UNFRIEND",
  ACCEPT_CONNECT: "ACCEPT_CONNECT",
  DECLINE_CONNECT: "DECLINE_CONNECT",
  VIEW_PROFILE: "VIEW_PROFILE",
  NAVIGATE_PROFILE: "NAVIGATE_PROFILE",
  GET_LOCATION: "GET_LOCATION",
  GET_BIO: "GET_BIO",
  INVITE_LUDO: "INVITE_LUDO",
  INVITE_CHESS: "INVITE_CHESS",
  INVITE_CARROM: "INVITE_CARROM",
  INVITE_CHORPOLICE: "INVITE_CHORPOLICE",
  INVITE_CALLBREAK: "INVITE_CALLBREAK",
  INVITE_POOL: "INVITE_POOL",

  // Navigation / games
  NAVIGATE: "NAVIGATE",
  CREATE_LUDO: "CREATE_LUDO",
  CREATE_CHESS: "CREATE_CHESS",
  CREATE_CARROM: "CREATE_CARROM",
  CREATE_CHORPOLICE: "CREATE_CHORPOLICE",
  CREATE_CALLBREAK: "CREATE_CALLBREAK",
  CREATE_POOL: "CREATE_POOL",
  LIST_CONNECTS: "LIST_CONNECTS",
  OPEN_CONNECTS: "OPEN_CONNECTS",
  OPEN_MESSAGES: "OPEN_MESSAGES",
  OPEN_NOTIFICATIONS: "OPEN_NOTIFICATIONS",
  OPEN_SEARCH: "OPEN_SEARCH",

  // Create
  CREATE_POST: "CREATE_POST",
  CREATE_STORY: "CREATE_STORY",
  CREATE_NOTE: "CREATE_NOTE",
  EDIT_NOTE: "EDIT_NOTE",
  DELETE_NOTE: "DELETE_NOTE",
  CREATE_TASK: "CREATE_TASK",
  EDIT_TASK: "EDIT_TASK",
  DELETE_TASK: "DELETE_TASK",
  CREATE_EVENT: "CREATE_EVENT",
  EDIT_EVENT: "EDIT_EVENT",
  DELETE_EVENT: "DELETE_EVENT",
  CREATE_HABIT: "CREATE_HABIT",
  EDIT_HABIT: "EDIT_HABIT",
  DELETE_HABIT: "DELETE_HABIT",
  DELETE_POST: "DELETE_POST",
  DOWNLOAD_YOUTUBE: "DOWNLOAD_YOUTUBE",
  SEARCH_YOUTUBE: "SEARCH_YOUTUBE",
  OPEN_VIDEO_PLAYER: "OPEN_VIDEO_PLAYER",
  UPDATE_SETTINGS: "UPDATE_SETTINGS",
  LOG_HEALTH: "LOG_HEALTH",
  LOG_RECOVERY: "LOG_RECOVERY",
  RECOVERY_SUPPORT: "RECOVERY_SUPPORT",
  ADD_RECOVERY_DATA: "ADD_RECOVERY_DATA",
  UPDATE_LANGUAGE_SETTINGS: "UPDATE_LANGUAGE_SETTINGS",
  // Same as the Connect app: exact settings keys and relationship tags.
  CHANGE_SETTING: "CHANGE_SETTING",
  SET_RELATIONSHIP: "SET_RELATIONSHIP",
  // Handled by the agent itself (speech, chat, session).
  SPEAK_TEXT: "SPEAK_TEXT",
  LOGOUT: "LOGOUT",
  CLEAR_AGENT_CHAT: "CLEAR_AGENT_CHAT",

  // Search / lookup
  SEARCH_VIDEO: "SEARCH_VIDEO",
  SEARCH_USERS: "SEARCH_USERS",
  SEARCH_POSTS: "SEARCH_POSTS",
  SEARCH_APP: "SEARCH_APP",
  QUERY_CONTENT: "QUERY_CONTENT",
  LIST_NOTES: "LIST_NOTES",
  LIST_TASKS: "LIST_TASKS",
  LIST_NOTIFICATIONS: "LIST_NOTIFICATIONS",
  LIST_HABITS: "LIST_HABITS",
  LIST_EVENTS: "LIST_EVENTS",
  LIST_CONNECTS_INFO: "LIST_CONNECTS_INFO",
  GET_MY_DETAILS: "GET_MY_DETAILS",
  FITNESS_DASHBOARD: "FITNESS_DASHBOARD",
  FITNESS_RECOMMENDATIONS: "FITNESS_RECOMMENDATIONS",
  FITNESS_PROGRESS: "FITNESS_PROGRESS",
  LOG_FITNESS_MEAL: "LOG_FITNESS_MEAL",
  LOG_FITNESS_WEIGHT: "LOG_FITNESS_WEIGHT",
  CREATE_FITNESS_REMINDER: "CREATE_FITNESS_REMINDER",
  ASK_FITNESS_COACH: "ASK_FITNESS_COACH",

  // Fitness + Recovery (same actions as the Connect app; see agentHealth.js)
  FITNESS_SUMMARY: "FITNESS_SUMMARY",
  LOG_MEAL: "LOG_MEAL",
  LOG_WEIGHT: "LOG_WEIGHT",
  LOG_WATER: "LOG_WATER",
  LOG_STEPS: "LOG_STEPS",
  LOG_SLEEP: "LOG_SLEEP",
  LOG_WORKOUT: "LOG_WORKOUT",
  FITNESS_REMINDER: "FITNESS_REMINDER",
  FOOD_RECOMMENDATIONS: "FOOD_RECOMMENDATIONS",
  RECOVERY_SUMMARY: "RECOVERY_SUMMARY",
  RECOVERY_CHECKIN: "RECOVERY_CHECKIN",
  LOG_CRAVING: "LOG_CRAVING",
  LOG_LAPSE: "LOG_LAPSE",
  ASK_RECOVERY_COACH: "ASK_RECOVERY_COACH",
  RECOVERY_SOS: "RECOVERY_SOS",
  RECOVERY_HELP: "RECOVERY_HELP",
};

export const ALLOWED_ACTIONS = new Set(Object.values(AGENT_ACTIONS));

export const CONNECT_REQUIRED_ACTIONS = new Set([
  AGENT_ACTIONS.VIDEO_CALL,
  AGENT_ACTIONS.AUDIO_CALL,
  AGENT_ACTIONS.SEND_MESSAGE,
  AGENT_ACTIONS.SEND_MESSAGE_TO_USER,
  AGENT_ACTIONS.BUMP,
  AGENT_ACTIONS.INVITE_LUDO,
  AGENT_ACTIONS.INVITE_CHESS,
  AGENT_ACTIONS.INVITE_CARROM,
  AGENT_ACTIONS.INVITE_CHORPOLICE,
  AGENT_ACTIONS.INVITE_CALLBREAK,
  AGENT_ACTIONS.INVITE_POOL,
  AGENT_ACTIONS.BLOCK,
  AGENT_ACTIONS.UNBLOCK,
  AGENT_ACTIONS.VIEW_PROFILE,
  AGENT_ACTIONS.GET_LOCATION,
  AGENT_ACTIONS.GET_BIO,
  AGENT_ACTIONS.ADD_CONNECT,
  AGENT_ACTIONS.UNFRIEND,
  AGENT_ACTIONS.NAVIGATE_PROFILE,
  AGENT_ACTIONS.SET_RELATIONSHIP,
]);

/** People lookups that should search Connect globally, not just connects. */
export const DIRECTORY_LOOKUP_ACTIONS = new Set([
  AGENT_ACTIONS.ADD_CONNECT,
  AGENT_ACTIONS.VIEW_PROFILE,
  AGENT_ACTIONS.NAVIGATE_PROFILE,
  AGENT_ACTIONS.GET_BIO,
  AGENT_ACTIONS.SEARCH_USERS,
]);

export const NO_CONNECT_ACTIONS = new Set([
  AGENT_ACTIONS.CREATE_LUDO,
  AGENT_ACTIONS.CREATE_CHESS,
  AGENT_ACTIONS.CREATE_CARROM,
  AGENT_ACTIONS.CREATE_CHORPOLICE,
  AGENT_ACTIONS.CREATE_CALLBREAK,
  AGENT_ACTIONS.CREATE_POOL,
  AGENT_ACTIONS.LIST_CONNECTS,
  AGENT_ACTIONS.OPEN_MESSAGES,
  AGENT_ACTIONS.OPEN_CONNECTS,
  AGENT_ACTIONS.OPEN_NOTIFICATIONS,
  AGENT_ACTIONS.OPEN_SEARCH,
  AGENT_ACTIONS.NAVIGATE,
  AGENT_ACTIONS.SEARCH_VIDEO,
  AGENT_ACTIONS.SEARCH_USERS,
  AGENT_ACTIONS.SEARCH_POSTS,
  AGENT_ACTIONS.SEARCH_APP,
  AGENT_ACTIONS.QUERY_CONTENT,
  AGENT_ACTIONS.CREATE_NOTE,
  AGENT_ACTIONS.EDIT_NOTE,
  AGENT_ACTIONS.DELETE_NOTE,
  AGENT_ACTIONS.CREATE_TASK,
  AGENT_ACTIONS.EDIT_TASK,
  AGENT_ACTIONS.DELETE_TASK,
  AGENT_ACTIONS.CREATE_EVENT,
  AGENT_ACTIONS.EDIT_EVENT,
  AGENT_ACTIONS.DELETE_EVENT,
  AGENT_ACTIONS.CREATE_HABIT,
  AGENT_ACTIONS.EDIT_HABIT,
  AGENT_ACTIONS.DELETE_HABIT,
  AGENT_ACTIONS.CREATE_POST,
  AGENT_ACTIONS.DELETE_POST,
  AGENT_ACTIONS.CREATE_STORY,
  AGENT_ACTIONS.DOWNLOAD_YOUTUBE,
  AGENT_ACTIONS.SEARCH_YOUTUBE,
  AGENT_ACTIONS.OPEN_VIDEO_PLAYER,
  AGENT_ACTIONS.UPDATE_SETTINGS,
  AGENT_ACTIONS.CHANGE_SETTING,
  AGENT_ACTIONS.LOG_HEALTH,
  AGENT_ACTIONS.LOG_RECOVERY,
  AGENT_ACTIONS.RECOVERY_SUPPORT,
  AGENT_ACTIONS.ACCEPT_CONNECT,
  AGENT_ACTIONS.DECLINE_CONNECT,
  AGENT_ACTIONS.ADD_RECOVERY_DATA,
  AGENT_ACTIONS.UPDATE_LANGUAGE_SETTINGS,
  AGENT_ACTIONS.LIST_NOTES,
  AGENT_ACTIONS.LIST_TASKS,
  AGENT_ACTIONS.LIST_NOTIFICATIONS,
  AGENT_ACTIONS.LIST_HABITS,
  AGENT_ACTIONS.LIST_EVENTS,
  AGENT_ACTIONS.LIST_CONNECTS_INFO,
  AGENT_ACTIONS.GET_MY_DETAILS,
  AGENT_ACTIONS.FITNESS_DASHBOARD,
  AGENT_ACTIONS.FITNESS_RECOMMENDATIONS,
  AGENT_ACTIONS.FITNESS_PROGRESS,
  AGENT_ACTIONS.LOG_FITNESS_MEAL,
  AGENT_ACTIONS.LOG_FITNESS_WEIGHT,
  AGENT_ACTIONS.CREATE_FITNESS_REMINDER,
  AGENT_ACTIONS.ASK_FITNESS_COACH,
  AGENT_ACTIONS.FITNESS_SUMMARY,
  AGENT_ACTIONS.LOG_MEAL,
  AGENT_ACTIONS.LOG_WEIGHT,
  AGENT_ACTIONS.LOG_WATER,
  AGENT_ACTIONS.LOG_STEPS,
  AGENT_ACTIONS.LOG_SLEEP,
  AGENT_ACTIONS.LOG_WORKOUT,
  AGENT_ACTIONS.FITNESS_REMINDER,
  AGENT_ACTIONS.FOOD_RECOMMENDATIONS,
  AGENT_ACTIONS.RECOVERY_SUMMARY,
  AGENT_ACTIONS.RECOVERY_CHECKIN,
  AGENT_ACTIONS.LOG_CRAVING,
  AGENT_ACTIONS.LOG_LAPSE,
  AGENT_ACTIONS.ASK_RECOVERY_COACH,
  AGENT_ACTIONS.RECOVERY_SOS,
  AGENT_ACTIONS.RECOVERY_HELP,
]);

export const LOOKUP_ACTIONS = new Set([
  AGENT_ACTIONS.QUERY_CONTENT,
  AGENT_ACTIONS.SEARCH_APP,
  AGENT_ACTIONS.SEARCH_USERS,
  AGENT_ACTIONS.SEARCH_POSTS,
  AGENT_ACTIONS.SEARCH_VIDEO,
  AGENT_ACTIONS.SEARCH_YOUTUBE,
  AGENT_ACTIONS.LIST_NOTES,
  AGENT_ACTIONS.LIST_TASKS,
  AGENT_ACTIONS.LIST_NOTIFICATIONS,
  AGENT_ACTIONS.LIST_HABITS,
  AGENT_ACTIONS.LIST_EVENTS,
  AGENT_ACTIONS.LIST_CONNECTS_INFO,
  AGENT_ACTIONS.GET_MY_DETAILS,
  AGENT_ACTIONS.GET_BIO,
  AGENT_ACTIONS.GET_LOCATION,
]);

export const CONNECT_ROUTES = [
  { route: "/", label: "Home / News feed" },
  { route: "MY_PROFILE", label: "My profile" },
  { route: "MY_PROFILE_CONNECTS", label: "My connects list on profile" },
  { route: "MY_PROFILE_IMAGES", label: "My photos" },
  { route: "MY_PROFILE_VIDEOS", label: "My videos" },
  { route: "MY_PROFILE_ABOUT", label: "My about / bio page" },
  { route: "/message", label: "Messages / inbox" },
  { route: "/connects/", label: "Connects page" },
  { route: "/connects/requests", label: "Connect requests" },
  { route: "/connects/suggestions", label: "Connect suggestions" },
  { route: "/connects/places", label: "Places near you" },
  { route: "/watch", label: "Watch videos" },
  { route: "/story/", label: "Stories" },
  { route: "/ludo-game", label: "Ludo" },
  { route: "/chess-game", label: "Chess" },
  { route: "/carrom-game", label: "Carrom" },
  { route: "/chor-police-game", label: "Chor Police" },
  { route: "/call-break-game", label: "Call Break" },
  { route: "/pool-game", label: "8 Ball Pool" },
  { route: "/marketplace", label: "Marketplace" },
  { route: "/groups", label: "Groups" },
  { route: "/notes", label: "Notes" },
  { route: "/tasks", label: "Tasks" },
  { route: "/calendar", label: "Calendar" },
  { route: "/habits", label: "Habits" },
  { route: "/health", label: "Health" },
  { route: "/timer", label: "Focus timer" },
  { route: "/flashcards", label: "Flashcards" },
  { route: "/rehab", label: "Rehab" },
  { route: "/yt-download", label: "YouTube downloader" },
  { route: "/downloads", label: "Saved videos" },
  { route: "/youtube", label: "YouTube" },
  { route: "/media-player", label: "Media player" },
  { route: "/menu", label: "Menu" },
  { route: "/settings", label: "Settings" },
  { route: "/settings/profile", label: "Profile settings" },
  { route: "/settings/account", label: "Account settings" },
  { route: "/settings/privacy", label: "Privacy settings" },
  { route: "/settings/feed", label: "Feed settings" },
  { route: "/settings/notification", label: "Notification settings" },
  { route: "/settings/permissions", label: "Permission settings" },
  { route: "/settings/message", label: "Message settings" },
  { route: "/settings/sound", label: "Sound settings" },
  { route: "/settings/storage", label: "Storage settings" },
  { route: "/settings/cache", label: "Cache settings" },
  { route: "/settings/preference", label: "Preference settings" },
  { route: "/portfolio/", label: "Portfolio" },
  { route: "/login", label: "Login" },
  { route: "/signup", label: "Sign up" },
];

export const normalizeAgentAction = (action) => {
  const value = String(action || "")
    .trim()
    .toUpperCase()
    .replace(/[\s-]+/g, "_");
  if (ALLOWED_ACTIONS.has(value)) return value;

  const aliases = {
    GO: "NAVIGATE",
    OPEN: "NAVIGATE",
    OPEN_PAGE: "NAVIGATE",
    CALL: "AUDIO_CALL",
    PHONE_CALL: "AUDIO_CALL",
    MESSAGE: "SEND_MESSAGE",
    CHAT: "SEND_MESSAGE",
    PLAY_VIDEO: "SEARCH_VIDEO",
    FIND_VIDEO: "SEARCH_VIDEO",
    YOUTUBE_SEARCH: "SEARCH_YOUTUBE",
    SEARCH_YT: "SEARCH_YOUTUBE",
    FIND_YOUTUBE: "SEARCH_YOUTUBE",
    FIND_YOUTUBE_VIDEO: "SEARCH_YOUTUBE",
    FIND_USER: "SEARCH_USERS",
    FIND_USERS: "SEARCH_USERS",
    SEARCH: "SEARCH_APP",
    LOOKUP: "QUERY_CONTENT",
    ANSWER: "QUERY_CONTENT",
    TELL_ME: "QUERY_CONTENT",
    WHAT_IS: "QUERY_CONTENT",
    MY_PROFILE: "GET_MY_DETAILS",
    PROFILE_INFO: "GET_MY_DETAILS",
    PLAY_CHESS: "CREATE_CHESS",
    PLAY_CARROM: "CREATE_CARROM",
    PLAY_CHORPOLICE: "CREATE_CHORPOLICE",
    PLAY_CHOR_POLICE: "CREATE_CHORPOLICE",
    PLAY_CALLBREAK: "CREATE_CALLBREAK",
    PLAY_CALL_BREAK: "CREATE_CALLBREAK",
    PLAY_POOL: "CREATE_POOL",
    PLAY_LUDO: "CREATE_LUDO",
    NEW_POST: "CREATE_POST",
    WRITE_POST: "CREATE_POST",
    CREATEPOST: "CREATE_POST",
    MAKE_POST: "CREATE_POST",
    MAKEPOST: "CREATE_POST",
    PUBLISH_POST: "CREATE_POST",
    PUBLISHPOST: "CREATE_POST",
    UPLOAD_POST: "CREATE_POST",
    UPLOADPOST: "CREATE_POST",
    SHARE_POST: "CREATE_POST",
    ADD_POST: "CREATE_POST",
    STATUS_POST: "CREATE_POST",
    NEW_STORY: "CREATE_STORY",
    ADD_HABIT: "CREATE_HABIT",
    ADD_EVENT: "CREATE_EVENT",
    ADD_CALENDAR: "CREATE_EVENT",
    UPDATE_EVENT: "EDIT_EVENT",
    UPDATE_CALENDAR: "EDIT_EVENT",
    REMOVE_EVENT: "DELETE_EVENT",
    DELETE_CALENDAR: "DELETE_EVENT",
    UPDATE_HABIT: "EDIT_HABIT",
    REMOVE_HABIT: "DELETE_HABIT",
    REMOVE_POST: "DELETE_POST",
    DELETE_MY_POST: "DELETE_POST",
    DOWNLOAD_YT: "DOWNLOAD_YOUTUBE",
    DOWNLOAD_VIDEO: "DOWNLOAD_YOUTUBE",
    YOUTUBE_DOWNLOAD: "DOWNLOAD_YOUTUBE",
    PLAY_VIDEO_PLAYER: "OPEN_VIDEO_PLAYER",
    OPEN_PLAYER: "OPEN_VIDEO_PLAYER",
    PLAY_IN_PLAYER: "OPEN_VIDEO_PLAYER",
    UPDATE_PRIVACY: "UPDATE_SETTINGS",
    UPDATE_THEME: "UPDATE_SETTINGS",
    CHANGE_THEME: "UPDATE_SETTINGS",
    CHANGE_LANGUAGE: "UPDATE_LANGUAGE_SETTINGS",
    LOG_WEIGHT: "LOG_HEALTH",
    LOG_MEAL: "LOG_HEALTH",
    LOG_WORKOUT: "LOG_HEALTH",
    FITNESS_LOG: "LOG_HEALTH",
    LOG_CRAVING: "LOG_RECOVERY",
    RECOVERY_LOG: "LOG_RECOVERY",
    REHAB_SUPPORT: "RECOVERY_SUPPORT",
    CONNECT_REQUESTS: "LIST_CONNECTS",
  };

  return aliases[value] || null;
};

export const resolveCatalogRoute = (value = "") => {
  const query = String(value || "")
    .trim()
    .toLowerCase();
  if (!query) return null;

  const exact = CONNECT_ROUTES.find(
    (entry) =>
      entry.route.toLowerCase() === query ||
      entry.label.toLowerCase() === query,
  );
  if (exact) return exact;

  // "the calendar page", "sound": whole words only, and only when one page
  // fits. A loose match opened a random page for an unknown name.
  const words = query
    .replace(/[^a-z0-9\u0980-\u09ff]+/g, " ")
    .split(" ")
    .filter((word) => word && !["the", "my", "page", "screen", "section", "tab", "open"].includes(word));
  if (!words.length) return null;
  const fits = CONNECT_ROUTES.filter((entry) => {
    const label = entry.label.toLowerCase().split(/[^a-z0-9]+/);
    return words.every((word) => label.includes(word));
  });
  if (fits.length === 1) return fits[0];
  return fits.find((entry) => entry.label.toLowerCase().startsWith(words[0])) || null;
};

const firstNonEmpty = (...values) => {
  for (let i = 0; i < values.length; i += 1) {
    const text = String(values[i] ?? "").trim();
    if (text) return text;
  }
  return null;
};

const stripWrappingQuotes = (value = "") =>
  String(value || "")
    .trim()
    .replace(/^['"‘’“”]+/, "")
    .replace(/['"‘’“”]+$/, "")
    .trim();

export const isPlaceholderCaption = (value = "") => {
  const text = String(value || "")
    .replace(/\s+/g, " ")
    .trim();
  if (!text) return true;
  return /^(me\s+)?((a|an|some)\s+)?((funny|witty|random|good|nice|cool|humorous)\s+)*(caption|post|status)(\s+for\s+me)?$/i.test(
    text,
  ) || /^(with\s+)?((a|an)\s+)?((funny|witty|random|good|nice)\s+)+caption$/i.test(text);
};

export const wantsGeneratedPostCaption = (text = "") =>
  /\b((funny|witty|random|good|nice|cool|humorous)\s+)+caption\b|\bgenerate\s+(?:me\s+)?(?:a\s+)?(?:funny\s+|witty\s+)?caption\b|\b(write|make|create)\s+(?:me\s+)?(?:a\s+|an\s+)?(?:funny|witty)\s+(?:caption|post)\b/i.test(
    String(text || ""),
  );

export const wantsDraftPost = (text = "") =>
  /\b(draft|composer|preview|don't post|dont post|don't publish|dont publish|don't upload|dont upload)\b/i.test(
    String(text || ""),
  );

export const extractCaptionFromText = (text = "") => {
  const value = String(text || "")
    .replace(/\s+/g, " ")
    .trim();
  if (!value) return "";

  const labeled = value.match(
    /(?:here is (?:a )?(?:funny )?post(?: for you)?|(?:the )?caption(?: is)?|funny post(?: for you)?)\s*[:\-]\s*(.+?)(?:\s+(?:Creating|I(?:['’]m| am) creating|Posted|Now!)|$)/i,
  );
  if (labeled?.[1]) {
    return stripWrappingQuotes(labeled[1]);
  }

  const withCaption = value.match(
    /\b(?:upload|create|make|write|publish|share)?(?:\s+(?:me\s+)?(?:a\s+|an\s+)?(?:new\s+)?)?(?:status\s+)?post\s+with\s+(?:the\s+|a\s+|an\s+)?caption\s*[:\-–]?\s*(.+)$/i,
  );
  if (withCaption?.[1]) {
    return stripWrappingQuotes(withCaption[1]);
  }

  const doubleQuoted = value.match(/"([^"]{2,500})"/);
  if (doubleQuoted) return doubleQuoted[1].trim();

  const smartQuoted = value.match(/“([^”]{2,500})”/);
  if (smartQuoted) return smartQuoted[1].trim();

  return "";
};

export const userWantsCreatePost = (userMessage = "", reply = "") => {
  const request = String(userMessage || "");
  const assistant = String(reply || "");
  if (
    /(?:create|make|write|publish|upload|share)\s+(?:me\s+)?(?:a\s+|an\s+)?(?:new\s+)?(?:funny\s+|witty\s+)?post\b/i.test(
      request,
    ) ||
    /\bpost\b.{0,40}\b(caption|status)\b/i.test(request) ||
    /পোস্ট\s*(কর|তৈরি|আপলোড)/.test(request)
  ) {
    return true;
  }
  return /creating your post|here is a (?:funny )?post|i(?:['’]ve| have) posted/i.test(
    assistant,
  );
};

export const recoverAgentActions = ({
  actions = [],
  reply = "",
  userMessage = "",
} = {}) => {
  const list = Array.isArray(actions)
    ? actions.filter(Boolean)
    : actions && typeof actions === "object"
      ? [actions]
      : [];

  const captionFromReply = extractCaptionFromText(reply);
  const mapped = list.map((raw) => {
    if (normalizeAgentAction(raw?.action) !== AGENT_ACTIONS.CREATE_POST) {
      return raw;
    }
    const existing = firstNonEmpty(
      raw.searchQuery,
      raw.caption,
      raw.content,
      raw.text,
      raw.body,
    );
    if (!isPlaceholderCaption(existing)) return raw;
    return {
      ...raw,
      action: AGENT_ACTIONS.CREATE_POST,
      searchQuery: captionFromReply || existing || "",
    };
  });

  const hasCreatePost = mapped.some(
    (raw) => normalizeAgentAction(raw?.action) === AGENT_ACTIONS.CREATE_POST,
  );
  // Only when the model planned nothing at all: a question such as "how do I
  // create a post?" must never publish one.
  if (
    !hasCreatePost &&
    !mapped.length &&
    !looksLikeQuestion(userMessage) &&
    userWantsCreatePost(userMessage, reply)
  ) {
    mapped.push({
      action: AGENT_ACTIONS.CREATE_POST,
      searchQuery: captionFromReply || "",
    });
  }
  return mapped;
};

export const toAgentIntent = (raw = {}) => {
  const action = normalizeAgentAction(raw.action);
  if (!action) return null;

  let targetRoute = raw.targetRoute || null;
  let label = raw.label || null;
  if (action === AGENT_ACTIONS.NAVIGATE && !targetRoute) {
    const found = resolveCatalogRoute(
      raw.label || raw.searchQuery || raw.messageText,
    );
    if (found) {
      targetRoute = found.route;
      label = label || found.label;
    }
  }

  const searchQuery = firstNonEmpty(
    raw.searchQuery,
    raw.caption,
    raw.content,
    raw.text,
    raw.body,
    action === AGENT_ACTIONS.CREATE_POST ? null : raw.messageText,
  );

  return {
    action,
    targetName: raw.targetName || null,
    messageText: raw.messageText || null,
    searchQuery,
    targetRoute,
    subPath: raw.subPath || "",
    label,
    queryType: raw.queryType || null,
    params: {},
    sourceText: raw.sourceText || null,
  };
};

const CONTENT_SLOT_ACTIONS = new Set([
  AGENT_ACTIONS.CREATE_NOTE,
  AGENT_ACTIONS.EDIT_NOTE,
  AGENT_ACTIONS.CREATE_TASK,
  AGENT_ACTIONS.EDIT_TASK,
  AGENT_ACTIONS.CREATE_EVENT,
  AGENT_ACTIONS.EDIT_EVENT,
  AGENT_ACTIONS.CREATE_HABIT,
  AGENT_ACTIONS.EDIT_HABIT,
  AGENT_ACTIONS.SEARCH_VIDEO,
  AGENT_ACTIONS.SEARCH_YOUTUBE,
  AGENT_ACTIONS.SEARCH_USERS,
  AGENT_ACTIONS.SEARCH_POSTS,
  AGENT_ACTIONS.SEARCH_APP,
  AGENT_ACTIONS.ADD_RECOVERY_DATA,
  AGENT_ACTIONS.UPDATE_LANGUAGE_SETTINGS,
  AGENT_ACTIONS.LOG_HEALTH,
  AGENT_ACTIONS.LOG_RECOVERY,
  AGENT_ACTIONS.DOWNLOAD_YOUTUBE,
]);

const ASK_FIELD_ALIASES = {
  name: "targetName",
  person: "targetName",
  connect: "targetName",
  target: "targetName",
  targetname: "targetName",
  who: "targetName",
  message: "messageText",
  messagetext: "messageText",
  text: "messageText",
  body: "messageText",
  caption: "searchQuery",
  content: "searchQuery",
  query: "searchQuery",
  search: "searchQuery",
  searchquery: "searchQuery",
  detail: "searchQuery",
  page: "targetRoute",
  route: "targetRoute",
  destination: "targetRoute",
  targetroute: "targetRoute",
};

export const normalizeAskField = (field) => {
  const raw = String(field || "").trim();
  if (["targetName", "messageText", "searchQuery", "targetRoute"].includes(raw)) {
    return raw;
  }
  const key = raw.toLowerCase().replace(/[\s-]+/g, "");
  return ASK_FIELD_ALIASES[key] || null;
};

// Short answers arrive with any punctuation, and "।" from Bangla voice input.
const shortAnswer = (text = "") =>
  String(text || "")
    .normalize("NFC")
    .trim()
    .toLowerCase()
    .replace(/[\s.,!?।…]+$/u, "")
    .replace(/[,\s]+/g, " ");

const CANCEL_ANSWERS = new Set(
  [
    "cancel", "cancel it", "cancel that", "never mind", "nevermind", "forget it", "stop", "no",
    "nope", "nah", "no thanks", "no thank you", "no need", "don't", "dont", "don't do it",
    "not now", "leave it", "na", "na na", "na thak", "thak", "lagbe na", "dorkar nai",
    "dorkar nei", "bad dao", "batil", "batil koro", "na lagbe na",
    "থাক", "না", "না না", "না থাক", "বাতিল", "বাতিল করো", "বাতিল করুন", "লাগবে না",
    "না লাগবে না", "দরকার নেই", "দরকার নাই", "বাদ দাও", "বাদ দিন", "এখন না",
  ].map((value) => value.normalize("NFC")),
);

const AFFIRMATIVE_ANSWERS = new Set(
  [
    "yes", "yes please", "yep", "yeah", "yup", "ya", "ok", "okay", "ok do it", "okay do it",
    "sure", "do it", "yes do it", "go ahead", "yes go ahead", "please", "please do", "confirm",
    "confirmed", "correct", "right", "of course", "ha", "haa", "haan", "hae", "hya", "hyan",
    "ji", "jee", "ji ha", "ji haan", "hum", "thik", "thik ache", "thikase", "thik ase", "koro",
    "ha koro", "ha dao", "dao", "kore dao", "kore felo",
    "হ্যাঁ", "হ্যা", "হা", "হাঁ", "জি", "জ্বি", "জী", "জি হ্যাঁ", "জ্বি হ্যাঁ", "হুম", "ঠিক আছে",
    "আচ্ছা", "করো", "করুন", "হ্যাঁ করো", "হ্যাঁ করুন", "হ্যাঁ দাও", "দাও", "দিন", "করে দাও",
    "করে দিন", "করে ফেলো", "অবশ্যই",
  ].map((value) => value.normalize("NFC")),
);

export const isCancelFollowUp = (text = "") => CANCEL_ANSWERS.has(shortAnswer(text));

export const isAffirmativeFollowUp = (text = "") =>
  AFFIRMATIVE_ANSWERS.has(shortAnswer(text));

const QUESTION_START =
  /^(?:(?:ok(?:ay)?|so|and|but|hey|accha|acha|আচ্ছা)[\s,]+)*(?:who|which|what|whats|what's|whom|whose|where|when|why|how|is|are|am|was|were|do|does|did|should|shall|kothay|kothai|koi|kemon|ki|keno|kobe|koto|kivabe|kibhabe|kemne|kake|kar|ke)(?=\s|$)/i;
// \b only knows Latin letters, so Bangla words need their own edges.
const BANGLA_QUESTION_WORD = new RegExp(
  "(?:^|\\s)(?:কে|কাকে|কার|কি|কী|কোন|কোনটা|কেন|কবে|কখন|কত|কতটা|কতগুলো|কয়টা|কোথায়|কেমন|কিভাবে|কীভাবে)(?=\\s|$|[,।!])".normalize("NFC"),
  "u",
);
const BANGLISH_QUESTION_WORD =
  /\s(?:kothay|kothai|kemon|keno|kobe|koto|kivabe|kibhabe|kemne)(?=\s|$)|\s(?:ki|koi)$/i;

/** True for something the user asks, as opposed to a command or a statement. */
export const looksLikeQuestion = (text = "") => {
  const value = String(text || "").normalize("NFC").trim();
  if (!value) return false;
  return (
    /[?؟]/.test(value) ||
    QUESTION_START.test(value) ||
    BANGLA_QUESTION_WORD.test(value) ||
    BANGLISH_QUESTION_WORD.test(value)
  );
};

const COMMAND_START =
  /^(?:please\s+|pls\s+|plz\s+|can you\s+|could you\s+|hey\s+|ok(?:ay)?\s+|ektu\s+)*(?:open|go|take|show|view|call|video|audio|voice|phone|ring|message|text|send|tell|write|create|make|add|new|set|turn|switch|enable|disable|change|update|edit|delete|remove|block|unblock|unfriend|invite|start|play|search|find|look|download|save|log|record|accept|decline|reject|upload|post|publish|mark|bump|list|launch|visit|navigate|share|use)\b/i;
const COMMAND_END = new RegExp(
  ("(?:\\b(?:koro|korun|kor|dao|den|din|kholo|khulo|khulun|jao|jan|cholo|dekhao|dekhan|chalao|chalan|khojo|pathao|pathan|likho|likhun|rakho|khelbo)" +
    "|(?:করো|করুন|কর|দাও|দিন|দেন|খোলো|খুলুন|যাও|যান|চলো|দেখাও|দেখান|চালাও|চালান|খোঁজো|খুঁজুন|পাঠাও|পাঠান|লিখো|লেখো|লিখুন|রাখো|রাখুন|খেলবো))[\\s.!।]*$").normalize("NFC"),
  "iu",
);
// These read ordinary sentences ("tell me about rain") as a person's name.
const TOO_LOOSE_WITHOUT_AI = new Set([AGENT_ACTIONS.GET_BIO, AGENT_ACTIONS.GET_LOCATION]);

/**
 * Whether the local (word matching) parser may act without the AI. It is the
 * fallback for when the AI cannot be reached, so it only runs sentences that
 * are clearly commands.
 */
export const isFastLocalIntent = (intent, userText = "") => {
  if (!intent?.action || TOO_LOOSE_WITHOUT_AI.has(intent.action)) return false;
  const text = String(userText || "").normalize("NFC").trim();
  if (!text || text.length > 160 || looksLikeQuestion(text)) return false;
  return COMMAND_START.test(text) || COMMAND_END.test(text);
};

const hasValue = (value) => {
  const text = String(value ?? "").trim();
  return Boolean(text) && !isPlaceholderCaption(text);
};

export const getMissingIntentSlots = (intent) => {
  if (!intent?.action) return [];
  const missing = [];
  const action = intent.action;

  if (
    (CONNECT_REQUIRED_ACTIONS.has(action) ||
      (action === AGENT_ACTIONS.QUERY_CONTENT &&
        String(intent.queryType || "").toLowerCase() === "user")) &&
    !hasValue(intent.targetName) &&
    !hasValue(intent.targetId)
  ) {
    missing.push("targetName");
  }

  if (action === AGENT_ACTIONS.SEND_MESSAGE_TO_USER && !hasValue(intent.messageText)) {
    missing.push("messageText");
  }

  if (action === AGENT_ACTIONS.NAVIGATE && !hasValue(intent.targetRoute)) {
    missing.push("targetRoute");
  }

  if (action === AGENT_ACTIONS.CREATE_POST) {
    const blob = [
      intent.searchQuery,
      intent.label,
      intent.messageText,
      intent.sourceText,
    ]
      .filter(Boolean)
      .join(" ");
    const hasCaption =
      hasValue(intent.searchQuery) ||
      hasValue(intent.label) ||
      hasValue(intent.messageText);
    if (!hasCaption && !wantsDraftPost(blob) && !wantsGeneratedPostCaption(blob)) {
      missing.push("searchQuery");
    }
  }

  if (action === AGENT_ACTIONS.UPDATE_SETTINGS) {
    const blob = [
      intent.searchQuery,
      intent.label,
      intent.messageText,
      intent.sourceText,
    ]
      .filter(Boolean)
      .join(" ");
    const hasPatch =
      Object.keys(parseSettingsPatch(blob).patch || {}).length > 0 ||
      Object.keys(parseProfilePatch(blob).patch || {}).length > 0;
    if (!hasPatch) {
      missing.push("searchQuery");
    }
  }

  const params = intent.params || {};
  if (action === AGENT_ACTIONS.LOG_FITNESS_WEIGHT && !Number.isFinite(Number(params.weightKg))) {
    missing.push("weightKg");
  }
  if (action === AGENT_ACTIONS.ASK_FITNESS_COACH && !hasValue(params.question) && !hasValue(intent.messageText)) {
    missing.push("coachQuestion");
  }

  if (
    CONTENT_SLOT_ACTIONS.has(action) &&
    !hasValue(intent.searchQuery) &&
    !hasValue(intent.label) &&
    !hasValue(intent.messageText)
  ) {
    missing.push("searchQuery");
  }

  return missing;
};

export const getSlotQuestion = (intent, slots = []) => {
  const slot = slots[0];
  const action = intent?.action || "";
  if (slot === "targetName") {
    if (action === "AUDIO_CALL") return "Who should I call?";
    if (action === "VIDEO_CALL") return "Who should I video call?";
    if (action === "SEND_MESSAGE" || action === "SEND_MESSAGE_TO_USER") {
      return "Who should I message?";
    }
    if (action === "BUMP") return "Who should I bump?";
    if (action === "CREATE_LUDO" || action === "INVITE_LUDO") {
      return "Who should I invite to Ludo?";
    }
    if (action === "INVITE_CARROM") return "Who should I invite to Carrom?";
    const parlor = PARLOR_AGENT.find(({ id }) => action === `INVITE_${id}`);
    if (parlor) return `Who should I invite to ${parlor.name}?`;
    if (action === "GET_LOCATION") return "Whose location do you want?";
    if (action === "GET_BIO") return "Whose bio should I look up?";
    if (action === "VIEW_PROFILE" || action === "NAVIGATE_PROFILE") {
      return "Whose profile should I open?";
    }
    if (action === "ADD_CONNECT") {
      return "Who should I send a connect request to?";
    }
    return "Who should I do that with? Type their name.";
  }
  if (slot === "weightKg") return "What is your weight in kilograms?";
  if (slot === "coachQuestion") return "What would you like to ask your Fitness coach?";
  if (slot === "messageText") return "What should the message say?";
  if (slot === "targetRoute") return "Which page should I open?";
  if (slot === "searchQuery") {
    if (action === "CREATE_NOTE") return "What should the note say?";
    if (action === "EDIT_NOTE") return "What should I change the note to?";
    if (action === "CREATE_TASK") return "What task should I add?";
    if (action === "EDIT_TASK") return "What should the task say?";
    if (action === "CREATE_EVENT") return "What event should I add, and for which day?";
    if (action === "EDIT_EVENT") return "Which event should I update, and what should it say?";
    if (action === "CREATE_HABIT") return "What habit should I add?";
    if (action === "EDIT_HABIT") return "Which habit should I update, and what should it be called?";
    if (action === "DOWNLOAD_YOUTUBE") {
      return "Paste a YouTube link, or tell me the video name to search.";
    }
    if (action === "SEARCH_YOUTUBE") {
      return "What YouTube video should I search for?";
    }
    if (action === "CREATE_POST") {
      return "What should the caption say?";
    }
    if (action === "UPDATE_SETTINGS") {
      return "What should I change? Theme, privacy, notifications, typing, ringtone, or a profile field?";
    }
    if (action === "LOG_HEALTH") {
      return "What should I log — weight, a meal with calories, or a workout?";
    }
    if (action === "LOG_RECOVERY" || action === "RECOVERY_SUPPORT") {
      return "Tell me how you're feeling, a craving level (1–10), or how many days clean.";
    }
    if (action === "SEARCH_VIDEO") return "Which video should I search for?";
    if (action === "SEARCH_USERS") return "Who are you looking for?";
    if (action === "SEARCH_POSTS" || action === "SEARCH_APP") {
      return "What should I search for?";
    }
    return "Could you give me a bit more detail?";
  }
  return "I need a little more information to do that. Could you clarify?";
};

const cleanFollowUpValue = (text = "") =>
  String(text || "")
    .trim()
    .replace(/^(it'?s|he is|she is|they are|call|message|text|to|with)\s+/i, "")
    .replace(/\s+(please|now|for me)$/i, "")
    .replace(/[.!?।]+$/gu, "")
    .replace(/\s+ke$/i, "")
    .replace(/([\u0980-\u09FF]{2,})কে$/u, "$1")
    .trim();

/**
 * Whether a message answers the question the agent just asked for `slot`, or
 * starts something new (which the AI should read with the whole chat).
 */
export const isAnswerToSlot = (slot, text = "") => {
  if (isAffirmativeFollowUp(text)) return true;
  // A message may say anything, also a question.
  if (slot === "messageText" || slot === "coachQuestion") return true;
  if (looksLikeQuestion(text)) return false;
  const value = cleanFollowUpValue(text);
  if (slot === "targetName") {
    return (
      value.split(/\s+/).length <= 4 &&
      /^[\p{L}\p{M}\p{N}@._'’, -]+$/u.test(value) &&
      !COMMAND_START.test(value) &&
      !COMMAND_END.test(value)
    );
  }
  if (slot === "targetRoute") return Boolean(resolveCatalogRoute(value));
  if (slot === "weightKg") return /\d/.test(value);
  return Boolean(value);
};

const pickFilled = (...values) => {
  for (let i = 0; i < values.length; i += 1) {
    if (hasValue(values[i])) return values[i];
  }
  return null;
};

export const mergeFollowUpIntent = ({
  pending,
  followUpText = "",
  geminiIntents = [],
} = {}) => {
  if (!pending?.intent?.action) return null;

  const geminiIntent = Array.isArray(geminiIntents) ? geminiIntents[0] : null;
  const geminiComplete =
    geminiIntent?.action && getMissingIntentSlots(geminiIntent).length === 0;

  if (
    geminiComplete &&
    geminiIntent.action !== pending.intent.action &&
    !isAffirmativeFollowUp(followUpText)
  ) {
    return geminiIntent;
  }

  const source = geminiIntent?.action === pending.intent.action ? geminiIntent : null;
  const merged = {
    ...pending.intent,
    ...(source || {}),
    action: pending.intent.action,
  };

  merged.targetName = pickFilled(source?.targetName, pending.intent.targetName);
  merged.messageText = pickFilled(source?.messageText, pending.intent.messageText);
  merged.searchQuery = pickFilled(source?.searchQuery, pending.intent.searchQuery);
  merged.targetRoute = pickFilled(source?.targetRoute, pending.intent.targetRoute);
  merged.subPath = source?.subPath || pending.intent.subPath || "";
  merged.label = pickFilled(source?.label, pending.intent.label);
  merged.queryType = source?.queryType || pending.intent.queryType || null;

  const stillMissing = getMissingIntentSlots(merged);
  const followUp = cleanFollowUpValue(followUpText);
  const slotsToFill = new Set(stillMissing);
  if (
    followUp &&
    !isAffirmativeFollowUp(followUpText) &&
    !isCancelFollowUp(followUpText)
  ) {
    (pending.missing || []).forEach((slot) => slotsToFill.add(slot));
  }

  if (followUp && slotsToFill.size > 0) {
    slotsToFill.forEach((slot) => {
      if (slot === "targetName") {
        merged.targetName = followUp;
        merged.targetId = null;
      }
      if (slot === "messageText") merged.messageText = String(followUpText).trim();
      if (slot === "searchQuery") merged.searchQuery = String(followUpText).trim();
      if (slot === "coachQuestion") {
        merged.params = { ...merged.params, question: String(followUpText).trim() };
      }
      if (slot === "weightKg") {
        const weight = String(followUpText).match(/\d{2,3}(?:\.\d+)?/);
        if (weight) merged.params = { ...merged.params, weightKg: Number(weight[0]) };
      }
      if (slot === "targetRoute") {
        const found = resolveCatalogRoute(followUp);
        merged.targetRoute = found?.route || followUp;
        merged.label = found?.label || merged.label || followUp;
      }
    });
  }

  return merged;
};
