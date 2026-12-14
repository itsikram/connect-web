/**
 * AI Agent Action Executor
 */

import api, { invalidateGetCache } from "../../../api/api";
import socket from "../../../common/socket";
import {
  getConnectDisplayName,
  searchConnectsByName,
  splitConnectNames,
} from "./agentIntentParser";
import { sendBumpToConnect } from "../../../utils/sendBump";
import {
  extractCaptionFromText,
  isPlaceholderCaption,
  wantsDraftPost,
  wantsGeneratedPostCaption,
} from "./agentCatalog";
import { generatePostCaption } from "../../../services/geminiService";
import { getProfileSuccess } from "../../../services/actions/profileActions";
import store from "../../../store";
import { addPost, removePost } from "../../../services/actions/postActions";
import { newMessage } from "../../../services/actions/messageActions";
import { loadSettings } from "../../../services/actions/settingsActions";
import { applyThemeMode } from "../../../utils/applyThemeMode";
import CacheManager from "../../../utils/cacheManager";
import { getUserFromStorage } from "../../../utils/storageUtils";
import {
  getYtDownloadApiUrl,
  isOffline,
  normalizeServerUrl,
} from "../../../utils/offlineUtils";
import { generateGameId, emitSocket } from "../../../pages/ludo/utils/socketHelpers";
import { getRecoverySupportMessage } from "../../../utils/rehabApi";
import { isHealthAction, planHealthAction } from "./agentHealth";
import { findAgentSetting, resolveAgentSetting } from "./agentAppSettings";
import {
  applyRelationshipChange,
  normalizeRelationshipTypes,
} from "./agentRelations";
import {
  extractYouTubeUrl,
  extractMediaUrl,
  looksLikeAudioDownload,
  shouldSkipWatchPost,
  parseQualityFromText,
  stripYoutubeSearchNoise,
  parseCalendarWhen,
  stripDatePhrases,
  matchByText,
  parseSettingsPatch,
  parseProfilePatch,
  parseHealthLog,
  parseRecoveryLog,
  readJsonStorage,
  writeJsonStorage,
  emitConnectEvent,
  todayKey,
} from "./agentActionHelpers";
import { getProfilePath } from "../../../utils/profilePath";
import { getActiveCallKind, newCallChannelName } from "../../../utils/callSession";

// App languages the settings endpoint accepts (see PreferenceSetting).
const SETTING_LANGUAGE_CODES = { english: "eng", bengali: "bn" };

const CALENDAR_STORAGE_KEY = "calendarApp";
const HABITS_STORAGE_KEY = "habitsApp";
const HEALTH_WEIGHT_LOG_KEY = "connectWeightLog";
const HEALTH_MEAL_LOG_KEY = "connectMealLog";
const HEALTH_WELLNESS_KEY = "connectHealthWellness";
const REHAB_PROFILE_KEY = "connectRehabProfile";
const CRAVING_LOG_KEY = "connectCravingLog";
const SUPPORT_CHAT_KEY = "connectSupportChat";

const loadLocalList = (key) => {
  const value = readJsonStorage(key, []);
  return Array.isArray(value) ? value : [];
};

const saveLocalList = (key, items, eventName) => {
  writeJsonStorage(key, items);
  emitConnectEvent(eventName, { items });
};

const clipText = (value, max = 180) => {
  const text = String(value || "")
    .replace(/\s+/g, " ")
    .trim();
  if (!text) return "";
  return text.length <= max ? text : `${text.slice(0, max - 1)}…`;
};

const unwrapList = (payload, keys = []) => {
  if (Array.isArray(payload)) return payload;
  for (let i = 0; i < keys.length; i += 1) {
    const value = payload?.[keys[i]];
    if (Array.isArray(value)) return value;
  }
  return [];
};

const formatNamedPerson = (profile) =>
  getConnectDisplayName(profile) || profile?.username || "Unknown";

const MONGO_ID_RE = /^[a-fA-F0-9]{24}$/;

const toProfileId = (person) => {
  if (!person) return "";
  if (typeof person === "string") {
    return MONGO_ID_RE.test(person) ? person : "";
  }
  const raw =
    person._id ??
    person.id ??
    person.profileId ??
    person.profile?._id ??
    person.profile;
  if (raw && typeof raw === "object") {
    return toProfileId(raw._id ?? raw.id ?? raw.$oid);
  }
  const value = String(raw || "").trim();
  return MONGO_ID_RE.test(value) ? value : "";
};

const listHasProfileId = (list, targetId) => {
  const target = String(targetId || "");
  if (!target || !Array.isArray(list)) return false;
  return list.some((item) => String(item?._id || item?.id || item) === target);
};

const toPublicPerson = (person) => {
  if (!person) return null;
  const id = toProfileId(person);
  if (!id) return null;
  return {
    _id: id,
    fullName: person.fullName || "",
    displayName: person.displayName || "",
    nickname: person.nickname || "",
    username: person.username || "",
    banglaName: person.banglaName || "",
    profilePic: person.profilePic || "",
    bio: person.bio || "",
    user:
      person.user && typeof person.user === "object"
        ? {
            firstName: person.user.firstName || "",
            surname: person.user.surname || "",
            username: person.user.username || "",
          }
        : undefined,
  };
};

const matchProfileByName = (profiles, name) => {
  const query = String(name || "")
    .trim()
    .toLowerCase();
  if (!query || !Array.isArray(profiles)) return [];
  return profiles.filter((profile) => {
    const haystack = [
      getConnectDisplayName(profile),
      profile?.fullName,
      profile?.username,
      profile?.banglaName,
      profile?.nickname,
      profile?.user?.firstName,
      profile?.user?.surname,
      profile?.user?.username,
    ]
      .filter(Boolean)
      .join(" ")
      .toLowerCase();
    return haystack.includes(query);
  });
};

const getAccessToken = () => getUserFromStorage()?.accessToken || "";

const decodeYoutubeHtml = (value) => {
  if (!value) return "";
  if (typeof document !== "undefined") {
    const el = document.createElement("textarea");
    el.innerHTML = value;
    return el.value.trim();
  }
  return String(value)
    .replace(/&amp;/g, "&")
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .trim();
};

const mapYoutubeSearchItems = (items) =>
  (Array.isArray(items) ? items : [])
    .map((item) => {
      const videoId = item?.videoId || item?.id?.videoId;
      if (!videoId) return null;
      const snippet = item.snippet || {};
      const thumbs = snippet.thumbnails || {};
      return {
        videoId,
        title:
          item.title || decodeYoutubeHtml(snippet.title) || "Untitled",
        channelTitle:
          item.channelTitle || decodeYoutubeHtml(snippet.channelTitle) || "",
        thumbnail:
          item.thumbnail ||
          thumbs.medium?.url ||
          thumbs.high?.url ||
          thumbs.default?.url ||
          `https://i.ytimg.com/vi/${videoId}/hqdefault.jpg`,
        url: item.url || `https://www.youtube.com/watch?v=${videoId}`,
      };
    })
    .filter(Boolean);

const searchYoutubeFromClient = async (query, maxResults = 8) => {
  const apiKey = String(process.env.REACT_APP_YOUTUBE_API_KEY || "").trim();
  if (!apiKey) {
    throw new Error("YouTube search is not configured.");
  }
  const params = new URLSearchParams({
    part: "snippet",
    type: "video",
    maxResults: String(maxResults),
    q: query,
    key: apiKey,
  });
  const response = await fetch(
    `https://www.googleapis.com/youtube/v3/search?${params.toString()}`,
  );
  const data = await response.json().catch(() => ({}));
  if (!response.ok) {
    throw new Error(
      data?.error?.message || `YouTube search failed (${response.status})`,
    );
  }
  return mapYoutubeSearchItems(data.items);
};

const searchYoutubeVideos = async (query, maxResults = 8) => {
  if (isOffline()) {
    throw new Error("YouTube search needs an internet connection.");
  }
  const q = String(query || "").trim();
  if (!q) return [];
  const apiUrl = normalizeServerUrl(getYtDownloadApiUrl());
  const token = getAccessToken();
  try {
    const response = await fetch(
      `${apiUrl}/youtube/search?q=${encodeURIComponent(q)}&maxResults=${maxResults}&_ts=${Date.now()}`,
      {
        method: "GET",
        headers: {
          Accept: "application/json",
          ...(token ? { Authorization: token } : {}),
        },
        cache: "no-store",
      },
    );
    const data = await response.json().catch(() => ({}));
    if (response.ok) {
      return mapYoutubeSearchItems(data.items);
    }
    const canFallback =
      Boolean(String(process.env.REACT_APP_YOUTUBE_API_KEY || "").trim()) &&
      (data.code === "YOUTUBE_API_KEY_MISSING" ||
        response.status === 404 ||
        response.status >= 500);
    if (canFallback) {
      return searchYoutubeFromClient(q, maxResults);
    }
    throw new Error(
      data.error || data.message || `YouTube search failed (${response.status})`,
    );
  } catch (error) {
    const canFallback = Boolean(
      String(process.env.REACT_APP_YOUTUBE_API_KEY || "").trim(),
    );
    if (
      canFallback &&
      (error?.name === "TypeError" ||
        /failed to fetch|network/i.test(String(error?.message || "")))
    ) {
      return searchYoutubeFromClient(q, maxResults);
    }
    throw error;
  }
};

const youtubeSearchResultsPayload = ({
  query,
  videos,
  audioOnly = false,
  postAsWatch = true,
  quality = 2160,
}) => ({
  success: true,
  type: "video-results",
  source: "youtube",
  videos,
  query,
  audioOnly,
  defaultPostAsWatch: postAsWatch && !audioOnly,
  quality,
  message:
    videos.length > 0
      ? `Found ${videos.length} YouTube video${
          videos.length === 1 ? "" : "s"
        } for "${query}":`
      : `No YouTube videos found for "${query}".`,
});

const startYoutubeDownloadJob = async ({
  url,
  audioOnly = false,
  postAsWatch = true,
  quality = 2160,
}) => {
  if (isOffline()) {
    throw new Error("YouTube download needs an internet connection.");
  }
  const apiUrl = normalizeServerUrl(getYtDownloadApiUrl());
  const encoded = encodeURIComponent(
    String(url || "").replace("m.youtube.com", "www.youtube.com"),
  );
  const heightParam = !audioOnly && quality ? `&height=${quality}` : "";
  const watchParam = `&post_as_watch=${postAsWatch && !audioOnly ? "true" : "false"}`;
  const audioParam = audioOnly ? "&audio_only=true" : "";
  const ext = audioOnly ? "mp3" : "mp4";
  const requestUrl = `${apiUrl}/download?url=${encoded}&ext=${ext}${heightParam}&disposition=inline&link_only=true&async_job=true${watchParam}${audioParam}`;
  const token = getAccessToken();
  const response = await fetch(`${requestUrl}&_ts=${Date.now()}`, {
    method: "GET",
    headers: {
      Accept: "application/json",
      ...(token ? { Authorization: token } : {}),
    },
    cache: "no-store",
  });
  const json = await response.json().catch(() => null);
  if (!response.ok) {
    throw new Error(json?.error || json?.message || `Download failed (${response.status})`);
  }
  return json;
};

