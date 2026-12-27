import api from "../api/api";
import { getPresence } from "./presence";

const memoryCache = new Map();
const inflightRequests = new Map();

const now = () => Date.now();

// Past its TTL an entry no longer counts as fresh, but it is kept so the next
// start can paint it while the fresh copy loads (see peekCachedResource), and
// so it is still there when the network is not. Only entries this old go.
const STALE_ENTRY_LIMIT_MS = 7 * 24 * 60 * 60 * 1000;

const readStorageCache = (key, ttlMs) => {
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return null;

    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== "object") return null;

    const age = parsed.timestamp ? now() - parsed.timestamp : 0;
    if (age > STALE_ENTRY_LIMIT_MS) {
      localStorage.removeItem(key);
      return null;
    }
    if (ttlMs && parsed.timestamp && age > ttlMs) {
      return null;
    }

    return parsed.data ?? null;
  } catch (error) {
    return null;
  }
};

const writeStorageCache = (key, data) => {
  try {
    localStorage.setItem(
      key,
      JSON.stringify({
        timestamp: now(),
        data,
      }),
    );
  } catch (error) {
    // Ignore storage write failures
  }
};

const readMemoryCache = (key, ttlMs) => {
  const cached = memoryCache.get(key);
  if (!cached) return null;

  if (ttlMs && now() - cached.timestamp > ttlMs) {
    memoryCache.delete(key);
    return null;
  }

  return cached.data;
};

const writeMemoryCache = (key, data) => {
  memoryCache.set(key, {
    timestamp: now(),
    data,
  });
};

// Request config for a fetcher: a forced refresh also skips api.js's
// short-lived GET response cache, or it could get the same stale copy back.
const readConfig = (forceRefresh, config = {}) =>
  forceRefresh ? { ...config, skipGetCache: true } : config;

const getCachedResource = async ({
  key,
  storageKey = key,
  fetcher,
  ttlMs = 30000,
  storageTtlMs = ttlMs,
  forceRefresh = false,
}) => {
  if (!forceRefresh) {
    const memoryData = readMemoryCache(key, ttlMs);
    if (memoryData !== null) return memoryData;

    const storageData = readStorageCache(storageKey, storageTtlMs);
    if (storageData !== null) {
      writeMemoryCache(key, storageData);
      return storageData;
    }
  }

  // A forced refresh does not join a request that started before it.
  if (!forceRefresh && inflightRequests.has(key)) {
    return inflightRequests.get(key);
  }

  const request = (async () => {
    const data = await fetcher({ forceRefresh });
    writeMemoryCache(key, data);
    writeStorageCache(storageKey, data);
    return data;
  })();

  inflightRequests.set(key, request);

  try {
    return await request;
  } finally {
    if (inflightRequests.get(key) === request) inflightRequests.delete(key);
  }
};

// The last stored copy of a resource even when it is past its TTL (up to
// `maxAgeMs` old), for painting at once before a fresh fetch replaces it.
// Never triggers a request.
export const peekCachedResource = (key, maxAgeMs = STALE_ENTRY_LIMIT_MS) => {
  if (!key) return null;
  const memoryData = readMemoryCache(key, maxAgeMs);
  if (memoryData !== null) return memoryData;
  return readStorageCache(key, maxAgeMs);
};

export const primeCachedResource = (key, data, storageKey = key) => {
  writeMemoryCache(key, data);
  writeStorageCache(storageKey, data);
};

export const invalidateCachedResource = (key) => {
  if (!key) return;
  memoryCache.delete(key);
  try {
    localStorage.removeItem(key);
  } catch (error) {
    // Ignore storage failures
  }
};

const RESOURCE_KEY = /^(profile|profileLite|chatList|homeStories|profileHasStory|profilePosts|onlineStatus):/;

/** Logging out: forgets every profile, chat list and story this browser kept. */
export const forgetCachedResources = () => {
  memoryCache.clear();
  try {
    Object.keys(localStorage)
      .filter((key) => RESOURCE_KEY.test(key))
      .forEach((key) => localStorage.removeItem(key));
  } catch (error) {
    // Ignore storage failures
  }
};

