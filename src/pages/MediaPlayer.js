import React, {
  useState,
  useRef,
  useEffect,
  useCallback,
  useMemo,
} from "react";
import { useSelector } from "react-redux";
import { useLocation, useNavigate } from "react-router-dom";
import "./MediaPlayer.css";
import useIsMobile from "../utils/useIsMobile";
import { useWatchPipOptional } from "../contexts/WatchPipContext";
import { buildLibraryPipPayloadFromVideo } from "../utils/watchPipHelpers";
import {
  loadCustomPlaylist,
  saveCustomPlaylist,
  loadWatchPlaylistItems,
  loadSavedPlaylistItems,
  mergePlaylist,
  filterPlaylist,
  sortPlaylist,
  loadPlaylistOrder,
  savePlaylistOrder,
  reorderPlaylistIds,
  syncPlaylistOrder,
  getTypeLabel,
  getSourceLabel,
  normalizePlaylistItem,
  loadPlayQueue,
  savePlayQueue,
  videoToQueueItem,
  clampPlayCount,
  MIN_PLAY_COUNT,
  MAX_PLAY_COUNT,
  FILTER_OPTIONS,
  SORT_OPTIONS,
  watchesToPlaylistItems,
  getCachedSavedPlaylist,
  loadSavedPlaylists,
  saveNamedPlaylist,
  deleteNamedPlaylist,
} from "../utils/videoPlayerLibrary";
import WatchCacheManager, {
  WATCH_CACHE_EVENT,
} from "../utils/watchCacheManager";
import PlayerArtwork from "../components/watch/PlayerArtwork";
import { setPlayerMode, usePlayerMode } from "../utils/playerMode";
import { setRepeatPlaylist, useRepeatPlaylist } from "../utils/playerRepeat";
import { usePlayableSrc, useTrackPreload } from "../utils/playerPreload";
import useMediaSession from "../hooks/useMediaSession";
import useBackgroundAudioHandoff from "../hooks/useBackgroundAudioHandoff";
import api from "../api/api";
import { getYtDownloadApiUrl, normalizeServerUrl } from "../utils/offlineUtils";
import { showErrorToast, showInfoToast, showSuccessToast } from "../utils/toastUtils";
import {
  isLocalSrc,
  isOffline,
  readyStateToStart,
  withMediaType,
} from "../utils/localMedia";
import { isWatchDownloadActive, subscribeWatchDownloads } from "../utils/watchDownloadProgress";
import { DOWNLOAD_CANCELLED } from "../utils/downloadQueue";
import { addYoutubeDownload, subscribeYoutubeDownloads, youtubeStageLabel } from "../utils/ytDownloadJobs";
import { saveVideoFromUrl, getAllSavedVideos } from "../utils/useSavedVideos";
import {
  isVideoFile,
  stripExtension,
  saveLocalVideo,
  loadLocalVideos,
  deleteLocalVideo,
} from "../utils/localVideoStore";
import {
  loadLastPlayback,
  saveLastPlayback,
  findLastPlaybackIndex,
  getResumePosition,
  isSamePlayback,
} from "../utils/mediaPlayerResume";

