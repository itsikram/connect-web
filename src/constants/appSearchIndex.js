/**
 * Everything of Connect itself that the header search can open: screens,
 * features and single settings. People, posts and videos come from the server.
 *
 * - Menu tiles and Settings sections are taken from their own lists, so a new
 *   one can be searched at once. Other words for them go in TILE_EXTRAS and
 *   SECTION_WORDS.
 * - A single setting is `row` = the id of its row or card on the settings page
 *   (see components/setting/useSettingTarget.js, which scrolls to it).
 * - `words` are other words people type for it, in English and Bangla.
 *
 * The phone app has its own list in src/data/appSearchIndex.ts.
 */
import { BRAND_TILES } from "./menuApps";
import { MENU_SECTIONS } from "./menuSections";
import { SETTINGS_NAV } from "./settingsNav";

// Menu tile key -> a line under the name (when menuApps.js has none) and
// other words people type.
const TILE_EXTRAS = {
  messages: { hint: "Chat with people", words: "message chat chats inbox sms text conversation মেসেজ চ্যাট" },
  connects: { hint: "Your friends and people you know", words: "friend friends contacts people কানেক্ট বন্ধু" },
  "walkie-talkie": { words: "push to talk ptt radio auto join background voice" },
  // "call" is mostly about calling: Voice and video calls comes first.
  "call-recordings": { words: "record recording recorded calls audio video saved রেকর্ড কল", after: true },
  "find-friends": { hint: "Suggestions for new connects", words: "add people suggestions know বন্ধু খুঁজুন" },
  videos: { hint: "Watch videos", words: "video watch reels clips ভিডিও" },
  "video-player": { words: "music song songs audio playlist গান" },
  "saved-videos": { hint: "Watch them without internet", words: "downloads downloaded offline movies সেভ ডাউনলোড" },
  camera: { words: "photo picture selfie filter" },
  ludo: { words: "ludu play dice board games computer easy medium hard" },
  chess: { words: "play board games computer online with a friend pass and play" },
  carrom: { words: "carom karom caram striker board games play friend computer ক্যারাম" },
  chorpolice: { words: "chor police chor dakat babu thief robber chit paper game play friend computer চোর পুলিশ ডাকাত বাবু" },
  callbreak: { words: "call break callbreak cards card game taas tash spades trick bid play friend computer কল ব্রেক তাস", after: true },
  pool: { words: "8 ball eight ball pool billiard billiards snooker cue board game play friend computer পুল বিলিয়ার্ড" },
  "yt-download": { words: "yt save video mp3 mp4" },
  notes: { words: "note write memo ideas" },
  tasks: { words: "todo to-do list work plan" },
  timer: { words: "pomodoro clock stopwatch countdown study" },
  calendar: { words: "events event schedule date planner" },
  habits: { words: "streak routine daily" },
  flashcards: { words: "study learn memorize cards" },
  health: { words: "workout gym exercise diet calories weight" },
  "emotion-detector": { words: "mood face expression feeling happy sad" },
  "heart-rate": { words: "pulse bpm" },
  "blood-pressure": { words: "bp cuff systolic diastolic" },
  rehab: { words: "addiction quit smoking drugs rehab sober", private: true },
  marketplace: { hint: "Buy and sell things", words: "shop market products কেনাবেচা" },
  wallet: { hint: "Your coins", words: "money coins payment balance কয়েন টাকা" },
  "download-app": { hint: "Install Connect on your phone", words: "android iphone ios apk install mobile অ্যাপ" },
  "bug-reports": { words: "report a problem error screenshot screen record video mark fix feedback correction সমস্যা ভুল", after: true },
  settings: { words: "preferences options control" },
};

const tileItems = () =>
  MENU_SECTIONS.flatMap(({ title, items }) =>
    items.map((tile) => {
      const extra = TILE_EXTRAS[tile.key] || {};
      return {
        id: `screen:${tile.key}`,
        kind: "Screen",
        label: tile.name || tile.short,
        hint: extra.hint || tile.desc || title,
        icon: tile.icon,
        colors: tile.colors,
        url: tile.href,
        flag: tile.flag,
        private: extra.private,
        after: extra.after,
        words: [tile.short, tile.bn, extra.words].filter(Boolean).join(" "),
      };
    }),
  );

// The Menu tile shades. Only Log out is red, as a warning.
const { mid: MID, deep: DEEP, dark: DARK } = BRAND_TILES;