export const fetchProfileCached = async (
  profileId,
  { ttlMs = 60000, storageTtlMs = 300000, forceRefresh = false, lite = false } = {},
) => {
  if (!profileId) return null;

  const cacheKey = lite ? `profileLite:${profileId}` : `profile:${profileId}`;

  return getCachedResource({
    key: cacheKey,
    storageKey: cacheKey,
    ttlMs,
    storageTtlMs,
    forceRefresh,
    fetcher: async ({ forceRefresh: force } = {}) => {
      const response = await api.get(
        "/profile",
        readConfig(force, {
          params: lite ? { profileId, lite: 1 } : { profileId },
        }),
      );
      const profile = response.data?.profile || response.data;
      if (profile && !lite) {
        writeMemoryCache(`profileLite:${profileId}`, profile);
      }
      return profile;
    },
  });
};

export const fetchHomeStoriesCached = async (
  profileId = "guest",
  { ttlMs = 30000, storageTtlMs = 300000, forceRefresh = false } = {},
) => {
  const cacheKey = `homeStories:${profileId || "guest"}`;

  return getCachedResource({
    key: cacheKey,
    storageKey: cacheKey,
    ttlMs,
    storageTtlMs,
    forceRefresh,
    fetcher: async ({ forceRefresh: force } = {}) => {
      const response = await api.get("/story/", readConfig(force));
      return Array.isArray(response.data) ? response.data : [];
    },
  });
};

const parseOnlineStatusPayload = (data, fallbackIds = []) => {
  const statuses = {};
  if (data?.statuses && typeof data.statuses === "object") {
    Object.entries(data.statuses).forEach(([id, status]) => {
      statuses[String(id)] = {
        isActive: Boolean(status?.isActive),
        lastSeen: status?.lastSeen || null,
      };
    });
  }

  if (fallbackIds.length === 1 && data && data.isActive !== undefined) {
    const id = String(fallbackIds[0]);
    statuses[id] = {
      isActive: Boolean(data.isActive),
      lastSeen: data.lastSeen || statuses[id]?.lastSeen || null,
    };
  }

  return statuses;
};

export const fetchOnlineStatusesCached = async (
  profileIds,
  { ttlMs = 30000, forceRefresh = false } = {},
) => {
  const ids = [
    ...new Set((profileIds || []).map((id) => String(id || "")).filter(Boolean)),
  ];
  if (ids.length === 0) return {};

  const statuses = {};
  const missingIds = [];

  ids.forEach((id) => {
    // Socket presence is live and authoritative.
    const live = getPresence(id);
    if (live) {
      statuses[id] = live;
      return;
    }
    if (!forceRefresh) {
      const cached = readMemoryCache(`onlineStatus:${id}`, ttlMs);
      if (cached !== null) {
        statuses[id] = cached;
        return;
      }
    }
    missingIds.push(id);
  });

  if (missingIds.length === 0) return statuses;

  const inflightKey = `onlineStatusBatch:${[...missingIds].sort().join(",")}`;
  if (inflightRequests.has(inflightKey)) {
    const inflightStatuses = await inflightRequests.get(inflightKey);
    return { ...inflightStatuses, ...statuses };
  }

  const request = (async () => {
    const response = await api.get(
      "/profile/online-status",
      readConfig(forceRefresh, {
        params:
          missingIds.length === 1
            ? { profileId: missingIds[0] }
            : { profileIds: missingIds.join(",") },
      }),
    );
    const batch = parseOnlineStatusPayload(response.data, missingIds);
    missingIds.forEach((id) => {
      const status = batch[id] || { isActive: false, lastSeen: null };
      writeMemoryCache(`onlineStatus:${id}`, status);
      statuses[id] = status;
    });
    return statuses;
  })();

  inflightRequests.set(inflightKey, request);
  try {
    return await request;
  } finally {
    inflightRequests.delete(inflightKey);
  }
};

