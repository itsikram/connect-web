import { ACCOUNT_DATA_PREFIX } from "./storageUtils";

// Some pages keep their data only in this browser, under one fixed name:
// habits, the calendar, health logs, recent searches and so on. With several
// accounts signed in that data has to follow its account. When another account
// comes into use, the previous one's entries are set aside under its id and
// the new one's are put back.
//
// Nothing here is deleted when an account logs out; it is there again when the
// same account signs in on this browser.

const OWNER_KEY = `${ACCOUNT_DATA_PREFIX}owner`;

const ACCOUNT_KEYS = new Set([
  // Written by the user and stored nowhere else
  "habitsApp",
  "calendarApp",
  "flashcardsApp",
  "connectWeightLog",
  "connectMealLog",
  "connectHealthWellness",
  "connectRehabProfile",
  "connectCravingLog",
  "connectSupportChat",
  "connectRecovery:notif",
  "blood_pressure_readings",
  "heart_rate_history",
  "heart_rate_mode",
  "emotion_face_profile",
  "emotion_accuracy_check",
  // Recovery entries waiting to be sent: they must never go out as someone else
  "connect:recovery-outbox",
  "connect:recovery-dashboard",
  "connect:recovery-language",
  "connect:recovery-checkin-reminder",
  "connect:fitness-dashboard",
  // Personal choices and history
  "headerRecentSearches",
  "appMenuOrder",
  "connect_ai_agent_settings_v1",
  "ai_agent_auto_run_actions",
  "videoPlayerCustomPlaylist",
  "videoPlayerPlaylistOrder",
  "videoPlayerPlayQueue",
  "cached_video_player_saved",
  "cached_video_player_saved_ts",
  "connect.mediaPlayer.lastPlayback",
  "connectCallCaptions",
  // What this account has already been shown
  "feed:topicsPromptDismissed",
  "lastPostId",
  "contactsData",
  "notifiedMessageIds",
  "notifiedNotificationIds",
  "lastNotificationFetchTime",
  "chess_last_setup",
  "carrom_last_setup",
  "carrom_hint_seen",
  "parlor_police_games",
  "parlor_police_setup",
  "parlor_callbreak_games",
  "parlor_callbreak_setup",
  "parlor_pool_games",
  "parlor_pool_setup",
]);
const ACCOUNT_KEY_PREFIXES = ["connect.boot.v1:", "feedBoost:"];

// Belongs to what the previous account was doing in this tab.
const SESSION_KEYS = [
  "ludo_handled_invites",
  "ludo_active_game_id",
  "chess_handled_invites",
  "chess_active_game_id",
  "carrom_handled_invites",
  "carrom_active_game_id",
  "police_handled_invites",
  "police_active_game_id",
  "callbreak_handled_invites",
  "callbreak_active_game_id",
  "pool_handled_invites",
  "pool_active_game_id",
  "__connect_recent_call_push",
];

const isAccountKey = (key) =>
  ACCOUNT_KEYS.has(key) || ACCOUNT_KEY_PREFIXES.some((prefix) => key.startsWith(prefix));

const allKeys = () => {
  const keys = [];
  for (let i = 0; i < localStorage.length; i += 1) keys.push(localStorage.key(i));
  return keys.filter(Boolean);
};

// Removed before it is written again, so a nearly full storage has the room.
const moveItem = (from, to) => {
  const value = localStorage.getItem(from);
  if (value === null) return;
  localStorage.removeItem(from);
  try {
    localStorage.setItem(to, value);
  } catch (error) {
    console.warn(`Could not keep ${from} for the other account:`, error);
  }
};

/**
 * Call when an account comes into use, before anything reads its data. Data
 * found without an owner was there before accounts could be switched and
 * belongs to whoever is signed in now.
 */
export const claimAccountData = (userId) => {
  const id = String(userId || "");
  if (!id) return false;
  try {
    const owner = localStorage.getItem(OWNER_KEY);
    if (owner === id) return false;
    if (owner) {
      const aside = `${ACCOUNT_DATA_PREFIX}${owner}::`;
      allKeys().filter(isAccountKey).forEach((key) => moveItem(key, aside + key));
      const mine = `${ACCOUNT_DATA_PREFIX}${id}::`;
      allKeys()
        .filter((key) => key.startsWith(mine))
        .forEach((key) => moveItem(key, key.slice(mine.length)));
      SESSION_KEYS.forEach((key) => sessionStorage.removeItem(key));
    }
    localStorage.setItem(OWNER_KEY, id);
    return Boolean(owner);
  } catch (error) {
    console.warn("Could not separate this account's data:", error);
    return false;
  }
};