const screen = (id, label, hint, icon, colors, url, words, extra) => ({
  id: `screen:${id}`,
  kind: "Screen",
  label,
  hint,
  icon: `fas ${icon}`,
  colors,
  url,
  words,
  ...extra,
});

const health = (id, label, hint, icon, words) =>
  screen(`health-${id}`, label, hint, icon, DEEP, `/health/${id}`, words, { section: "Health fitness" });

// Kept off the recent searches, where anyone glancing at the screen would see it.
const recovery = (id, label, hint, icon, words) =>
  screen(`rehab-${id}`, label, hint, icon, DEEP, `/rehab/${id}`, words, { section: "Recovery", private: true });

const screenItems = (profileUrl) => [
  screen("home", "Home", "News feed", "fa-home", MID, "/", "feed news timeline posts হোম"),
  screen("menu", "Menu", "All apps", "fa-th", DARK, "/menu", "apps everything মেনু"),
  screen("stories", "Stories", "Stories from your connects", "fa-photo-video", DEEP, "/story/", "story status স্টোরি"),
  screen("requests", "Connect requests", "People who asked to connect", "fa-user-check", MID, "/connects/requests", "friend request accept pending রিকোয়েস্ট অনুরোধ"),
  screen("sent-requests", "Sent requests", "Requests you are waiting on", "fa-paper-plane", MID, "/connects/sent", "friend request pending connect"),
  // Any game's room ID works in any game's menu.
  screen("game-room", "Join a game room", "Type the room ID a friend gave you", "fa-key", MID, "/ludo-game?room", "game room id code join play ludo chess carrom chor police call break 8 ball pool রুম আইডি"),
  screen("places", "Places near you", "On the Connects page", "fa-map-marker-alt", MID, "/connects/places", "nearby map location shops restaurant hospital কাছাকাছি"),
  screen("my-profile", "My profile", "Your page, as others see it", "fa-user", MID, profileUrl(""), "me account page photo picture cover bio প্রোফাইল"),
  screen("my-about", "About me", "Your details on your profile", "fa-id-card", MID, profileUrl("about"), "bio details info profile"),
  screen("my-photos", "My photos", "On your profile", "fa-images", MID, profileUrl("images"), "pictures images album profile ছবি"),
  screen("my-videos", "My videos", "On your profile", "fa-video", MID, profileUrl("videos"), "clips profile"),
  screen("my-connects", "My connects", "Everyone you are connected with", "fa-user-friends", MID, profileUrl("connects"), "friends list profile"),

  health("meal", "Log food", "Health › meals and calories", "fa-utensils", "meal eat calorie diet nutrition breakfast lunch dinner"),
  health("workout", "Log workout", "Health › exercise", "fa-dumbbell", "exercise gym run walk training"),
  health("weight", "Log weight", "Health › weight trend", "fa-weight", "kg scale bmi"),
  health("progress", "Fitness progress", "Health › trends and insights", "fa-chart-line", "stats chart report"),
  health("reminders", "Fitness reminders", "Health › water, meals, workouts", "fa-bell", "water drink alarm"),
  health("coach", "Fitness coach", "Health › ask the AI coach", "fa-comment-dots", "ai trainer advice"),
  health("ideas", "Meal ideas", "Health › food that fits your day", "fa-lightbulb", "recipes food suggestions diet"),
  health("setup", "Fitness plan", "Health › your goal and targets", "fa-flag", "goal target calories height age"),

  recovery("sos", "Craving SOS", "Recovery › help right now", "fa-life-ring", "urge emergency"),
  recovery("checkin", "Daily check-in", "Recovery › how today went", "fa-clipboard-check", "checkin sober"),
  recovery("coach", "Recovery coach", "Recovery › talk to Sathi", "fa-comments", "sathi counseling ai"),
  recovery("plan", "Recovery plan", "Recovery › my plan", "fa-map", "triggers reasons"),
  recovery("progress", "Recovery progress", "Recovery › days and money saved", "fa-chart-line", "streak sober days"),
  recovery("help", "Get help", "Recovery › helplines", "fa-hands-helping", "helpline emergency suicide doctor"),
  recovery("settings", "Recovery settings", "Recovery › reminders and language", "fa-cog", "reminder"),

  screen("about", "About Connect", "What Connect is", "fa-info-circle", DARK, "/about", "company app help"),
  screen("privacy-policy", "Privacy policy", "How your data is used", "fa-shield-alt", DARK, "/privacy-policy", "data legal rules"),
  screen("terms", "Terms of service", "The rules of Connect", "fa-file-alt", DARK, "/terms", "legal conditions rules"),
  screen("child-safety", "Child safety", "How children are protected", "fa-hand-holding-heart", DARK, "/child-safety", "kids legal abuse report"),
];