export const fetchChatListCached = async (
  profileId,
  { ttlMs = 30000, storageTtlMs = 120000, forceRefresh = false } = {},
) => {
  if (!profileId) return [];

  return getCachedResource({
    key: `chatList:${profileId}`,
    storageKey: `chatList:${profileId}`,
    ttlMs,
    storageTtlMs,
    forceRefresh,
    fetcher: async () => {
      // `requests`: with the people of pending connect requests. Never from
      // api.js's response cache, which knows nothing of what others do.
      const response = await api.get("/message/chatList", {
        params: { profileId, requests: 1 },
        skipGetCache: true,
      });
      const body = response.data;
      const contacts = Array.isArray(body)
        ? body
        : Array.isArray(body?.contacts)
          ? body.contacts
          : Array.isArray(body?.data)
            ? body.data
            : [];

      contacts.forEach((contact) => {
        const personId = contact?.person?._id;
        if (!personId) return;
        writeMemoryCache(`onlineStatus:${personId}`, {
          isActive: Boolean(contact.isOnline),
          lastSeen: contact.lastSeen || null,
        });
      });

      return contacts;
    },
  });
};

export const fetchProfileHasStoryCached = async (
  profileId,
  { ttlMs = 60000, storageTtlMs = 300000, forceRefresh = false } = {},
) => {
  if (!profileId) return null;

  return getCachedResource({
    key: `profileHasStory:${profileId}`,
    storageKey: `profileHasStory:${profileId}`,
    ttlMs,
    storageTtlMs,
    forceRefresh,
    fetcher: async ({ forceRefresh: force } = {}) => {
      const response = await api.get(
        "/profile/hasStory",
        readConfig(force, { params: { profileId } }),
      );
      return response.data;
    },
  });
};

export const fetchProfilePostsCached = async (
  profileId,
  { ttlMs = 60000, storageTtlMs = 180000, forceRefresh = false } = {},
) => {
  if (!profileId) return [];

  return getCachedResource({
    key: `profilePosts:${profileId}`,
    storageKey: `profilePosts:${profileId}`,
    ttlMs,
    storageTtlMs,
    forceRefresh,
    fetcher: async ({ forceRefresh: force } = {}) => {
      const response = await api.get(
        "/post/myPosts",
        readConfig(force, { params: { profile: profileId } }),
      );
      return Array.isArray(response.data) ? response.data : [];
    },
  });
};

export const prependProfilePostCache = (profileId, post) => {
  if (!profileId || !post) return;

  const key = `profilePosts:${profileId}`;
  const cachedPosts = readMemoryCache(key) ?? readStorageCache(key) ?? [];
  const nextPosts = [
    post,
    ...cachedPosts.filter((cachedPost) => cachedPost?._id !== post?._id),
  ];

  primeCachedResource(key, nextPosts);
};

export const removeProfilePostCache = (profileId, postId) => {
  if (!profileId || !postId) return;

  const key = `profilePosts:${profileId}`;
  const cachedPosts = readMemoryCache(key) ?? readStorageCache(key) ?? [];
  const nextPosts = cachedPosts.filter((post) => post?._id !== postId);

  primeCachedResource(key, nextPosts);
};

export const updateProfilePostCache = (profileId, updatedPost) => {
  if (!profileId || !updatedPost?._id) return;

  const key = `profilePosts:${profileId}`;
  const cachedPosts = readMemoryCache(key) ?? readStorageCache(key) ?? [];
  const nextPosts = cachedPosts.map((post) => {
    if (post?._id !== updatedPost._id) return post;

    return {
      ...post,
      ...updatedPost,
      author:
        updatedPost?.author && typeof updatedPost.author === "object"
          ? updatedPost.author
          : post?.author,
      parentPost:
        updatedPost?.parentPost && typeof updatedPost.parentPost === "object"
          ? updatedPost.parentPost
          : post?.parentPost,
      comments:
        Array.isArray(updatedPost?.comments) &&
        updatedPost.comments.some((comment) => comment && typeof comment === "object")
          ? updatedPost.comments
          : post?.comments,
    };
  });

  primeCachedResource(key, nextPosts);
};