const collectLudoInvitees = ({
  connect,
  extraConnects,
  targetName,
  myProfile,
}) => {
  const list = [];
  const seen = new Set();
  const add = (profile) => {
    const id = profile?._id || profile?.id;
    if (!id) return;
    const key = String(id);
    if (seen.has(key)) return;
    seen.add(key);
    list.push(profile);
  };

  add(connect);
  (Array.isArray(extraConnects) ? extraConnects : []).forEach(add);

  const names = splitConnectNames(targetName);
  const connects = Array.isArray(myProfile?.connects) ? myProfile.connects : [];
  names.forEach((name) => {
    const matches = searchConnectsByName(connects, name);
    if (matches[0]) add(matches[0]);
  });

  return list;
};

/** Result for a call request while another call rings or runs. */
export const alreadyInCallResult = () => ({
  success: false,
  message: `You're already in ${
    getActiveCallKind() === "video" ? "a video" : "an audio"
  } call. End it first, then ask me again.`,
});

// The server hosts Ludo games: create one with the invitees' seats and open it.
const createLudoOnServer = (payload) =>
  new Promise((resolve) => {
    if (!socket?.emit) {
      resolve({ ok: false, message: "Not connected to the game server." });
      return;
    }
    const timer = setTimeout(
      () => resolve({ ok: false, message: "The game server didn't answer." }),
      10000,
    );
    socket.emit("ludo:create", payload, (result) => {
      clearTimeout(timer);
      resolve(result || { ok: false });
    });
  });

const startOnlineLudo = async ({ invitees = [], myProfile, go }) => {
  const seated = invitees.slice(0, 3);
  if (seated.length === 0) {
    go("/ludo-game", { state: { newGame: true } });
    return {
      success: true,
      message:
        "🎮 Ludo is open. Tell me who to invite and I’ll send the invitations.",
    };
  }

  const result = await createLudoOnServer({
    playerCount: seated.length + 1,
    seats: seated.map((item) => ({
      kind: "invite",
      profileId: item._id,
      name: getConnectDisplayName(item),
      avatar: item.profilePic,
    })),
    host: {
      name: myProfile?.fullName,
      avatar: myProfile?.profilePic,
      cover: myProfile?.coverPic,
    },
  });
  if (!result?.ok) {
    return {
      success: false,
      message: `Couldn't start Ludo: ${result?.message || "try again in a moment."}`,
    };
  }
  go(`/ludo-game/${encodeURIComponent(result.gameId)}`);

  const names = seated.map((item) => getConnectDisplayName(item)).filter(Boolean);
  return {
    success: true,
    message:
      names.length === 1
        ? `🎮 Ludo started and invitation sent to ${names[0]}.`
        : `🎮 Ludo started and invitations sent to ${names.join(", ")}.`,
    memory: { lastConnectName: names[0] },
  };
};

const sendGameInviteNotification = async ({
  connect,
  myProfile,
  game,
  gameId,
}) => {
  const isLudo = game === "ludo";
  await api.post("/web-notification/send-to-all-browsers", {
    profileId: connect._id,
    notificationData: {
      title: isLudo ? "Ludo Invitation" : "Chess Invitation",
      text: `${myProfile?.fullName || "A connect"} invited you to play ${isLudo ? "Ludo" : "Chess"}`,
      icon: myProfile?.profilePic,
      link: `/${isLudo ? "ludo-game" : "chess-game"}?gameId=${encodeURIComponent(gameId)}`,
      type: isLudo ? "ludo_invite" : "chess_invite",
      data: {
        gameId,
        inviterId: myProfile?._id,
        inviterName: myProfile?.fullName,
        inviterAvatar: myProfile?.profilePic,
      },
    },
  });
};

const loadQueryData = async ({
  queryType,
  searchQuery,
  targetName,
  connect,
  myProfile,
}) => {
  const type = String(queryType || "search").toLowerCase();
  const query = String(searchQuery || targetName || "").trim();

  if (type === "notes") {
    const res = await api.get("/notes");
    const notes = unwrapList(res.data, ["notes"]);
    return {
      queryType: type,
      payload: {
        notes: notes.slice(0, 20).map((note) => ({
          title: note.title,
          content: clipText(note.content, 220),
          updatedAt: note.updatedAt,
        })),
      },
      summary:
        notes.length > 0
          ? `You have ${notes.length} notes. Latest: "${clipText(notes[0].title || notes[0].content, 80)}"`
          : "You don't have any notes yet.",
    };
  }

  if (type === "tasks") {
    const res = await api.get("/tasks");
    const tasks = unwrapList(res.data, ["tasks"]);
    const open = tasks.filter((task) => !task.completed);
    return {
      queryType: type,
      payload: {
        tasks: tasks.slice(0, 25).map((task) => ({
          text: task.text,
          completed: Boolean(task.completed),
        })),
      },
      summary:
        tasks.length > 0
          ? `You have ${tasks.length} tasks (${open.length} open).`
          : "You don't have any tasks yet.",
    };
  }

  if (type === "notifications") {
    const res = await api.get("/notification", {
      params: { receverId: myProfile?._id, limit: 20 },
    });
    const notifications = unwrapList(res.data, ["notifications"]);
    return {
      queryType: type,
      payload: {
        notifications: notifications.slice(0, 15).map((item) => ({
          text: item.text || item.message || item.title,
          isSeen: item.isSeen,
          timestamp: item.timestamp || item.createdAt,
        })),
      },
      summary:
        notifications.length > 0
          ? `You have ${notifications.length} recent notifications.`
          : "You have no notifications.",
    };
  }

  if (type === "habits") {
    const habits = loadLocalList(HABITS_STORAGE_KEY);
    if (habits.length) {
      return {
        queryType: type,
        payload: {
          habits: habits.slice(0, 20).map((habit) => ({
            name: habit.name,
            streak: habit.streak,
          })),
        },
        summary: `You are tracking ${habits.length} habits.`,
      };
    }
    const res = await api.get("/habits");
    const apiHabits = unwrapList(res.data, ["habits"]);
    return {
      queryType: type,
      payload: {
        habits: apiHabits.slice(0, 20).map((habit) => ({
          name: habit.name,
          streak: habit.streak,
        })),
      },
      summary:
        apiHabits.length > 0
          ? `You are tracking ${apiHabits.length} habits.`
          : "You have no habits yet.",
    };
  }

  if (type === "calendar") {
    const events = loadLocalList(CALENDAR_STORAGE_KEY);
    if (events.length) {
      return {
        queryType: type,
        payload: {
          events: events.slice(0, 20).map((event) => ({
            title: event.title,
            date: event.date,
            time: event.time,
          })),
        },
        summary: `You have ${events.length} calendar events.`,
      };
    }
    const res = await api.get("/calendar");
    const apiEvents = unwrapList(res.data, ["events"]);
    return {
      queryType: type,
      payload: {
        events: apiEvents.slice(0, 20).map((event) => ({
          title: event.title,
          date: event.date,
          time: event.time,
        })),
      },
      summary:
        apiEvents.length > 0
          ? `You have ${apiEvents.length} calendar events.`
          : "You have no calendar events.",
    };
  }

  if (type === "connects" || type === "list_connects") {
    let connects = Array.isArray(myProfile?.connects) ? myProfile.connects : [];
    if ((!connects.length || typeof connects[0] !== "object") && myProfile?._id) {
      const res = await api.get("/connects/getConnects", {
        params: { profile: myProfile._id },
      });
      connects = unwrapList(res.data, ["connects"]);
    }
    const connectData = connects
      .map((connectProfile) => ({
        name: formatNamedPerson(connectProfile),
        relationshipTypes: Array.isArray(connectProfile?.relationshipTypes)
          ? connectProfile.relationshipTypes
          : [],
      }))
      .filter((connect) => connect.name);
    const names = connectData.map((connect) =>
      connect.relationshipTypes.length
        ? `${connect.name} (${connect.relationshipTypes.join(", ")})`
        : connect.name,
    );
    return {
      queryType: "connects",
      payload: { connects: connectData.slice(0, 60), count: connectData.length },
      summary:
        names.length > 0
          ? `You have ${names.length} connects: ${names.slice(0, 12).join(", ")}${names.length > 12 ? "…" : ""}`
          : "Your connects list is empty.",
    };
  }

  if (type === "profile") {
    return {
      queryType: type,
      payload: {
        name: formatNamedPerson(myProfile),
        username: myProfile?.username || myProfile?.user?.username,
        bio: myProfile?.bio,
        banglaName: myProfile?.banglaName,
        presentAddress: myProfile?.presentAddress,
        friendCount: Array.isArray(myProfile?.connects)
          ? myProfile.connects.length
          : 0,
      },
      summary: `${formatNamedPerson(myProfile)}${myProfile?.bio ? ` — ${clipText(myProfile.bio, 140)}` : ""}`,
    };
  }

  if (type === "user" && connect) {
    return {
      queryType: type,
      payload: {
        name: formatNamedPerson(connect),
        username: connect.username || connect.user?.username,
        bio: connect.bio,
        banglaName: connect.banglaName,
        presentAddress: connect.presentAddress,
        lastLocation: connect.lastLocation,
      },
      summary: `${formatNamedPerson(connect)}${connect.bio ? ` — ${clipText(connect.bio, 140)}` : " has no bio on file."}`,
    };
  }

  if (type === "feed" || type === "posts") {
    if (type === "posts" && query) {
      const res = await api.get("/search", { params: { input: query } });
      const posts = Array.isArray(res.data?.posts) ? res.data.posts : [];
      return {
        queryType: type,
        payload: {
          posts: posts.slice(0, 10).map((post) => ({
            caption: clipText(post.caption, 180),
            author: formatNamedPerson(post.author),
            id: post._id,
          })),
        },
        summary:
          posts.length > 0
            ? `Found ${posts.length} posts for "${query}".`
            : `No posts found for "${query}".`,
      };
    }
    const res = await api.get("/post/newsFeed", { params: { pageNumber: 1 } });
    const posts = unwrapList(res.data, ["posts", "newsFeed"]);
    return {
      queryType: "feed",
      payload: {
        posts: posts.slice(0, 8).map((post) => ({
          caption: clipText(post.caption, 180),
          author: formatNamedPerson(post.author),
          id: post._id,
        })),
      },
      summary:
        posts.length > 0
          ? `Here are the latest posts in your feed.`
          : "Your feed is empty right now.",
    };
  }

  if (type === "videos" || type === "watch") {
    const res = query
      ? await api.get("/search", { params: { input: query } })
      : await api.get("/watch/myWatchs", { params: { profile: myProfile?._id } });
    const videos = Array.isArray(res.data?.videos)
      ? res.data.videos
      : unwrapList(res.data, ["watches", "watchs", "videos"]);
    return {
      queryType: type,
      payload: {
        videos: videos.slice(0, 10).map((video) => ({
          caption: clipText(video.caption, 160),
          id: video._id,
          author: formatNamedPerson(video.author),
        })),
      },
      summary:
        videos.length > 0
          ? `Found ${videos.length} videos${query ? ` for "${query}"` : ""}.`
          : "No videos found.",
    };
  }

  if (type === "requests") {
    const res = await api.get("/connects/getRequest/");
    const requests = unwrapList(res.data, ["requests", "data"]);
    return {
      queryType: type,
      payload: {
        requests: requests.slice(0, 20).map((profile) => formatNamedPerson(profile)),
      },
      summary:
        requests.length > 0
          ? `You have ${requests.length} connect requests.`
          : "You have no pending connect requests.",
    };
  }

  if (type === "suggestions") {
    const res = await api.get("/connects/getSuggetions/");
    const suggestions = unwrapList(res.data, ["suggestions", "data"]);
    return {
      queryType: type,
      payload: {
        suggestions: suggestions
          .slice(0, 15)
          .map((profile) => formatNamedPerson(profile)),
      },
      summary:
        suggestions.length > 0
          ? `Here are ${suggestions.length} people you may know.`
          : "No connect suggestions right now.",
    };
  }

  const res = await api.get("/search", {
    params: { input: query || formatNamedPerson(myProfile) || "connect" },
  });
  return {
    queryType: "search",
    payload: {
      users: unwrapList(res.data?.users).slice(0, 8).map(formatNamedPerson),
      posts: unwrapList(res.data?.posts)
        .slice(0, 6)
        .map((post) => clipText(post.caption, 140)),
      videos: unwrapList(res.data?.videos)
        .slice(0, 6)
        .map((video) => clipText(video.caption, 140)),
    },
    summary: `Search results${query ? ` for "${query}"` : ""}.`,
  };
};