const MediaPlayer = () => {
  const navigate = useNavigate();
  const myProfileId = useSelector((state) => state.profile?._id);
  const location = useLocation();
  const watchPip = useWatchPipOptional();
  const isMobile = useIsMobile();
  const [isTouchDevice, setIsTouchDevice] = useState(false);

  useEffect(() => {
    setIsTouchDevice(
      "ontouchstart" in window ||
        navigator.maxTouchPoints > 0 ||
        window.matchMedia("(pointer: coarse)").matches,
    );
  }, []);

  const [customVideos, setCustomVideos] = useState(() => loadCustomPlaylist());
  const playUrlHandledRef = useRef(false);

  useEffect(() => {
    const playUrl = String(location.state?.playUrl || "").trim();
    if (!playUrl || playUrlHandledRef.current) return;
    playUrlHandledRef.current = true;
    const newVideo = normalizePlaylistItem({
      id: `agent-${Date.now()}`,
      url: playUrl,
      title: location.state?.playTitle || "Video",
      type: "url",
      online: true,
    });
    if (!newVideo) return;
    setCustomVideos((prev) => {
      if (prev.some((video) => video.url === playUrl || video.id === newVideo.id)) {
        return prev;
      }
      return [...prev, newVideo];
    });
  }, [location.state]);

  const [watchVideos, setWatchVideos] = useState(() =>
    watchesToPlaylistItems(
      WatchCacheManager.getCachedFeed(myProfileId) || [],
    ),
  );
  const [savedVideos, setSavedVideos] = useState(
    () => getCachedSavedPlaylist() || [],
  );
  const hasHydratedLibrary =
    watchVideos.length > 0 ||
    savedVideos.length > 0 ||
    customVideos.length > 0;
  const [libraryLoading, setLibraryLoading] = useState(!hasHydratedLibrary);
  const [libraryError, setLibraryError] = useState("");

  const [currentVideoIndex, setCurrentVideoIndex] = useState(0);
  const [videoUrl, setVideoUrl] = useState("");
  const [videoTitle, setVideoTitle] = useState("");
  const [isPlaying, setIsPlaying] = useState(false);
  // Repeat playlist: remembered, and shared with the pop-out.
  const isLooping = useRepeatPlaylist();
  const [filter, setFilter] = useState("all");
  const [sortMode, setSortMode] = useState("custom");
  const [searchQuery, setSearchQuery] = useState("");
  const [youtubeResults, setYoutubeResults] = useState([]);
  const [youtubeSearching, setYoutubeSearching] = useState(false);
  const [youtubeSearchError, setYoutubeSearchError] = useState("");
  const [serverWatchResults, setServerWatchResults] = useState([]);
  const [watchAuthors, setWatchAuthors] = useState({});
  const [watchSearching, setWatchSearching] = useState(false);
  const [watchSearchError, setWatchSearchError] = useState("");
  const [searchOpen, setSearchOpen] = useState(false);
  const [searchScope, setSearchScope] = useState("all");
  const [libraryQuery, setLibraryQuery] = useState("");
  const [activeTab, setActiveTab] = useState("queue");
  const searchBoxRef = useRef(null);
  // Up next entry -> its download ({ jobId, error }), shown under it.
  const [youtubeDownloads, setYoutubeDownloads] = useState({});
  const [youtubeJobs, setYoutubeJobs] = useState([]);
  useEffect(() => subscribeYoutubeDownloads(({ jobs }) => setYoutubeJobs(jobs)), []);
  const [playlistOrder, setPlaylistOrder] = useState(() => loadPlaylistOrder());
  const [playQueue, setPlayQueue] = useState(() => loadPlayQueue());
  const [queueIndex, setQueueIndex] = useState(0);
  const [playPass, setPlayPass] = useState(1);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [dragIndex, setDragIndex] = useState(null);
  const [queueDragIndex, setQueueDragIndex] = useState(null);
  const [savedPlaylists, setSavedPlaylists] = useState([]);
  const [playlistName, setPlaylistName] = useState("");
  const [savingPlaylist, setSavingPlaylist] = useState(false);

  const videoRef = useRef(null);
  const fileInputRef = useRef(null);
  const folderInputRef = useRef(null);
  const blobUrlsRef = useRef(new Set());
  const [localFilesHydrated, setLocalFilesHydrated] = useState(false);
  // Videos stored on this device (IndexedDB) play from there, never streamed.
  // Keyed by saved-video id; values are blob: URLs.
  const [offlineUrls, setOfflineUrls] = useState(() => new Map());
  // Until the device's list has been read, no track gets a source: it would
  // stream (or, offline, fail on a blob: URL left from the last visit) and
  // then switch to the stored copy.
  const [offlineChecked, setOfflineChecked] = useState(false);
  useEffect(() => {
    const timer = window.setTimeout(() => setOfflineChecked(true), 1500);
    return () => window.clearTimeout(timer);
  }, []);
  const refreshOfflineUrls = useCallback(() => {
    getAllSavedVideos((rows) => {
      const next = new Map();
      (rows || []).forEach((row) => {
        if (!row?.videoURL || row.id == null) return;
        next.set(String(row.id), row.videoURL);
        blobUrlsRef.current.add(row.videoURL);
      });
      setOfflineUrls((prev) => {
        if (
          prev.size === next.size &&
          [...next.keys()].every((k) => prev.has(k))
        ) {
          next.forEach((url) => {
            try { URL.revokeObjectURL(url); } catch (_) {}
            blobUrlsRef.current.delete(url);
          });
          return prev;
        }
        return next;
      });
      setOfflineChecked(true);
    });
  }, []);
  useEffect(() => {
    refreshOfflineUrls();
  }, [refreshOfflineUrls]);
  const [isDraggingFiles, setIsDraggingFiles] = useState(false);
  const [localImport, setLocalImport] = useState(null);

  useEffect(() => {
    let cancelled = false;
    loadLocalVideos().then(async (stored) => {
      const rows = await Promise.all(
        stored.map(async (row) =>
          row?.blob ? { ...row, blob: await withMediaType(row.blob) } : null,
        ),
      );
      if (cancelled) return;
      const restored = rows
        .map((row) => {
          if (!row?.blob) return null;
          const url = URL.createObjectURL(row.blob);
          blobUrlsRef.current.add(url);
          return normalizePlaylistItem({
            id: row.id,
            url,
            title: row.title || stripExtension(row.name),
            type: "file",
            online: false,
          });
        })
        .filter(Boolean);
      if (restored.length) {
        setCustomVideos((prev) => [
          ...prev.filter((v) => !restored.some((r) => r.id === v.id)),
          ...restored,
        ]);
      }
      setLocalFilesHydrated(true);
    });
    return () => {
      cancelled = true;
    };
  }, []);
  const skipPipOnUnmount = useRef(false);
  const currentVideoRef = useRef(null);
  const playSrcRef = useRef("");
  const playlistPipRef = useRef([]);
  const loopingRef = useRef(false);
  const loadedTrackKeyRef = useRef("");
  const audioModeRef = useRef(false);
  const loadedAudioModeRef = useRef(false);
  // Where to carry on while the same track loads from another source.
  const sourceSwapRef = useRef(null);
  const pipReturnRef = useRef(null);
  const currentPlaybackRef = useRef(null);
  const resumeHandledRef = useRef(false);
  const libraryRefreshRef = useRef(null);
  const [libraryRefreshed, setLibraryRefreshed] = useState(false);
  // Save-to-Saved-Videos progress, keyed by saved-video id.
  const [saveDownloads, setSaveDownloads] = useState({});
  // Reopen the last video, paused at the same spot. Skipped when the page was
  // opened to play something specific (AI agent link, pop-out "expand").
  const explicitOpen = !!(location.state?.playUrl || location.state?.videoId);
  const lastPlaybackRef = useRef(undefined);
  if (lastPlaybackRef.current === undefined) {
    lastPlaybackRef.current = explicitOpen ? null : loadLastPlayback();
  }
  // While active, the video shown on open loads paused instead of autoplaying.
  // `decided` = the last video was found (or given up on); `target` = that video.
  const openHoldRef = useRef({
    active: !explicitOpen,
    decided: false,
    finished: false,
    selectedIndex: null,
    target: null,
    positionApplied: false,
  });
  const usingQueueRef = useRef(false);
  const [currentTime, setCurrentTime] = useState(0);
  const [duration, setDuration] = useState(0);
  const [playbackRate, setPlaybackRate] = useState(1);
  const [mediaReady, setMediaReady] = useState(false);
  const [mediaElement, setMediaElement] = useState(null);
  const playerMode = usePlayerMode();
  const audioMode = playerMode === "audio";

  // Search runs against two sources in parallel: Watches stored on our server
  // (all of them, not just the recent feed cached in the library) and YouTube.
  useEffect(() => {
    const query = searchQuery.trim();
    if (!query) {
      setYoutubeResults([]);
      setYoutubeSearchError("");
      setServerWatchResults([]);
      setWatchSearchError("");
      setYoutubeSearching(false);
      setWatchSearching(false);
      return undefined;
    }
    const controller = new AbortController();
    const isAbort = (error) =>
      error?.name === "CanceledError" || error?.name === "AbortError";
    setYoutubeSearching(true);
    setWatchSearching(true);
    const timer = setTimeout(() => {
      setYoutubeSearchError("");
      setWatchSearchError("");
      api
        .get("watch/search", {
          params: { q: query, limit: 12 },
          signal: controller.signal,
        })
        .then((response) => {
          const list = Array.isArray(response.data) ? response.data : [];
          const authors = {};
          list.forEach((w) => {
            const author = w?.author;
            const name =
              author?.displayName ||
              author?.fullName ||
              [author?.user?.firstName, author?.user?.surname].filter(Boolean).join(" ");
            if (w?._id && name) authors[String(w._id)] = name;
          });
          setWatchAuthors((prev) => ({ ...prev, ...authors }));
          setServerWatchResults(watchesToPlaylistItems(list));
        })
        .catch((error) => {
          if (isAbort(error)) return;
          setServerWatchResults([]);
          setWatchSearchError("Could not search Watches on the server.");
        })
        .finally(() => {
          if (!controller.signal.aborted) setWatchSearching(false);
        });
      api
        .get(`${normalizeServerUrl(getYtDownloadApiUrl())}/youtube/search`, {
          params: { q: query, maxResults: 8, _ts: Date.now() },
          signal: controller.signal,
        })
        .then((response) => setYoutubeResults(response.data?.items || []))
        .catch((error) => {
          if (isAbort(error)) return;
          setYoutubeSearchError(error?.response?.data?.error || "YouTube search failed.");
          setYoutubeResults([]);
        })
        .finally(() => {
          if (!controller.signal.aborted) setYoutubeSearching(false);
        });
    }, 350);
    return () => {
      controller.abort();
      clearTimeout(timer);
    };
  }, [searchQuery]);

  // Close the results dropdown on outside click or Escape.
  useEffect(() => {
    if (!searchOpen) return undefined;
    const onPointerDown = (event) => {
      if (searchBoxRef.current && !searchBoxRef.current.contains(event.target)) {
        setSearchOpen(false);
      }
    };
    const onKeyDown = (event) => {
      if (event.key === "Escape") setSearchOpen(false);
    };
    document.addEventListener("mousedown", onPointerDown);
    document.addEventListener("touchstart", onPointerDown);
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("mousedown", onPointerDown);
      document.removeEventListener("touchstart", onPointerDown);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [searchOpen]);

  const setVideoElementRef = useCallback((node) => {
    videoRef.current = node;
    setMediaElement(node || null);
  }, []);

  const allVideos = useMemo(
    () => mergePlaylist(watchVideos, savedVideos, customVideos),
    [watchVideos, savedVideos, customVideos],
  );

  const filteredVideos = useMemo(() => {
    let list = filterPlaylist(allVideos, filter);
    const q = libraryQuery.trim().toLowerCase();
    if (q) {
      list = list.filter((v) => v.title.toLowerCase().includes(q));
    }
    return sortPlaylist(list, sortMode, playlistOrder);
  }, [allVideos, filter, libraryQuery, sortMode, playlistOrder]);

  // Watch results = library Watches/saved copies matching the query (instant)
  // followed by server matches, de-duplicated by Watch id.
  const watchResults = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return [];
    const seen = new Set();
    const out = [];
    const push = (video) => {
      const key = String(video.sourceId || video.id);
      if (seen.has(key)) return;
      seen.add(key);
      out.push(video);
    };
    allVideos
      .filter(
        (v) =>
          (v.type === "watch" || v.type === "saved") &&
          v.title.toLowerCase().includes(q),
      )
      .forEach(push);
    serverWatchResults.forEach(push);
    return out.slice(0, 15);
  }, [searchQuery, allVideos, serverWatchResults]);

  const showSearchPanel = searchOpen && !!searchQuery.trim();

  const usingQueue = playQueue.length > 0;
  const playbackList = useMemo(() => {
    if (playQueue.length > 0) return playQueue;
    return filteredVideos.map((video) => ({
      queueId: video.id,
      videoId: video.id,
      url: video.url,
      title: video.title,
      thumbnail: video.thumbnail || "",
      type: video.type,
      playCount: MIN_PLAY_COUNT,
    }));
  }, [playQueue, filteredVideos]);

  const playbackIndex = usingQueue ? queueIndex : currentVideoIndex;
  const currentPlayback = playbackList[playbackIndex] || null;

  // The copy saved in IndexedDB, preferred over streaming from the internet.
  const findOfflineUrl = useCallback(
    (video, videoId) => {
      if (video.type === "file" || !offlineUrls.size) return "";
      return (
        [video.sourceId, video.id, videoId]
          .filter((k) => k != null && k !== "")
          .flatMap((k) => [String(k), String(k).replace(/^saved-/, "")])
          .map((k) => offlineUrls.get(k))
          .find(Boolean) || ""
      );
    },
    [offlineUrls],
  );

  const currentVideo = useMemo(() => {
    if (!currentPlayback) return null;
    const fromLibrary = allVideos.find(
      (video) => video.id === currentPlayback.videoId,
    );
    const base = fromLibrary
      ? { ...fromLibrary, title: currentPlayback.title }
      : {
          id: currentPlayback.videoId,
          url: currentPlayback.url,
          title: currentPlayback.title,
          thumbnail: currentPlayback.thumbnail,
          type: currentPlayback.type,
        };
    const local = findOfflineUrl(base, currentPlayback.videoId);
    if (local) return { ...base, url: local, online: false };
    if (!offlineChecked && base.type !== "file") return { ...base, url: "" };
    return base;
  }, [currentPlayback, allVideos, findOfflineUrl, offlineChecked]);

  // The same list with the address each track will really play from.
  const preloadList = useMemo(() => {
    const byId = new Map(allVideos.map((video) => [video.id, video]));
    return playbackList.map((item) => {
      const base = byId.get(item.videoId) || item;
      return {
        url: findOfflineUrl(base, item.videoId) || base.url,
        thumbnail: base.thumbnail || item.thumbnail,
      };
    });
  }, [playbackList, allVideos, findOfflineUrl]);

  const currentTrackKey = currentPlayback
    ? `${currentPlayback.queueId}:${currentPlayback.url}`
    : "";
  currentVideoRef.current = currentVideo;
  loopingRef.current = isLooping;
  currentPlaybackRef.current = currentPlayback;
  usingQueueRef.current = usingQueue;

  // The pop-out plays the stored copies too (it carries on when this page is
  // left, also offline); it finds tracks by id, not by address.
  const libraryPipPlaylist = useMemo(
    () =>
      playbackList.map((item, index) => ({
        id: item.queueId,
        videoId: item.videoId,
        url: preloadList[index]?.url || item.url,
        title: item.title,
        thumbnail: item.thumbnail || "",
        playCount: clampPlayCount(item.playCount),
      })),
    [playbackList, preloadList],
  );

  // Offline only the tracks stored on this device can play.
  const playableOffline = useMemo(
    () => preloadList.map((item) => isLocalSrc(item.url)),
    [preloadList],
  );
  /**
   * The nearest track from `from` (going by `step`) that can play now: any
   * track while online, a stored one while offline. -1 when there is none.
   * With `wrap` the search goes round the list and may end on `from` itself.
   */
  const findPlayableIndex = useCallback(
    (from, step, wrap) => {
      const count = playableOffline.length;
      const offline = isOffline();
      for (let n = 1; n <= count; n += 1) {
        let index = from + step * n;
        if (wrap) index = ((index % count) + count) % count;
        else if (index < 0 || index >= count) return -1;
        if (!offline || playableOffline[index]) return index;
      }
      return -1;
    },
    [playableOffline],
  );
  playlistPipRef.current = libraryPipPlaylist;

  const isThisPip = watchPip?.pip?.source === "library" && !!watchPip.pip.videoUrl;
  useTrackPreload({
    owner: "media-player",
    playlist: preloadList,
    index: playbackIndex,
    looping: isLooping,
    enabled: !isThisPip,
    playing: isPlaying && mediaReady,
    audioOnly: audioMode,
  });
  const { src: playSrc, onPlaybackError } = usePlayableSrc(
    currentVideo?.url,
    currentTrackKey,
    audioMode,
  );
  playSrcRef.current = playSrc;
  audioModeRef.current = audioMode;
  const backgroundEndedRef = useRef(() => {});
  const backgroundAudio = useBackgroundAudioHandoff(videoRef, {
    src: playSrc,
    enabled: !!currentVideo?.url && !isThisPip,
    loop: isLooping && playbackList.length <= 1,
    onEndedRef: backgroundEndedRef,
  });
  const bgApiRef = useRef(backgroundAudio);
  bgApiRef.current = backgroundAudio;

  const handleMediaError = useCallback(() => {
    const failed = playSrcRef.current;
    const lastSource = !!failed && failed === currentVideoRef.current?.url;
    onPlaybackError(); // a stored or preloaded copy falls back to streaming
    if (lastSource && !isLocalSrc(failed) && isOffline()) {
      showInfoToast("This video is not saved on this device. It plays when you are online again.", {
        title: "You are offline",
        toastId: "media-player-offline",
        autoClose: 4000,
      });
    }
  }, [onPlaybackError]);

  // A track that failed for want of a connection loads again once it is back.
  useEffect(() => {
    const retry = () => {
      const video = videoRef.current;
      if (video?.error && video.getAttribute("src")) video.load();
    };
    window.addEventListener("online", retry);
    return () => window.removeEventListener("online", retry);
  }, []);

  // Select the video that was playing last time (it loads paused, see canplay).
  // Re-checked until the library has refreshed, since new Watches can shift
  // positions in the list.
  useEffect(() => {
    const hold = openHoldRef.current;
    if (hold.finished) return;
    if (!hold.active || isThisPip) {
      hold.finished = true;
      hold.decided = true;
      hold.active = false;
      return;
    }
    // Another video was picked after we selected the saved one: stop here.
    if (hold.selectedIndex != null && playbackIndex !== hold.selectedIndex) {
      hold.finished = true;
      return;
    }
    const settled = libraryRefreshed && localFilesHydrated;
    const saved = lastPlaybackRef.current;
    const idx = saved ? findLastPlaybackIndex(playbackList, saved) : -1;
    if (idx >= 0) {
      if (idx !== playbackIndex) {
        setPlayPass(1);
        if (usingQueue) setQueueIndex(idx);
        else setCurrentVideoIndex(idx);
      }
      hold.selectedIndex = idx;
      hold.target = saved;
      hold.decided = true;
      if (settled) hold.finished = true;
      return;
    }
    // Keep looking until the library and local files have finished loading.
    if (saved && !settled) return;
    hold.decided = true;
    hold.finished = true;
    if (!hold.target) hold.target = currentPlaybackRef.current || null;
  }, [
    playbackList,
    playbackIndex,
    usingQueue,
    isThisPip,
    libraryRefreshed,
    localFilesHydrated,
  ]);

  useEffect(() => {
    // Wait for local files so their saved positions aren't pruned before they load.
    if (!localFilesHydrated) return;
    setPlaylistOrder((prev) => {
      const synced = syncPlaylistOrder(prev, allVideos);
      if (synced.join("|") !== prev.join("|")) {
        savePlaylistOrder(synced);
        return synced;
      }
      return prev;
    });
  }, [allVideos, localFilesHydrated]);

  const refreshLibrary = useCallback(
    async ({ showSpinner = false } = {}) => {
      if (libraryRefreshRef.current) {
        return libraryRefreshRef.current;
      }
      if (showSpinner) setLibraryLoading(true);
      setLibraryError("");
      const refreshPromise = (async () => {
        try {
          const savedPromise = loadSavedPlaylistItems();
          if (!myProfileId) {
            setSavedVideos(await savedPromise);
            return;
          }
          const [watches, saved] = await Promise.all([
            loadWatchPlaylistItems(myProfileId),
            savedPromise,
          ]);
          setWatchVideos(watches);
          setSavedVideos(saved);
        } catch (err) {
          console.error(err);
          setLibraryError("Could not refresh some video sources.");
        } finally {
          setLibraryLoading(false);
          setLibraryRefreshed(true);
          libraryRefreshRef.current = null;
        }
      })();
      libraryRefreshRef.current = refreshPromise;
      return refreshPromise;
    },
    [myProfileId],
  );

  useEffect(() => {
    refreshLibrary();
  }, [refreshLibrary]);

  useEffect(
    () =>
      subscribeWatchDownloads((list) => {
        const byId = {};
        list.forEach((d) => {
          byId[String(d.id)] = d;
        });
        setSaveDownloads(byId);
      }),
    [],
  );

  // A video saved while this page is open shows up in the Saved list.
  useEffect(() => {
    const completed = new Set();
    return subscribeWatchDownloads((list) => {
      const fresh = list.filter(
        (d) => d.status === "completed" && !completed.has(d.id),
      );
      if (fresh.length === 0) return;
      fresh.forEach((d) => completed.add(d.id));
      loadSavedPlaylistItems()
        .then(setSavedVideos)
        .catch(() => {});
    });
  }, []);

  useEffect(() => {
    if (!myProfileId) {
      setSavedPlaylists([]);
      return;
    }
    loadSavedPlaylists()
      .then(setSavedPlaylists)
      .catch((error) => console.error("Failed to load saved playlists:", error));
  }, [myProfileId]);

  useEffect(() => {
    const onWatchCache = (event) => {
      if (event.detail?.profileId !== myProfileId || event.detail?.list !== "feed") {
        return;
      }
      setWatchVideos(watchesToPlaylistItems(event.detail.items));
    };
    window.addEventListener(WATCH_CACHE_EVENT, onWatchCache);
    return () => window.removeEventListener(WATCH_CACHE_EVENT, onWatchCache);
  }, [myProfileId]);

  useEffect(() => {
    saveCustomPlaylist(customVideos);
  }, [customVideos]);

  useEffect(() => {
    savePlayQueue(playQueue);
  }, [playQueue]);

  useEffect(() => {
    if (currentVideoIndex >= filteredVideos.length) {
      setCurrentVideoIndex(
        filteredVideos.length > 0 ? filteredVideos.length - 1 : 0,
      );
    }
  }, [filteredVideos.length, currentVideoIndex]);

  useEffect(() => {
    if (queueIndex >= playQueue.length) {
      setQueueIndex(playQueue.length > 0 ? playQueue.length - 1 : 0);
    }
  }, [playQueue.length, queueIndex]);

  useEffect(() => {
    const video = videoRef.current;
    if (!video || !playSrc || isThisPip) return undefined;
    setMediaReady(false);

    const onCanPlay = () => {
      setMediaReady(true);
      const swap = sourceSwapRef.current;
      sourceSwapRef.current = null;
      const hold = openHoldRef.current;
      if (hold.active) {
        const playback = currentPlaybackRef.current;
        if (hold.decided && !hold.target) hold.target = playback;
        const holding =
          !hold.decided || !hold.target || isSamePlayback(playback, hold.target);
        if (holding) {
          // Opened the player: show the last video paused where it was left.
          const saved = lastPlaybackRef.current;
          if (
            hold.decided &&
            !hold.positionApplied &&
            saved &&
            isSamePlayback(playback, saved)
          ) {
            hold.positionApplied = true;
            const at = getResumePosition(saved, video.duration);
            if (at > 0) {
              try {
                video.currentTime = at;
              } catch (_) {}
            }
          }
          setIsPlaying(false);
          return;
        }
        // A different video was picked: from here on behave as before.
        hold.active = false;
      }
      if (swap && !swap.playing) {
        setIsPlaying(false);
        return;
      }
      if (document.hidden) {
        try {
          video.muted = true;
          video.pause();
        } catch (_) {}
        bgApiRef.current.wantPlayingRef.current = true;
        bgApiRef.current.playBackgroundAudio().then((ok) => {
          setIsPlaying(!!ok);
        });
        return;
      }
      video
        .play()
        .then(() => setIsPlaying(true))
        .catch(() => setIsPlaying(false));
    };

    // Starts the track once: on "canplay" for a stream, on its metadata for a
    // file stored here, which iPhone reads only after play() (localMedia.js).
    let started = false;
    const start = () => {
      if (started) return;
      started = true;
      video.removeEventListener("canplay", start);
      video.removeEventListener("loadedmetadata", startStored);
      onCanPlay();
    };
    const startStored = () => {
      if (isLocalSrc(video.getAttribute("src"))) start();
    };
    video.addEventListener("canplay", start);

    const sameTrack = loadedTrackKeyRef.current === currentTrackKey;
    const sameMode = loadedAudioModeRef.current === audioModeRef.current;
    loadedAudioModeRef.current = audioModeRef.current;
    if (
      sameTrack &&
      sameMode &&
      !video.error &&
      video.getAttribute("src") &&
      video.getAttribute("src") !== playSrc &&
      (!video.paused || video.currentTime > 0)
    ) {
      // Already playing this track; keep going rather than restarting.
      video.removeEventListener("canplay", start);
      setMediaReady(true);
      return undefined;
    }
    loadedTrackKeyRef.current = currentTrackKey;
    const applySwapPosition = () => {
      const swap = sourceSwapRef.current;
      if (!swap) return;
      try {
        video.currentTime = Math.min(swap.at, video.duration || swap.at);
      } catch (_) {}
    };
    video.addEventListener("loadedmetadata", applySwapPosition, { once: true });
    // After applySwapPosition, which needs the spot that start() clears.
    video.addEventListener("loadedmetadata", startStored);
    if (!sameTrack) sourceSwapRef.current = null;
    if (video.getAttribute("src") !== playSrc) {
      // Audio/video switched, or a copy that would not play: carry on from the
      // same spot. Switched again before that loaded: the spot still stands.
      if (sameTrack && video.getAttribute("src") && video.currentTime > 0) {
        const stillWaiting = sourceSwapRef.current;
        sourceSwapRef.current = {
          at: video.currentTime,
          playing: stillWaiting ? stillWaiting.playing : !video.paused,
        };
      }
      try {
        video.pause();
      } catch (_) {}
      video.src = playSrc;
      video.load();
      // Next track while the screen is locked / app backgrounded: iOS may never
      // load the hidden <video>, so start the background audio straight away.
      if (
        document.hidden &&
        !openHoldRef.current.active &&
        bgApiRef.current.wantPlayingRef.current
      ) {
        start();
      }
    } else if (video.readyState >= readyStateToStart(playSrc)) {
      start();
    }

    return () => {
      video.removeEventListener("canplay", start);
      video.removeEventListener("loadedmetadata", startStored);
      video.removeEventListener("loadedmetadata", applySwapPosition);
    };
  }, [currentTrackKey, playSrc, isThisPip]);

  useEffect(() => {
    const video = videoRef.current;
    if (video) video.loop = false;
  }, [currentTrackKey]);

  useEffect(() => {
    const video = mediaElement;
    if (!video || isThisPip) return undefined;

    const syncPlaybackState = () => {
      // Keep showing the spot it carries on from, not the new source's start.
      if (sourceSwapRef.current) return;
      const nextTime = Number(video.currentTime);
      const nextDuration = Number(video.duration);
      const nextRate = Number(video.playbackRate);

      setCurrentTime(Number.isFinite(nextTime) ? Math.max(0, nextTime) : 0);
      setDuration(
        Number.isFinite(nextDuration) ? Math.max(0, nextDuration) : 0,
      );
      setPlaybackRate(Number.isFinite(nextRate) && nextRate > 0 ? nextRate : 1);
    };

    syncPlaybackState();

    video.addEventListener("timeupdate", syncPlaybackState);
    video.addEventListener("durationchange", syncPlaybackState);
    video.addEventListener("ratechange", syncPlaybackState);
    video.addEventListener("loadedmetadata", syncPlaybackState);

    return () => {
      video.removeEventListener("timeupdate", syncPlaybackState);
      video.removeEventListener("durationchange", syncPlaybackState);
      video.removeEventListener("ratechange", syncPlaybackState);
      video.removeEventListener("loadedmetadata", syncPlaybackState);
    };
  }, [mediaElement, isThisPip, currentTrackKey]);

  // Remember the current video and position (throttled, plus on pause/seek/leave).
  useEffect(() => {
    const video = mediaElement;
    if (!video || isThisPip) return undefined;
    let lastSave = 0;
    const persist = (force) => {
      const hold = openHoldRef.current;
      const playback = currentPlaybackRef.current;
      const playingUrl = currentVideoRef.current?.url || playback?.url;
      if (!playback || !playingUrl) return;
      // Not decided yet, or the element still holds the previous track.
      if (hold.active && !hold.decided) return;
      if (video.getAttribute("src") !== playSrcRef.current) return;
      if (sourceSwapRef.current) return; // not back at its spot yet
      const saved = lastPlaybackRef.current;
      if (
        hold.active &&
        !hold.positionApplied &&
        saved &&
        getResumePosition(saved) > 0 &&
        isSamePlayback(playback, saved)
      ) {
        return; // keep the saved spot until we've seeked back to it
      }
      const now = Date.now();
      if (!force && now - lastSave < 2000) return;
      lastSave = now;
      saveLastPlayback({
        queueId: playback.queueId,
        videoId: playback.videoId,
        url: playingUrl,
        title: playback.title,
        fromQueue: usingQueueRef.current,
        position: video.currentTime,
        duration: video.duration,
      });
    };
    const onTime = () => persist(false);
    const onForce = () => persist(true);
    video.addEventListener("timeupdate", onTime);
    video.addEventListener("pause", onForce);
    video.addEventListener("seeked", onForce);
    video.addEventListener("loadedmetadata", onForce);
    window.addEventListener("pagehide", onForce);
    return () => {
      persist(true);
      video.removeEventListener("timeupdate", onTime);
      video.removeEventListener("pause", onForce);
      video.removeEventListener("seeked", onForce);
      video.removeEventListener("loadedmetadata", onForce);
      window.removeEventListener("pagehide", onForce);
    };
  }, [mediaElement, isThisPip]);

  useEffect(() => {
    const urls = blobUrlsRef.current;
    return () => {
      urls.forEach((url) => {
        try {
          URL.revokeObjectURL(url);
        } catch (_) {}
      });
      urls.clear();
    };
  }, []);

  useEffect(() => {
    const playUrl = String(location.state?.playUrl || "").trim();
    if (!playUrl || filteredVideos.length === 0) return;
    const idx = filteredVideos.findIndex((video) => video.url === playUrl);
    if (idx >= 0 && idx !== currentVideoIndex) {
      setCurrentVideoIndex(idx);
    }
  }, [location.state, filteredVideos, currentVideoIndex]);

  useEffect(() => {
    const resumeState = location.state;
    if (
      !resumeState?.videoId ||
      resumeHandledRef.current ||
      filteredVideos.length === 0
    )
      return;

    const idx = filteredVideos.findIndex((v) => v.id === resumeState.videoId);
    if (idx >= 0) {
      setCurrentVideoIndex(idx);
    }

    const video = videoRef.current;
    if (video && typeof resumeState.resumeAt === "number") {
      const applyResume = () => {
        try {
          video.currentTime = resumeState.resumeAt;
          if (resumeState.autoplay) {
            video
              .play()
              .then(() => setIsPlaying(true))
              .catch(() => {});
          }
        } catch (_) {}
      };
      if (video.readyState >= 1) applyResume();
      else
        video.addEventListener("loadedmetadata", applyResume, { once: true });
    }

    resumeHandledRef.current = true;
    watchPip?.closePip?.();
  }, [location.state, filteredVideos, watchPip]);

  useEffect(() => {
    if (!isThisPip || !watchPip?.pip?.libraryVideoId) return;
    if (usingQueue) {
      const qIdx = playQueue.findIndex(
        (item) => item.queueId === watchPip.pip.libraryVideoId,
      );
      if (qIdx >= 0 && qIdx !== queueIndex) setQueueIndex(qIdx);
    } else {
      const idx = filteredVideos.findIndex(
        (video) =>
          video.id === watchPip.pip.libraryVideoId ||
          video.id === watchPip.pip.videoId,
      );
      if (idx >= 0 && idx !== currentVideoIndex) {
        setCurrentVideoIndex(idx);
      }
    }
    if (
      typeof watchPip.pip.playPass === "number" &&
      watchPip.pip.playPass !== playPass
    ) {
      setPlayPass(clampPlayCount(watchPip.pip.playPass));
    }
  }, [
    isThisPip,
    watchPip?.pip?.libraryVideoId,
    watchPip?.pip?.videoId,
    watchPip?.pip?.playPass,
    usingQueue,
    playQueue,
    queueIndex,
    filteredVideos,
    currentVideoIndex,
    playPass,
  ]);

  useEffect(() => {
    if (!isThisPip) return;
    watchPip?.updatePip?.({
      playlist: libraryPipPlaylist,
      playPass,
    });
  }, [isThisPip, libraryPipPlaylist, playPass, watchPip?.updatePip]);

  const restoreFromPip = useCallback(() => {
    const pipData = watchPip?.pip;
    if (!pipData) return;

    const qIdx = playQueue.findIndex(
      (item) =>
        item.queueId === pipData.libraryVideoId ||
        item.videoId === pipData.videoId,
    );
    if (qIdx >= 0) setQueueIndex(qIdx);

    const idx = filteredVideos.findIndex(
      (video) =>
        video.id === pipData.videoId || video.id === pipData.libraryVideoId,
    );
    if (idx >= 0) setCurrentVideoIndex(idx);
    if (typeof pipData.playPass === "number") {
      setPlayPass(clampPlayCount(pipData.playPass));
    }

    openHoldRef.current.active = false;
    pipReturnRef.current = {
      resumeAt: Number(pipData.currentTime) || 0,
      autoplay: pipData.playing !== false,
    };
    watchPip.closePip();
  }, [watchPip, filteredVideos, playQueue]);

  useEffect(() => {
    const resume = pipReturnRef.current;
    if (!resume || isThisPip) return;

    const video = videoRef.current;
    if (!video) return;

    const applyResume = () => {
      try {
        video.currentTime = resume.resumeAt || 0;
        if (resume.autoplay) {
          video
            .play()
            .then(() => setIsPlaying(true))
            .catch(() => setIsPlaying(false));
        }
      } catch (_) {}
    };

    pipReturnRef.current = null;
    if (video.readyState >= 1) applyResume();
    else video.addEventListener("loadedmetadata", applyResume, { once: true });
  }, [isThisPip, currentTrackKey]);

  const pipExtras = useCallback(
    () => ({
      looping: loopingRef.current,
      playlist: playlistPipRef.current,
      playPass,
      videoId: currentPlaybackRef.current?.videoId,
    }),
    [playPass],
  );

  const minimizeToPip = useCallback(() => {
    if (!watchPip?.startPip || !currentVideoRef.current) return;
    const video = videoRef.current;
    if (!video) return;
    const playback = currentPlaybackRef.current;

    const payload = buildLibraryPipPayloadFromVideo(video, {
      libraryVideoId: playback?.queueId || currentVideoRef.current.id,
      videoUrl: currentVideoRef.current.url,
      title: currentVideoRef.current.title,
      thumbnail: currentVideoRef.current.thumbnail,
    });
    if (!payload) return;

    skipPipOnUnmount.current = true;
    video.pause();
    setIsPlaying(false);
    watchPip.startPip({
      ...payload,
      playing: true,
      ...pipExtras(),
    });
  }, [watchPip, pipExtras]);

  useEffect(() => {
    return () => {
      if (skipPipOnUnmount.current || !watchPip?.startPip) return;
      const video = videoRef.current;
      const cv = currentVideoRef.current;
      const playback = currentPlaybackRef.current;
      if (!video || !cv) return;

      const payload = buildLibraryPipPayloadFromVideo(video, {
        libraryVideoId: playback?.queueId || cv.id,
        videoUrl: cv.url,
        title: cv.title,
        thumbnail: cv.thumbnail,
      });
      if (payload) {
        watchPip.startPip({
          ...payload,
          looping: loopingRef.current,
          playlist: playlistPipRef.current,
          playPass: 1,
          videoId: playback?.videoId,
        });
      }
    };
  }, [watchPip]);

  const setPlaybackIndex = useCallback(
    (index, resetPass = true) => {
      if (resetPass) setPlayPass(1);
      if (playQueue.length > 0) setQueueIndex(index);
      else setCurrentVideoIndex(index);
    },
    [playQueue.length],
  );

  const replayCurrent = useCallback(() => {
    const video = videoRef.current;
    if (video) {
      try {
        video.currentTime = 0;
      } catch (_) {}
    }
    if (document.hidden) {
      backgroundAudio.wantPlayingRef.current = true;
      backgroundAudio.restartBackgroundAudio();
      setIsPlaying(true);
      return;
    }
    if (!video) return;
    video.play().catch(() => {});
  }, [backgroundAudio]);

  const stopPlayback = useCallback(() => {
    backgroundAudio.wantPlayingRef.current = false;
    backgroundAudio.pauseBackgroundAudio();
    const video = videoRef.current;
    if (video) video.pause();
    setIsPlaying(false);
  }, [backgroundAudio]);

  const toggleFullscreen = useCallback(async () => {
    const frame = videoRef.current?.parentElement;
    if (!frame) return;

    try {
      if (document.fullscreenElement) {
        await document.exitFullscreen();
        return;
      }

      await frame.requestFullscreen();
      try {
        await window.screen?.orientation?.lock?.("landscape");
      } catch (_) {
        // Orientation locking is not supported by every browser.
      }
    } catch (error) {
      console.error("Unable to toggle video fullscreen:", error);
    }
  }, []);

  useEffect(() => {
    const handleFullscreenChange = () => {
      const active = Boolean(document.fullscreenElement);
      setIsFullscreen(active);
      if (!active) {
        window.screen?.orientation?.unlock?.();
      }
    };
    document.addEventListener("fullscreenchange", handleFullscreenChange);
    return () => {
      document.removeEventListener("fullscreenchange", handleFullscreenChange);
      window.screen?.orientation?.unlock?.();
    };
  }, []);

  const handleVideoEnd = useCallback(() => {
    const item = currentPlaybackRef.current;
    const times = clampPlayCount(item?.playCount);
    if (playPass < times) {
      setPlayPass((prev) => prev + 1);
      replayCurrent();
      return;
    }

    if (playbackList.length <= 1) {
      if (isLooping) {
        setPlayPass(1);
        replayCurrent();
      } else {
        stopPlayback();
      }
      return;
    }

    if (isOffline()) {
      // Skip the tracks that need the internet.
      const next = findPlayableIndex(playbackIndex, 1, isLooping);
      if (next < 0) stopPlayback();
      else if (next === playbackIndex) {
        setPlayPass(1);
        replayCurrent();
      } else setPlaybackIndex(next);
      return;
    }

    const nextIndex = playbackIndex + 1;
    if (nextIndex >= playbackList.length) {
      if (isLooping) {
        setPlayPass(1);
        setPlaybackIndex(0);
        return;
      }
      stopPlayback();
      return;
    }

    setPlaybackIndex(nextIndex);
  }, [
    playPass,
    playbackList.length,
    playbackIndex,
    isLooping,
    replayCurrent,
    stopPlayback,
    setPlaybackIndex,
    findPlayableIndex,
  ]);
  backgroundEndedRef.current = handleVideoEnd;

  const switchLibraryPipByOffset = useCallback(
    (offset) => {
      const list = watchPip?.pip?.playlist;
      if (!watchPip?.updatePip || !Array.isArray(list) || list.length === 0) {
        return;
      }
      const currentId = watchPip.pip.libraryVideoId;
      const idx = Math.max(
        0,
        list.findIndex((item) => item.id === currentId),
      );
      const next = list[(idx + offset + list.length) % list.length];
      if (!next) return;
      watchPip.updatePip({
        libraryVideoId: next.id,
        videoId: next.videoId,
        videoUrl: next.url,
        title: next.title,
        thumbnail: next.thumbnail || "",
        currentTime: 0,
        playing: true,
        playPass: 1,
      });
    },
    [watchPip],
  );

  const handlePrev = useCallback(() => {
    const livePosition = backgroundAudio.mediaPosition.playing
      ? backgroundAudio.mediaPosition.position
      : currentTime;
    if (livePosition > 3) {
      replayCurrent();
      return;
    }
    if (playbackList.length <= 1) {
      replayCurrent();
      return;
    }
    if (isThisPip) {
      switchLibraryPipByOffset(-1);
      return;
    }
    const previous = findPlayableIndex(playbackIndex, -1, true);
    if (previous === playbackIndex) {
      replayCurrent();
      return;
    }
    setPlaybackIndex(
      previous >= 0
        ? previous
        : (playbackIndex - 1 + playbackList.length) % playbackList.length,
    );
  }, [
    playbackList.length,
    playbackIndex,
    isThisPip,
    switchLibraryPipByOffset,
    setPlaybackIndex,
    backgroundAudio,
    currentTime,
    replayCurrent,
    findPlayableIndex,
  ]);

  const handleNext = useCallback(() => {
    if (playbackList.length <= 1) {
      replayCurrent();
      return;
    }
    if (isThisPip) {
      switchLibraryPipByOffset(1);
      return;
    }
    const next = findPlayableIndex(playbackIndex, 1, true);
    if (next === playbackIndex) {
      replayCurrent();
      return;
    }
    setPlaybackIndex(
      next >= 0 ? next : (playbackIndex + 1) % playbackList.length,
    );
  }, [
    playbackList.length,
    playbackIndex,
    isThisPip,
    switchLibraryPipByOffset,
    setPlaybackIndex,
    replayCurrent,
    findPlayableIndex,
  ]);

  const addToPlayQueue = useCallback((video, playCount = MIN_PLAY_COUNT) => {
    const item = videoToQueueItem(video, playCount);
    if (!item) return null;
    setPlayQueue((prev) => {
      const wasEmpty = prev.length === 0;
      if (wasEmpty) {
        setQueueIndex(0);
        setPlayPass(1);
      }
      return [...prev, item];
    });
    return item.queueId;
  }, []);

  const updateQueuePlayCount = useCallback((queueId, nextCount) => {
    setPlayQueue((prev) =>
      prev.map((item) =>
        item.queueId === queueId
          ? { ...item, playCount: clampPlayCount(nextCount) }
          : item,
      ),
    );
  }, []);

  const removeFromPlayQueue = useCallback((queueId) => {
    setPlayQueue((prev) => prev.filter((item) => item.queueId !== queueId));
  }, []);

  const clearPlayQueue = useCallback(() => {
    setPlayQueue([]);
    setQueueIndex(0);
    setPlayPass(1);
  }, []);

  const saveCurrentPlaylist = useCallback(async () => {
    const name = playlistName.trim();
    if (!name || playQueue.length === 0 || savingPlaylist) return;
    setSavingPlaylist(true);
    try {
      const saved = await saveNamedPlaylist(name, playQueue);
      if (saved) {
        setSavedPlaylists((prev) => [saved, ...prev.filter((item) => item._id !== saved._id)]);
        setPlaylistName("");
        showSuccessToast(`Playlist "${saved.name}" saved.`);
      }
    } catch (error) {
      showErrorToast(error?.response?.data?.error || "Could not save playlist.");
    } finally {
      setSavingPlaylist(false);
    }
  }, [playlistName, playQueue, savingPlaylist]);

  const loadNamedPlaylist = useCallback((playlist) => {
    const items = Array.isArray(playlist?.items) ? playlist.items : [];
    if (!items.length) return;
    setPlayQueue(items);
    setQueueIndex(0);
    setPlayPass(1);
  }, []);

  const removeNamedPlaylist = useCallback(async (playlist) => {
    if (!playlist?._id || !window.confirm(`Delete playlist "${playlist.name}"?`)) return;
    try {
      await deleteNamedPlaylist(playlist._id);
      setSavedPlaylists((prev) => prev.filter((item) => item._id !== playlist._id));
    } catch (error) {
      showErrorToast(error?.response?.data?.error || "Could not delete playlist.");
    }
  }, []);

  const applyQueueReorder = useCallback((fromIndex, toIndex) => {
    if (fromIndex === toIndex) return;
    setPlayQueue((prev) => {
      if (
        fromIndex < 0 ||
        toIndex < 0 ||
        fromIndex >= prev.length ||
        toIndex >= prev.length
      ) {
        return prev;
      }
      const next = [...prev];
      const [moved] = next.splice(fromIndex, 1);
      next.splice(toIndex, 0, moved);
      return next;
    });
    setQueueIndex((prev) => {
      if (prev === fromIndex) return toIndex;
      if (fromIndex < prev && toIndex >= prev) return prev - 1;
      if (fromIndex > prev && toIndex <= prev) return prev + 1;
      return prev;
    });
  }, []);

  const focusVideoInList = (videoId, nextCustomVideos = customVideos) => {
    const merged = mergePlaylist(watchVideos, savedVideos, nextCustomVideos);
    let list = filterPlaylist(merged, filter);
    const q = libraryQuery.trim().toLowerCase();
    if (q) list = list.filter((v) => v.title.toLowerCase().includes(q));
    list = sortPlaylist(list, sortMode, playlistOrder);
    const idx = list.findIndex((v) => v.id === videoId);
    if (idx >= 0) setCurrentVideoIndex(idx);
  };

  const handleAddVideo = (e) => {
    e.preventDefault();
    const url = videoUrl.trim();
    if (!url) return;

    const newVideo = normalizePlaylistItem({
      id: `custom-${Date.now()}`,
      url,
      title: videoTitle.trim() || `Video ${customVideos.length + 1}`,
      type: "url",
      online: true,
    });

    if (!newVideo) return;

    const nextCustom = [...customVideos, newVideo];
    setCustomVideos(nextCustom);
    setPlaylistOrder((prev) => {
      const next = syncPlaylistOrder(
        [...prev, newVideo.id],
        mergePlaylist(watchVideos, savedVideos, nextCustom),
      );
      savePlaylistOrder(next);
      return next;
    });
    focusVideoInList(newVideo.id, nextCustom);
    addToPlayQueue(newVideo);
    setFilter("all");
    setVideoUrl("");
    setVideoTitle("");
  };

  const playVideoNow = (video) => {
    const existingIndex = playQueue.findIndex((item) => item.videoId === video.id);
    let target = existingIndex >= 0 ? playQueue[existingIndex] : null;
    if (!target) {
      target = videoToQueueItem(video);
      if (!target) return;
      const appended = target;
      setPlayQueue((prev) => [...prev, appended]);
      setQueueIndex(playQueue.length);
    } else {
      setQueueIndex(existingIndex);
    }
    setPlayPass(1);
    if (isThisPip && watchPip?.updatePip) {
      watchPip.updatePip({
        libraryVideoId: target.queueId,
        videoId: target.videoId,
        videoUrl: target.url,
        title: target.title,
        thumbnail: target.thumbnail || "",
        currentTime: 0,
        playing: true,
        playPass: 1,
      });
    }
  };

  const handlePlayWatchResult = (video) => {
    playVideoNow(video);
    setSearchQuery("");
    setSearchOpen(false);
    setActiveTab("queue");
  };

  const handleQueueWatchResult = (video) => {
    addToPlayQueue(video);
    showSuccessToast("Added to Up next");
  };

  const handleSelectYoutubeResult = async (result) => {
    if (!result?.url) return;
    const youtubeId = result.videoId;
    const existingWatch =
      (result.localWatch?.videoUrl &&
        normalizePlaylistItem({
          id: `watch-${result.localWatch._id}`,
          sourceId: result.localWatch._id,
          url: result.localWatch.videoUrl,
          title: result.localWatch.caption || result.title,
          thumbnail: result.localWatch.thumbnail || result.thumbnail,
          type: "watch",
          online: true,
          youtubeId: result.localWatch.youtubeId || youtubeId,
        })) ||
      watchVideos.find((video) => video.youtubeId === youtubeId);
    if (existingWatch) {
      playVideoNow(existingWatch);
      setSearchQuery("");
      setSearchOpen(false);
      setActiveTab("queue");
      return;
    }
    const existing = allVideos.find((video) => video.url === result.url);
    const newVideo = normalizePlaylistItem({
      id: `youtube-${result.videoId || Date.now()}`,
      url: result.url,
      title: result.title || "YouTube video",
      thumbnail: result.thumbnail || "",
      type: "url",
      online: true,
    });
    if (!newVideo) return;
    const selectedVideo = existing || newVideo;
    if (!existing) {
      const nextCustom = [...customVideos, newVideo];
      setCustomVideos(nextCustom);
      setPlaylistOrder((prev) => {
        const next = syncPlaylistOrder(
          [...prev, newVideo.id],
          mergePlaylist(watchVideos, savedVideos, nextCustom),
        );
        savePlaylistOrder(next);
        return next;
      });
    }
    setFilter("all");
    setSearchQuery("");
    setSearchOpen(false);
    setActiveTab("queue");
    const downloadQueueId = addToPlayQueue(selectedVideo);
    focusVideoInList(selectedVideo.id, existing ? customVideos : [...customVideos, newVideo]);
    try {
      if (!downloadQueueId) {
        throw new Error("Could not add the video to the playlist.");
      }
      // Waits for its turn in the downloads queue, like every other download.
      const job = addYoutubeDownload({
        url: result.url,
        title: result.title,
        // Request the highest source quality available, up to 4K. The server
        // still falls back to the best format when a video has no 4K stream.
        quality: 2160,
        postAsWatch: true,
        saveLocally: false,
      });
      const showFor = (changes) =>
        setYoutubeDownloads((prev) => ({ ...prev, [downloadQueueId]: { ...prev[downloadQueueId], ...changes } }));
      showFor({ jobId: job.clientId });
      showSuccessToast(
        job.status === "waiting"
          ? "Added to playlist. It downloads when the one before it is done."
          : "Added to playlist; downloading and posting to Watch.",
      );
      job.done.then(async (done) => {
        const watchItem = normalizePlaylistItem({
          id: done.watchId ? `watch-${done.watchId}` : selectedVideo.id,
          sourceId: done.watchId || selectedVideo.sourceId,
          url: done.fileUrl,
          title: done.title || result.title || "YouTube video",
          thumbnail: result.thumbnail || "",
          type: done.watchId ? "watch" : selectedVideo.type,
          online: true,
          youtubeId,
        });
        if (watchItem) {
          setCustomVideos((prev) => prev.filter((video) => video.id !== newVideo.id));
          setPlayQueue((prev) => prev.map((item) =>
            item.videoId === selectedVideo.id ? { ...item, videoId: watchItem.id, url: watchItem.url, title: watchItem.title, thumbnail: watchItem.thumbnail, type: watchItem.type } : item
          ));
        }
        await refreshLibrary({ showSpinner: false });
      }).catch((error) => {
        if (error?.message !== DOWNLOAD_CANCELLED) {
          showFor({ error: error?.response?.data?.error || error?.message || "YouTube download failed" });
        }
      });
    } catch (error) {
      showErrorToast(error.message || "Could not start YouTube download.");
    }
  };

  const importLocalFiles = async (fileList) => {
    const all = Array.from(fileList || []);
    const files = all.filter(isVideoFile);
    const skipped = all.length - files.length;
    if (fileInputRef.current) fileInputRef.current.value = "";
    if (folderInputRef.current) folderInputRef.current.value = "";
    if (!files.length) {
      if (all.length) showErrorToast("No video files found in that selection.");
      return;
    }

    const stamp = Date.now();
    // A typed title only makes sense for a single file.
    const customTitle = files.length === 1 ? videoTitle.trim() : "";
    const imported = files
      .map((file, i) => {
        const blobUrl = URL.createObjectURL(file);
        blobUrlsRef.current.add(blobUrl);
        return {
          file,
          video: normalizePlaylistItem({
            id: `file-${stamp}-${i}`,
            url: blobUrl,
            title: customTitle || stripExtension(file.name),
            type: "file",
            online: false,
          }),
        };
      })
      .filter((entry) => entry.video);
    const newVideos = imported.map((entry) => entry.video);

    const nextCustom = [...customVideos, ...newVideos];
    setCustomVideos(nextCustom);
    setPlaylistOrder((prev) => {
      const next = syncPlaylistOrder(
        [...prev, ...newVideos.map((v) => v.id)],
        mergePlaylist(watchVideos, savedVideos, nextCustom),
      );
      savePlaylistOrder(next);
      return next;
    });
    focusVideoInList(newVideos[0].id, nextCustom);
    newVideos.forEach((video) => addToPlayQueue(video));
    setFilter("all");
    setVideoTitle("");

    // Persist so the videos are still here after a reload.
    let failed = 0;
    setLocalImport({ done: 0, total: imported.length });
    for (let i = 0; i < imported.length; i += 1) {
      const { file, video } = imported[i];
      try {
        await saveLocalVideo({ id: video.id, title: video.title, file });
      } catch (_) {
        failed += 1;
      }
      setLocalImport({ done: i + 1, total: imported.length });
    }
    setLocalImport(null);

    const added = `${newVideos.length} video${newVideos.length === 1 ? "" : "s"}`;
    if (failed) {
      showErrorToast(
        `Added ${added}, but ${failed} couldn't be saved on this device (storage full) and will be gone after a reload.`,
      );
    } else {
      const skippedNote = skipped
        ? ` · skipped ${skipped} non-video file${skipped === 1 ? "" : "s"}`
        : "";
      showSuccessToast(`Added ${added} from this device${skippedNote}.`);
    }
  };

  const handleFileUpload = (e) => {
    importLocalFiles(e.target.files);
  };

  const handleFilesDragOver = (e) => {
    if (!Array.from(e.dataTransfer?.types || []).includes("Files")) return;
    e.preventDefault();
    e.dataTransfer.dropEffect = "copy";
    if (!isDraggingFiles) setIsDraggingFiles(true);
  };

  const handleFilesDragLeave = (e) => {
    if (e.currentTarget.contains(e.relatedTarget)) return;
    setIsDraggingFiles(false);
  };

  const handleFilesDrop = (e) => {
    if (!e.dataTransfer?.files?.length) return;
    e.preventDefault();
    setIsDraggingFiles(false);
    importLocalFiles(e.dataTransfer.files);
    setActiveTab("queue");
  };

  const handleRemoveVideo = (video) => {
    if (!video) return;

    if (video.type === "url" || video.type === "file") {
      setCustomVideos((prev) => prev.filter((v) => v.id !== video.id));
      if (video.type === "file" && video.url.startsWith("blob:")) {
        URL.revokeObjectURL(video.url);
        blobUrlsRef.current.delete(video.url);
      }
      if (video.type === "file") deleteLocalVideo(video.id);
    }

    setPlaylistOrder((prev) => {
      const next = prev.filter((id) => id !== video.id);
      savePlaylistOrder(next);
      return next;
    });
    setPlayQueue((prev) => prev.filter((item) => item.videoId !== video.id));
    setCurrentVideoIndex((prev) => Math.max(0, prev - 1));
  };

  const handlePlayVideo = (index) => {
    const video = filteredVideos[index];
    if (usingQueue && video) {
      addToPlayQueue(video);
      return;
    }
    if (isThisPip && video && watchPip?.updatePip) {
      watchPip.updatePip({
        libraryVideoId: video.id,
        videoId: video.id,
        videoUrl: findOfflineUrl(video, video.id) || video.url,
        title: video.title,
        thumbnail: video.thumbnail || "",
        currentTime: 0,
        playing: true,
        playPass: 1,
      });
    }
    setPlayPass(1);
    setCurrentVideoIndex(index);
  };

  const handlePlayQueueItem = (index) => {
    const item = playQueue[index];
    if (!item) return;
    setQueueIndex(index);
    setPlayPass(1);
    if (isThisPip && watchPip?.updatePip) {
      watchPip.updatePip({
        libraryVideoId: item.queueId,
        videoId: item.videoId,
        videoUrl: item.url,
        title: item.title,
        thumbnail: item.thumbnail || "",
        currentTime: 0,
        playing: true,
        playPass: 1,
      });
    }
  };

  const playCurrent = useCallback(() => {
    backgroundAudio.wantPlayingRef.current = true;
    if (document.hidden) {
      return backgroundAudio
        .playBackgroundAudio()
        .then(() => setIsPlaying(true));
    }
    const video = videoRef.current;
    if (!video) return Promise.resolve();
    return video.play().then(() => setIsPlaying(true));
  }, [backgroundAudio]);

  const pauseCurrent = useCallback(() => {
    backgroundAudio.wantPlayingRef.current = false;
    backgroundAudio.pauseBackgroundAudio();
    const video = videoRef.current;
    if (video) video.pause();
    setIsPlaying(false);
  }, [backgroundAudio]);

  const togglePlayPause = () => {
    if (isThisPip) {
      watchPip?.updatePip?.({ playing: watchPip.pip?.playing === false });
      return;
    }
    const video = videoRef.current;
    if (!video) return;
    if (video.paused) {
      playCurrent().catch(() => {});
    } else {
      pauseCurrent();
    }
  };

  const useTouchReorder = isMobile || isTouchDevice;
  const canDragReorder = sortMode === "custom" && !useTouchReorder;
  const canDragQueue = !useTouchReorder && playQueue.length > 1;

  const applyPlaylistReorder = useCallback(
    (fromIndex, toIndex) => {
      if (sortMode !== "custom" || fromIndex === toIndex) return;
      if (
        fromIndex < 0 ||
        toIndex < 0 ||
        fromIndex >= filteredVideos.length ||
        toIndex >= filteredVideos.length
      ) {
        return;
      }

      const visibleIds = filteredVideos.map((v) => v.id);
      const reorderedVisible = reorderPlaylistIds(
        visibleIds,
        fromIndex,
        toIndex,
      );

      setPlaylistOrder((prev) => {
        const base = prev.length ? [...prev] : allVideos.map((v) => v.id);
        const visibleSet = new Set(visibleIds);
        const withoutVisible = base.filter((id) => !visibleSet.has(id));
        const firstVisibleIdx = base.findIndex((id) => visibleSet.has(id));
        const insertAt =
          firstVisibleIdx >= 0 ? firstVisibleIdx : withoutVisible.length;
        const next = [
          ...withoutVisible.slice(0, insertAt),
          ...reorderedVisible,
          ...withoutVisible.slice(insertAt),
        ];
        savePlaylistOrder(next);
        return next;
      });

      if (currentVideoIndex === fromIndex) {
        setCurrentVideoIndex(toIndex);
      } else if (
        fromIndex < currentVideoIndex &&
        toIndex >= currentVideoIndex
      ) {
        setCurrentVideoIndex((prev) => prev - 1);
      } else if (
        fromIndex > currentVideoIndex &&
        toIndex <= currentVideoIndex
      ) {
        setCurrentVideoIndex((prev) => prev + 1);
      }
    },
    [sortMode, filteredVideos, allVideos, currentVideoIndex],
  );

  const handleDragStart = (index) => {
    if (!canDragReorder) return;
    setDragIndex(index);
  };

  const handleDragOver = (e, index) => {
    if (!canDragReorder || dragIndex === null || dragIndex === index) return;
    e.preventDefault();
  };

  const handleDrop = (index) => {
    if (!canDragReorder || dragIndex === null || dragIndex === index) {
      setDragIndex(null);
      return;
    }

    applyPlaylistReorder(dragIndex, index);
    setDragIndex(null);
  };

  const movePlaylistItem = (index, direction, e) => {
    e?.stopPropagation?.();
    e?.preventDefault?.();
    const targetIndex = direction === "up" ? index - 1 : index + 1;
    applyPlaylistReorder(index, targetIndex);
  };

  const handleQueueDragStart = (index) => {
    if (!canDragQueue) return;
    setQueueDragIndex(index);
  };

  const handleQueueDragOver = (e, index) => {
    if (!canDragQueue || queueDragIndex === null || queueDragIndex === index) {
      return;
    }
    e.preventDefault();
  };

  const handleQueueDrop = (index) => {
    if (!canDragQueue || queueDragIndex === null || queueDragIndex === index) {
      setQueueDragIndex(null);
      return;
    }
    applyQueueReorder(queueDragIndex, index);
    setQueueDragIndex(null);
  };

  const moveQueueItem = (index, direction, e) => {
    e?.stopPropagation?.();
    e?.preventDefault?.();
    const targetIndex = direction === "up" ? index - 1 : index + 1;
    applyQueueReorder(index, targetIndex);
  };

  const handleSortChange = (e) => {
    setSortMode(e.target.value);
    setCurrentVideoIndex(0);
  };

  const stats = useMemo(
    () => ({
      watches: watchVideos.length,
      saved: savedVideos.length,
      custom: customVideos.length,
      total: allVideos.length,
    }),
    [
      watchVideos.length,
      savedVideos.length,
      customVideos.length,
      allVideos.length,
    ],
  );

  const seekBy = useCallback((delta) => {
    const video = videoRef.current;
    const audio = backgroundAudio.audioRef.current;
    const el = document.hidden && audio ? audio : video;
    if (!el) return;

    const maxDuration = Number(el.duration);
    const base = Number(el.currentTime);
    if (!Number.isFinite(base)) return;

    const next = base + delta;
    const clamped =
      Number.isFinite(maxDuration) && maxDuration > 0
        ? Math.min(maxDuration, Math.max(0, next))
        : Math.max(0, next);
    el.currentTime = clamped;
    if (video && video !== el) {
      try {
        video.currentTime = clamped;
      } catch (_) {}
    }
  }, [backgroundAudio]);

  const seekTo = useCallback((details) => {
    const video = videoRef.current;
    const audio = backgroundAudio.audioRef.current;
    const el = document.hidden && audio ? audio : video;
    if (!el) return;

    const requested = Number(details?.seekTime);
    if (!Number.isFinite(requested) || requested < 0) return;

    const maxDuration = Number(el.duration);
    const target =
      Number.isFinite(maxDuration) && maxDuration > 0
        ? Math.min(maxDuration, requested)
        : requested;

    if (details?.fastSeek && typeof el.fastSeek === "function") {
      try {
        el.fastSeek(target);
        return;
      } catch (_) {}
    }
    el.currentTime = target;
    if (video && video !== el) {
      try {
        video.currentTime = target;
      } catch (_) {}
    }
  }, [backgroundAudio]);

  const playerIsPlaying = isThisPip
    ? watchPip?.pip?.playing !== false
    : isPlaying || backgroundAudio.mediaPosition.playing;

  const sessionDuration =
    backgroundAudio.mediaPosition.playing &&
    backgroundAudio.mediaPosition.duration > 0
      ? backgroundAudio.mediaPosition.duration
      : duration;
  const sessionPosition =
    backgroundAudio.mediaPosition.playing &&
    backgroundAudio.mediaPosition.duration > 0
      ? backgroundAudio.mediaPosition.position
      : currentTime;
  // Our own time readout: iOS hides the native control-bar times when the
  // inline video is narrow (e.g. iPhone 12 mini).
  const [scrubTime, setScrubTime] = useState(null);
  const formatClock = (secs) => {
    const t = Math.max(0, Math.floor(Number(secs) || 0));
    const h = Math.floor(t / 3600);
    const m = Math.floor((t % 3600) / 60);
    const sec = String(t % 60).padStart(2, "0");
    return h > 0 ? `${h}:${String(m).padStart(2, "0")}:${sec}` : `${m}:${sec}`;
  };
  const shownDuration = sessionDuration > 0 ? sessionDuration : 0;
  const shownPosition = Math.min(
    scrubTime ?? sessionPosition ?? 0,
    shownDuration || Infinity,
  );
  const commitScrub = () => {
    if (scrubTime == null) return;
    seekTo({ seekTime: scrubTime });
    setScrubTime(null);
  };

  const sessionRate = backgroundAudio.mediaPosition.playing
    ? backgroundAudio.mediaPosition.playbackRate
    : playbackRate;

  const mediaSessionHandlers = useMemo(
    () => ({
      play: () => playCurrent().catch(() => {}),
      pause: () => pauseCurrent(),
      previoustrack: () => handlePrev(),
      nexttrack: () => handleNext(),
      seekbackward: (details) => seekBy(-(Number(details?.seekOffset) || 10)),
      seekforward: (details) => seekBy(Number(details?.seekOffset) || 10),
      seekto: (details) => seekTo(details),
    }),
    [playCurrent, pauseCurrent, handlePrev, handleNext, seekBy, seekTo],
  );

  const getLivePosition = useCallback(() => {
    const audio = backgroundAudio.audioRef.current;
    const video = videoRef.current;
    if (audio && !audio.paused && Number(audio.duration) > 0) {
      return {
        duration: Number(audio.duration),
        position: Number(audio.currentTime) || 0,
        playbackRate: Number(audio.playbackRate) > 0 ? Number(audio.playbackRate) : 1,
      };
    }
    if (video && Number(video.duration) > 0) {
      return {
        duration: Number(video.duration),
        position: Number(video.currentTime) || 0,
        playbackRate: Number(video.playbackRate) > 0 ? Number(video.playbackRate) : 1,
      };
    }
    return {
      duration: sessionDuration,
      position: sessionPosition,
      playbackRate: sessionRate,
    };
  }, [backgroundAudio, sessionDuration, sessionPosition, sessionRate]);

  const getPlaybackState = useCallback(() => {
    const audio = backgroundAudio.audioRef.current;
    if (audio && !audio.paused) return "playing";
    const video = videoRef.current;
    if (video && !video.paused) return "playing";
    if (backgroundAudio.isAudioPlaying()) return "playing";
    return playerIsPlaying ? "playing" : "paused";
  }, [backgroundAudio, playerIsPlaying]);

  useMediaSession({
    enabled: !!currentVideo && !isThisPip,
    bindKey: currentTrackKey,
    metadata: currentVideo
      ? {
          title: currentVideo.title,
          artist: getSourceLabel(currentVideo),
          album: "Connect Watch Library",
          thumbnail: currentVideo.thumbnail,
        }
      : null,
    playbackState: playerIsPlaying ? "playing" : "paused",
    positionState: {
      duration: sessionDuration,
      position: sessionPosition,
      playbackRate: sessionRate,
    },
    getPositionState: getLivePosition,
    getPlaybackState,
    handlers: mediaSessionHandlers,
  });

  const tabCounts = {
    queue: playQueue.length,
    library: stats.total,
    saved: savedPlaylists.length,
  };

  // ---- Save video (to Saved Videos, same as the Watch page) ----
  const savedVideoIds = useMemo(
    () => new Set(savedVideos.map((v) => String(v.sourceId || "").trim()).filter(Boolean)),
    [savedVideos],
  );

  // What saving this video means: its saved-video id, or why it can't be saved.
  const getSaveTarget = (item) => {
    if (!item) return null;
    const libraryItem =
      allVideos.find((v) => v.id === (item.videoId || item.id)) || item;
    const type = libraryItem.type || item.type;
    const url = String(libraryItem.url || item.url || "").trim();
    const title = libraryItem.title || item.title || "Video";
    if (type === "saved") return { saved: true, title };
    // Local files are already kept on this device; YouTube pages aren't files.
    if (type === "file" || type === "youtube" || !url || url.startsWith("blob:")) {
      return null;
    }
    if (/(?:youtube\.com|youtu\.be)\//i.test(url)) return null;
    const saveId = String(
      (type === "watch" && libraryItem.sourceId) || libraryItem.sourceId || libraryItem.id || "",
    ).trim();
    if (!saveId) return null;
    return {
      saveId,
      url,
      title,
      thumbnail: libraryItem.thumbnail || item.thumbnail || "",
      saved: savedVideoIds.has(saveId),
    };
  };

  const handleSaveVideo = (item) => {
    const target = getSaveTarget(item);
    if (!target || target.saved || !target.saveId) return;
    const progress = saveDownloads[target.saveId];
    if (isWatchDownloadActive(progress)) return;
    Promise.resolve(
      saveVideoFromUrl(target.saveId, target.url, {
        _id: target.saveId,
        caption: target.title,
        videoUrl: target.url,
        thumbnail: target.thumbnail,
      }),
    )
      .catch(() => {})
      .finally(refreshOfflineUrls);
  };

  const renderSaveButton = (item, { variant = "icon" } = {}) => {
    const target = getSaveTarget(item);
    if (!target) return null;
    const progress = target.saveId ? saveDownloads[target.saveId] : null;
    const downloading = isWatchDownloadActive(progress);
    const done = target.saved || progress?.status === "completed";
    const failed = progress?.status === "failed" || progress?.status === "error";
    const percent = Math.round(Number(progress?.percent) || 0);
    const label = done
      ? "Saved"
      : downloading
        ? progress.status === "waiting"
          ? "Waiting for its turn…"
          : `Saving… ${percent}%`
        : failed
          ? "Retry save"
          : "Save video";
    const icon = done
      ? "fa-check"
      : downloading
        ? "fa-circle-notch fa-spin"
        : "fa-download";
    const onClick = (e) => {
      e.stopPropagation();
      handleSaveVideo(item);
    };
    if (variant === "chip") {
      return (
        <button
          type="button"
          className={`vp-chip-btn vp-save-chip${done ? " saved" : ""}`}
          onClick={onClick}
          disabled={done || downloading}
          title={label}
        >
          <i className={`fas ${icon}`} /> {label}
        </button>
      );
    }
    return (
      <button
        type="button"
        className={`vp-icon-btn vp-save-btn${done ? " saved" : ""}${downloading ? " saving" : ""}`}
        onClick={onClick}
        disabled={done || downloading}
        title={label}
        aria-label={`${label}: ${target.title}`}
      >
        {downloading && percent > 0 ? (
          <span className="vp-save-percent">{percent}</span>
        ) : (
          <i className={`fas ${icon}`} />
        )}
      </button>
    );
  };

  const renderWatchResult = (video) => {
    const author = watchAuthors[video.sourceId];
    return (
      <div
        key={`w-${video.id}`}
        className="vp-result"
        role="button"
        tabIndex={0}
        onClick={() => handlePlayWatchResult(video)}
        onKeyDown={(e) => {
          if (e.key === "Enter") handlePlayWatchResult(video);
        }}
      >
        <div className="vp-result-thumb">
          {video.thumbnail ? <img src={video.thumbnail} alt="" loading="lazy" /> : <i className="fas fa-film" />}
          <span className="vp-result-play"><i className="fas fa-play" /></span>
        </div>
        <div className="vp-result-info">
          <strong>{video.title}</strong>
          <small>{video.type === "saved" ? "Saved on this device" : author || "Watch"}</small>
        </div>
        {renderSaveButton(video)}
        <button
          type="button"
          className="vp-icon-btn vp-icon-btn-accent"
          onClick={(e) => {
            e.stopPropagation();
            handleQueueWatchResult(video);
          }}
          title="Add to Up next"
          aria-label={`Add ${video.title} to Up next`}
        >
          <i className="fas fa-plus" />
        </button>
      </div>
    );
  };

  const renderYoutubeResult = (result) => (
    <div
      key={`y-${result.videoId}`}
      className="vp-result"
      role="button"
      tabIndex={0}
      onClick={() => handleSelectYoutubeResult(result)}
      onKeyDown={(e) => {
        if (e.key === "Enter") handleSelectYoutubeResult(result);
      }}
      title={result.localWatch ? "Play from Watch" : "Download to Watch and add to Up next"}
    >
      <div className="vp-result-thumb">
        {result.thumbnail ? <img src={result.thumbnail} alt="" loading="lazy" /> : null}
      </div>
      <div className="vp-result-info">
        <strong>{result.title}</strong>
        <small>
          {result.localWatch ? (
            <span className="vp-in-watch"><i className="fas fa-check" /> In Watch</span>
          ) : null}
          {result.channelTitle}
        </small>
      </div>
      <span className="vp-result-action" aria-hidden="true">
        <i className={`fas ${result.localWatch ? "fa-play" : "fa-download"}`} />
      </span>
    </div>
  );

  return (
    <div className="video-player-page">
      <header className="vp-topbar">
        <button
          type="button"
          className="vp-back-btn"
          onClick={() => {
            if (window.history.length > 1 && location.key !== "default") navigate(-1);
            else navigate("/");
          }}
          aria-label="Back"
          title="Back"
        >
          <i className="fas fa-arrow-left" aria-hidden="true" />
        </button>
        <div className="vp-topbar-title">
          <h1>Media</h1>
          <p>
            {stats.total} in library · {playQueue.length} up next
          </p>
        </div>

        <div className="vp-search" ref={searchBoxRef}>
          <div className={`vp-search-bar ${showSearchPanel ? "open" : ""}`}>
            <i className="fas fa-search" aria-hidden="true" />
            <input
              type="search"
              placeholder="Search Watches & YouTube"
              value={searchQuery}
              onChange={(e) => {
                setSearchQuery(e.target.value);
                setSearchOpen(true);
              }}
              onFocus={() => setSearchOpen(true)}
              aria-label="Search Watches and YouTube"
              autoComplete="off"
            />
            {searchQuery ? (
              <button
                type="button"
                className="vp-search-clear"
                onClick={() => setSearchQuery("")}
                aria-label="Clear search"
              >
                <i className="fas fa-times" />
              </button>
            ) : null}
          </div>

          {showSearchPanel ? (
            <div className="vp-search-panel" role="listbox">
              <div className="vp-scope-row">
                {[
                  { id: "all", label: "All", count: watchResults.length + youtubeResults.length, loading: watchSearching || youtubeSearching },
                  { id: "watch", label: "Watches", count: watchResults.length, loading: watchSearching },
                  { id: "youtube", label: "YouTube", count: youtubeResults.length, loading: youtubeSearching },
                ].map((scope) => (
                  <button
                    key={scope.id}
                    type="button"
                    className={`vp-scope ${searchScope === scope.id ? "active" : ""}`}
                    onClick={() => setSearchScope(scope.id)}
                  >
                    {scope.label}
                    <span className="vp-scope-count">
                      {scope.loading ? <i className="fas fa-circle-notch fa-spin" /> : scope.count}
                    </span>
                  </button>
                ))}
              </div>

              <div className="vp-search-scroll">
                {searchScope !== "youtube" ? (
                  <section className="vp-result-section">
                    <div className="vp-section-head">
                      <span className="vp-section-icon vp-section-icon-watch"><i className="fas fa-play-circle" /></span>
                      <strong>Watches</strong>
                      <small>on Connect</small>
                    </div>
                    {watchSearchError && watchResults.length === 0 ? (
                      <p className="vp-result-note error">{watchSearchError}</p>
                    ) : null}
                    {watchResults.map(renderWatchResult)}
                    {!watchSearching && !watchSearchError && watchResults.length === 0 ? (
                      <p className="vp-result-note">No Watches match “{searchQuery.trim()}”</p>
                    ) : null}
                    {watchSearching && watchResults.length === 0 ? <div className="vp-skeleton-rows"><span /><span /></div> : null}
                  </section>
                ) : null}

                {searchScope !== "watch" ? (
                  <section className="vp-result-section">
                    <div className="vp-section-head">
                      <span className="vp-section-icon vp-section-icon-yt"><i className="fab fa-youtube" /></span>
                      <strong>YouTube</strong>
                      <small>downloads to Watch</small>
                    </div>
                    {youtubeSearchError ? (
                      <p className="vp-result-note error">{youtubeSearchError}</p>
                    ) : null}
                    {youtubeResults.map(renderYoutubeResult)}
                    {!youtubeSearching && !youtubeSearchError && youtubeResults.length === 0 ? (
                      <p className="vp-result-note">No YouTube results</p>
                    ) : null}
                    {youtubeSearching && youtubeResults.length === 0 ? <div className="vp-skeleton-rows"><span /><span /></div> : null}
                  </section>
                ) : null}
              </div>
            </div>
          ) : null}
        </div>

        <button
          type="button"
          className="vp-icon-btn vp-topbar-refresh"
          onClick={() => refreshLibrary({ showSpinner: true })}
          disabled={libraryLoading}
          title="Refresh library"
          aria-label="Refresh library"
        >
          <i className={`fas fa-sync-alt${libraryLoading ? " fa-spin" : ""}`} />
        </button>
      </header>

      <div className="video-player-container">
        <div className="video-player-main">
          {libraryError ? (
            <div className="vp-error-banner">
              <i className="fas fa-exclamation-circle" /> {libraryError}
            </div>
          ) : null}

          {currentVideo ? (
            <div className="video-stage">
              <div className="video-stage-frame">
                {isThisPip ? (
                  <div className="video-pip-inline-placeholder">
                    <i className="fas fa-external-link-alt" />
                    <span>Playing in pop-out mode</span>
                    <button type="button" onClick={restoreFromPip}>
                      Return here
                    </button>
                  </div>
                ) : (
                  <>
                    <video
                      ref={setVideoElementRef}
                      className="main-video"
                      controls={mediaReady && !audioMode}
                      playsInline
                      webkit-playsinline="true"
                      preload="auto"
                      poster={currentVideo.thumbnail || undefined}
                      onEnded={handleVideoEnd}
                      onError={handleMediaError}
                      onPlay={() => {
                        openHoldRef.current.active = false;
                        setIsPlaying(true);
                      }}
                      onPause={() => {
                        if (bgApiRef.current.handingOffRef.current) return;
                        setIsPlaying(false);
                      }}
                    />
                    {audioMode ? (
                      <PlayerArtwork thumbnail={currentVideo.thumbnail} loading={!mediaReady} />
                    ) : !mediaReady ? (
                      <div className="video-media-cover" aria-hidden="true">
                        {currentVideo.thumbnail ? (
                          <img src={currentVideo.thumbnail} alt="" />
                        ) : null}
                        <i className="fas fa-circle-notch fa-spin video-media-spinner" />
                      </div>
                    ) : null}
                  </>
                )}
              </div>

              <div className="video-stage-body">
                <div className="video-stage-heading">
                  <div className="video-stage-title-wrap">
                    <h2 className="video-stage-title">{currentVideo.title}</h2>
                    <p className="video-stage-meta">
                      <span className="vp-badge">{getTypeLabel(currentVideo.type)}</span>
                      {getSourceLabel(currentVideo)}
                      {" · "}
                      {usingQueue ? "Up next" : "Library"} {playbackIndex + 1}/{playbackList.length}
                      {currentPlayback?.playCount > 1
                        ? ` · Repeat ${playPass}/${clampPlayCount(currentPlayback.playCount)}`
                        : ""}
                    </p>
                  </div>
                  <div className="vp-mode" role="radiogroup" aria-label="Player mode">
                    {[
                      { id: "audio", label: "Audio", icon: "fa-music" },
                      { id: "video", label: "Video", icon: "fa-film" },
                    ].map((item) => (
                      <button
                        key={item.id}
                        type="button"
                        role="radio"
                        aria-checked={playerMode === item.id}
                        className={`vp-mode-btn ${playerMode === item.id ? "active" : ""}`}
                        onClick={() => setPlayerMode(item.id)}
                      >
                        <i className={`fas ${item.icon}`} aria-hidden="true" />
                        {item.label}
                      </button>
                    ))}
                  </div>
                </div>

                {!isThisPip ? (
                  <div className="vp-timeline">
                    <span className="vp-time" aria-label="Elapsed time">
                      {formatClock(shownPosition)}
                    </span>
                    <input
                      type="range"
                      className="vp-seek"
                      min={0}
                      max={shownDuration || 0}
                      step="any"
                      value={shownDuration ? shownPosition : 0}
                      disabled={!shownDuration}
                      aria-label="Seek"
                      style={{
                        "--vp-seek-pct": `${shownDuration ? (shownPosition / shownDuration) * 100 : 0}%`,
                      }}
                      onChange={(e) => setScrubTime(Number(e.target.value))}
                      onPointerUp={commitScrub}
                      onTouchEnd={commitScrub}
                      onKeyUp={commitScrub}
                      onBlur={commitScrub}
                    />
                    <span className="vp-time vp-time-total" aria-label="Duration">
                      {formatClock(shownDuration)}
                    </span>
                  </div>
                ) : null}

                <div className="vp-controls">
                  <div className="vp-transport">
                    <button
                      type="button"
                      className={`vp-ctrl ${isLooping ? "active" : ""}`}
                      onClick={() => setRepeatPlaylist(!isLooping)}
                      title={isLooping ? "Repeat playlist on" : "Repeat playlist off"}
                      aria-label="Repeat playlist"
                      aria-pressed={isLooping}
                    >
                      <i className="fas fa-repeat" />
                    </button>
                    <button
                      type="button"
                      className="vp-ctrl vp-ctrl-lg"
                      onClick={handlePrev}
                      disabled={playbackList.length <= 1}
                      title="Previous"
                    >
                      <i className="fas fa-step-backward" />
                    </button>
                    <button
                      type="button"
                      className="vp-play"
                      onClick={togglePlayPause}
                      title={playerIsPlaying ? "Pause" : "Play"}
                    >
                      <i className={`fas ${playerIsPlaying ? "fa-pause" : "fa-play"}`} />
                    </button>
                    <button
                      type="button"
                      className="vp-ctrl vp-ctrl-lg"
                      onClick={handleNext}
                      disabled={playbackList.length <= 1}
                      title="Next"
                    >
                      <i className="fas fa-step-forward" />
                    </button>
                    <button
                      type="button"
                      className="vp-ctrl"
                      onClick={toggleFullscreen}
                      disabled={audioMode}
                      title={isFullscreen ? "Exit fullscreen" : "Fullscreen"}
                      aria-label={isFullscreen ? "Exit fullscreen" : "Fullscreen"}
                    >
                      <i className={`fas ${isFullscreen ? "fa-compress" : "fa-expand"}`} />
                    </button>
                  </div>
                  {renderSaveButton(currentPlayback || currentVideo, { variant: "chip" })}
                  {watchPip && !isThisPip ? (
                    <button type="button" className="vp-chip-btn" onClick={minimizeToPip}>
                      <i className="fas fa-external-link-alt" /> Pop out
                    </button>
                  ) : null}
                </div>
              </div>
            </div>
          ) : (
            <div className="no-video-placeholder">
              <div className="placeholder-icon"><i className="fas fa-photo-video" /></div>
              <h3>Nothing playing yet</h3>
              <p>
                Search Watches or YouTube above, pick something from your
                library, or add a video link.
              </p>
              <div className="no-video-actions">
                <button type="button" className="vp-btn vp-btn-primary" onClick={() => setActiveTab("library")}>
                  Browse library
                </button>
                <button
                  type="button"
                  className="vp-btn vp-btn-ghost"
                  onClick={() => refreshLibrary({ showSpinner: true })}
                  disabled={libraryLoading}
                >
                  {libraryLoading ? "Refreshing…" : "Refresh"}
                </button>
              </div>
            </div>
          )}
        </div>

        <aside className="video-player-sidebar-column">
          <div className="vp-tabs" role="tablist">
            {[
              { id: "queue", label: "Up next", icon: "fa-list-ol" },
              { id: "library", label: "Library", icon: "fa-photo-video" },
              { id: "saved", label: "Playlists", icon: "fa-layer-group" },
              { id: "add", label: "Add", icon: "fa-plus" },
            ].map((tab) => (
              <button
                key={tab.id}
                type="button"
                role="tab"
                aria-selected={activeTab === tab.id}
                className={`vp-tab ${activeTab === tab.id ? "active" : ""}`}
                onClick={() => setActiveTab(tab.id)}
              >
                <i className={`fas ${tab.icon}`} aria-hidden="true" />
                <span>{tab.label}</span>
                {tabCounts[tab.id] ? <em>{tabCounts[tab.id]}</em> : null}
              </button>
            ))}
          </div>

          {activeTab === "queue" ? (
            <div className="vp-panel">
              <div className="vp-panel-head">
                <div>
                  <h2>Up next</h2>
                  <p>Set how many times each video plays before moving on.</p>
                </div>
                {playQueue.length > 0 ? (
                  <button type="button" className="vp-chip-btn" onClick={clearPlayQueue}>
                    <i className="fas fa-broom" /> Clear
                  </button>
                ) : null}
              </div>
              {playQueue.length > 1 ? (
                <p className="vp-hint">
                  {useTouchReorder ? "Use the arrows to reorder" : "Drag items to reorder"}
                </p>
              ) : null}
              {playQueue.length > 0 ? (
                <div className="playlist-items">
                  {playQueue.map((item, index) => {
                    const isCurrent = usingQueue && index === queueIndex;
                    const download = youtubeDownloads[item.queueId];
                    const downloadJob = youtubeJobs.find((job) => job.clientId === download?.jobId);
                    return (
                      <div
                        key={item.queueId}
                        className={`playlist-item ${isCurrent ? "active" : ""} ${queueDragIndex === index ? "dragging" : ""}`}
                        draggable={canDragQueue}
                        onDragStart={() => handleQueueDragStart(index)}
                        onDragOver={(e) => handleQueueDragOver(e, index)}
                        onDrop={() => handleQueueDrop(index)}
                        onDragEnd={() => setQueueDragIndex(null)}
                        onClick={() => handlePlayQueueItem(index)}
                      >
                        {canDragQueue ? (
                          <span className="playlist-drag-handle" title="Drag to reorder">
                            <i className="fas fa-grip-vertical" />
                          </span>
                        ) : null}
                        {useTouchReorder && playQueue.length > 1 ? (
                          <div className="playlist-reorder-btns">
                            <button
                              type="button"
                              className="playlist-reorder-btn"
                              disabled={index === 0}
                              onClick={(e) => moveQueueItem(index, "up", e)}
                              aria-label="Move playlist item up"
                            >
                              <i className="fas fa-chevron-up" aria-hidden="true" />
                            </button>
                            <button
                              type="button"
                              className="playlist-reorder-btn"
                              disabled={index === playQueue.length - 1}
                              onClick={(e) => moveQueueItem(index, "down", e)}
                              aria-label="Move playlist item down"
                            >
                              <i className="fas fa-chevron-down" aria-hidden="true" />
                            </button>
                          </div>
                        ) : null}
                        <div className="playlist-item-thumbnail">
                          {item.thumbnail ? (
                            <img src={item.thumbnail} alt="" loading="lazy" />
                          ) : (
                            <span className="play-number">{index + 1}</span>
                          )}
                          {isCurrent ? (
                            <span className="playlist-item-now">
                              <i className={`fas ${playerIsPlaying ? "fa-volume-up" : "fa-pause"}`} />
                            </span>
                          ) : null}
                        </div>
                        <div className="playlist-item-info">
                          <div className="playlist-item-title">{item.title}</div>
                          <div className="playlist-item-type">
                            {isCurrent
                              ? `Now playing · ${playPass} of ${clampPlayCount(item.playCount)}`
                              : `${getTypeLabel(item.type)} · plays ${clampPlayCount(item.playCount)}×`}
                          </div>
                          {download?.error || downloadJob ? (
                            <div className="video-player-download-progress" role="status">
                              <div className="video-player-download-progress-header">
                                <strong>{Math.round(downloadJob?.progress || 0)}%</strong>
                                <small className={download.error ? "error" : ""}>
                                  {download.error || youtubeStageLabel(downloadJob.stage)}
                                </small>
                              </div>
                              <div className={`video-player-download-track ${download.error ? "error" : ""}`}>
                                <span style={{ width: `${Math.min(100, Math.max(0, downloadJob?.progress || 0))}%` }} />
                              </div>
                            </div>
                          ) : null}
                        </div>
                        <div
                          className="playlist-repeat-control"
                          onClick={(e) => e.stopPropagation()}
                          onPointerDown={(e) => e.stopPropagation()}
                        >
                          <button
                            type="button"
                            className="playlist-repeat-btn"
                            disabled={item.playCount <= MIN_PLAY_COUNT}
                            onClick={() => updateQueuePlayCount(item.queueId, item.playCount - 1)}
                            aria-label="Play fewer times"
                          >
                            <i className="fas fa-minus" />
                          </button>
                          <input
                            type="number"
                            min={MIN_PLAY_COUNT}
                            max={MAX_PLAY_COUNT}
                            className="playlist-repeat-input"
                            value={item.playCount}
                            aria-label="Times to play this video"
                            onChange={(e) => updateQueuePlayCount(item.queueId, e.target.value)}
                          />
                          <button
                            type="button"
                            className="playlist-repeat-btn"
                            disabled={item.playCount >= MAX_PLAY_COUNT}
                            onClick={() => updateQueuePlayCount(item.queueId, item.playCount + 1)}
                            aria-label="Play more times"
                          >
                            <i className="fas fa-plus" />
                          </button>
                        </div>
                        {renderSaveButton(item)}
                        <button
                          type="button"
                          className="vp-icon-btn vp-icon-btn-quiet"
                          onClick={(e) => {
                            e.stopPropagation();
                            removeFromPlayQueue(item.queueId);
                          }}
                          title="Remove from Up next"
                          aria-label="Remove from Up next"
                        >
                          <i className="fas fa-times" />
                        </button>
                      </div>
                    );
                  })}
                </div>
              ) : (
                <div className="playlist-empty">
                  <i className="fas fa-stream" />
                  <p>Your queue is empty</p>
                  <p className="playlist-empty-hint">Search above or add videos from your library.</p>
                  <button type="button" className="vp-btn vp-btn-soft" onClick={() => setActiveTab("library")}>
                    Open library
                  </button>
                </div>
              )}
            </div>
          ) : null}

          {activeTab === "saved" ? (
            <div className="vp-panel">
              <div className="vp-panel-head">
                <div>
                  <h2>Saved playlists</h2>
                  <p>Synced across all your devices.</p>
                </div>
              </div>
              {myProfileId ? (
                <>
                  <form
                    className="playlist-save-form"
                    onSubmit={(e) => {
                      e.preventDefault();
                      saveCurrentPlaylist();
                    }}
                  >
                    <input
                      type="text"
                      className="vp-input"
                      placeholder={playQueue.length ? "Name this queue…" : "Add videos to Up next first"}
                      value={playlistName}
                      maxLength={120}
                      disabled={playQueue.length === 0}
                      onChange={(e) => setPlaylistName(e.target.value)}
                    />
                    <button
                      type="submit"
                      className="vp-btn vp-btn-primary"
                      disabled={!playlistName.trim() || playQueue.length === 0 || savingPlaylist}
                    >
                      {savingPlaylist ? "Saving…" : "Save"}
                    </button>
                  </form>
                  {savedPlaylists.length > 0 ? (
                    <div className="saved-playlist-list">
                      {savedPlaylists.map((playlist) => (
                        <div className="saved-playlist-row" key={playlist._id}>
                          <button
                            type="button"
                            className="saved-playlist-load"
                            onClick={() => {
                              loadNamedPlaylist(playlist);
                              setActiveTab("queue");
                            }}
                          >
                            <span className="saved-playlist-icon"><i className="fas fa-list" /></span>
                            <span className="saved-playlist-text">
                              <strong>{playlist.name}</strong>
                              <span>{playlist.items?.length || 0} videos · click to load</span>
                            </span>
                          </button>
                          <button
                            type="button"
                            className="vp-icon-btn vp-icon-btn-quiet"
                            onClick={() => removeNamedPlaylist(playlist)}
                            title="Delete saved playlist"
                            aria-label={`Delete ${playlist.name}`}
                          >
                            <i className="far fa-trash-alt" />
                          </button>
                        </div>
                      ))}
                    </div>
                  ) : (
                    <div className="playlist-empty">
                      <i className="fas fa-layer-group" />
                      <p className="playlist-empty-hint">No saved playlists yet. Name your current queue to save it.</p>
                    </div>
                  )}
                </>
              ) : (
                <p className="vp-hint">Sign in to save playlists across devices.</p>
              )}
            </div>
          ) : null}

          {activeTab === "library" ? (
            <div className="vp-panel">
              <div className="vp-panel-head">
                <div>
                  <h2>Library</h2>
                  <p>
                    {stats.watches} watches · {stats.saved} saved · {stats.custom} custom
                  </p>
                </div>
                {filteredVideos.length > 0 ? (
                  <button
                    type="button"
                    className="vp-chip-btn accent"
                    onClick={() => filteredVideos.forEach((video) => addToPlayQueue(video))}
                  >
                    <i className="fas fa-plus" /> Add all
                  </button>
                ) : null}
              </div>

              <div className="vp-library-controls">
                <div className="vp-filter-input">
                  <i className="fas fa-filter" aria-hidden="true" />
                  <input
                    type="text"
                    placeholder="Filter your library"
                    value={libraryQuery}
                    onChange={(e) => {
                      setLibraryQuery(e.target.value);
                      setCurrentVideoIndex(0);
                    }}
                    aria-label="Filter library"
                  />
                  {libraryQuery ? (
                    <button type="button" onClick={() => setLibraryQuery("")} aria-label="Clear filter">
                      <i className="fas fa-times" />
                    </button>
                  ) : null}
                </div>
                <select
                  className="vp-select"
                  value={sortMode}
                  onChange={handleSortChange}
                  aria-label="Sort library"
                >
                  {SORT_OPTIONS.map((opt) => (
                    <option key={opt.id} value={opt.id}>
                      {opt.label}
                    </option>
                  ))}
                </select>
              </div>

              <div className="video-player-filters">
                {FILTER_OPTIONS.map((opt) => (
                  <button
                    key={opt.id}
                    type="button"
                    className={`video-player-filter-btn ${filter === opt.id ? "active" : ""}`}
                    onClick={() => {
                      setFilter(opt.id);
                      setCurrentVideoIndex(0);
                    }}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>

              {sortMode === "custom" && filteredVideos.length > 1 ? (
                <p className="vp-hint">
                  {useTouchReorder ? "Use the arrows to reorder" : "Drag items to reorder"}
                </p>
              ) : null}

              {libraryLoading && filteredVideos.length === 0 ? (
                <div className="vp-skeleton-rows"><span /><span /><span /></div>
              ) : filteredVideos.length > 0 ? (
                <div className="playlist-items">
                  {filteredVideos.map((video, index) => {
                    const isCurrent =
                      (!usingQueue && index === currentVideoIndex) ||
                      (usingQueue && currentPlayback?.videoId === video.id);
                    return (
                      <div
                        key={video.id}
                        className={`playlist-item ${isCurrent ? "active" : ""} ${dragIndex === index ? "dragging" : ""}`}
                        draggable={canDragReorder}
                        onDragStart={() => handleDragStart(index)}
                        onDragOver={(e) => handleDragOver(e, index)}
                        onDrop={() => handleDrop(index)}
                        onDragEnd={() => setDragIndex(null)}
                        onClick={() => handlePlayVideo(index)}
                      >
                        {sortMode === "custom" && canDragReorder ? (
                          <span className="playlist-drag-handle" title="Drag to reorder">
                            <i className="fas fa-grip-vertical" />
                          </span>
                        ) : null}
                        {sortMode === "custom" && useTouchReorder ? (
                          <div className="playlist-reorder-btns">
                            <button
                              type="button"
                              className="playlist-reorder-btn"
                              disabled={index === 0}
                              onClick={(e) => movePlaylistItem(index, "up", e)}
                              aria-label="Move video up"
                            >
                              <i className="fas fa-chevron-up" aria-hidden="true" />
                            </button>
                            <button
                              type="button"
                              className="playlist-reorder-btn"
                              disabled={index === filteredVideos.length - 1}
                              onClick={(e) => movePlaylistItem(index, "down", e)}
                              aria-label="Move video down"
                            >
                              <i className="fas fa-chevron-down" aria-hidden="true" />
                            </button>
                          </div>
                        ) : null}
                        <div className="playlist-item-thumbnail wide">
                          {video.thumbnail ? (
                            <img src={video.thumbnail} alt="" loading="lazy" />
                          ) : (
                            <i className="fas fa-film" />
                          )}
                          {isCurrent ? (
                            <span className="playlist-item-now">
                              <i className={`fas ${playerIsPlaying ? "fa-volume-up" : "fa-pause"}`} />
                            </span>
                          ) : null}
                        </div>
                        <div className="playlist-item-info">
                          <div className="playlist-item-title">{video.title}</div>
                          <div className="playlist-item-type">
                            <i className={`fas ${video.online === false ? "fa-hdd" : "fa-cloud"}`} />{" "}
                            {getSourceLabel(video)}
                          </div>
                        </div>
                        {renderSaveButton(video)}
                        <button
                          type="button"
                          className="vp-icon-btn vp-icon-btn-accent"
                          onClick={(e) => {
                            e.stopPropagation();
                            addToPlayQueue(video);
                          }}
                          title="Add to Up next"
                          aria-label="Add to Up next"
                        >
                          <i className="fas fa-plus" />
                        </button>
                        {(video.type === "url" || video.type === "file") && (
                          <button
                            type="button"
                            className="vp-icon-btn vp-icon-btn-quiet"
                            onClick={(e) => {
                              e.stopPropagation();
                              handleRemoveVideo(video);
                            }}
                            title="Remove video"
                            aria-label="Remove video"
                          >
                            <i className="fas fa-times" />
                          </button>
                        )}
                      </div>
                    );
                  })}
                </div>
              ) : (
                <div className="playlist-empty">
                  <i className="fas fa-search" />
                  <p>No videos match</p>
                  <p className="playlist-empty-hint">
                    Try another filter, or search Watches &amp; YouTube at the top.
                  </p>
                </div>
              )}
            </div>
          ) : null}

          {activeTab === "add" ? (
            <div className="vp-panel">
              <div className="vp-panel-head">
                <div>
                  <h2>Add a video</h2>
                  <p>Paste a direct link or import videos from this device.</p>
                </div>
              </div>
              <button
                type="button"
                className={`vp-upload-tile${isDraggingFiles ? " is-dragging" : ""}`}
                onClick={() => fileInputRef.current?.click()}
                onDragOver={handleFilesDragOver}
                onDragLeave={handleFilesDragLeave}
                onDrop={handleFilesDrop}
              >
                <span className="vp-upload-icon"><i className="fas fa-file-upload" /></span>
                <span className="vp-upload-text">
                  <strong>
                    {isDraggingFiles ? "Drop videos to import" : "Choose videos from device"}
                  </strong>
                  <small>
                    {isTouchDevice
                      ? "Select several at once · MP4, MOV, WEBM…"
                      : "Select several or drag & drop · MP4, MOV, WEBM…"}
                  </small>
                </span>
                <i className="fas fa-chevron-right" />
              </button>
              {!isTouchDevice ? (
                <button
                  type="button"
                  className="vp-upload-folder"
                  onClick={() => folderInputRef.current?.click()}
                >
                  <i className="fas fa-folder-open" /> Import a whole folder
                </button>
              ) : null}
              {localImport ? (
                <p className="vp-upload-progress" role="status">
                  <i className="fas fa-spinner fa-spin" /> Saving to this device…{" "}
                  {localImport.done}/{localImport.total}
                </p>
              ) : null}
              <input
                ref={fileInputRef}
                type="file"
                accept="video/*"
                multiple
                onChange={(e) => {
                  handleFileUpload(e);
                  setActiveTab("queue");
                }}
                style={{ display: "none" }}
              />
              <input
                ref={folderInputRef}
                type="file"
                webkitdirectory=""
                multiple
                onChange={(e) => {
                  handleFileUpload(e);
                  setActiveTab("queue");
                }}
                style={{ display: "none" }}
              />
              <div className="vp-divider"><span>or from a link</span></div>
              <form
                className="vp-add-form"
                onSubmit={(e) => {
                  handleAddVideo(e);
                  if (videoUrl.trim()) setActiveTab("queue");
                }}
              >
                <label className="vp-field">
                  <span>Video URL</span>
                  <input
                    type="url"
                    value={videoUrl}
                    onChange={(e) => setVideoUrl(e.target.value)}
                    placeholder="https://example.com/video.mp4"
                    className="vp-input"
                  />
                </label>
                <label className="vp-field">
                  <span>Title (optional)</span>
                  <input
                    type="text"
                    value={videoTitle}
                    onChange={(e) => setVideoTitle(e.target.value)}
                    placeholder="Give it a name"
                    className="vp-input"
                  />
                </label>
                <button type="submit" className="vp-btn vp-btn-primary vp-btn-block" disabled={!videoUrl.trim()}>
                  <i className="fas fa-link" /> Add to Up next
                </button>
              </form>
            </div>
          ) : null}
        </aside>
      </div>
    </div>
  );
};

export default MediaPlayer;
