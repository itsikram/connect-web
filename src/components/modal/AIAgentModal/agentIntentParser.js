import {
  CONNECT_REQUIRED_ACTIONS,
  NO_CONNECT_ACTIONS,
  DIRECTORY_LOOKUP_ACTIONS,
} from "./agentCatalog";
import { normalizeBanglishCommand } from "./banglish";
import { normalizeBanglaCommand } from "./agentFastPath";
import { PARLOR_AGENT, PARLOR_INVITE_ACTIONS } from "./parlorAgent";

export { CONNECT_REQUIRED_ACTIONS, NO_CONNECT_ACTIONS, DIRECTORY_LOOKUP_ACTIONS };

/**
 * How the agent should respond when it confidently understands the user's intent.
 * - reply: answer in text immediately
 * - navigate: perform navigation immediately
 * - confirm: show an action button / confirmation UI first
 */
export const ACTION_RESPONSE_MODE = {
  GET_BIO: "reply",
  GET_LOCATION: "reply",
  GET_MY_DETAILS: "reply",
  QUERY_CONTENT: "reply",
  SEARCH_APP: "reply",
  SEARCH_USERS: "reply",
  SEARCH_POSTS: "reply",
  SEARCH_VIDEO: "reply",
  SEARCH_YOUTUBE: "reply",
  LIST_NOTES: "reply",
  LIST_TASKS: "reply",
  LIST_NOTIFICATIONS: "reply",
  LIST_HABITS: "reply",
  LIST_EVENTS: "reply",
  LIST_CONNECTS_INFO: "reply",
  VIEW_PROFILE: "navigate",
  NAVIGATE_PROFILE: "navigate",
  NAVIGATE: "navigate",
  OPEN_MESSAGES: "navigate",
  OPEN_CONNECTS: "navigate",
  LIST_CONNECTS: "navigate",
  CREATE_POST: "navigate",
  DELETE_POST: "navigate",
  CREATE_STORY: "navigate",
  DOWNLOAD_YOUTUBE: "navigate",
  OPEN_VIDEO_PLAYER: "navigate",
  UPDATE_SETTINGS: "navigate",
  LOG_HEALTH: "navigate",
  LOG_RECOVERY: "navigate",
  RECOVERY_SUPPORT: "navigate",
  SEND_MESSAGE_TO_USER: "navigate",
  SEND_MESSAGE: "confirm",
  VIDEO_CALL: "confirm",
  AUDIO_CALL: "confirm",
  BUMP: "confirm",
  CREATE_LUDO: "navigate",
  INVITE_LUDO: "confirm",
  INVITE_CHESS: "confirm",
  CREATE_CARROM: "navigate",
  CREATE_CHORPOLICE: "navigate",
  CREATE_CALLBREAK: "navigate",
  CREATE_POOL: "navigate",
  INVITE_CARROM: "confirm",
  INVITE_CHORPOLICE: "confirm",
  INVITE_CALLBREAK: "confirm",
  INVITE_POOL: "confirm",
  BLOCK: "confirm",
  UNBLOCK: "confirm",
  ADD_CONNECT: "confirm",
  UNFRIEND: "confirm",
};

export const getActionResponseMode = (action) =>
  ACTION_RESPONSE_MODE[action] || "confirm";

// ── Static route map ─────────────────────────────────────────────────────────
/**
 * Maps keywords (all lowercase) → { route, label }.
 * Longer / more specific phrases should come FIRST in the array
 * because matching iterates in order.
 */
const STATIC_ROUTE_MAP = [
  // ── Auth ──────────────────────────────────────────────────────────────────
  { keys: ["login", "sign in", "signin"], route: "/login", label: "Login" },
  {
    keys: ["signup", "sign up", "register", "create account"],
    route: "/signup",
    label: "Sign Up",
  },

  // ── Home ──────────────────────────────────────────────────────────────────
  {
    keys: ["home", "feed", "news feed", "main feed", "home page"],
    route: "/",
    label: "Home",
  },

  // ── Settings (specific sub-pages first) ──────────────────────────────────
  {
    keys: ["account settings", "account setting"],
    route: "/settings/account",
    label: "Account Settings",
  },
  {
    keys: ["privacy settings", "privacy setting", "privacy"],
    route: "/settings/privacy",
    label: "Privacy Settings",
  },
  {
    keys: [
      "notification settings",
      "notification setting",
      "notifications setting",
    ],
    route: "/settings/notification",
    label: "Notification Settings",
  },
  {
    keys: [
      "permission settings",
      "permissions settings",
      "permission setting",
      "app permissions",
      "microphone permission",
      "camera permission",
    ],
    route: "/settings/permissions",
    label: "Permission Settings",
  },
  {
    keys: ["message settings", "message setting"],
    route: "/settings/message",
    label: "Message Settings",
  },
  {
    keys: ["sound settings", "sound setting", "ringtone settings"],
    route: "/settings/sound",
    label: "Sound Settings",
  },
  {
    keys: ["cache settings", "cache setting", "clear cache"],
    route: "/settings/cache",
    label: "Cache Settings",
  },
  {
    keys: ["preference settings", "preference setting", "preferences"],
    route: "/settings/preference",
    label: "Preference Settings",
  },
  {
    keys: ["settings", "setting", "profile settings", "edit profile"],
    route: "/settings",
    label: "Settings",
  },

  // ── My profile ────────────────────────────────────────────────────────────
  {
    keys: [
      "my profile",
      "my page",
      "my account",
      "profile page",
      "own profile",
      "my timeline",
      // Explicit "view/see/check/open my profile" variants so NAV_PATTERNS
      // can resolve them to a static route before profile-sub-nav runs
      "view my profile",
      "see my profile",
      "check my profile",
      "open my profile",
      "show my profile",
      "go to my profile",
      "take me to my profile",
    ],
    route: "MY_PROFILE",
    label: "My Profile",
  },
  {
    keys: ["my connects", "my connect list", "all my connects"],
    route: "MY_PROFILE_CONNECTS",
    label: "My Connects List",
  },
  {
    keys: ["my images", "my photos", "my pictures", "my gallery"],
    route: "MY_PROFILE_IMAGES",
    label: "My Photos",
  },
  {
    keys: ["my videos", "my video uploads"],
    route: "MY_PROFILE_VIDEOS",
    label: "My Videos",
  },
  {
    keys: ["my about", "about me", "my bio"],
    route: "MY_PROFILE_ABOUT",
    label: "My About",
  },

  // ── Connects section ───────────────────────────────────────────────────────
  {
    keys: ["connect requests", "connect request", "pending requests", "requests"],
    route: "/connects/requests",
    label: "Connect Requests",
  },
  {
    keys: ["connect suggestions", "people you may know", "suggestions"],
    route: "/connects/suggestions",
    label: "Connect Suggestions",
  },
  {
    keys: [
      "places near you",
      "places nearby",
      "places near me",
      "nearby places",
    ],
    route: "/connects/places",
    label: "Places Near You",
  },
  {
    keys: ["connects page", "connects section", "connects"],
    route: "/connects/",
    label: "Connects",
  },

  // ── Messages ──────────────────────────────────────────────────────────────
  {
    keys: [
      "messages",
      "message",
      "message page",
      "inbox",
      "chats",
      "chat page",
      "dms",
      "mesej",
      "messege",
    ],
    route: "/message",
    label: "Messages",
  },

  // ── Watch / Videos ────────────────────────────────────────────────────────
  {
    keys: ["watch page", "video page", "videos", "watch videos", "watch"],
    route: "/watch",
    label: "Watch",
  },

  // ── Games ─────────────────────────────────────────────────────────────────
  {
    keys: ["ludo game", "ludo", "play ludo"],
    route: "/ludo-game",
    label: "Ludo Game",
  },
  {
    keys: ["chess game", "chess", "play chess"],
    route: "/chess-game",
    label: "Chess Game",
  },
  {
    keys: ["carrom game", "carrom board", "carrom", "play carrom", "carom", "karom", "caram"],
    route: "/carrom-game",
    label: "Carrom Game",
  },
  {
    keys: ["chor police game", "chor police", "play chor police", "chorpolice"],
    route: "/chor-police-game",
    label: "Chor Police",
  },
  {
    keys: ["call break game", "call break", "callbreak", "play call break"],
    route: "/call-break-game",
    label: "Call Break",
  },
  {
    keys: ["8 ball pool game", "8 ball pool", "eight ball pool", "8 ball", "pool game", "play pool"],
    route: "/pool-game",
    label: "8 Ball Pool",
  },

  // ── Other pages ───────────────────────────────────────────────────────────
  {
    keys: ["marketplace", "market", "buy sell", "shop"],
    route: "/marketplace",
    label: "Marketplace",
  },
  { keys: ["groups", "group page"], route: "/groups", label: "Groups" },
  { keys: ["story", "stories"], route: "/story/", label: "Stories" },
  { keys: ["portfolio"], route: "/portfolio/", label: "Portfolio" },
  {
    keys: ["portfolio about"],
    route: "/portfolio/about",
    label: "Portfolio About",
  },
  {
    keys: ["portfolio resume", "resume"],
    route: "/portfolio/resume",
    label: "Portfolio Resume",
  },
  {
    keys: ["portfolio blogs", "portfolio blog"],
    route: "/portfolio/blogs",
    label: "Portfolio Blogs",
  },
  {
    keys: ["portfolio contact"],
    route: "/portfolio/contact",
    label: "Portfolio Contact",
  },
  {
    keys: [
      "youtube download",
      "yt download",
      "yt-download",
      "download youtube",
    ],
    route: "/yt-download",
    label: "YT Downloader",
  },
  {
    keys: ["saved videos", "downloads", "downloaded videos"],
    route: "/downloads",
    label: "Saved Videos",
  },
  {
    keys: [
      "notes",
      "note",
      "my notes",
      // Action phrases — "create note" should navigate to /notes
      "create note",
      "create a note",
      "new note",
      "add note",
      "add a note",
      "write note",
      "write a note",
      "make note",
      "make a note",
      "open notes",
      "go to notes",
    ],
    route: "/notes",
    label: "Notes",
  },
  {
    keys: [
      "tasks",
      "task",
      "to do",
      "todo",
      "to-do list",
      "my tasks",
      "create task",
      "create a task",
      "new task",
      "add task",
      "add a task",
      "write task",
      "make task",
    ],
    route: "/tasks",
    label: "Tasks",
  },
  {
    keys: ["focus timer", "pomodoro", "timer", "focus"],
    route: "/timer",
    label: "Focus Timer",
  },
  {
    keys: ["flashcards", "flash cards", "flash card", "study cards"],
    route: "/flashcards",
    label: "Flashcards",
  },
  {
    keys: ["calendar", "schedule", "events"],
    route: "/calendar",
    label: "Calendar",
  },
  {
    keys: ["habits", "habit tracker", "habit", "track habits"],
    route: "/habits",
    label: "Habits",
  },
  {
    keys: ["health", "health tracker", "health page"],
    route: "/health",
    label: "Health",
  },
  { keys: ["rehab", "rehabilitation"], route: "/rehab", label: "Rehab" },
  {
    keys: ["media player", "video player", "player"],
    route: "/media-player",
    label: "Media Player",
  },
  { keys: ["youtube", "yt"], route: "/youtube", label: "YouTube" },
  { keys: ["menu"], route: "/menu", label: "Menu" },
];