const feature = (id, label, hint, icon, colors, action, words) => ({
  id: `feature:${id}`,
  kind: "Feature",
  label,
  hint,
  icon: `fas ${icon}`,
  colors,
  action,
  words,
});

// Things done inside a chat: they open Messages, and the hint says the rest.
const inChat = (id, label, hint, icon, words) => ({
  ...feature(id, label, hint, icon, DEEP, undefined, words),
  url: "/message",
});

// `action` names are carried out by runAppAction in HeaderLeft.js.
const FEATURE_ITEMS = [
  feature("create-post", "Create post", "Write something for your feed", "fa-pen", DEEP, "create-post", "new post write share status photo পোস্ট"),
  feature("create-story", "Add to story", "Share a photo for 24 hours", "fa-plus-circle", DEEP, "create-story", "new create story status স্টোরি"),
  feature("notifications", "Notifications", "See what is new", "fa-bell", DEEP, "notifications", "notification alerts bell নোটিফিকেশন"),
  feature("ai-agent", "AI Agent", "Ask anything, or tell it what to do", "fa-magic", DARK, "ai-agent", "assistant chatbot bot help এআই"),
  feature("ai-voice", "Ask by voice", "Talk to the AI Agent", "fa-microphone", DARK, "ai-voice", "speak talk assistant ai voice কথা"),
  feature("switch-account", "Switch account", "Or add another one", "fa-user-friends", MID, "switch-account", "accounts change login multiple second অ্যাকাউন্ট"),
  feature("logout", "Log out", "Leave this account on this device", "fa-sign-out-alt", ["#EF4444", "#B91C1C"], "logout", "logout sign out signout exit লগ আউট"),
  inChat("calls", "Voice and video calls", "Open a chat, then tap the phone or the camera", "fa-phone", "call calling ring audio phone কল"),
  inChat("call-captions", "Live captions in calls", "In a call, tap Captions to read what they say", "fa-closed-captioning", "caption captions subtitle subtitles transcript text deaf hearing call ক্যাপশন"),
  inChat("secure-message", "Secure message", "In a chat: vanishes after it's read", "fa-lock", "secret disappearing vanish private hidden"),
  inChat("shared-media", "Shared media", "Open a chat, then User info", "fa-photo-video", "photos files links sent chat"),
  inChat("person-sounds", "Sounds for one person", "Open a chat, then User info, Sounds", "fa-music", "ringtone tone custom contact message sound"),
];

const SECTION_WORDS = {
  profile: "edit details about me",
  account: "security login sign",
  privacy: "safety private hide",
  feed: "home posts",
  notification: "notification alert alerts নোটিফিকেশন",
  message: "chat message messages",
  preference: "preferences appearance language sounds",
  permissions: "allow access",
  storage: "space cache",
};

const sectionId = (to) => to.split("/").pop();

const sectionItems = () =>
  SETTINGS_NAV.map(({ to, label, hint, icon }) => ({
    id: `settings:${sectionId(to)}`,
    kind: "Settings",
    label: `${label} settings`,
    hint,
    icon: `fas ${icon}`,
    colors: DARK,
    url: to,
    words: `${SECTION_WORDS[sectionId(to)] || ""} setting সেটিংস`,
  }));