const MAX_DIRECTORY_RESULTS = 8;

/**
 * Search all Connect users by name/username (not limited to connects).
 * Used for connect requests and opening profiles of people you don't know yet.
 */
export const searchConnectUsers = async (query, { excludeId } = {}) => {
  const q = String(query || "").trim();
  if (!q) return [];
  try {
    const res = await api.get("/search", { params: { input: q } });
    const users = Array.isArray(res.data?.users) ? res.data.users : [];
    const exclude = String(excludeId || "");
    const others = users
      .map(toPublicPerson)
      .filter((user) => user && String(user._id) !== exclude);
    const ranked = searchConnectsByName(others, q);
    const list = ranked.length > 0 ? ranked : others;
    return list.slice(0, MAX_DIRECTORY_RESULTS);
  } catch (_err) {
    return [];
  }
};

/**
 * Execute an agent action.
 *
 * @param {object} opts
 * @param {string}   opts.action       – action type constant
 * @param {object}   [opts.connect]     – resolved connect profile
 * @param {string}   [opts.targetRoute]– pre-resolved static route (for NAVIGATE)
 * @param {string}   [opts.subPath]    – profile sub-path (for NAVIGATE_PROFILE)
 * @param {string}   [opts.label]      – human-readable destination label
 * @param {object}   opts.myProfile    – logged-in user's Redux profile
 * @param {function} opts.navigate     – react-router navigate()
 * @param {function} [opts.onClose]    – close the AI Agent modal
 * @returns {Promise<{ success: boolean, message: string, location?: object }>}
 */