/**
 * Navigation intent patterns.
 * Capture group 1 = destination (what the user wants to navigate to).
 * noCapture = true means the route is embedded in the pattern itself.
 */
const NAV_PATTERNS = [
  /^(?:go|navigate|take me|open|show|switch|jump)\s+(?:to\s+)?(?:the\s+)?(.+)$/i,
  /^(?:open|show|view|see)\s+(?:my\s+)?(.+)(?:\s+page)?$/i,
  /^(?:i\s+want\s+to\s+(?:go\s+to|see|view|open)\s+)(?:the\s+)?(.+)$/i,
  /^take\s+me\s+to\s+(?:the\s+)?(.+)$/i,
  /^(?:where\s+(?:is|are)\s+(?:the\s+)?)(.+)(?:\s+page)?$/i,
  /^(.+)\s+page$/i,
];

/**
 * Words that are definitely NOT connect names.
 * If detectProfileSubNav captures one of these, the match is discarded.
 */
const NON_NAME_WORDS = new Set([
  // Pronouns / determiners
  "my",
  "your",
  "his",
  "her",
  "their",
  "our",
  "its",
  "me",
  "him",
  "them",
  "us",
  // Articles
  "the",
  "a",
  "an",
  // Demonstratives
  "this",
  "that",
  "these",
  "those",
  // Navigation verbs (left over from broad patterns)
  "go",
  "open",
  "show",
  "view",
  "see",
  "check",
  "navigate",
]);

/**
 * Connect profile sub-page patterns.
 * Possessive patterns (John's profile) are tried first.
 * Non-possessive patterns (go to atik profile, open atik connects) follow.
 * ALL captured names pass through detectProfileSubNav's NON_NAME_WORDS guard
 * so pronouns like "my", "your", "the" are always rejected.
 */