// [section, row, label, other words]
const SETTING_ROWS = [
  ["profile", "firstName", "First name", "name change নাম"],
  ["profile", "surname", "Surname", "last family name নাম"],
  ["profile", "username", "Username", "user handle id link address"],
  ["profile", "nickname", "Nickname", "nick short name"],
  ["profile", "displayName", "Display name", "comment name"],
  ["profile", "banglaName", "Name in Bangla", "bengali বাংলা নাম"],
  ["profile", "presentAddress", "Where you live now", "present address city location home ঠিকানা"],
  ["profile", "permanentAddress", "Home address", "permanent village ঠিকানা"],
  ["profile", "educationCard", "Education", "school college university degree study শিক্ষা"],
  ["profile", "workCard", "Work", "job company workplace office career কাজ চাকরি"],

  ["account", "accountsCard", "Accounts on this device", "log out all multiple switch signed in"],
  ["account", "addAccount", "Add another account", "second multiple switch new login"],
  ["account", "emailRow", "Email", "e-mail mail address change ইমেইল"],
  ["account", "passwordRow", "Password", "pass code change reset পাসওয়ার্ড"],
  ["account", "faceLogin", "Face login", "face id sign in camera recognition unlock"],
  ["account", "app-lock-toggle", "Lock Connect", "app lock fingerprint pin passcode biometric security লক"],
  ["account", "deviceCard", "Use this device's lock", "fingerprint face pin passkey biometric secure"],
  ["account", "deleteAccount", "Delete account", "remove close deactivate erase ডিলিট মুছুন"],

  ["privacy", "postVisibility", "Who can see your posts", "post visibility audience public private hide everyone only me stories videos"],
  ["privacy", "connectRequestVisibility", "Who can send you connect requests", "friend request visibility block strangers"],
  ["privacy", "isShareLocation", "Share my location", "location gps where hide map লোকেশন"],
  ["privacy", "nearbyPeople", "People nearby", "nearby near around close discover meet new popup কাছাকাছি আশেপাশে", { after: true }],
  ["privacy", "callRecordingRequests", "Call recording requests", "record recording call consent allow decline ask রেকর্ড কল", { after: true }],

  ["feed", "feedOrder", "Show posts", "feed order sort newest first best ranking recent videos watch"],
  ["feed", "feedTopics", "Topics you like", "interests interest personalise personalize"],
  ["feed", "snoozedCard", "Snoozed people", "snooze mute hide unfollow"],
  ["feed", "feedHidden", "Hidden posts", "hide unhide restore fewer videos not interested"],

  ["notification", "newMessageReceived", "New message alerts", "notification push message mute"],
  ["notification", "connectRequestReceived", "Connect request alerts", "notification push friend"],
  ["notification", "connectRequestAccepted", "Accepted request alerts", "notification push friend"],
  ["notification", "emailsCard", "Emails from Connect", "email notification unread unsubscribe stop"],
  ["notification", "otherDevices", "Stop alerts on other devices", "notification lost phone sold unregister remove"],

  ["message", "showTyping", "Show when I'm typing", "typing indicator status"],
  ["message", "shareEmotionCheck", "Face mode", "emotion expression mood share camera"],
  ["message", "chatBackground", "Chat background", "wallpaper theme picture image"],

  ["preference", "themeMode", "Theme", "dark light mode night day black white automatic appearance color colour থিম ডার্ক"],
  ["preference", "language", "Voice language", "language bangla bengali english speech typing ভাষা বাংলা"],
  ["preference", "ringTone", "Ringtone", "ring tone sound call music রিংটোন"],

  ["permissions", "perm-microphone", "Microphone permission", "mic allow blocked test voice not working মাইক্রোফোন"],
  ["permissions", "perm-camera", "Camera permission", "allow blocked test video not working ক্যামেরা"],
  ["permissions", "perm-notifications", "Notification permission", "notifications allow blocked alerts not working"],
  ["permissions", "perm-geolocation", "Location permission", "gps allow blocked"],

  ["storage", "driveCard", "Google Drive", "backup chat files cloud keep connect disconnect"],
  ["storage", "clearCache", "Clear temporary files", "cache free space stuck refresh reload slow old"],
];

const settingItems = () =>
  SETTING_ROWS.map(([section, row, label, words, extra]) => {
    const nav = SETTINGS_NAV.find(({ to }) => sectionId(to) === section);
    return {
      id: `setting:${row}`,
      kind: "Setting",
      label,
      hint: `Settings › ${nav.label}`,
      icon: `fas ${nav.icon}`,
      colors: DARK,
      url: `${nav.to}#${row}`,
      section: `${nav.label} settings`,
      words,
      after: extra?.after,
    };
  });

/**
 * The whole list for one person. `profileUrl(page)` gives the address of
 * their own profile ("" for its first page).
 */
export const buildAppSearchItems = (profileUrl) =>
  [...tileItems(), ...screenItems(profileUrl), ...FEATURE_ITEMS, ...sectionItems(), ...settingItems()].map((item) => ({
    ...item,
    type: "app",
    sublabel: item.hint,
  }));