export const executeAction = async ({
  action,
  connect,
  extraConnects,
  targetName,
  targetRoute,
  subPath,
  label,
  searchQuery,
  messageText,
  queryType,
  hintText,
  sourceText,
  params = {},
  postAsWatch: postAsWatchOverride,
  audioOnly: audioOnlyOverride,
  quality: qualityOverride,
  myProfile,
  preferredLanguage = "eng",
  navigate,
  onClose,
}) => {
  const connectName = connect ? getConnectDisplayName(connect) : null;

  const go = (path, options) => {
    navigate(path, options);
    if (onClose) onClose();
  };

  const openStickyChat = (profileId) => {
    window.dispatchEvent(
      new CustomEvent("openStickyChat", {
        detail: { profileId },
      }),
    );
    if (onClose) onClose();
  };

  const buildProfilePath = (profile, nestedPath = "") => {
    if (!profile?._id) return null;
    return getProfilePath(profile, nestedPath);
  };

  // Fitness + Recovery actions shared with the Connect app.
  if (isHealthAction(action)) {
    return runHealthAction({ action, params, messageText, searchQuery, sourceText, go });
  }

  try {
    switch (action) {
      case "SEARCH_YOUTUBE": {
        const combined = [searchQuery, label, messageText, sourceText, hintText]
          .filter(Boolean)
          .join(" ");
        const query =
          stripYoutubeSearchNoise(combined) ||
          String(searchQuery || "").trim();
        if (!query) {
          return {
            success: false,
            message: "What YouTube video should I search for?",
          };
        }
        try {
          const videos = await searchYoutubeVideos(query);
          const audioOnly =
            audioOnlyOverride === true || looksLikeAudioDownload(combined);
          const postAsWatch =
            typeof postAsWatchOverride === "boolean"
              ? postAsWatchOverride && !audioOnly
              : !audioOnly && !shouldSkipWatchPost(combined);
          const quality =
            Number.isFinite(qualityOverride) && qualityOverride > 0
              ? qualityOverride
              : parseQualityFromText(combined);
          return youtubeSearchResultsPayload({
            query,
            videos,
            audioOnly,
            postAsWatch,
            quality,
          });
        } catch (err) {
          return {
            success: false,
            message: err?.message || "YouTube search failed.",
          };
        }
      }

      // ── Search / Play Video ────────────────────────────────────────────────────
      case "SEARCH_VIDEO": {
        const query = (searchQuery || "").trim();
        if (!query) {
          return {
            success: false,
            message: "What video would you like to search for?",
          };
        }
        try {
          const res = await api.get("/search", { params: { input: query } });
          const videos = Array.isArray(res.data?.videos) ? res.data.videos : [];
          return {
            success: true,
            type: "video-results",
            videos,
            query,
            message:
              videos.length > 0
                ? `Found ${videos.length} video${videos.length === 1 ? "" : "s"} for "${query}":`
                : `No videos found for "${query}".`,
          };
        } catch (err) {
          return {
            success: false,
            message: `Search failed: ${err?.message || "Unknown error"}`,
          };
        }
      }

      case "FITNESS_DASHBOARD": {
        const response = await api.get("/fitness/dashboard");
        return { success: true, type: "fitness-dashboard", data: response.data, message: "Here is your Fitness dashboard data." };
      }
      case "FITNESS_RECOMMENDATIONS": {
        const response = await api.get("/fitness/recommendations");
        return { success: true, type: "fitness-recommendations", data: response.data, message: response.data?.message || "Here are your personalized food recommendations." };
      }
      case "FITNESS_PROGRESS": {
        const period = ["daily", "weekly", "monthly"].includes(params.period) ? params.period : "daily";
        const response = await api.get("/fitness/progress", { params: { period } });
        return { success: true, type: "fitness-progress", data: response.data, message: `${period[0].toUpperCase()}${period.slice(1)} Fitness progress is ready.` };
      }
      case "LOG_FITNESS_MEAL": {
        const name = String(params.name || "").trim();
        const fields = ["calories", "proteinG", "carbsG", "fatG"];
        if (!name || fields.some((field) => !Number.isFinite(Number(params[field])))) return { success: false, message: "Please provide the meal name and calories, protein, carbs, and fat." };
        const payload = { name, calories: Number(params.calories), proteinG: Number(params.proteinG), carbsG: Number(params.carbsG), fatG: Number(params.fatG), fiberG: Number(params.fiberG) || 0, mealType: params.mealType || "snack" };
        if (Object.values(payload).some((value) => typeof value === "number" && (value < 0 || value > 100000))) return { success: false, message: "Those meal values are outside a safe range." };
        await api.post("/fitness/meals", payload);
        invalidateGetCache("/fitness/dashboard");
        return { success: true, message: `${name} was added to today's Fitness meals.` };
      }
      case "LOG_FITNESS_WEIGHT": {
        const weightKg = Number(params.weightKg);
        if (!Number.isFinite(weightKg) || weightKg <= 0 || weightKg > 500) return { success: false, message: "Please provide a valid weight in kilograms." };
        await api.post("/fitness/weight", { weightKg, note: String(params.note || "").trim() });
        invalidateGetCache("/fitness/dashboard");
        return { success: true, message: `Logged ${weightKg} kg in your Fitness progress.` };
      }
      case "CREATE_FITNESS_REMINDER": {
        const title = String(params.title || "").trim();
        const time = String(params.time || "").trim();
        if (!title || !/^([01]\d|2[0-3]):[0-5]\d$/.test(time)) return { success: false, message: "Please provide a reminder title and time in HH:mm format." };
        await api.post("/fitness/reminders", { title, time, type: params.type || "custom", message: String(params.message || title).trim(), days: [0, 1, 2, 3, 4, 5, 6], enabled: true });
        invalidateGetCache("/fitness/reminders");
        return { success: true, message: `Fitness reminder "${title}" is set for ${time}.` };
      }
      case "ASK_FITNESS_COACH": {
        const question = String(params.question || sourceText || "").trim();
        if (!question) return { success: false, message: "What would you like to ask your Fitness coach?" };
        const response = await api.post("/fitness/coach", { question });
        return { success: true, type: "fitness-coach", data: response.data, message: response.data?.answer || response.data?.reply || "Your Fitness coach replied." };
      }

      // ── Navigation: static / my-profile routes ──────────────────────────────
      case "NAVIGATE": {
        const dest = label || targetRoute || "page";

        // Special tokens resolved at execution time (need myProfile._id)
        if (targetRoute === "MY_PROFILE") {
          go(getProfilePath(myProfile));
          return { success: true, message: `👤 Opening your profile…` };
        }

        if (targetRoute === "MY_PROFILE_CONNECTS") {
          go(getProfilePath(myProfile, "connects"));
          return { success: true, message: `👥 Opening your connects list…` };
        }
        if (targetRoute === "MY_PROFILE_IMAGES") {
          go(getProfilePath(myProfile, "images"));
          return { success: true, message: `🖼️ Opening your photos…` };
        }
        if (targetRoute === "MY_PROFILE_VIDEOS") {
          go(getProfilePath(myProfile, "videos"));
          return { success: true, message: `🎬 Opening your videos…` };
        }
        if (targetRoute === "MY_PROFILE_ABOUT") {
          go(getProfilePath(myProfile, "about"));
          return { success: true, message: `📋 Opening your about page…` };
        }

        if (targetRoute) {
          go(targetRoute);
          return { success: true, message: `🧭 Navigating to ${dest}…` };
        }
        return { success: false, message: `I couldn't find that page.` };
      }

      // ── Navigation: connect profile / sub-page ───────────────────────────────
      case "NAVIGATE_PROFILE": {
        const path = buildProfilePath(connect, subPath || "");
        const sub = subPath ? subPath.replace("/", "") : "profile";
        if (!path) {
          return {
            success: false,
            message: `I couldn't determine ${connectName || "that user's"} profile link.`,
          };
        }
        go(path);
        return {
          success: true,
          message: `🧭 Opening ${connectName}'s ${sub || "profile"}…`,
        };
      }

      // ── Video Call ─────────────────────────────────────────────────────────
      case "VIDEO_CALL": {
        // The call screens silently ignore a second call; say so instead of
        // reporting a call that never starts.
        if (getActiveCallKind()) return alreadyInCallResult();
        const channelName = newCallChannelName(myProfile._id, connect._id);
        window.dispatchEvent(
          new CustomEvent("startVideoCall", {
            detail: {
              to: connect._id,
              channelName,
              callerName: connectName,
              callerProfilePic: connect.profilePic,
            },
          }),
        );
        if (onClose) onClose();
        return {
          success: true,
          message: `📹 Starting video call with ${connectName}…`,
        };
      }

      // ── Audio Call ─────────────────────────────────────────────────────────
      case "AUDIO_CALL": {
        if (getActiveCallKind()) return alreadyInCallResult();
        const channelName = newCallChannelName(myProfile._id, connect._id);
        window.dispatchEvent(
          new CustomEvent("startAudioCall", {
            detail: {
              to: connect._id,
              channelName,
              callerName: connectName,
              callerProfilePic: connect.profilePic,
            },
          }),
        );
        if (onClose) onClose();
        return {
          success: true,
          message: `📞 Starting audio call with ${connectName}…`,
        };
      }

      // ── Open Chat ──────────────────────────────────────────────────────────
      case "SEND_MESSAGE": {
        openStickyChat(connect._id);
        return {
          success: true,
          message: `💬 Opening chat with ${connectName}…`,
        };
      }

      // ── Bump ───────────────────────────────────────────────────────────────
      case "BUMP": {
        await sendBumpToConnect(connect._id, myProfile._id);
        return { success: true, message: `👊 Bump sent to ${connectName}!` };
      }

      // ── Create / invite Ludo ───────────────────────────────────────────────
      case "CREATE_LUDO":
      case "INVITE_LUDO": {
        const invitees = collectLudoInvitees({
          connect,
          extraConnects,
          targetName,
          myProfile,
        });
        if (action === "INVITE_LUDO" && invitees.length === 0) {
          return {
            success: false,
            message: "Who should I invite to Ludo?",
          };
        }
        return startOnlineLudo({ invitees, myProfile, go });
      }

      case "INVITE_CHESS": {
        const gid = generateGameId();
        try {
          localStorage.setItem(
            "chess_invite_target",
            JSON.stringify({
              connectId: connect._id,
              connectName,
              friendAvatar: connect.profilePic,
              gameId: gid,
            }),
          );
        } catch (_) {}
        emitSocket(socket, "chess:join", {
          gameId: gid,
          name: myProfile?.fullName || "Player",
          avatar: myProfile?.profilePic,
        });
        emitSocket(socket, "chess:invite", {
          to: connect._id,
          by: myProfile?._id,
          name: myProfile?.fullName || "Player",
          avatar: myProfile?.profilePic,
          cover: myProfile?.coverPic,
          gameId: gid,
          ts: Date.now(),
        });
        try {
          await sendGameInviteNotification({
            connect,
            myProfile,
            game: "chess",
            gameId: gid,
          });
        } catch (_) {}
        go(`/chess-game?gameId=${encodeURIComponent(gid)}`);
        return {
          success: true,
          message: `♟️ Chess started and invitation sent to ${connectName}.`,
          memory: { lastConnectName: connectName },
        };
      }

      // ── Block ──────────────────────────────────────────────────────────────
      case "BLOCK": {
        const res = await api.post("connects/block", { connectId: connect._id });
        return res.status === 200
          ? { success: true, message: `🚫 ${connectName} has been blocked.` }
          : { success: false, message: `Failed to block ${connectName}.` };
      }

      // ── Unblock ────────────────────────────────────────────────────────────
      case "UNBLOCK": {
        const res = await api.post("connects/unblock", { connectId: connect._id });
        return res.status === 200
          ? { success: true, message: `✅ ${connectName} has been unblocked.` }
          : { success: false, message: `Failed to unblock ${connectName}.` };
      }

      // ── View Profile ───────────────────────────────────────────────────────
      case "VIEW_PROFILE": {
        const path = buildProfilePath(connect);
        if (!path) {
          return {
            success: false,
            message: `I couldn't determine ${connectName || "that user's"} profile link.`,
          };
        }
        go(path);
        return {
          success: true,
          message: `👤 Opening ${connectName}'s profile…`,
        };
      }

      // ── Get Location ───────────────────────────────────────────────────────
      case "GET_LOCATION": {
        const loc = connect.lastLocation || null;
        if (loc?.latitude && loc?.longitude) {
          return {
            success: true,
            message: `📍 ${connectName}'s last location: ${loc.latitude.toFixed(5)}, ${loc.longitude.toFixed(5)}`,
            location: loc,
          };
        }
        if (connect.presentAddress)
          return {
            success: true,
            message: `📍 ${connectName}'s address: ${connect.presentAddress}`,
            location: null,
          };
        if (connect.permanentAddress)
          return {
            success: true,
            message: `📍 ${connectName}'s address: ${connect.permanentAddress}`,
            location: null,
          };
        return {
          success: false,
          message: `📍 ${connectName}'s location is not available.`,
          location: null,
        };
      }

      // ── Get Bio / VIO ──────────────────────────────────────────────────────
      case "GET_BIO": {
        if (connect.bio && connect.bio.trim()) {
          return {
            success: true,
            message: `📝 ${connectName}'s bio: "${connect.bio}"`,
          };
        }
        return {
          success: false,
          message: `📝 ${connectName} hasn't added a bio yet.`,
        };
      }

      // ── Add Connect ─────────────────────────────────────────────────────────
      case "ADD_CONNECT": {
        const profileId = toProfileId(connect);
        const myId = toProfileId(myProfile);
        if (!profileId) {
          return {
            success: false,
            message: "I need a person to send the connect request to.",
          };
        }
        if (myId && profileId === myId) {
          return {
            success: false,
            message: "You can't send a connect request to yourself.",
          };
        }
        try {
          const res = await api.post("/connects/sendRequest/", {
            profile: profileId,
          });
          const body = res?.data || {};
          if (body.alreadyConnect || body.message === "Already Connect") {
            return {
              success: true,
              message: `You're already connects with ${connectName}.`,
            };
          }
          if (body.alreadyRequested || body.message === "Already Requested") {
            return {
              success: true,
              message: `A connect request to ${connectName} is already pending.`,
            };
          }

          const storedOnReceiver = listHasProfileId(body.connectReqs, myId);
          if (body.success === true || storedOnReceiver) {
            try {
              invalidateGetCache("profile");
            } catch (_err) {}
            return {
              success: true,
              message: `✉️ Connect request sent to ${connectName}!`,
            };
          }

          const verify = await api.get("/profile", {
            params: { profileId, lite: 1 },
          });
          const confirmed = listHasProfileId(
            verify?.data?.connectReqs,
            myId,
          );
          if (confirmed) {
            try {
              invalidateGetCache("profile");
            } catch (_err) {}
            return {
              success: true,
              message: `✉️ Connect request sent to ${connectName}!`,
            };
          }

          return {
            success: false,
            message: `Couldn't confirm the connect request to ${connectName}. Try sending it from their profile.`,
          };
        } catch (err) {
          const reason =
            err?.response?.data?.reason ||
            err?.response?.data?.message ||
            err?.message;
          return {
            success: false,
            message: reason
              ? `Couldn't send a connect request to ${connectName}: ${reason}`
              : `Couldn't send a connect request to ${connectName}.`,
          };
        }
      }

      // ── Unfriend ───────────────────────────────────────────────────────────
      case "UNFRIEND": {
        const profileId = toProfileId(connect);
        const myId = toProfileId(myProfile);
        if (!profileId) {
          return {
            success: false,
            message: "I couldn't identify that connect. Please choose the profile again.",
          };
        }

        try {
          const response = await api.post("/connects/disconnect", {
            profile: profileId,
          });
          if (response?.data?.message !== "Disconnected from your profile") {
            return {
              success: false,
              message: `I couldn't confirm disconnecting ${connectName}.`,
            };
          }

          invalidateGetCache("/profile");
          const refreshed = myId
            ? await api.get("/profile", {
                params: { profileId: myId, lite: 1, _ts: Date.now() },
              })
            : null;
          const stillConnect = listHasProfileId(
            refreshed?.data?.connects,
            profileId,
          );
          if (stillConnect) {
            return {
              success: false,
              message: `The server did not confirm removing ${connectName}. Please try again.`,
            };
          }

          if (refreshed?.data) {
            store.dispatch(getProfileSuccess(refreshed.data));
          }
          return {
            success: true,
            message: `❌ ${connectName} removed from your connects.`,
          };
        } catch (error) {
          const reason =
            error?.response?.data?.message || error?.message || "";
          return {
            success: false,
            message: reason
              ? `Couldn't remove ${connectName} from your connects: ${reason}`
              : `Couldn't remove ${connectName} from your connects.`,
          };
        }
      }

      // ── List Connects / Open Connects ────────────────────────────────────────
      case "LIST_CONNECTS":
      case "OPEN_CONNECTS": {
        go("/connects");
        return { success: true, message: "👥 Opening connects page…" };
      }

      // ── Open Messages ──────────────────────────────────────────────────
      case "OPEN_MESSAGES": {
        go("/message");
        return { success: true, message: "💬 Opening messages…" };
      }

      // ── Create Note ────────────────────────────────────────────────────
      case "CREATE_CHESS": {
        go("/chess-game");
        return { success: true, message: "♟️ Opening Chess…" };
      }

      case "OPEN_SEARCH": {
        go("/connects/suggestions");
        return { success: true, message: "🔍 Opening people suggestions…" };
      }

      case "OPEN_NOTIFICATIONS": {
        window.dispatchEvent(new CustomEvent("openNotificationMenu"));
        if (onClose) onClose();
        return { success: true, message: "🔔 Opening notifications…" };
      }

      case "CREATE_STORY": {
        go("/story/");
        return { success: true, message: "📸 Opening Stories to create one…" };
      }

      case "CREATE_POST": {
        const combinedPostText = [sourceText, searchQuery, label, messageText, hintText]
          .filter(Boolean)
          .join(" ");
        const wantDraft = params?.publish === false || wantsDraftPost(combinedPostText);
        let caption = [searchQuery, label, messageText]
          .map((value) => String(value || "").trim())
          .find((value) => value && !isPlaceholderCaption(value));

        if (!caption) {
          const extracted =
            extractCaptionFromText(sourceText) ||
            extractCaptionFromText(hintText) ||
            "";
          caption = isPlaceholderCaption(extracted) ? "" : extracted;
        }

        if (
          !caption &&
          !wantDraft &&
          wantsGeneratedPostCaption(combinedPostText)
        ) {
          try {
            caption = String(
              await generatePostCaption(
                sourceText || searchQuery || "Write a short funny caption.",
                preferredLanguage,
              ) || "",
            ).trim();
          } catch (_) {
            caption = "";
          }
        }

        caption = String(caption || "")
          .trim()
          .slice(0, 500);

        const openDraft = (draftCaption) => {
          navigate("/");
          window.setTimeout(() => {
            window.dispatchEvent(
              new CustomEvent("openCreatePost", {
                detail: { caption: draftCaption, audience: 3 },
              }),
            );
            if (onClose) onClose();
          }, 50);
        };

        if (!caption || wantDraft) {
          openDraft(caption);
          return {
            success: true,
            type: "draft-post",
            message: caption
              ? `📝 Draft ready — review it and tap Post: "${clipText(caption, 120)}"`
              : "What should the caption say? Tell me the caption and I’ll upload the post.",
            memory: caption ? { lastCaption: caption } : {},
          };
        }

        try {
          const postFormData = new FormData();
          postFormData.append("caption", caption);
          postFormData.append("photos", "");
          postFormData.append("feelings", "");
          postFormData.append("location", "");
          postFormData.append("audience", "3");
          const res = await api.post("/post/create/", postFormData, {
            headers: { "content-type": "multipart/form-data" },
          });
          const post = res.data?.post;
          if (post) {
            store.dispatch(addPost(post));
            CacheManager.prependCachedPost(post);
          }
          go("/");
          return {
            success: true,
            type: "created-post",
            message: `📝 Posted: "${clipText(caption, 120)}"`,
            memory: {
              lastCaption: caption,
              lastPost: { id: post?._id, caption },
            },
          };
        } catch (postError) {
          openDraft(caption);
          return {
            success: true,
            type: "draft-post",
            message: `I couldn't publish automatically, so I opened a draft: "${clipText(caption, 120)}"`,
            memory: { lastCaption: caption },
          };
        }
      }

      case "DELETE_POST": {
        const query = (searchQuery || label || messageText || "").trim();
        const res = await api.get("/post/myPosts", {
          params: { profile: myProfile?._id },
        });
        const posts = unwrapList(res.data, ["posts"]);
        if (!posts.length) {
          return { success: false, message: "You don't have any posts to delete." };
        }
        const target =
          matchByText(posts, query, (post) => post.caption || "") || posts[0];
        await api.post("/post/delete", {
          postId: target._id,
          authorId: target.author?._id || myProfile._id,
        });
        store.dispatch(removePost(target._id));
        return {
          success: true,
          message: `🗑️ Deleted post: "${clipText(target.caption || "your post", 80)}"`,
        };
      }

      case "CREATE_NOTE": {
        const noteContent = (label || searchQuery || messageText || "").trim();
        if (!noteContent) {
          go("/notes");
          return { success: true, message: "📝 Opening Notes…" };
        }
        const title = String(params?.title || "").trim() || noteContent.substring(0, 80);
        const created = await api.post("/notes", { title, content: noteContent });
        emitConnectEvent("connect:notes-changed");
        const note = created.data?.note || created.data;
        return {
          success: true,
          message: `📝 Note saved: "${clipText(title, 60)}"`,
          memory: { lastNote: { id: note?._id, title } },
        };
      }

      case "EDIT_NOTE": {
        const matchQuery = (searchQuery || label || "").trim();
        const newContent = (messageText || (!searchQuery ? label : "") || matchQuery).trim();
        if (!newContent) {
          return { success: false, message: "What should the note say?" };
        }
        const notesRes = await api.get("/notes");
        const notes = unwrapList(notesRes.data, ["notes"]);
        if (!notes.length) {
          return { success: false, message: "You don't have any notes yet." };
        }
        const target =
          matchByText(
            notes,
            messageText ? matchQuery : matchQuery,
            (note) => `${note.title || ""} ${note.content || ""}`,
          ) || notes[0];
        const nextTitle = (messageText || newContent).substring(0, 80);
        const nextBody = messageText || newContent;
        await api.put(`/notes/${target._id}`, {
          title: nextTitle,
          content: nextBody,
        });
        emitConnectEvent("connect:notes-changed");
        return {
          success: true,
          message: `📝 Updated note: "${clipText(nextTitle, 60)}"`,
          memory: { lastNote: { id: target._id, title: nextTitle } },
        };
      }

      case "DELETE_NOTE": {
        const notesRes = await api.get("/notes");
        const notes = unwrapList(notesRes.data, ["notes"]);
        if (!notes.length) {
          return { success: false, message: "You don't have any notes to delete." };
        }
        const query = (searchQuery || label || messageText || "").trim();
        const target =
          matchByText(notes, query, (note) => `${note.title || ""} ${note.content || ""}`) ||
          notes[0];
        await api.delete(`/notes/${target._id}`);
        emitConnectEvent("connect:notes-changed");
        return {
          success: true,
          message: `🗑️ Deleted note: "${clipText(target.title || target.content, 60)}"`,
        };
      }

      case "CREATE_TASK": {
        const taskContent = (label || searchQuery || messageText || "").trim();
        if (!taskContent) {
          go("/tasks");
          return { success: true, message: "✓ Opening Tasks…" };
        }
        const created = await api.post("/tasks", { text: taskContent });
        emitConnectEvent("connect:tasks-changed");
        const task = created.data?.task || created.data;
        return {
          success: true,
          message: `✓ Task added: "${clipText(taskContent, 60)}"`,
          memory: { lastTask: { id: task?._id, text: taskContent } },
        };
      }

      case "EDIT_TASK": {
        const matchQuery = (searchQuery || label || "").trim();
        const newTaskContent = (messageText || matchQuery).trim();
        const completedValue = params?.completed;
        const setCompleted =
          completedValue === true || completedValue === "true"
            ? true
            : completedValue === false || completedValue === "false"
              ? false
              : null;
        if (setCompleted !== null && !messageText) {
          const listRes = await api.get("/tasks");
          const list = unwrapList(listRes.data, ["tasks"]);
          if (!list.length) {
            return { success: false, message: "You don't have any tasks yet." };
          }
          const found =
            list.find((task) => String(task._id) === String(params?.taskId || "")) ||
            matchByText(list, matchQuery, (task) => task.text || "") ||
            list[0];
          await api.put(`/tasks/${found._id}`, { completed: setCompleted });
          emitConnectEvent("connect:tasks-changed");
          return {
            success: true,
            message: setCompleted
              ? `✓ Marked done: "${clipText(found.text, 60)}"`
              : `Reopened task: "${clipText(found.text, 60)}"`,
          };
        }
        if (!newTaskContent) {
          return { success: false, message: "What should the task be?" };
        }
        const tasksRes = await api.get("/tasks");
        const tasks = unwrapList(tasksRes.data, ["tasks"]);
        if (!tasks.length) {
          return { success: false, message: "You don't have any tasks yet." };
        }
        const target =
          matchByText(tasks, matchQuery, (task) => task.text || "") || tasks[0];
        await api.put(`/tasks/${target._id}`, { text: newTaskContent });
        emitConnectEvent("connect:tasks-changed");
        return {
          success: true,
          message: `✓ Updated task: "${clipText(newTaskContent, 60)}"`,
          memory: { lastTask: { id: target._id, text: newTaskContent } },
        };
      }

      case "DELETE_TASK": {
        const tasksRes = await api.get("/tasks");
        const tasks = unwrapList(tasksRes.data, ["tasks"]);
        if (!tasks.length) {
          return { success: false, message: "You don't have any tasks to delete." };
        }
        const query = (searchQuery || label || messageText || "").trim();
        const target = matchByText(tasks, query, (task) => task.text || "") || tasks[0];
        await api.delete(`/tasks/${target._id}`);
        emitConnectEvent("connect:tasks-changed");
        return {
          success: true,
          message: `🗑️ Deleted task: "${clipText(target.text, 60)}"`,
        };
      }

      case "CREATE_EVENT":
      case "EDIT_EVENT": {
        const rawText = [label, searchQuery, messageText, sourceText]
          .filter(Boolean)
          .join(" ");
        const when = parseCalendarWhen(rawText);
        // The app's planner sends an exact date (YYYY-MM-DD) and time (HH:mm).
        if (/^\d{4}-\d{2}-\d{2}$/.test(String(params?.date || ""))) {
          const exact = new Date(`${params.date}T00:00:00`);
          if (!Number.isNaN(exact.getTime())) {
            when.dateKey = params.date;
            when.iso = exact.toISOString();
            when.foundDate = true;
          }
        }
        if (/^\d{1,2}:\d{2}$/.test(String(params?.time || ""))) {
          when.time = String(params.time).padStart(5, "0");
        }
        const title = stripDatePhrases(searchQuery || label || messageText || "").trim();
        if (!title) {
          go("/calendar");
          return { success: true, message: "📅 Opening Calendar…" };
        }
        const events = loadLocalList(CALENDAR_STORAGE_KEY);
        if (action === "EDIT_EVENT" && events.length) {
          const target =
            matchByText(events, title, (event) => event.title || "") || events[0];
          const nextTitle = (messageText || title).trim();
          const next = events.map((event) =>
            event.id === target.id
              ? {
                  ...event,
                  title: nextTitle,
                  time: when.time || event.time,
                  date: when.foundDate ? when.iso : event.date,
                }
              : event,
          );
          saveLocalList(CALENDAR_STORAGE_KEY, next, "connect:calendar-changed");
          try {
            if (target._id) {
              await api.put(`/calendar/${target._id}`, {
                title: nextTitle,
                date: when.dateKey,
                time: when.time || undefined,
              });
            }
          } catch (_) {}
          return {
            success: true,
            message: `📅 Updated event: "${clipText(nextTitle, 60)}"`,
            memory: { lastEvent: { id: target.id, title: nextTitle, date: when.dateKey } },
          };
        }
        const event = {
          id: Date.now(),
          title,
          time: when.time || "",
          date: when.iso,
          createdAt: new Date().toISOString(),
        };
        saveLocalList(
          CALENDAR_STORAGE_KEY,
          [event, ...events],
          "connect:calendar-changed",
        );
        try {
          await api.post("/calendar", {
            title,
            date: when.dateKey,
            time: when.time || undefined,
          });
        } catch (_) {}
        return {
          success: true,
          message: `📅 Event added for ${when.dateKey}${when.time ? ` at ${when.time}` : ""}: "${clipText(title, 60)}"`,
          memory: { lastEvent: { id: event.id, title, date: when.dateKey } },
        };
      }

      case "DELETE_EVENT": {
        const query = (searchQuery || label || messageText || "").trim();
        const events = loadLocalList(CALENDAR_STORAGE_KEY);
        if (!events.length) {
          return { success: false, message: "You don't have any calendar events to delete." };
        }
        const target = matchByText(events, query, (event) => event.title || "") || events[0];
        saveLocalList(
          CALENDAR_STORAGE_KEY,
          events.filter((event) => event.id !== target.id),
          "connect:calendar-changed",
        );
        try {
          if (target._id) await api.delete(`/calendar/${target._id}`);
        } catch (_) {}
        return {
          success: true,
          message: `🗑️ Deleted event: "${clipText(target.title, 60)}"`,
        };
      }

      case "CREATE_HABIT": {
        const name = (label || searchQuery || messageText || "").trim();
        if (!name) {
          go("/habits");
          return { success: true, message: "🔥 Opening Habits…" };
        }
        const habits = loadLocalList(HABITS_STORAGE_KEY);
        const habit = {
          id: Date.now(),
          name,
          color: "#22C55E",
          streak: 0,
          longestStreak: 0,
          records: {},
          createdAt: new Date().toISOString(),
        };
        saveLocalList(HABITS_STORAGE_KEY, [...habits, habit], "connect:habits-changed");
        try {
          await api.post("/habits", { name });
        } catch (_) {}
        return {
          success: true,
          message: `🔥 Habit created: "${clipText(name, 60)}"`,
          memory: { lastHabit: { id: habit.id, name } },
        };
      }

      case "EDIT_HABIT": {
        const matchQuery = (searchQuery || label || "").trim();
        const newName = (messageText || matchQuery).trim();
        if (!newName) {
          return { success: false, message: "What should the habit be called?" };
        }
        const habits = loadLocalList(HABITS_STORAGE_KEY);
        if (!habits.length) {
          return { success: false, message: "You don't have any habits yet." };
        }
        const target = matchByText(habits, matchQuery, (habit) => habit.name || "") || habits[0];
        saveLocalList(
          HABITS_STORAGE_KEY,
          habits.map((habit) =>
            habit.id === target.id ? { ...habit, name: newName } : habit,
          ),
          "connect:habits-changed",
        );
        return {
          success: true,
          message: `🔥 Updated habit: "${clipText(newName, 60)}"`,
          memory: { lastHabit: { id: target.id, name: newName } },
        };
      }

      case "DELETE_HABIT": {
        const habits = loadLocalList(HABITS_STORAGE_KEY);
        if (!habits.length) {
          return { success: false, message: "You don't have any habits to delete." };
        }
        const query = (searchQuery || label || messageText || "").trim();
        const target = matchByText(habits, query, (habit) => habit.name || "") || habits[0];
        saveLocalList(
          HABITS_STORAGE_KEY,
          habits.filter((habit) => habit.id !== target.id),
          "connect:habits-changed",
        );
        return {
          success: true,
          message: `🗑️ Deleted habit: "${clipText(target.name, 60)}"`,
        };
      }

      case "DOWNLOAD_YOUTUBE": {
        const combined = [searchQuery, label, messageText, sourceText, hintText]
          .filter(Boolean)
          .join(" ");
        const url = extractYouTubeUrl(combined);
        const audioOnly =
          audioOnlyOverride === true ||
          looksLikeAudioDownload(combined) ||
          String(label || "").toLowerCase() === "audio";
        const postAsWatch =
          typeof postAsWatchOverride === "boolean"
            ? postAsWatchOverride && !audioOnly
            : !audioOnly && !shouldSkipWatchPost(combined);
        const quality =
          Number.isFinite(qualityOverride) && qualityOverride > 0
            ? qualityOverride
            : parseQualityFromText(combined);

        if (!url) {
          const query =
            stripYoutubeSearchNoise(combined) ||
            String(searchQuery || "").trim();
          if (!query) {
            return {
              success: false,
              message:
                "Paste a YouTube link, or tell me the video name to search.",
            };
          }
          try {
            const videos = await searchYoutubeVideos(query);
            return youtubeSearchResultsPayload({
              query,
              videos,
              audioOnly,
              postAsWatch,
              quality,
            });
          } catch (searchError) {
            return {
              success: false,
              message:
                searchError?.message || "Couldn't search YouTube for that video.",
            };
          }
        }

        try {
          const job = await startYoutubeDownloadJob({
            url,
            audioOnly,
            postAsWatch,
            quality,
          });
          const agentJob = {
            url,
            audioOnly,
            postAsWatch,
            quality,
            progressId: job?.progress_id,
            progressUrl: job?.progress_url,
            title: job?.title || job?.download_title,
          };
          emitConnectEvent("connect:yt-download-job", agentJob);
          go("/yt-download", { state: { agentJob } });
          return {
            success: true,
            message: audioOnly
              ? "🎵 Download started — saving audio, I'll keep it in Downloads when it's ready."
              : postAsWatch
                ? "⬇️ Download started — I'll save it and post it to Watch when it's ready."
                : "⬇️ Download started. Open YouTube Download to watch progress.",
            memory: { lastYoutubeUrl: url },
          };
        } catch (downloadError) {
          return {
            success: false,
            message: downloadError?.message || "Couldn't start the YouTube download.",
          };
        }
      }

      case "OPEN_VIDEO_PLAYER": {
        const url = extractMediaUrl(searchQuery, label, messageText, sourceText);
        if (url && /youtu(\.be|be\.com)/i.test(url)) {
          go("/yt-download", { state: { agentJob: { url, waitForUser: true } } });
          return {
            success: true,
            message:
              "YouTube links play after download. I opened the downloader — say download if you want me to save it.",
            memory: { lastYoutubeUrl: url },
          };
        }
        go("/media-player", {
          state: url ? { playUrl: url, playTitle: label || "Video", autoplay: true } : undefined,
        });
        return {
          success: true,
          message: url
            ? "🎬 Opening the media player with that file."
            : "🎬 Opening the media player.",
          memory: url ? { lastVideoUrl: url } : {},
        };
      }

      case "CHANGE_SETTING": {
        // One action may carry several settings: {"settings": {"key": value}}.
        const batch =
          params?.settings && typeof params.settings === "object"
            ? Object.entries(params.settings)
            : params?.setting != null && String(params.setting).trim()
              ? [[String(params.setting).trim(), params.value ?? params.enabled ?? params.state]]
              : [];
        if (!batch.length) {
          // No exact key: fall back to reading the request ("dark mode").
          return executeAction({
            action: "UPDATE_SETTINGS",
            searchQuery,
            label,
            messageText,
            sourceText,
            myProfile,
            preferredLanguage,
            navigate,
            onClose,
          });
        }
        const current = store.getState()?.setting || {};
        const updates = {};
        const messages = [];
        const failures = [];
        batch.forEach(([setting, value]) => {
          try {
            const key = findAgentSetting(setting)?.key || setting;
            const resolved = resolveAgentSetting(setting, value, current[key]);
            Object.assign(updates, resolved.updates);
            messages.push(`${resolved.label} set to ${resolved.display}.`);
          } catch (error) {
            failures.push(error?.message || String(error));
          }
        });
        if (!messages.length) {
          return { success: false, message: failures[0] || "Tell me which setting to change." };
        }
        const res = await api.post("/setting/update", updates);
        if (res.data) store.dispatch(loadSettings(res.data));
        if (updates.themeMode) applyThemeMode(updates.themeMode);
        emitConnectEvent("connect:settings-updated", updates);
        return { success: true, message: [...messages, ...failures].join(" ") };
      }

      case "SET_RELATIONSHIP": {
        if (!connect?._id) {
          return { success: false, message: "Who should I update?" };
        }
        const rawMode = String(params?.mode || "").trim().toLowerCase();
        const mode = rawMode === "add" || rawMode === "remove" ? rawMode : "set";
        const requested = normalizeRelationshipTypes(params?.relationTypes);
        // An empty list clears the relationship, so it must be meant: not a
        // missing value, and not a word that is no relationship.
        const clearing =
          mode === "set" &&
          Array.isArray(params?.relationTypes) &&
          params.relationTypes.length === 0;
        if (!requested.length && !clearing) {
          return {
            success: false,
            message: "Tell me which relationship to use, for example Friend or Parent.",
          };
        }
        let current = [];
        if (mode !== "set") {
          const res = await api.get("/connects/relationships", {
            params: { profileId: connect._id },
          });
          current = Array.isArray(res.data?.relationTypes)
            ? res.data.relationTypes.map(String)
            : [];
        }
        const next = applyRelationshipChange(current, requested, mode);
        await api.put("/connects/relationships", {
          profileId: connect._id,
          relationTypes: next,
        });
        const who = connectName || "This connection";
        return {
          success: true,
          relationTypes: next,
          profileId: connect._id,
          message: next.length
            ? `${who} is now saved as: ${next.join(", ")}.`
            : `Cleared the relationship for ${who}.`,
        };
      }

      case "UPDATE_SETTINGS": {
        const combined = [searchQuery, label, messageText, sourceText]
          .filter(Boolean)
          .join(" ");
        const { patch, notes, route } = parseSettingsPatch(combined);
        const {
          patch: profilePatch,
          notes: profileNotes,
          route: profileRoute,
        } = parseProfilePatch(combined);
        const allNotes = [...notes, ...profileNotes];
        if (!Object.keys(patch).length && !Object.keys(profilePatch).length) {
          go("/settings");
          return {
            success: false,
            message:
              "What should I change? Try dark mode, posts to only me, hide typing, mute message notifications, set ringtone to bells, or set my nickname to …",
          };
        }
        const language = patch.preferredLanguage;
        delete patch.preferredLanguage;
        if (SETTING_LANGUAGE_CODES[language]) {
          patch.language = SETTING_LANGUAGE_CODES[language];
        }
        if (Object.keys(patch).length) {
          const res = await api.post("/setting/update", patch);
          if (res.data) store.dispatch(loadSettings(res.data));
          if (patch.themeMode) applyThemeMode(patch.themeMode);
          emitConnectEvent("connect:settings-updated", patch);
        }
        if (Object.keys(profilePatch).length) {
          const user =
            myProfile?.user && typeof myProfile.user === "object"
              ? myProfile.user
              : {};
          const profileBody = {
            firstName: profilePatch.firstName ?? user.firstName ?? "",
            surname: profilePatch.surname ?? user.surname ?? "",
            nickname: profilePatch.nickname ?? myProfile?.nickname ?? "",
            username: profilePatch.username ?? myProfile?.username ?? "",
            displayName: profilePatch.displayName ?? myProfile?.displayName ?? "",
            banglaName: profilePatch.banglaName ?? myProfile?.banglaName ?? "",
            presentAddress:
              profilePatch.presentAddress ?? myProfile?.presentAddress ?? "",
            permanentAddress:
              profilePatch.permanentAddress ?? myProfile?.permanentAddress ?? "",
            ...profilePatch,
          };
          const res = await api.post("/profile/update", profileBody);
          if (res.data) {
            store.dispatch(getProfileSuccess(res.data));
            invalidateGetCache("/profile");
          }
        }
        const nextRoute = route || profileRoute || "/settings";
        go(nextRoute);
        return {
          success: true,
          message: `⚙️ Updated settings: ${allNotes.join(", ")}.`,
        };
      }

      case "LOG_HEALTH": {
        const combined = [searchQuery, label, messageText, sourceText]
          .filter(Boolean)
          .join(" ");
        const parsed = parseHealthLog(combined);
        const day = todayKey();
        if (parsed.kind === "weight") {
          const log = loadLocalList(HEALTH_WEIGHT_LOG_KEY);
          const entry = {
            weight: parsed.weight,
            date: day,
            timestamp: new Date().toISOString(),
          };
          const next = [entry, ...log.filter((item) => item.date !== day)];
          writeJsonStorage(HEALTH_WEIGHT_LOG_KEY, next);
          emitConnectEvent("connect:health-updated");
          go("/health");
          return {
            success: true,
            message: `💪 Logged weight ${parsed.weight} kg for today.`,
          };
        }
        if (parsed.kind === "meal") {
          const allMeals = readJsonStorage(HEALTH_MEAL_LOG_KEY, {}) || {};
          const todayMeals = Array.isArray(allMeals[day]) ? allMeals[day] : [];
          todayMeals.push({
            name: parsed.name,
            calories: parsed.calories,
            protein: 0,
            carbs: 0,
            fat: 0,
            type: "snack",
            timestamp: new Date().toISOString(),
          });
          allMeals[day] = todayMeals;
          writeJsonStorage(HEALTH_MEAL_LOG_KEY, allMeals);
          emitConnectEvent("connect:health-updated");
          go("/health");
          return {
            success: true,
            message: parsed.calories
              ? `🥗 Logged ${parsed.name} (${parsed.calories} cal).`
              : `🥗 Logged meal: ${parsed.name}.`,
          };
        }
        if (parsed.kind === "workout") {
          const all = readJsonStorage(HEALTH_WELLNESS_KEY, {}) || {};
          all[day] = { ...(all[day] || {}), workout: true, note: parsed.name };
          writeJsonStorage(HEALTH_WELLNESS_KEY, all);
          emitConnectEvent("connect:health-updated");
          go("/health");
          return {
            success: true,
            message: `🏃 Logged workout: ${clipText(parsed.name, 80)}`,
          };
        }
        go("/health");
        return {
          success: true,
          message: "Opening Health & Fitness. Tell me a weight, meal, or workout to log.",
        };
      }

      case "ADD_RECOVERY_DATA":
      case "LOG_RECOVERY":
      case "RECOVERY_SUPPORT": {
        const combined = [searchQuery, label, messageText, sourceText]
          .filter(Boolean)
          .join(" ");
        const parsed = parseRecoveryLog(combined || "support");
        const day = todayKey();
        if (parsed.kind === "craving") {
          const all = readJsonStorage(CRAVING_LOG_KEY, {}) || {};
          const todayLog = Array.isArray(all[day]) ? all[day] : [];
          todayLog.push({
            intensity: parsed.intensity,
            trigger: parsed.trigger,
            mood: parsed.mood,
            notes: combined,
            timestamp: new Date().toISOString(),
          });
          all[day] = todayLog;
          writeJsonStorage(CRAVING_LOG_KEY, all);
          emitConnectEvent("connect:rehab-updated");
        }
        if (parsed.kind === "days" && parsed.days != null) {
          const start = new Date();
          start.setDate(start.getDate() - parsed.days);
          const profile = {
            ...(readJsonStorage(REHAB_PROFILE_KEY, {}) || {}),
            startDate: start.toISOString(),
            createdAt: new Date().toISOString(),
          };
          writeJsonStorage(REHAB_PROFILE_KEY, profile);
          emitConnectEvent("connect:rehab-updated");
        }
        let support = "";
        try {
          const rehabProfile = readJsonStorage(REHAB_PROFILE_KEY, {}) || {};
          const reply = await getRecoverySupportMessage({
            substanceType: rehabProfile.substanceType || "recovery",
            daysClean: parsed.days || 0,
            currentMood: parsed.mood || "mixed",
            craving: parsed.intensity || 0,
            message: combined || "I could use some support.",
            triggers: [],
          });
          support = reply?.message || "";
          if (support) {
            const chat = loadLocalList(SUPPORT_CHAT_KEY);
            writeJsonStorage(SUPPORT_CHAT_KEY, [
              ...chat,
              { role: "user", text: combined, timestamp: new Date().toISOString() },
              { role: "assistant", text: support, timestamp: new Date().toISOString() },
            ]);
          }
        } catch (_) {}
        go("/rehab");
        if (parsed.kind === "craving") {
          return {
            success: true,
            message:
              support ||
              `Logged a craving at ${parsed.intensity}/10. I opened Recovery Support.`,
          };
        }
        if (parsed.kind === "days") {
          return {
            success: true,
            message:
              support ||
              `Updated your recovery streak${parsed.days != null ? ` to ${parsed.days} days` : ""}.`,
          };
        }
        return {
          success: true,
          message: support || "Opening Recovery Support. I'm here with you.",
        };
      }

      case "ACCEPT_CONNECT":
      case "DECLINE_CONNECT": {
        const requestName = (searchQuery || label || "").trim();
        const reqRes = await api.get("/connects/getRequest/");
        const requests = unwrapList(reqRes.data, ["requests", "data"]);
        const matched = requestName
          ? matchProfileByName(requests, requestName)
          : requests;
        if (!matched.length) {
          return {
            success: false,
            message: requestName
              ? `No connect request from "${requestName}".`
              : "You have no pending connect requests.",
          };
        }
        const target = matched[0];
        const endpoint =
          action === "ACCEPT_CONNECT" ? "/connects/reqAccept" : "/connects/reqDelete";
        await api.post(endpoint, { profile: target._id });
        return {
          success: true,
          message:
            action === "ACCEPT_CONNECT"
              ? `✅ Accepted ${formatNamedPerson(target)}'s connect request.`
              : `Ignored ${formatNamedPerson(target)}'s connect request.`,
        };
      }

      case "UPDATE_LANGUAGE_SETTINGS": {
        const language = (label || searchQuery || "").trim().toLowerCase();
        const supportedLanguages = [
          "english",
          "bengali",
          "spanish",
          "french",
          "hindi",
        ];

        if (
          !language ||
          !supportedLanguages.some((lang) => language.includes(lang))
        ) {
          return {
            success: false,
            message: `Supported languages: ${supportedLanguages.join(", ")}. Which would you prefer?`,
          };
        }

        try {
          const selectedLang = supportedLanguages.find((lang) =>
            language.includes(lang),
          );
          const languageCode = SETTING_LANGUAGE_CODES[selectedLang];
          if (!languageCode) {
            return {
              success: false,
              message: "Connect can use English or Bangla. Which would you prefer?",
            };
          }
          const res = await api.post("/setting/update", { language: languageCode });
          if (res.data) store.dispatch(loadSettings(res.data));
          return {
            success: true,
            message: `🌐 Language preference updated to ${selectedLang}.`,
          };
        } catch (err) {
          return {
            success: false,
            message: `Failed to update language settings: ${err?.message || "Unknown error"}`,
          };
        }
      }

      // ── Send Message to User ──────────────────────────────────────────
      case "SEND_MESSAGE_TO_USER": {
        const messageContent = (
          messageText ||
          label ||
          searchQuery ||
          ""
        ).trim();
        if (!messageContent) {
          return {
            success: false,
            message: "What message would you like to send?",
          };
        }
        if (!connect) {
          return {
            success: false,
            message: "Please specify which user to send the message to.",
          };
        }
        try {
          const room = [String(myProfile._id), String(connect._id)]
            .sort()
            .join("_");
          try {
            socket.emit("joinRoom", room);
          } catch (_) {}
          const response = await api.post("/message/send", {
            room,
            senderId: myProfile._id,
            receiverId: connect._id,
            message: messageContent,
            attachment: "",
            parent: false,
            messageType: "text",
          });
          const sent = response.data?.data;
          if (sent?._id) {
            try {
              store.dispatch(newMessage(sent, myProfile._id));
            } catch (_) {}
          }

          openStickyChat(connect._id);
          return {
            success: true,
            message: `✅ Message sent to ${connectName}: “${clipText(messageContent, 80)}”. Opening chat…`,
          };
        } catch (err) {
          return {
            success: false,
            message: `Failed to send message: ${err?.response?.data?.reason || err?.response?.data?.message || err?.message || "Unknown error"}`,
          };
        }
      }

      case "SEARCH_USERS":
      case "SEARCH_POSTS":
      case "SEARCH_APP": {
        const query = (searchQuery || label || targetName || "").trim();
        if (!query) {
          return { success: false, message: "What should I search for?" };
        }
        const res = await api.get("/search", { params: { input: query } });
        const users = Array.isArray(res.data?.users) ? res.data.users : [];
        const posts = Array.isArray(res.data?.posts) ? res.data.posts : [];
        const videos = Array.isArray(res.data?.videos) ? res.data.videos : [];
        if (action === "SEARCH_USERS") {
          return {
            success: users.length > 0,
            type: "search-results",
            users,
            posts: [],
            videos: [],
            query,
            message:
              users.length > 0
                ? `Found ${users.length} people for "${query}":`
                : `No people found for "${query}".`,
          };
        }
        if (action === "SEARCH_POSTS") {
          return {
            success: posts.length > 0,
            type: "search-results",
            users: [],
            posts,
            videos: [],
            query,
            message:
              posts.length > 0
                ? `Found ${posts.length} posts for "${query}":`
                : `No posts found for "${query}".`,
          };
        }
        return {
          success: users.length + posts.length + videos.length > 0,
          type: "search-results",
          users,
          posts,
          videos,
          query,
          message: `Search results for "${query}": ${users.length} people, ${posts.length} posts, ${videos.length} videos.`,
        };
      }

      case "LIST_NOTES":
      case "LIST_TASKS":
      case "LIST_NOTIFICATIONS":
      case "LIST_HABITS":
      case "LIST_EVENTS":
      case "LIST_CONNECTS_INFO":
      case "GET_MY_DETAILS":
      case "QUERY_CONTENT": {
        const data = await loadQueryData({
          queryType:
            queryType ||
            (action === "LIST_NOTES"
              ? "notes"
              : action === "LIST_TASKS"
                ? "tasks"
                : action === "LIST_NOTIFICATIONS"
                  ? "notifications"
                  : action === "LIST_HABITS"
                    ? "habits"
                    : action === "LIST_EVENTS"
                      ? "calendar"
                      : action === "LIST_CONNECTS_INFO"
                        ? "connects"
                        : action === "GET_MY_DETAILS"
                          ? "profile"
                          : queryType || "search"),
          searchQuery: searchQuery || label || "",
          targetName: connect ? formatNamedPerson(connect) : searchQuery || "",
          connect,
          myProfile,
        });
        return {
          success: true,
          type: "query-data",
          queryType: data.queryType,
          data: data.payload,
          message: data.summary,
        };
      }

      default:
        return { success: false, message: "Unknown action." };
    }
  } catch (error) {
    console.error("[AgentActions]", action, error);
    return {
      success: false,
      message: `Something went wrong: ${error?.response?.data?.message || error?.message || "Unknown error"}`,
    };
  }
};