const PROFILE_SUB_PATTERNS = [
  // ── Possessive sub-pages (require apostrophe 's) ──────────────────────────
  {
    regex: /(.+?)'s\s+connects(?:\s+list)?/i,
    subPath: "/connects",
    subLabel: "Connects",
  },
  {
    regex: /(.+?)'s\s+(?:images|photos|pictures|gallery)/i,
    subPath: "/images",
    subLabel: "Photos",
  },
  { regex: /(.+?)'s\s+videos?/i, subPath: "/videos", subLabel: "Videos" },
  { regex: /(.+?)'s\s+about/i, subPath: "/about", subLabel: "About" },
  { regex: /(.+?)'s\s+posts?/i, subPath: "", subLabel: "Posts" },
  { regex: /(.+?)'s\s+profile/i, subPath: "", subLabel: "Profile" },
  // "go to X's page" (possessive)
  {
    regex: /(?:go\s+to|view|open|visit)\s+(.+?)'s\s*(?:page|profile)/i,
    subPath: "",
    subLabel: "Profile",
  },

  // ── Non-possessive sub-pages ──────────────────────────────────────────────
  // "go to atik profile", "open atik connects", "view atik photos", etc.
  // These fire AFTER findStaticRoute has already rejected the message, so
  // static routes like /connects/ and /watch are never reached from here.
  {
    regex:
      /(?:go\s+to|visit|open|view|show(?:\s+me)?|take\s+me\s+to)\s+(.+?)\s+profile$/i,
    subPath: "",
    subLabel: "Profile",
  },
  {
    regex:
      /(?:find(?:\s+me)?|search(?:\s+for)?|look\s+up)\s+(.+?)(?:'s)?\s+profile$/i,
    subPath: "",
    subLabel: "Profile",
  },
  {
    regex: /(?:go\s+to|visit|open|view)\s+(.+?)\s+connects(?:\s+list)?$/i,
    subPath: "/connects",
    subLabel: "Connects",
  },
  {
    regex:
      /(?:go\s+to|visit|open|view)\s+(.+?)\s+(?:photos|images|pictures|gallery)$/i,
    subPath: "/images",
    subLabel: "Photos",
  },
  {
    regex: /(?:go\s+to|visit|open|view)\s+(.+?)\s+videos?$/i,
    subPath: "/videos",
    subLabel: "Videos",
  },
  {
    regex: /(?:go\s+to|visit|open|view)\s+(.+?)\s+about$/i,
    subPath: "/about",
    subLabel: "About",
  },

  // Bare "X profile" (no nav verb) — single/double word names only
  {
    regex: /^([\w\u00C0-\u024F]+(?:\s+[\w\u00C0-\u024F]+)?)\s+profile$/i,
    subPath: "",
    subLabel: "Profile",
  },

  // "profile of X" / "profile for X"
  { regex: /profile\s+(?:of|for)\s+(.+)/i, subPath: "", subLabel: "Profile" },
];

// ── Direct send-message parsing ───────────────────────────────────────────────

const GENERIC_MESSAGE_TEXTS = new Set([
  "message",
  "a message",
  "the message",
  "this message",
  "text",
  "a text",
  "the text",
  "this text",
  "msg",
  "mesej",
  "messege",
  "bartha",
  "বার্তা",
  "মেসেজ",
  "এই বার্তা",
  "এই মেসেজ",
]);

const cleanCapturedSegment = (value = "") =>
  String(value)
    .trim()
    .replace(/^["'`“”‘’]+|["'`“”‘’]+$/g, "")
    .replace(/[?.!,;:।]+$/, "")
    .trim();

const toOutgoingChatText = (value = "") => {
  const text = cleanCapturedSegment(value);
  if (!text) return "";
  const lower = text.toLowerCase();
  if (
    /^(where(?:'s|\s+is|\s+are)\s+(?:he|she|they|him|her)(?:\s+at)?|where\s+(?:he|she|they)\s+(?:is|are)(?:\s+at)?)$/i.test(
      lower,
    )
  ) {
    return "Where are you?";
  }
  if (
    /^(where(?:'s|\s+is|\s+are)\s+(?:he|she|they|him|her)(?:\s+at)?|where\s+(?:he|she|they)\s+(?:is|are)(?:\s+at)?)$/i.test(
      lower,
    )
  ) {
    return "Where are you?";
  }
  if (
    /^(how(?:'s|\s+is|\s+are)\s+(?:he|she|they)|how\s+(?:he|she|they)\s+(?:is|are))$/i.test(
      lower,
    )
  ) {
    return "How are you?";
  }
  if (
    /^(what(?:'s|\s+is)\s+(?:he|she|they)\s+doing|what\s+(?:he|she|they)\s+(?:is|are)\s+doing)$/i.test(
      lower,
    )
  ) {
    return "What are you doing?";
  }
  const capped = text.charAt(0).toUpperCase() + text.slice(1);
  if (
    /^(where|what|why|how|when|who|which|is|are|do|did|can|could|would)\b/i.test(
      capped,
    ) &&
    !/[?؟]$/.test(capped)
  ) {
    return `${capped}?`;
  }
  return capped;
};

const buildSendMessageIntent = ({ targetName, messageText }) => ({
  action: "SEND_MESSAGE_TO_USER",
  targetName: cleanCapturedSegment(targetName) || null,
  messageText: toOutgoingChatText(messageText) || null,
  searchQuery: null,
  targetRoute: null,
  subPath: null,
  label: null,
  params: {},
});

const isGenericMessageText = (value = "") =>
  GENERIC_MESSAGE_TEXTS.has(cleanCapturedSegment(value).toLowerCase());

const parseDirectSendMessageIntent = (message) => {
  if (
    /(?:send|make|add)\s+(?:a\s+)?connect\s+request\b/i.test(message) ||
    /\bfriend\s+request\s+to\b/i.test(message)
  ) {
    return null;
  }

  const patterns = [
    {
      regex:
        /^(?:please\s+)?(?:send\s+(?:a\s+)?(?:message|dm|text)\s+to|message|text|dm)\s+(.+?)\s+and\s+(?:then\s+)?(?:ask|tell|say)\s+(?:him|her|them\s+)?(.+)$/i,
      messageIndex: 2,
      targetIndex: 1,
    },
    {
      regex:
        /^(?:please\s+)?(?:send|text)\s+(.+?)\s+a\s+message\s+(?:and\s+)?(?:ask|tell|say)\s+(?:him|her|them\s+)?(.+)$/i,
      messageIndex: 2,
      targetIndex: 1,
    },
    {
      regex:
        /^(?:please\s+)?(?:message|text|dm)\s+(.+?)\s+(?:asking|saying|telling)\s+(?:him|her|them\s+)?(.+)$/i,
      messageIndex: 2,
      targetIndex: 1,
    },
    {
      regex:
        /^(?:please\s+)?(?:message|text|dm)\s+(.+?)\s+(?:to\s+)?(?:ask|tell|say)\s+(?:him|her|them\s+)?(.+)$/i,
      messageIndex: 2,
      targetIndex: 1,
    },
    {
      regex:
        /^(?:send|text|message)\s+(?:a\s+)?message\s+to\s+(.+?)\s+(?:and\s+)?(?:saying|say)\s+["'`“”‘’]?(.+?)["'`“”‘’]?$/i,
      messageIndex: 2,
      targetIndex: 1,
    },
    {
      regex:
        /^(?:send|text|message)\s+(?:a\s+)?message\s+to\s+(.+?)\s*[:,-]\s*["'`“”‘’]?(.+?)["'`“”‘’]?$/i,
      messageIndex: 2,
      targetIndex: 1,
    },
    {
      regex:
        /^["'`“”‘’](.+?)["'`“”‘’]\s+(?:send|text|message)\s+(?:this\s+)?message\s+to\s+(.+)$/i,
      messageIndex: 1,
      targetIndex: 2,
    },
    {
      regex: /^(?:send|text)\s+["'`“”‘’](.+?)["'`“”‘’]\s+to\s+(.+)$/i,
      messageIndex: 1,
      targetIndex: 2,
    },
    {
      regex: /^(?:send|text)\s+(.+?)\s+to\s+(.+)$/i,
      messageIndex: 1,
      targetIndex: 2,
      rejectGenericMessageText: true,
    },
    {
      regex:
        /^["'`“”‘’](.+?)["'`“”‘’]\s+(?:এই\s+)?(?:বার্তা|মেসেজ)(?:টা)?\s+(.+?)\s+কে\s+পাঠ(?:াও|ান)$/,
      messageIndex: 1,
      targetIndex: 2,
    },
    {
      regex:
        /^(.+?)\s*কে\s+["'`“”‘’](.+?)["'`“”‘’]\s+(?:বার্তা|মেসেজ)\s+পাঠ(?:াও|ান)$/,
      messageIndex: 2,
      targetIndex: 1,
    },
    {
      regex:
        /^(.+?)\s*কে\s+(?:বার্তা|মেসেজ)\s+পাঠ(?:াও|ান)\s+["'`“”‘’](.+?)["'`“”‘’]$/,
      messageIndex: 2,
      targetIndex: 1,
    },
    {
      regex:
        /^(.+?)\s*কে\s+(?:বার্তা|মেসেজ)\s+পাঠ(?:িয়ে|িয়ে|াও|ান)\s+(?:বলো|বলুন)\s+(.+)$/,
      messageIndex: 2,
      targetIndex: 1,
    },
    {
      regex:
        /^(?:বার্তা|মেসেজ)\s+পাঠ(?:িয়ে|িয়ে|াও|ান)\s+(.+?)\s*কে\s+(?:বলো|বলুন)\s+(.+)$/,
      messageIndex: 2,
      targetIndex: 1,
    },
  ];

  for (const pattern of patterns) {
    const match = message.match(pattern.regex);
    if (!match) continue;

    const messageText = cleanCapturedSegment(match[pattern.messageIndex]);
    const targetName = cleanCapturedSegment(match[pattern.targetIndex]);

    if (!messageText || !targetName) continue;
    if (pattern.rejectGenericMessageText && isGenericMessageText(messageText)) {
      continue;
    }

    return buildSendMessageIntent({ targetName, messageText });
  }

  return null;
};

// ── Primary intent patterns ───────────────────────────────────────────────────

// Carrom is spelled in many ways.
const carromPattern = (source) =>
  new RegExp(source.replace(/CARROM/g, "\\b(?:carr?[ao]m|k[ae]rr?om)\\b"), "i");

// The same commands as carrom's, for each of the other table games.
const parlorPattern = (game, source) =>
  new RegExp(source.replace(/GAME/g, `\\b${game.words}\\b`), "i");

const PARLOR_INTENTS = PARLOR_AGENT.flatMap((game) => [
  {
    action: `INVITE_${game.id}`,
    patterns: [
      parlorPattern(game, "(?:ask|tell|challenge)\\s+(.+?)\\s+to\\s+(?:play\\s+)?(?:a\\s+(?:game\\s+of\\s+)?)?GAME"),
      parlorPattern(game, "(?:create|start|new|begin|open|launch|play)\\s+(?:a\\s+)?(?:game\\s+of\\s+)?GAME(?:\\s+game)?\\s+(?:with|and\\s+invite)\\s+(.+)"),
      parlorPattern(game, "^GAME\\s+with\\s+(.+)"),
    ],
  },
  {
    action: `CREATE_${game.id}`,
    noCapture: true,
    patterns: [
      parlorPattern(game, "^(?:create|start|new|begin|open|launch)\\s+(?:a\\s+)?(?:new\\s+)?(?:game\\s+of\\s+)?GAME(?:\\s+game)?[\\s.!]*$"),
      parlorPattern(game, "^(?:play\\s+(?:a\\s+game\\s+of\\s+)?GAME(?:\\s+game)?|GAME\\s+game)[\\s.!]*$"),
    ],
  },
]);

const INTENT_PATTERNS = [
  ...PARLOR_INTENTS,
  // ── Create Post ───────────────────────────────────────────────────────────
  {
    action: "CREATE_POST",
    searchCapture: true,
    patterns: [
      /(?:upload|create|make|write|publish|share)\s+(?:me\s+)?(?:a\s+|an\s+)?(?:new\s+)?post\s+with\s+(?:the\s+|a\s+|an\s+)?caption\s*[:\-–]?\s*(.+)/i,
      /(?:upload|create|make|write|publish|share)\s+(?:me\s+)?(?:a\s+|an\s+)?(?:new\s+)?post\s+(?:that\s+)?(?:says|saying|captioned)\s*[:\-–]?\s*(.+)/i,
      /(?:upload|publish|share)\s+(?:me\s+)?(?:a\s+|an\s+)?(?:new\s+)?post\s*[:\-–]\s*(.+)/i,
      /(?:create|make|write|publish|upload|share)\s+(?:me\s+)?(?:a\s+|an\s+)?(?:new\s+)?post(?:\s+with\s+(?:a\s+|an\s+)?(?:funny|witty|random|good|nice)\s+caption)?(?:\s*(?:that says|saying|caption(?:ed)?|:)\s+(.+))?(?:\s+(?:please|now|for me))?[.!?]*$/i,
      /(?:create|make|write|publish|upload)\s+(?:me\s+)?(?:a\s+|an\s+)?(?:funny|witty)\s+post(?:\s+(?:about|saying|:)\s*(.+))?$/i,
      /post\s+(?:this|that)\s*(?:to\s+(?:my\s+)?(?:feed|timeline))?\s*[:\-]\s*(.+)/i,
      /(?:new\s+)?post\s*[:\-]\s*(.+)/i,
      /(?:একটা|একটি)?\s*পোস্ট\s+(?:আপলোড\s+)?(?:করো|করুন|তৈরি(?:\s+করো)?)(?:\s+(?:ক্যাপশন|caption)\s*[:\-–]?\s*)?(.+)?/,
    ],
  },

  // ── Create Note ───────────────────────────────────────────────────────────
  {
    action: "CREATE_NOTE",
    noCapture: true,
    patterns: [
      /^(?:please\s+)?(?:create|write|add|make)\s+(?:a\s+)?note[.!?]*$/i,
    ],
  },
  {
    action: "CREATE_NOTE",
    searchCapture: true,
    patterns: [
      /(?:create|write|add|make)\s+(?:a\s+)?note(?:\s+about|\s+saying)?\s+(.+)/i,
      /(?:create|write|add)\s+note\s+(?:with|containing)\s+(.+)/i,
      /note\s+(?:down|about)\s+(.+)/i,
      /^note\s+(?:to\s+)?(?:myself|me)\s*:\s+(.+)/i,
      // Bengali patterns
      /(?:নোট|টিপস)\s+(?:তৈরি|লেখ|যোগ)\s+করুন\s+(.+)/,
      /(?:আমার|নিজের)\s+নোট\s+(.+)/,
    ],
  },

  // ── Edit Note ──────────────────────────────────────────────────────────
  {
    action: "EDIT_NOTE",
    searchCapture: true,
    patterns: [
      /(?:edit|update|modify)\s+(?:my\s+)?note(?:\s+(?:called|titled|named|about))?\s+(.+?)\s+to\s+(.+)/i,
      /(?:edit|update|modify)\s+(?:my\s+)?note(?:\s+to|\s+saying)?\s+(.+)/i,
      /(?:change|update)\s+note\s+(?:to|containing)\s+(.+)/i,
      /(?:নোট|টিপস)\s+(?:আপডেট|সম্পাদনা|বদল)\s+করুন\s+(.+)/,
    ],
  },

  // ── Delete Note ────────────────────────────────────────────────────
  {
    action: "DELETE_NOTE",
    patterns: [
      /(?:delete|remove|clear)\s+(?:my\s+)?(?:note|notes)(?:\s+about\s+(.+))?/i,
      // Bengali patterns
      /(?:নোট|টিপস)\s+(?:মুছুন|অপসারণ|ডিলিট)\s+করুন/,
      /আমার\s+(?:নোট|টিপস)\s+মুছে\s+দিন/,
    ],
  },

  // ── Create Task ────────────────────────────────────────────────────
  {
    action: "CREATE_TASK",
    noCapture: true,
    patterns: [
      /^(?:please\s+)?(?:create|add|make)\s+(?:a\s+)?(?:task|todo|to-do)[.!?]*$/i,
    ],
  },
  {
    action: "CREATE_TASK",
    searchCapture: true,
    patterns: [
      /(?:create|add|make|assign)\s+(?:a\s+)?(?:task|todo|to-do)(?:\s+(?:to|about|for))?\s+(.+)/i,
      /(?:create|add)\s+task\s+(?:with|containing)\s+(.+)/i,
      /^task\s+(?:to\s+)?(?:myself|me)\s*:\s+(.+)/i,
      // Bengali patterns
      /(?:কাজ|টাস্ক)\s+(?:তৈরি|যোগ)\s+করুন\s+(.+)/,
      /(?:আমার|নিজের)\s+(?:কাজ|টাস্ক)\s+(.+)/,
    ],
  },

  // ── Edit Task ──────────────────────────────────────────────────────
  {
    action: "EDIT_TASK",
    searchCapture: true,
    patterns: [
      /(?:edit|update|modify)\s+(?:my\s+)?task(?:\s+to|\s+(?:to|saying))?\s+(.+)/i,
      /(?:change|update)\s+task\s+(?:to|containing)\s+(.+)/i,
      // Bengali patterns
      /(?:কাজ|টাস্ক)\s+(?:আপডেট|সম্পাদনা|বদল)\s+করুন\s+(.+)/,
      /(.+)\s+এ\s+(?:কাজ|টাস্ক)\s+পরিবর্তন\s+করুন/,
    ],
  },

  // ── Delete Task ────────────────────────────────────────────────────
  {
    action: "DELETE_TASK",
    patterns: [
      // Not "complete my task": finishing a task must never delete it.
      /\b(?:delete|remove|clear)\s+(?:my\s+)?(?:task|tasks|todo|to-do)(?:\s+about\s+(.+))?/i,
      // Bengali patterns
      /(?:কাজ|টাস্ক)\s+(?:মুছুন|অপসারণ|ডিলিট)\s+করুন/,
    ],
  },

  // ── Add Recovery Data ──────────────────────────────────────────────
  {
    action: "ADD_RECOVERY_DATA",
    searchCapture: true,
    patterns: [
      /(?:add|save|backup)\s+(?:my\s+)?recovery\s+(?:data|information|code)(?:\s+as)?\s+(.+)/i,
      /recovery\s+(?:data|code)\s*:\s+(.+)/i,
      // Bengali patterns
      /(?:রিকভারি|ব্যাকআপ)\s+(?:কোড|ডেটা)\s+(?:সংরক্ষণ|সেভ)\s+করুন\s+(.+)/,
      /(.+)\s+রিকভারি\s+কোড\s+হিসাবে\s+সংরক্ষণ\s+করুন/,
    ],
  },

  // ── Update Language Settings ──────────────────────────────────────────
  {
    action: "UPDATE_LANGUAGE_SETTINGS",
    searchCapture: true,
    patterns: [
      /(?:change|set|update)\s+(?:my\s+)?(?:language|lang)\s+(?:to|as)\s+(.+)/i,
      /set\s+language\s+preference\s+(?:to|as)\s+(.+)/i,
      /\bprefer\s+(?:to\s+use\s+)?(bangla|bengali|english|বাংলা|ইংরেজি)(?:\s+language)?/i,
      // Bengali patterns for language settings
      /(?:ভাষা|লাঙ্গুয়েজ)\s+(?:বদল|পরিবর্তন|সেট)\s+করুন\s+(?:থেকে|পর্যন্ত)?\s+(.+)/,
      /(?:আমার\s+)?ভাষা\s+(.+)\s+করুন/,
    ],
  },

  // Original patterns follow
  // ── Video Call ─────────────────────────────────────────────────────────────
  {
    action: "VIDEO_CALL",
    noCapture: true,
    patterns: [
      /^(?:please\s+)?(?:start\s+)?(?:a\s+)?video\s+call(?:\s+please)?[.!?]*$/i,
    ],
  },
  {
    action: "VIDEO_CALL",
    patterns: [
      /video\s+call\s+(.+)/i,
      /call\s+(.+?)\s+(?:via|on|using)\s+video/i,
      /facetime\s+(.+)/i,
      /start\s+(?:a\s+)?video\s+(?:call|chat)\s+(?:with\s+)?(.+)/i,
      /video\s+chat\s+(?:with\s+)?(.+)/i,
    ],
  },

  // ── Audio Call ─────────────────────────────────────────────────────────────
  {
    action: "AUDIO_CALL",
    noCapture: true,
    patterns: [
      /^(?:please\s+)?(?:make\s+)?(?:a\s+)?(?:phone\s+|voice\s+|audio\s+)?call(?:\s+(?:someone|a connect))?[.!?]*$/i,
    ],
  },
  {
    action: "AUDIO_CALL",
    patterns: [
      /(?:voice|audio|phone)\s+call\s+(.+)/i,
      /call\s+(.+?)\s+(?:via|on|using)\s+(?:voice|audio|phone)/i,
      /^ring\s+(.+)/i,
      /(?:make|start|place)\s+(?:a\s+)?call\s+(?:to\s+)?(.+)/i,
      /^call\s+(.+)/i, // anchored: prevents mid-sentence “to call” matches
    ],
  },

  // ── Send Message ─────────────────────────────────────────────────────────────
  {
    action: "SEND_MESSAGE",
    noCapture: true,
    patterns: [
      /^(?:please\s+)?(?:send\s+)?(?:a\s+)?(?:message|dm|text)(?:\s+someone)?[.!?]*$/i,
    ],
  },
  {
    action: "SEND_MESSAGE",
    patterns: [
      /\b(?:send\s+(?:a\s+)?message|dm)\s+(?:to\s+)?(.+)/i,
      /^text\s+(?:to\s+)?(.+)/i,
      /^message\s+(.+)/i, // anchored: “message John” but not “a message about”
      /chat\s+with\s+(.+)/i,
      /open\s+chat\s+with\s+(.+)/i,
      /^talk\s+to\s+(.+)/i,
      /^write\s+to\s+(.+)/i,
      /start\s+(?:a\s+)?(?:chat|conversation)\s+(?:with\s+)?(.+)/i,
    ],
  },

  // ── Bump ──────────────────────────────────────────────────────────────────────────────────
  {
    action: "BUMP",
    patterns: [
      /^bump\s+(.+)/i,
      /^poke\s+(.+)/i,
      /^nudge\s+(.+)/i,
      /send\s+(?:a\s+)?bump\s+(?:to\s+)?(.+)/i,
    ],
  },

  // ── Create Ludo with named connects (before generic invite/create) ──────────
  {
    action: "CREATE_LUDO",
    patterns: [
      /(?:create|start|new|begin|open|launch)\s+(?:a\s+)?ludo(?:\s+game)?\s+(?:with|and\s+invite)\s+(.+)/i,
      /(?:invite|send\s+(?:an?\s+)?invitation\s+to)\s+(.+?)\s+and\s+(?:start|create|play)\s+(?:a\s+)?ludo(?:\s+game)?/i,
    ],
  },

  // ── Invite to Ludo ─────────────────────────────────────────────────────────
  {
    action: "INVITE_LUDO",
    patterns: [
      /invite\s+(.+?)\s+to\s+(?:a?\s*)?ludo/i,
      /play\s+ludo\s+with\s+(.+)/i,
      /ludo\s+(?:with|and)\s+(.+)/i,
      /(?:invite|send\s+(?:an?\s+)?invitation\s+to)\s+(.+?)\s+to\s+(?:play\s+)?ludo/i,
      /(?:ask|tell)\s+(.+?)\s+to\s+(?:play\s+)?ludo/i,
    ],
  },

  // ── Invite to Chess ────────────────────────────────────────────────────────
  {
    action: "INVITE_CHESS",
    patterns: [
      /invite\s+(.+?)\s+to\s+(?:a?\s*)?chess/i,
      /play\s+chess\s+with\s+(.+)/i,
      /chess\s+(?:with|and)\s+(.+)/i,
      /(?:ask|tell)\s+(.+?)\s+to\s+(?:play\s+)?chess/i,
    ],
  },

  // ── Carrom: invite a connect, or just open it ──────────────────────────────
  {
    action: "INVITE_CARROM",
    patterns: [
      carromPattern("(?:ask|tell|challenge)\\s+(.+?)\\s+to\\s+(?:play\\s+)?(?:a\\s+(?:game\\s+of\\s+)?)?CARROM"),
      carromPattern("(?:create|start|new|begin|open|launch|play)\\s+(?:a\\s+)?(?:game\\s+of\\s+)?CARROM(?:\\s+game)?\\s+(?:with|and\\s+invite)\\s+(.+)"),
      carromPattern("^CARROM\\s+with\\s+(.+)"),
    ],
  },
  {
    action: "CREATE_CARROM",
    noCapture: true,
    patterns: [
      carromPattern("^(?:create|start|new|begin|open|launch)\\s+(?:a\\s+)?(?:new\\s+)?(?:game\\s+of\\s+)?CARROM\\b"),
      // “play carrom highlights” is a video search.
      carromPattern("^(?:play\\s+(?:a\\s+game\\s+of\\s+)?CARROM(?:\\s+game)?|CARROM\\s+game)[\\s.!]*$"),
    ],
  },

  // ── Create Ludo ────────────────────────────────────────────────────────────
  {
    action: "CREATE_LUDO",
    noCapture: true,
    patterns: [
      /(?:create|start|new|begin|open|launch)\s+(?:a\s+)?ludo(?:\s+game)?/i,
      /^ludo\s+game$/i,
      /^play\s+ludo$/i,
      /^open\s+ludo$/i,
    ],
  },

  {
    action: "DELETE_POST",
    searchCapture: true,
    patterns: [
      /(?:delete|remove)\s+(?:my\s+)?(?:latest\s+|last\s+|recent\s+)?post(?:\s+(?:about|saying|with))?\s*(.*)/i,
      /(?:পোস্ট)\s+(?:মুছুন|ডিলিট)/,
    ],
  },
  {
    action: "DOWNLOAD_YOUTUBE",
    searchCapture: true,
    patterns: [
      /download\s+(?:this\s+|that\s+|the\s+)?(?:youtube\s+)?(?:video|audio|mp3|song|clip|track)\s*(.*)/i,
      /(?:download|save)\s+(?:from\s+)?youtube\s*(.*)/i,
      /youtube\s+download\s*(.*)/i,
      /(?:download|save)\s+((?:https?:\/\/)?(?:www\.)?(?:youtube\.com|youtu\.be)\S*)/i,
      /(?:download|save)\s+(.+?)\s+(?:from|on)\s+youtube/i,
      /^(?:download)\s+(?:me\s+)?(.+)/i,
      /(?:ডাউনলোড).*(youtu\S*)/i,
    ],
  },
  {
    action: "OPEN_VIDEO_PLAYER",
    searchCapture: true,
    patterns: [
      /(?:open|start|play)\s+(?:the\s+)?(?:video|media)\s+player(?:\s+(?:with|and play))?\s*(.*)/i,
      /^(?:video|media)\s+player$/i,
    ],
  },
  {
    action: "CREATE_EVENT",
    searchCapture: true,
    patterns: [
      /(?:add|create|schedule|make)\s+(?:an?\s+)?(?:event|calendar(?:\s+event)?|appointment|meeting)\s*(?:for|on|at|called)?\s*(.+)/i,
      /(?:calendar)\s+(?:add|event)\s+(.+)/i,
    ],
  },
  {
    action: "EDIT_EVENT",
    searchCapture: true,
    patterns: [
      /(?:edit|update|change)\s+(?:my\s+)?(?:event|calendar event|appointment)(?:\s+(?:called|named))?\s+(.+?)(?:\s+to\s+(.+))?$/i,
    ],
  },
  {
    action: "DELETE_EVENT",
    searchCapture: true,
    patterns: [
      /(?:delete|remove|cancel)\s+(?:my\s+)?(?:event|appointment|meeting)(?:\s+(?:called|named|about))?\s*(.*)/i,
    ],
  },
  {
    action: "UPDATE_SETTINGS",
    searchCapture: true,
    patterns: [
      /(?:set|change|switch|turn(?:\s+on)?|update)\s+(?:to\s+)?(?:dark|light|default)\s+(?:mode|theme)/i,
      /(?:enable|disable|turn\s+on|turn\s+off|mute|unmute)\s+(?:my\s+)?(?:email\s+)?(?:notifications?|location(?:\s+sharing)?)/i,
      /(?:hide|share|stop sharing|show)\s+(?:my\s+)?location/i,
      /(?:make\s+)?(?:my\s+)?posts?\s+(?:public|private|only\s+me|connects?\s+only|connects of connects)/i,
      /(?:set|change|update)\s+(?:my\s+)?(?:posts?|post visibility|privacy)\s+(?:to\s+)?(?:public|private|only\s+me|connects?\s+only)/i,
      /(?:who can (?:see my posts|send (?:me )?(?:a )?connect request|post on my timeline))\s*(.*)/i,
      /(?:hide|show|enable|disable|turn\s+on|turn\s+off)\s+(?:the\s+)?(?:typing(?:\s+indicator)?|face mode|emotion sharing|share(?:ing)? (?:my )?emotions?)/i,
      /(?:set|change|update)\s+(?:my\s+)?ringtone(?:\s+to)?\s*(.*)/i,
      /(?:set|change|update|edit)\s+(?:my\s+)?(?:nickname|nick name|display name|bangla name|bengali name|username|user name|first name|surname|last name|present address|permanent address)\s*(.*)/i,
      /(?:turn\s+off|disable|mute)\s+(?:my\s+)?(?:message|post|story|watch|connect request)\s+notifications?/i,
      /(?:update|change)\s+(?:my\s+)?settings(?:\s+to|\s+for)?\s*(.*)/i,
      /(?:open)\s+(?:my\s+)?settings\s+(?:to|for)\s+(.+)/i,
    ],
  },
  {
    action: "LOG_HEALTH",
    searchCapture: true,
    patterns: [
      /\b(?:log|record|track|add)\s+(?:my\s+)?(?:weight|meal|calories|workout|exercise)\b\s*(.*)/i,
      /\b(?:i\s+weigh|weight\s+is|i\s+ate)\s+(.+)/i,
      /(?:health|fitness)\s+(?:log|track)\s*(.*)/i,
    ],
  },
  {
    action: "LOG_RECOVERY",
    searchCapture: true,
    patterns: [
      /(?:log|record)\s+(?:a\s+)?(?:craving|urge|days?\s+clean)\s*(.*)/i,
      /(?:i(?:'m| am)\s+)?(\d+)\s+days?\s+(?:clean|sober)/i,
      /(?:recovery|rehab)\s+(?:log|update)\s*(.*)/i,
    ],
  },
  {
    action: "RECOVERY_SUPPORT",
    noCapture: true,
    patterns: [
      /(?:need|want|give me)\s+(?:recovery\s+)?support/i,
      /(?:help|support)\s+(?:me\s+)?(?:with\s+)?(?:recovery|craving|rehab|relapse)/i,
      /(?:open|go to)\s+(?:rehab|recovery)/i,
    ],
  },

  // ── Search YouTube ───────────────────────────────────────────────────────
  {
    action: "SEARCH_YOUTUBE",
    searchCapture: true,
    patterns: [
      /^search\s+(?:on\s+|for\s+)?youtube(?:\s+for)?\s+(.+)/i,
      /^youtube\s+search\s+(?:for\s+)?(.+)/i,
      /^(?:search|find|look\s+(?:for|up)|show(?:\s+me)?)\s+(.+?)\s+on\s+youtube/i,
      /^find\s+(?:a\s+)?youtube\s+video(?:s)?\s+(?:about|of|for|on)?\s*(.+)/i,
      /^(?:search|find)\s+youtube\s+(?:videos?\s+)?(?:for\s+|about\s+)?(.+)/i,
    ],
  },

  // ── Search / Play Video ──────────────────────────────────────────────────
  // ALL patterns anchored to ^ so mid-sentence keywords like
  // “create note to play football” never trigger a video search.
  // “play ludo” is caught by CREATE_LUDO earlier, so “play <other>” safely
  // reaches here as a video search.
  {
    action: "SEARCH_VIDEO",
    searchCapture: true,
    patterns: [
      /^play\s+(.+?)\s+(?:from|on|in)\s+(?:watch|video(?:s)?)/i, // "play X from watch"
      /^play\s+(.+)/i, // "play X"
      /^watch\s+(.+?(?:video|movie|film|clip|episode))/i, // "watch X video"
      /^(?:i\s+(?:want|wanna|would\s+like)\s+to\s+(?:play|watch))\s+(.+)/i, // "i want to play X"
      /^find\s+(?:a\s+)?video(?:s)?\s+(?:about|of|for|on)\s+(.+)/i,
      /^search\s+(?:for\s+)?(?:a\s+)?video(?:s)?(?:\s+(?:about|of|for|on))?\s+(.+)/i,
      /^show\s+(?:me\s+)?(?:a\s+)?video(?:s)?\s+(?:about|of|for|on)\s+(.+)/i,
      /^look\s+(?:for|up)\s+(.+?)\s+video(?:s)?/i,
    ],
  },

  // ── Block / Unblock ──────────────────────────────────────────────────────────────────
  { action: "BLOCK", patterns: [/^block\s+(.+)/i] },
  { action: "UNBLOCK", patterns: [/^unblock\s+(.+)/i] },

  // ── View Profile (pure, no sub-page) ──────────────────────────────────────
  // Requires possessive 's so "view my profile" goes to the static route map
  // (MY_PROFILE) instead of treating "my" as a connect name.
  {
    action: "VIEW_PROFILE",
    patterns: [
      /(?:view|see|check|open|show)\s+(.+?)'s\s+profile/i,
      /(?:view|see|open|show)\s+profile\s+(?:of|for)\s+(.+)/i,
      /(?:find(?:\s+me)?|search(?:\s+for)?|look\s+up)\s+(.+?)(?:'s)?\s+profile/i,
    ],
  },

  {
    action: "SEARCH_USERS",
    searchCapture: true,
    patterns: [
      /^(?:search|find|look\s+up)\s+(?:for\s+)?(?:a\s+)?(?:user|people|person|profiles?)\s+(?:named\s+|called\s+)?(.+)/i,
      /^(?:search|find)\s+(?:people|users)\s+named\s+(.+)/i,
    ],
  },

  // ── Get Location ──────────────────────────────────────────────────────────────────
  {
    action: "GET_LOCATION",
    patterns: [
      // "where is Rahim now": a plain "where is X" is usually a place.
      /\bwhere\s+is\s+(.+?)\s+(?:now|right\s+now)[?]?$/i,
      /(?:find|get|show|check|see)\s+(.+?)'?s?\s+location/i,
      /(.+?)'?s?\s+location/i,
      // Removed the too-broad /(?:locate|find)\s+(.+)/i — "find a restaurant" would fire
    ],
  },

  // ── Get Bio / VIO ───────────────────────────────────────────────────────────────
  {
    action: "GET_BIO",
    patterns: [
      /what\s+is\s+(?:the\s+)?(?:vio|bio|biography|description)\s+(?:of|for)\s+(.+)/i,
      /(?:vio|bio|biography|description)\s+(?:of|for)\s+(.+)/i,
      /(?:what\s+is|what's|tell\s+me|get|show|see)\s+(.+?)'?s?\s+(?:vio|bio|biography|about|description)/i,
    ],
  },

  // ── Add Connect ─────────────────────────────────────────────────────────────
  {
    action: "ADD_CONNECT",
    patterns: [
      /(?:add|send)\s+(?:a\s+)?connect\s+(?:request\s+(?:to\s+)?)?(.+)/i,
      /add\s+(.+?)\s+as\s+(?:a\s+)?connect/i,
      /(?:send|make)\s+(.+?)\s+(?:a\s+)?connect\s+request/i,
      /connect\s+request\s+to\s+(.+)/i,
    ],
  },

  // ── Unfriend ───────────────────────────────────────────────────────────────
  {
    action: "UNFRIEND",
    patterns: [
      /unfriend\s+(.+)/i,
      /remove\s+(.+?)\s+(?:from\s+(?:my\s+)?connects|as\s+(?:a\s+)?connect)/i,
      /(?:delete|remove)\s+connect\s+(.+)/i,
    ],
  },

  // ── List Connects ───────────────────────────────────────────────────────────
  {
    action: "LIST_CONNECTS",
    noCapture: true,
    patterns: [
      /(?:list|show|see|view|display)\s+(?:my\s+)?connects/i,
      /who\s+(?:are\s+)?my\s+connects/i,
    ],
  },

  // ── Open Messages ──────────────────────────────────────────────────────────
  {
    action: "OPEN_MESSAGES",
    noCapture: true,
    patterns: [
      /(?:open|go\s+to|show|navigate\s+to)\s+(?:my\s+)?messages?(?:\s+page)?/i,
      /messages?\s+(?:page|inbox)/i,
      /^inbox$/i,
    ],
  },

  // ── Open Connects ───────────────────────────────────────────────────────────
  {
    action: "OPEN_CONNECTS",
    noCapture: true,
    patterns: [
      /(?:open|go\s+to|show|navigate\s+to)\s+(?:the\s+)?connects?\s+page/i,
      /^connects?\s+page$/i,
    ],
  },
];

// ── Helpers ────────────────────────────────────────────────────────────────────

/**
 * Find a static route by matching against STATIC_ROUTE_MAP keywords.
 * @param {string} query – lowercased destination string from user message
 * @returns {{ route: string, label: string }|null}
 */
export const findStaticRoute = (query) => {
  const q = query.toLowerCase().trim().replace(/\s+/g, " ");
  // Try exact match first, then prefix match (longest key wins)
  let bestMatch = null;
  let bestLength = 0;

  for (const entry of STATIC_ROUTE_MAP) {
    for (const key of entry.keys) {
      if (q === key && key.length > bestLength) {
        bestMatch = entry;
        bestLength = key.length;
      }
    }
  }
  if (bestMatch) return { route: bestMatch.route, label: bestMatch.label };

  // Partial / "contains" pass.
  // The key must cover at least 60 % of the query length to avoid accidental
  // matches like "connects" (7) hitting "atik connects" (12) → 58 % < 60 %.
  for (const entry of STATIC_ROUTE_MAP) {
    for (const key of entry.keys) {
      if (q.includes(key) && key.length > bestLength) {
        const ratio = key.length / q.length;
        if (ratio >= 0.6) {
          bestMatch = entry;
          bestLength = key.length;
        }
      }
    }
  }
  return bestMatch ? { route: bestMatch.route, label: bestMatch.label } : null;
};

/**
 * Try to detect a "go to <X>'s <sub-page>" intent for a connect profile.
 * Returns { targetName, subPath, subLabel } or null.
 */
const detectProfileSubNav = (message) => {
  for (const { regex, subPath, subLabel } of PROFILE_SUB_PATTERNS) {
    const m = message.match(regex);
    if (m && m[1]) {
      const raw = m[1]
        .trim()
        .replace(/[?.!,;:]+$/, "")
        .trim();
      if (!raw) continue;

      // Reject pronouns, articles, and navigation verbs — they're not names
      if (NON_NAME_WORDS.has(raw.toLowerCase())) continue;

      // Reject multi-word phrases that start with a navigation verb
      // e.g. "go to my", "open the", "view the" — static route leaked through
      if (
        /^(?:go\s+(?:to\s+)?|open\s+|show\s+|view\s+|see\s+|navigate\s+(?:to\s+)?|take\s+me\s+(?:to\s+)?)/i.test(
          raw,
        )
      )
        continue;

      return { targetName: raw, subPath, subLabel };
    }
  }
  return null;
};

// ── Main parser ────────────────────────────────────────────────────────────────

// Invited by no name: everyone, my connects.
const ANYONE =
  /^(?:(?:invite\s+)?(?:my\s+)?connects?|everyone|all(?:\s+connects?)?)$/i;

const parseCombinedGameIntent = (message) => {
  const patterns = [
    {
      action: "CREATE_LUDO",
      regex:
        /(?:invite|send\s+(?:an?\s+)?invitation\s+to)\s+(.+?)\s+and\s+(?:start|create|play)\s+(?:a\s+)?ludo(?:\s+game)?/i,
    },
    {
      action: "INVITE_LUDO",
      regex:
        /(?:invite|send\s+(?:an?\s+)?invitation\s+to)\s+(.+?)\s+to\s+(?:play\s+)?ludo(?:\s+game)?/i,
    },
    {
      action: "INVITE_CARROM",
      regex: carromPattern(
        "(?:invite|send\\s+(?:an?\\s+)?invitation\\s+to)\\s+(.+?)\\s+(?:(?:to|for)\\s+(?:play\\s+)?|and\\s+(?:start|create|play)\\s+)(?:a\\s+(?:game\\s+of\\s+)?)?CARROM",
      ),
    },
    ...PARLOR_AGENT.map((game) => ({
      action: `INVITE_${game.id}`,
      regex: parlorPattern(
        game,
        "(?:invite|send\\s+(?:an?\\s+)?invitation\\s+to)\\s+(.+?)\\s+(?:(?:to|for)\\s+(?:play\\s+)?|and\\s+(?:start|create|play)\\s+)(?:a\\s+(?:game\\s+of\\s+)?)?GAME",
      ),
    })),
  ];
  for (const { action, regex } of patterns) {
    const match = message.match(regex);
    if (!match) continue;
    const targetName = cleanCapturedSegment(match[1]);
    // Carrom is for two: without one name it only opens.
    const open = (action === "INVITE_CARROM" || PARLOR_INVITE_ACTIONS.includes(action)) && ANYONE.test(targetName);
    return {
      action: open ? action.replace("INVITE_", "CREATE_") : action,
      targetName: open ? null : targetName,
      messageText: null,
      searchQuery: null,
      targetRoute: null,
      subPath: null,
      label: null,
      params: {},
    };
  }
  return null;
};

/**
 * Parse a user message to detect an actionable intent.
 * @param {string} message
 * @returns {{ action: string, targetName: string|null, targetRoute: string|null,
 *             subPath: string|null, label: string|null, params: object }|null}
 */
const parseIntentOnce = (trimmed) => {
  const lower = trimmed.toLowerCase();
  if (/\b(fitness|nutrition|health)\b/.test(lower)) {
    if (/\b(recommend|suggest|food|eat)\b/.test(lower)) {
      return { action: "FITNESS_RECOMMENDATIONS", params: {}, sourceText: trimmed };
    }
    if (/\b(progress|summary|report)\b/.test(lower)) {
      const period = lower.includes("monthly") ? "monthly" : lower.includes("weekly") ? "weekly" : "daily";
      return { action: "FITNESS_PROGRESS", params: { period }, sourceText: trimmed };
    }
    if (/\b(coach|advice|ask)\b/.test(lower)) {
      return { action: "ASK_FITNESS_COACH", params: { question: trimmed }, sourceText: trimmed };
    }
    if (/\bweight\b/.test(lower)) {
      const match = trimmed.match(/(\d+(?:\.\d+)?)\s*(?:kg|kilograms?)/i);
      return { action: "LOG_FITNESS_WEIGHT", params: { weightKg: match?.[1] }, sourceText: trimmed };
    }
    if (/\b(meal|ate|eaten|log food)\b/.test(lower)) {
      return { action: "LOG_FITNESS_MEAL", params: {}, sourceText: trimmed };
    }
    // Only the page itself: "health benefits of mango" is a question.
    if (
      /^(?:(?:open|show|view|see|check|go\s+to)\s+)?(?:me\s+)?(?:my\s+|the\s+)?(?:fitness|nutrition|health)(?:\s+(?:dashboard|data|page|stats|summary))?[.!]*$/.test(lower)
    ) {
      return { action: "FITNESS_DASHBOARD", params: {}, sourceText: trimmed };
    }
  }
  const combinedGameIntent = parseCombinedGameIntent(trimmed);
  if (combinedGameIntent) {
    return combinedGameIntent;
  }

  const directSendMessageIntent = parseDirectSendMessageIntent(trimmed);
  if (directSendMessageIntent) {
    return directSendMessageIntent;
  }

  // ── 1. Try primary action intents ─────────────────────────────────────────
  // ── 1. Try primary action intents ────────────────────────────────────────────────────────────
  for (const {
    action,
    patterns,
    noCapture,
    searchCapture,
  } of INTENT_PATTERNS) {
    for (const pattern of patterns) {
      const match = trimmed.match(pattern);
      if (match) {
        // SEARCH_VIDEO: capture group is a search query, not a connect name
        if (searchCapture && match[1]) {
          const searchQuery = match[1]
            .trim()
            .replace(/[?.!,;:]+$/, "")
            .replace(/\s+(please|for\s+me|now)$/i, "")
            .trim();
          return {
            action,
            targetName: null,
            messageText: match[2]
              ? match[2]
                  .trim()
                  .replace(/[?.!,;:]+$/, "")
                  .trim()
              : null,
            searchQuery: searchQuery || null,
            targetRoute: null,
            subPath: null,
            label: null,
            params: {},
          };
        }

        let targetName = null;
        if (!noCapture && match[1]) {
          targetName = match[1]
            .trim()
            .replace(/[?.!,;:]+$/, "")
            .replace(/\s+(now|please|for\s+me)$/i, "")
            .trim();
          if (action === "ADD_CONNECT" && targetName) {
            targetName = targetName.replace(/^(?:to|for)\s+/i, "").trim();
          }
          if (
            targetName &&
            (action === "VIEW_PROFILE" ||
              action === "NAVIGATE_PROFILE" ||
              action === "ADD_CONNECT" ||
              action === "GET_BIO") &&
            NON_NAME_WORDS.has(targetName.toLowerCase())
          ) {
            targetName = null;
            continue;
          }
          if (!targetName) targetName = null;
        }
        if (
          ["INVITE_LUDO", "CREATE_LUDO", "INVITE_CARROM", ...PARLOR_INVITE_ACTIONS].includes(action) &&
          targetName &&
          ANYONE.test(targetName)
        ) {
          return {
            action: action === "INVITE_LUDO" || action === "CREATE_LUDO" ? "CREATE_LUDO" : action.replace("INVITE_", "CREATE_"),
            targetName: null,
            messageText: null,
            searchQuery: null,
            targetRoute: null,
            subPath: null,
            label: null,
            params: {},
          };
        }
        if (action === "SEND_MESSAGE" && targetName) {
          const promoted = parseDirectSendMessageIntent(
            `message ${targetName}`,
          );
          if (promoted?.messageText) {
            return promoted;
          }
        }
        return {
          action,
          targetName,
          messageText: null,
          searchQuery: null,
          targetRoute: null,
          subPath: null,
          label: null,
          params: {},
        };
      }
    }
  }

  // ── 2. Try navigation intents (static route matching) — BEFORE profile nav ─
  // This ensures "go to my profile", "go to settings" etc. are never mistaken
  // for connect-profile navigation.
  for (const navPattern of NAV_PATTERNS) {
    const match = trimmed.match(navPattern);
    if (match && match[1]) {
      const destination = match[1]
        .trim()
        .replace(/[?.!,;:]+$/, "")
        .trim();
      const routeEntry = findStaticRoute(destination);
      if (routeEntry) {
        return {
          action: "NAVIGATE",
          targetName: null,
          messageText: null,
          targetRoute: routeEntry.route,
          subPath: null,
          label: routeEntry.label,
          params: {},
        };
      }
    }
  }

  // ── 3. Try bare destination (no "go to" prefix) ───────────────────────────
  const routeEntry = findStaticRoute(trimmed);
  if (routeEntry) {
    return {
      action: "NAVIGATE",
      targetName: null,
      messageText: null,
      targetRoute: routeEntry.route,
      subPath: null,
      label: routeEntry.label,
      params: {},
    };
  }

  // ── 4. Try "[connect]'s [sub-page]" profile navigation — AFTER static routes ─
  // Only reaches here if the message didn't match any known static route.
  const profileSubNav = detectProfileSubNav(trimmed);
  if (profileSubNav && profileSubNav.targetName) {
    return {
      action: "NAVIGATE_PROFILE",
      targetName: profileSubNav.targetName,
      messageText: null,
      targetRoute: null,
      subPath: profileSubNav.subPath,
      label: profileSubNav.subLabel,
      params: {},
    };
  }

  return null;
};

export const stripCommandFiller = (text = "") => {
  let next = String(text || "")
    .replace(/[\u200B-\u200D\uFEFF]/g, "")
    .trim();
  const prefix =
    /^(?:(?:please|kindly|ok(?:ay)?|hey|hi|hello)(?:\s+agent)?[,!]?\s+)+/i;
  const canYou = /^(?:can|could|would|will)\s+you(?:\s+please)?\s+/i;
  const want =
    /^(?:i(?:'d|\s+would)?\s+(?:like|want|need)(?:\s+you)?\s+to)\s+/i;
  for (let i = 0; i < 3; i += 1) {
    const before = next;
    next = next.replace(prefix, "").replace(canYou, "").replace(want, "").trim();
    if (next === before) break;
  }
  return next
    .replace(/\s+(?:please|now|for me|thanks)[.!?]*$/i, "")
    .replace(/[.!?।]+$/g, "")
    .trim();
};

const tryParseIntentText = (text) => {
  if (!text) return null;
  const direct = parseIntentOnce(text);
  if (direct) return direct;
  const banglish = normalizeBanglishCommand(text);
  if (banglish && banglish !== text) {
    const fromBanglish = parseIntentOnce(banglish);
    if (fromBanglish) return fromBanglish;
  }
  const bangla = normalizeBanglaCommand(text);
  if (bangla && bangla !== text) {
    return parseIntentOnce(bangla);
  }
  return null;
};

/**
 * Parse a user message to detect an actionable intent.
 * Tries the original text, then Banglish and Bangla rewrites.
 */
export const parseIntent = (message) => {
  if (!message || typeof message !== "string") return null;
  const trimmed = message.trim();
  if (!trimmed) return null;
  const attachSource = (parsed) =>
    parsed ? { ...parsed, sourceText: parsed.sourceText || trimmed } : null;
  const parsed = tryParseIntentText(trimmed);
  if (parsed) return attachSource(parsed);
  const stripped = stripCommandFiller(trimmed);
  if (stripped && stripped !== trimmed) {
    return attachSource(tryParseIntentText(stripped));
  }
  return null;
};

// ── Connect search ──────────────────────────────────────────────────────────────

const CONNECT_NAME_MATCH_THRESHOLD = 0.4; // Lowered to catch more matches (surnames, partial names)
const MIN_CONNECT_NAME_QUERY_LENGTH = 3;

const normalizeConnectName = (value = "") =>
  String(value)
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9\u0980-\u09FF]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();

const levenshteinDistance = (left, right) => {
  if (left === right) return 0;
  if (!left) return right.length;
  if (!right) return left.length;

  let previous = Array.from({ length: right.length + 1 }, (_, i) => i);

  for (let i = 1; i <= left.length; i += 1) {
    const current = [i];
    for (let j = 1; j <= right.length; j += 1) {
      current[j] = Math.min(
        current[j - 1] + 1,
        previous[j] + 1,
        previous[j - 1] + (left[i - 1] === right[j - 1] ? 0 : 1),
      );
    }
    previous = current;
  }

  return previous[right.length];
};

const getNameSimilarity = (query, candidate) => {
  if (!query || !candidate) return 0;
  if (query === candidate) return 1;

  const queryTokens = query.split(" ").filter(Boolean);
  const candidateTokens = candidate.split(" ").filter(Boolean);
  const candidateTokenSet = new Set(candidateTokens);
  const sharedTokens = queryTokens.filter((token) =>
    candidateTokenSet.has(token),
  ).length;
  const tokenDice =
    (2 * sharedTokens) /
    Math.max(1, queryTokens.length + candidateTokens.length);

  const containsScore =
    candidate.includes(query) || query.includes(candidate)
      ? Math.min(query.length, candidate.length) /
        Math.max(query.length, candidate.length)
      : 0;

  const editScore =
    1 -
    levenshteinDistance(query, candidate) /
      Math.max(query.length, candidate.length);

  const bestTokenEdit = Math.max(
    0,
    ...queryTokens.flatMap((queryToken) =>
      candidateTokens.map(
        (candidateToken) =>
          1 -
          levenshteinDistance(queryToken, candidateToken) /
            Math.max(queryToken.length, candidateToken.length),
      ),
    ),
  );

  return Math.max(tokenDice, containsScore, editScore, bestTokenEdit);
};

/**
 * Split a captured connect phrase into individual names.
 * "Atik and Rahima" → ["Atik", "Rahima"]. Generic "connects" → [].
 */
export const splitConnectNames = (value) => {
  const text = String(value || "")
    .trim()
    .replace(/^(?:invite\s+)?(?:my\s+)?connects?\s*(?:named\s+)?/i, "")
    .replace(/\s+(?:please|now)$/i, "")
    .trim();
  if (
    !text ||
    /^(?:(?:my\s+)?connects?|everyone|all(?:\s+connects?)?)$/i.test(text)
  ) {
    return [];
  }
  return text
    .split(/\s*(?:,|&|\/|\band\b|\bআর\b|\bএবং\b)\s+/i)
    .map((part) => part.replace(/^[\s.]+|[\s.]+$/g, "").trim())
    .filter(
      (part) =>
        part && !/^(?:(?:my\s+)?connects?|everyone|all)$/i.test(part),
    );
};

/**
 * Search a connect list by name (partial / full / nickname).
 * @param {Array} connects  – myProfile.connects array
 * @param {string} query
 * @returns {Array} – sorted: exact matches first, then partial
 */
export const searchConnectsByName = (connects, query) => {
  if (!connects || !Array.isArray(connects) || !query) return [];

  const normalizedQuery = normalizeConnectName(query);
  const queryCharacterCount = normalizedQuery.replace(/\s/g, "").length;
  if (queryCharacterCount < MIN_CONNECT_NAME_QUERY_LENGTH) return [];

  const matches = [];
  const queryTokens = normalizedQuery.split(/\s+/).filter(Boolean);

  for (const connect of connects) {
    if (!connect) continue;

    const firstName = connect.user?.firstName || connect.firstName || "";
    const surname = connect.user?.surname || connect.surname || "";
    const displayName = connect.user?.displayName || connect.displayName || "";
    const nickname = connect.user?.nickname || connect.nickname || "";
    const banglaName = connect.banglaName || "";
    const username = connect.user?.username || connect.username || "";
    const composedFullName = `${firstName} ${surname}`.trim();

    // Primary fields for 3+ character matching: Name, DisplayName, Nickname, BanglaName
    const primaryFields = [
      firstName,
      surname,
      composedFullName,
      displayName,
      nickname,
      banglaName,
      username,
      connect.name,
      connect.user?.name,
      connect.fullName,
      connect.user?.fullName,
    ];

    const candidateNames = primaryFields
      .map(normalizeConnectName)
      .filter(Boolean);

    // Calculate best match score
    let bestScore = 0;

    // Check each candidate name
    for (const candidate of candidateNames) {
      // Exact match: highest priority (full string match)
      if (candidate === normalizedQuery) {
        bestScore = Math.max(bestScore, 1.0);
        continue;
      }

      // For single-word queries, prioritize exact token matches first
      if (queryTokens.length === 1) {
        const queryToken = queryTokens[0];
        const candidateTokens = candidate.split(/\s+/).filter(Boolean);

        // Exact token match - highest priority for single words
        for (const token of candidateTokens) {
          if (token === queryToken) {
            bestScore = Math.max(bestScore, 1.0);
            break;
          }
        }

        // Only if no exact token match, check partial token matches
        if (bestScore < 1.0) {
          for (const token of candidateTokens) {
            // Token starts with query (e.g., "atik" matches "atik*")
            // But prevent "atik" matching "akter" by requiring at least 80% match
            if (token.startsWith(queryToken)) {
              const matchRatio = queryToken.length / token.length;
              if (matchRatio >= 0.8) {
                bestScore = Math.max(bestScore, 0.98);
                break;
              }
            }
            // DO NOT do substring matching if tokens have different lengths by more than 1
            // This prevents "atik" from matching "akter"
            // Only allow substring match if they're almost the same length
            if (
              token.includes(queryToken) &&
              Math.abs(token.length - queryToken.length) <= 1
            ) {
              // Exact match length: high score
              if (token.length === queryToken.length) {
                bestScore = Math.max(bestScore, 0.98);
              } else {
                // Very close match: medium score
                bestScore = Math.max(bestScore, 0.9);
              }
            }
          }
        }
      } else {
        // Multi-word query: check for substring match in full name
        if (candidate.includes(normalizedQuery)) {
          bestScore = Math.max(bestScore, 0.99);
          continue;
        }

        // Check token-by-token matching for multi-word queries
        const candidateTokens = candidate.split(/\s+/).filter(Boolean);
        let tokenMatches = 0;
        for (const queryToken of queryTokens) {
          if (candidateTokens.some((t) => t === queryToken)) {
            tokenMatches++;
          }
        }
        if (tokenMatches > 0) {
          const tokenMatchScore =
            0.85 + (tokenMatches / queryTokens.length) * 0.1;
          bestScore = Math.max(bestScore, tokenMatchScore);
        }
      }

      // Use similarity algorithm only as fallback if no good matches yet
      if (bestScore < 0.85) {
        const similarityScore = getNameSimilarity(normalizedQuery, candidate);
        // Only accept similarity score if it's reasonably high
        if (similarityScore >= 0.6) {
          bestScore = Math.max(bestScore, similarityScore);
        }
      }
    }

    // Lower threshold slightly for better matching
    const threshold = 0.4; // Changed from 0.5 to catch more matches
    if (bestScore >= threshold) {
      matches.push({ connect, score: bestScore });
    }
  }

  return matches.sort((a, b) => b.score - a.score).map(({ connect }) => connect);
};

/**
 * Get a display name for a connect profile object.
 */
export const getConnectDisplayName = (connect) => {
  if (!connect) return "Unknown";
  if (connect.fullName) return connect.fullName;
  if (connect.user?.fullName) return connect.user.fullName;
  const first = connect.user?.firstName || connect.firstName || "";
  const last = connect.user?.surname || connect.surname || "";
  const full = `${first} ${last}`.trim();
  return (
    full ||
    connect.username ||
    connect.displayName ||
    connect.user?.displayName ||
    connect.nickname ||
    connect.user?.nickname ||
    connect.name ||
    connect.user?.name ||
    connect.username ||
    connect.user?.username ||
    "Unknown"
  );
};

const agentIntentParser = {
  parseIntent,
  stripCommandFiller,
  searchConnectsByName,
  getConnectDisplayName,
  CONNECT_REQUIRED_ACTIONS,
  NO_CONNECT_ACTIONS,
  DIRECTORY_LOOKUP_ACTIONS,
};

export default agentIntentParser;