/** Runs one fitness / recovery action against the shared server API. */
const runHealthAction = async ({ action, params = {}, messageText, searchQuery, sourceText, go }) => {
  let plan;
  try {
    plan = planHealthAction(action, {
      ...params,
      ...(messageText && !params.message ? { message: messageText } : {}),
      ...(!params.message && !params.question && !params.name && (searchQuery || sourceText)
        ? { message: searchQuery || sourceText, question: searchQuery || sourceText }
        : {}),
    });
  } catch (error) {
    return { success: false, message: error.message };
  }
  if (plan.kind === "navigate") {
    go(plan.route);
    return { success: true, message: plan.message };
  }
  try {
    const response =
      plan.method === "get"
        ? await api.get(plan.url, { params: plan.params })
        : plan.method === "put"
          ? await api.put(plan.url, plan.body)
          : await api.post(plan.url, plan.body);
    if (plan.url.startsWith("/fitness") && plan.method !== "get") {
      invalidateGetCache("/fitness/dashboard");
    }
    const data = response.data;
    const next = plan.thenOpen?.(data);
    if (next) go(next);
    return {
      success: true,
      type: ["FITNESS_SUMMARY", "FOOD_RECOMMENDATIONS", "RECOVERY_SUMMARY"].includes(action)
        ? "health-report"
        : undefined,
      message: plan.format(data),
    };
  } catch (error) {
    const body = error?.response?.data || {};
    if (plan.url.startsWith("/recovery") && (body.code === "NOT_SET_UP" || error?.response?.status === 404)) {
      go("/rehab");
      return {
        success: false,
        message: "Recovery isn't set up yet. Set it up in the Connect app (Menu → Recovery), then I can track it here too.",
      };
    }
    if (plan.url.startsWith("/fitness") && /profile first/i.test(String(body.message || ""))) {
      go("/health/setup");
      return { success: false, message: "Your fitness profile isn't set up yet, so I opened the setup." };
    }
    return { success: false, message: body.message || error?.message || "That did not work. Please try again." };
  }
};

/**
 * Returns display metadata for an action type.
 */
export const getActionMeta = (action) => {
  const map = {
    CHANGE_SETTING: { label: "Change setting", icon: "fa-sliders-h", color: "#12c8ea" },
    SET_RELATIONSHIP: { label: "Set connection relationship", icon: "fa-user-tag", color: "#12c8ea" },
    VIDEO_CALL: { label: "Video Call", icon: "fa-video", color: "#12c8ea" },
    AUDIO_CALL: { label: "Audio Call", icon: "fa-phone-alt", color: "#00c851" },
    SEND_MESSAGE: {
      label: "Message",
      icon: "fa-comment-dots",
      color: "#12c8ea",
    },
    BUMP: { label: "Bump", icon: "fa-hand-rock", color: "#f59e0b" },
    INVITE_LUDO: { label: "Invite to Ludo", icon: "fa-dice", color: "#06acce" },
    INVITE_CHESS: { label: "Invite to Chess", icon: "fa-chess", color: "#2E7D32" },
    CREATE_LUDO: { label: "Play Ludo", icon: "fa-gamepad", color: "#06acce" },
    CREATE_CHESS: { label: "Play Chess", icon: "fa-chess", color: "#06acce" },
    CREATE_POST: { label: "Create Post", icon: "fa-pen", color: "#12c8ea" },
    DELETE_POST: { label: "Delete Post", icon: "fa-trash", color: "#ef4444" },
    DOWNLOAD_YOUTUBE: {
      label: "YouTube Download",
      icon: "fa-download",
      color: "#ef4444",
    },
    OPEN_VIDEO_PLAYER: {
      label: "Video Player",
      icon: "fa-play-circle",
      color: "#06acce",
    },
    UPDATE_SETTINGS: { label: "Update Settings", icon: "fa-cog", color: "#12c8ea" },
    LOG_HEALTH: { label: "Health Log", icon: "fa-heartbeat", color: "#00c851" },
    LOG_RECOVERY: { label: "Recovery Log", icon: "fa-shield-alt", color: "#00c851" },
    RECOVERY_SUPPORT: {
      label: "Recovery Support",
      icon: "fa-hands-helping",
      color: "#00c851",
    },
    CREATE_STORY: { label: "Create Story", icon: "fa-camera", color: "#f59e0b" },
    SEARCH_APP: { label: "Search", icon: "fa-search", color: "#12c8ea" },
    SEARCH_USERS: { label: "Find People", icon: "fa-user", color: "#12c8ea" },
    SEARCH_POSTS: { label: "Search Posts", icon: "fa-file-alt", color: "#12c8ea" },
    QUERY_CONTENT: { label: "Look Up", icon: "fa-info-circle", color: "#06acce" },
    LIST_NOTES: { label: "Notes", icon: "fa-sticky-note", color: "#f59e0b" },
    LIST_TASKS: { label: "Tasks", icon: "fa-tasks", color: "#12c8ea" },
    LIST_NOTIFICATIONS: {
      label: "Notifications",
      icon: "fa-bell",
      color: "#f59e0b",
    },
    LIST_HABITS: { label: "Habits", icon: "fa-check-double", color: "#00c851" },
    LIST_EVENTS: { label: "Calendar", icon: "fa-calendar-alt", color: "#12c8ea" },
    LIST_CONNECTS_INFO: { label: "Connects", icon: "fa-users", color: "#12c8ea" },
    GET_MY_DETAILS: { label: "My Details", icon: "fa-id-card", color: "#12c8ea" },
    FITNESS_DASHBOARD: { label: "Fitness Dashboard", icon: "fa-heartbeat", color: "#00c851" },
    FITNESS_RECOMMENDATIONS: { label: "Food Recommendations", icon: "fa-utensils", color: "#00c851" },
    FITNESS_PROGRESS: { label: "Fitness Progress", icon: "fa-chart-line", color: "#12c8ea" },
    LOG_FITNESS_MEAL: { label: "Log Fitness Meal", icon: "fa-apple-alt", color: "#00c851" },
    LOG_FITNESS_WEIGHT: { label: "Log Fitness Weight", icon: "fa-weight", color: "#12c8ea" },
    CREATE_FITNESS_REMINDER: { label: "Fitness Reminder", icon: "fa-bell", color: "#f59e0b" },
    FITNESS_SUMMARY: { label: "Today's Fitness", icon: "fa-heartbeat", color: "#00c851" },
    LOG_MEAL: { label: "Log Meal", icon: "fa-utensils", color: "#00c851" },
    LOG_WEIGHT: { label: "Log Weight", icon: "fa-weight", color: "#12c8ea" },
    LOG_WATER: { label: "Log Water", icon: "fa-tint", color: "#12c8ea" },
    LOG_STEPS: { label: "Log Steps", icon: "fa-shoe-prints", color: "#00c851" },
    LOG_SLEEP: { label: "Log Sleep", icon: "fa-bed", color: "#8b5cf6" },
    LOG_WORKOUT: { label: "Log Workout", icon: "fa-dumbbell", color: "#00c851" },
    FITNESS_REMINDER: { label: "Fitness Reminder", icon: "fa-bell", color: "#f59e0b" },
    FOOD_RECOMMENDATIONS: { label: "Food Suggestions", icon: "fa-apple-alt", color: "#00c851" },
    RECOVERY_SUMMARY: { label: "Recovery Progress", icon: "fa-seedling", color: "#00c851" },
    RECOVERY_CHECKIN: { label: "Recovery Check-in", icon: "fa-clipboard-check", color: "#12c8ea" },
    LOG_CRAVING: { label: "Log Craving", icon: "fa-fire-alt", color: "#f59e0b" },
    LOG_LAPSE: { label: "Record a Slip", icon: "fa-undo", color: "#f59e0b" },
    ASK_RECOVERY_COACH: { label: "Recovery Coach", icon: "fa-hands-helping", color: "#00c851" },
    RECOVERY_SOS: { label: "SOS", icon: "fa-life-ring", color: "#ff4444" },
    RECOVERY_HELP: { label: "Get Help Now", icon: "fa-phone-alt", color: "#ff4444" },
    ASK_FITNESS_COACH: { label: "Fitness Coach", icon: "fa-user-md", color: "#00c851" },
    ACCEPT_CONNECT: {
      label: "Accept Request",
      icon: "fa-user-check",
      color: "#00c851",
    },
    DECLINE_CONNECT: {
      label: "Decline Request",
      icon: "fa-user-times",
      color: "#ef4444",
    },
    OPEN_NOTIFICATIONS: {
      label: "Notifications",
      icon: "fa-bell",
      color: "#f59e0b",
    },
    CREATE_EVENT: { label: "Add Event", icon: "fa-calendar-plus", color: "#12c8ea" },
    EDIT_EVENT: { label: "Edit Event", icon: "fa-calendar-alt", color: "#12c8ea" },
    DELETE_EVENT: { label: "Delete Event", icon: "fa-trash", color: "#ef4444" },
    CREATE_HABIT: { label: "Add Habit", icon: "fa-plus", color: "#00c851" },
    EDIT_HABIT: { label: "Edit Habit", icon: "fa-edit", color: "#00c851" },
    DELETE_HABIT: { label: "Delete Habit", icon: "fa-trash", color: "#ef4444" },
    SEARCH_YOUTUBE: {
      label: "YouTube Search",
      icon: "fa-search",
      color: "#ef4444",
    },
    SEARCH_VIDEO: { label: "Find Video", icon: "fa-play", color: "#06acce" },
    BLOCK: { label: "Block", icon: "fa-ban", color: "#ef4444" },
    UNBLOCK: { label: "Unblock", icon: "fa-check-circle", color: "#00c851" },
    VIEW_PROFILE: { label: "View Profile", icon: "fa-user", color: "#12c8ea" },
    NAVIGATE_PROFILE: {
      label: "Go to Profile",
      icon: "fa-external-link-alt",
      color: "#12c8ea",
    },
    GET_LOCATION: {
      label: "Get Location",
      icon: "fa-map-marker-alt",
      color: "#f97316",
    },
    GET_BIO: {
      label: "Get Bio",
      icon: "fa-file-alt",
      color: "#06acce",
    },
    ADD_CONNECT: { label: "Add Connect", icon: "fa-user-plus", color: "#12c8ea" },
    UNFRIEND: { label: "Unfriend", icon: "fa-user-times", color: "#ef4444" },
    NAVIGATE: { label: "Go", icon: "fa-arrow-right", color: "#12c8ea" },
    LIST_CONNECTS: { label: "Connects Page", icon: "fa-users", color: "#12c8ea" },
    OPEN_MESSAGES: { label: "Messages", icon: "fa-envelope", color: "#12c8ea" },
    OPEN_CONNECTS: { label: "Connects Page", icon: "fa-users", color: "#12c8ea" },
    CREATE_NOTE: {
      label: "Create Note",
      icon: "fa-sticky-note",
      color: "#f59e0b",
    },
    EDIT_NOTE: { label: "Edit Note", icon: "fa-edit", color: "#f59e0b" },
    DELETE_NOTE: { label: "Delete Note", icon: "fa-trash", color: "#ef4444" },
    CREATE_TASK: { label: "Create Task", icon: "fa-tasks", color: "#12c8ea" },
    EDIT_TASK: { label: "Edit Task", icon: "fa-edit", color: "#12c8ea" },
    DELETE_TASK: { label: "Delete Task", icon: "fa-trash", color: "#ef4444" },
    ADD_RECOVERY_DATA: {
      label: "Add Recovery Data",
      icon: "fa-shield-alt",
      color: "#00c851",
    },
    UPDATE_LANGUAGE_SETTINGS: {
      label: "Change Language",
      icon: "fa-globe",
      color: "#12c8ea",
    },
    SEND_MESSAGE_TO_USER: {
      label: "Send Message",
      icon: "fa-paper-plane",
      color: "#12c8ea",
    },
  };
  return map[action] || { label: action, icon: "fa-bolt", color: "#12c8ea" };
};

const agentActions = { executeAction, getActionMeta };

export default agentActions;
