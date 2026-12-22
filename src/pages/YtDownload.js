import React, { useState, useRef, useEffect, useCallback } from "react";
import {
  showSuccessToast,
  showErrorToast,
  showInfoToast,
} from "../utils/toastUtils";
import axios from "axios";
import {
  getYtDownloadApiUrl,
  isOffline,
  normalizeServerUrl,
} from "../utils/offlineUtils";
import {
  addYoutubeDownload,
  cancelAllYoutubeDownloads,
  cancelYoutubeDownload,
  onYoutubeDownloadDone,
  subscribeYoutubeDownloads,
  youtubeStageLabel,
} from "../utils/ytDownloadJobs";
import { useAuth } from "../hooks/useAuth";
import { useLocation } from "react-router-dom";
import VideoDownloadModal from "../components/modal/VideoDownloadModal";
import "./YtDownload.css";

const getYTDownloadAPI = () => normalizeServerUrl(getYtDownloadApiUrl());

const QUALITY_OPTIONS = [
  { label: "Best — up to 4K + HQ audio", value: 2160 },
  { label: "1440p + HQ audio", value: 1440 },
  { label: "1080p Full HD + HQ audio", value: 1080 },
  { label: "720p", value: 720 },
  { label: "480p", value: 480 },
  { label: "360p", value: 360 },
  { label: "240p", value: 240 },
];

const parseYoutubeUrls = (text) =>
  String(text || "")
    .split(/[\n,]+/)
    .map((s) => s.trim())
    .filter(Boolean);

const YOUTUBE_CLIENT_API_KEY = String(
  process.env.REACT_APP_YOUTUBE_API_KEY || "",
).trim();

const decodeYoutubeHtml = (value) => {
  if (!value) return "";
  const el = document.createElement("textarea");
  el.innerHTML = value;
  return el.value.trim();
};

const mapYoutubeSearchItems = (items) =>
  (items || [])
    .filter((item) => item?.id?.videoId)
    .map((item) => {
      const videoId = item.id.videoId;
      const snippet = item.snippet || {};
      const thumbs = snippet.thumbnails || {};
      return {
        videoId,
        title: decodeYoutubeHtml(snippet.title) || "Untitled",
        channelTitle: decodeYoutubeHtml(snippet.channelTitle),
        thumbnail:
          thumbs.medium?.url ||
          thumbs.high?.url ||
          thumbs.default?.url ||
          `https://i.ytimg.com/vi/${videoId}/hqdefault.jpg`,
        url: `https://www.youtube.com/watch?v=${videoId}`,
      };
    });

const searchYouTubeFromClient = async (query, signal) => {
  const params = new URLSearchParams({
    part: "snippet",
    type: "video",
    maxResults: "12",
    q: query,
    key: YOUTUBE_CLIENT_API_KEY,
  });
  const response = await fetch(
    `https://www.googleapis.com/youtube/v3/search?${params.toString()}`,
    { signal },
  );
  const data = await response.json().catch(() => ({}));
  if (!response.ok) {
    throw new Error(
      data?.error?.message || `YouTube search failed (${response.status})`,
    );
  }
  return mapYoutubeSearchItems(data.items);
};

const YtDownload = () => {
  const { isAuthenticated, token } = useAuth();
  const location = useLocation();
  const [youtubeUrl, setYoutubeUrl] = useState("");
  const [selectedQuality, setSelectedQuality] = useState(2160);
  const [postAsWatch, setPostAsWatch] = useState(true);
  const [audioOnly, setAudioOnly] = useState(false);
  const [{ jobs: activeJobs, history: downloadHistory }, setDownloads] = useState({
    jobs: [],
    history: [],
  });
  const [showDownloadModal, setShowDownloadModal] = useState(false);
  const [completedDownload, setCompletedDownload] = useState(null);
  const [searchQuery, setSearchQuery] = useState("");
  const [searchResults, setSearchResults] = useState([]);
  const [searching, setSearching] = useState(false);
  const [searchError, setSearchError] = useState("");
  const [selectedSearchVideoId, setSelectedSearchVideoId] = useState(null);

  const searchAbortRef = useRef(null);

  // The downloads themselves live outside this page (utils/ytDownloadJobs.js).
  useEffect(() => subscribeYoutubeDownloads(setDownloads), []);

  useEffect(
    () =>
      onYoutubeDownloadDone((job, download) => {
        if (!job.openWhenDone) return;
        // Opened by itself: no file save, or the browser shows its own download notice.
        setCompletedDownload({ ...download, saveNow: false });
        setShowDownloadModal(true);
      }),
    [],
  );

  useEffect(() => () => searchAbortRef.current?.abort(), []);

  const getAuthHeaders = useCallback(() => {
    const headers = { Accept: "application/json" };
    if (token) {
      headers.Authorization = token;
    }
    return headers;
  }, [token]);

  const validateYouTubeUrl = (url) => {
    if (!url) return false;
    const patterns = [
      /^https?:\/\/(www\.)?(youtube\.com|youtu\.be)\/.+/i,
      /^https?:\/\/m\.youtube\.com\/.+/i,
    ];
    return patterns.some((pattern) => pattern.test(url));
  };

  // The AI assistant opened this page with a link to look at first.
  useEffect(() => {
    const agentJob = location.state?.agentJob;
    if (agentJob?.waitForUser && agentJob.url) setYoutubeUrl(agentJob.url);
  }, [location.state]);

  const handleSearch = async (event) => {
    event?.preventDefault?.();
    const query = searchQuery.trim();
    if (!query) {
      showErrorToast("Enter a video title or keywords to search", {
        title: "Search",
      });
      return;
    }

    if (isOffline()) {
      showErrorToast(
        "YouTube search is not available offline. Please connect to the internet.",
        { title: "Offline Mode" },
      );
      return;
    }

    searchAbortRef.current?.abort();
    const controller = new AbortController();
    searchAbortRef.current = controller;

    setSearching(true);
    setSearchError("");

    try {
      const response = await axios.get(`${getYTDownloadAPI()}/youtube/search`, {
        params: { q: query, maxResults: 12 },
        headers: getAuthHeaders(),
        signal: controller.signal,
      });
      const items = Array.isArray(response.data?.items)
        ? response.data.items
        : [];
      setSearchResults(items);
      if (items.length === 0) {
        setSearchError("No videos found. Try a different search.");
      }
    } catch (err) {
      if (
        axios.isCancel?.(err) ||
        err.code === "ERR_CANCELED" ||
        err.name === "CanceledError" ||
        err.name === "AbortError"
      ) {
        return;
      }

      const code = err.response?.data?.code;
      const shouldTryClient =
        Boolean(YOUTUBE_CLIENT_API_KEY) &&
        (code === "YOUTUBE_API_KEY_MISSING" ||
          err.response?.status === 404 ||
          err.code === "ERR_NETWORK" ||
          !err.response);
      if (shouldTryClient) {
        try {
          const items = await searchYouTubeFromClient(query, controller.signal);
          setSearchResults(items);
          if (items.length === 0) {
            setSearchError("No videos found. Try a different search.");
          }
          return;
        } catch (clientErr) {
          if (clientErr.name === "AbortError") return;
          const clientMsg = clientErr.message || "YouTube search failed";
          setSearchResults([]);
          setSearchError(clientMsg);
          showErrorToast(clientMsg, { title: "Search failed" });
          return;
        }
      }

      const missingKey = code === "YOUTUBE_API_KEY_MISSING";
      const msg = missingKey
        ? "Add YOUTUBE_API_KEY on the server, or REACT_APP_YOUTUBE_API_KEY in the web app."
        : err.response?.data?.error || err.message || "YouTube search failed";
      setSearchResults([]);
      setSearchError(msg);
      showErrorToast(
        missingKey ? "YouTube API key is not configured" : msg,
        { title: "Search failed" },
      );
    } finally {
      if (searchAbortRef.current === controller) {
        setSearching(false);
      }
    }
  };

  const selectSearchResult = (video, { append = false } = {}) => {
    if (!video?.url) return;
    setYoutubeUrl((prev) => {
      const nextUrl = video.url;
      if (!append) return nextUrl;
      const existing = parseYoutubeUrls(prev);
      if (existing.includes(nextUrl)) return prev.trim() ? prev : nextUrl;
      return prev.trim() ? `${prev.trim()}\n${nextUrl}` : nextUrl;
    });
    setSelectedSearchVideoId(video.videoId);
    showInfoToast(video.title, {
      title: append ? "Added to URL list" : "Video selected",
      autoClose: 2000,
    });
  };

  const copySearchUrl = async (url, event) => {
    event?.stopPropagation?.();
    event?.preventDefault?.();
    try {
      await navigator.clipboard.writeText(url);
      showSuccessToast("Video URL copied", {
        title: "Copied",
        autoClose: 2000,
      });
    } catch (_) {
      showErrorToast("Could not copy URL", { title: "Copy failed" });
    }
  };

  const queueDownloads = (rawUrls, { clearInput = true } = {}) => {
    if (!rawUrls || rawUrls.length === 0) {
      showErrorToast("Please enter at least one YouTube URL", {
        title: "Invalid URL",
      });
      return;
    }

    if (!isAuthenticated) {
      showErrorToast("Please log in to download and post videos to Watch", {
        title: "Authentication Required",
      });
      return;
    }

    const invalid = rawUrls.filter((url) => !validateYouTubeUrl(url));
    if (invalid.length > 0) {
      showErrorToast("One or more URLs are not valid YouTube links", {
        title: "Invalid URL",
      });
      return;
    }

    const openWhenDone = rawUrls.length === 1 && activeJobs.length === 0;
    const added = [];
    let problem = "";
    rawUrls.forEach((url) => {
      try {
        added.push(
          addYoutubeDownload({
            url,
            quality: selectedQuality,
            audioOnly,
            postAsWatch,
            openWhenDone,
          }),
        );
      } catch (error) {
        problem = error.message;
      }
    });

    if (added.length === 0) {
      showErrorToast(problem, { title: "Not added" });
      return;
    }
    const skipped = rawUrls.length - added.length;
    if (skipped > 0) {
      showInfoToast(`Skipped ${skipped} video(s) already in the queue`, {
        title: "Queue updated",
        autoClose: 3000,
      });
    }

    const waitingCount = added.filter((job) => job.status === "waiting").length;
    showInfoToast(
      waitingCount > 0
        ? "Videos download one by one. You can leave this page."
        : audioOnly
          ? "Downloading high-quality audio…"
          : postAsWatch
            ? "Downloading and posting to Watch…"
            : "Downloading video…",
      {
        title: waitingCount > 0 ? "Added to the queue" : "Download started",
        autoClose: 3000,
        toastId: "yt-download-start",
      },
    );
    if (clearInput) setYoutubeUrl("");
  };

  const handleDownload = () => {
    queueDownloads(parseYoutubeUrls(youtubeUrl), { clearInput: true });
  };

  const appendSearchUrl = (video, event) => {
    event?.stopPropagation?.();
    event?.preventDefault?.();
    selectSearchResult(video, { append: true });
  };

  const downloadSearchResult = (video, event) => {
    event?.stopPropagation?.();
    event?.preventDefault?.();
    if (!video?.url) return;
    setSelectedSearchVideoId(video.videoId);
    queueDownloads([video.url], { clearInput: false });
  };

  const handleCancelJob = (clientId) => {
    cancelYoutubeDownload(clientId);
    showInfoToast("Removed from queue (server may still finish)", {
      title: "Cancelled",
      autoClose: 2500,
    });
  };

  const handleCancelAll = () => {
    cancelAllYoutubeDownloads();
    showInfoToast("All downloads removed from queue", {
      title: "Cancelled",
      autoClose: 2500,
    });
  };

  const waitingJobs = activeJobs.filter((job) => job.status === "waiting").length;

  return (
    <div className="yt-download-page">
      {showDownloadModal && (
        <VideoDownloadModal
          isOpen
          onClose={() => setShowDownloadModal(false)}
          downloadInfo={completedDownload}
          autoStart={!!completedDownload?.saveNow}
        />
      )}

      <div className="container my-4">
        <div className="row justify-content-center">
          <div className="col-12 col-md-10 col-lg-8">
            <div className="yt-download-card">
              <h1 className="yt-download-title">
                <i
                  className="fab fa-youtube"
                  style={{ color: "#FF0000", marginRight: "10px" }}
                ></i>
                YouTube Video Downloader
              </h1>
              <p className="yt-download-subtitle">
                Search YouTube for a video, or paste URL(s). Download merged
                high-quality video with HQ audio, extract audio-only MP3, or
                post directly to Watch. Paste multiple URLs (one per line) to
                download them one by one.
              </p>

              <div className="yt-download-form">
                <form className="form-group yt-search-form" onSubmit={handleSearch}>
                  <label htmlFor="youtube-search">Search YouTube</label>
                  <div className="yt-search-row">
                    <input
                      id="youtube-search"
                      type="search"
                      className="form-control yt-url-input yt-search-input"
                      placeholder="Search by title, artist, or keywords…"
                      value={searchQuery}
                      onChange={(e) => setSearchQuery(e.target.value)}
                      autoComplete="off"
                    />
                    <button
                      type="submit"
                      className="btn btn-primary yt-search-btn"
                      disabled={searching || !searchQuery.trim()}
                    >
                      <i
                        className={`fas ${searching ? "fa-spinner fa-spin" : "fa-search"}`}
                        style={{ marginRight: "8px" }}
                      ></i>
                      {searching ? "Searching" : "Search"}
                    </button>
                  </div>
                </form>

                {searchError && searchResults.length === 0 && (
                  <p className="yt-search-status yt-search-status-error">
                    {searchError}
                  </p>
                )}

                {searchResults.length > 0 && (
                  <div className="yt-search-results">
                    <div className="yt-search-results-header">
                      <h3>Search results</h3>
                      <span>{searchResults.length} videos</span>
                    </div>
                    <div className="yt-search-results-list">
                      {searchResults.map((video) => (
                        <div
                          key={video.videoId}
                          className={`yt-search-result${
                            selectedSearchVideoId === video.videoId
                              ? " is-selected"
                              : ""
                          }`}
                        >
                          <button
                            type="button"
                            className="yt-search-result-main"
                            onClick={() => selectSearchResult(video)}
                          >
                            <img
                              className="yt-search-thumb"
                              src={video.thumbnail}
                              alt={video.title}
                              loading="lazy"
                            />
                            <div className="yt-search-result-meta">
                              <span className="yt-search-result-title">
                                {video.title}
                              </span>
                              {video.channelTitle ? (
                                <span className="yt-search-result-channel">
                                  {video.channelTitle}
                                </span>
                              ) : null}
                            </div>
                          </button>
                          <div className="yt-search-result-actions">
                            <button
                              type="button"
                              className="btn btn-sm btn-link"
                              onClick={(event) => appendSearchUrl(video, event)}
                            >
                              Use URL
                            </button>
                            <button
                              type="button"
                              className="btn btn-sm btn-link yt-search-download-btn"
                              onClick={(event) =>
                                downloadSearchResult(video, event)
                              }
                            >
                              Download
                            </button>
                            <button
                              type="button"
                              className="btn btn-sm btn-link"
                              onClick={(event) => copySearchUrl(video.url, event)}
                            >
                              Copy
                            </button>
                          </div>

                        </div>
                      ))}
                    </div>
                  </div>
                )}

                <div className="form-group">
                  <label htmlFor="youtube-url">YouTube URL(s)</label>
                  <textarea
                    id="youtube-url"
                    className="form-control yt-url-input yt-url-textarea"
                    placeholder={
                      "https://www.youtube.com/watch?v=...\nhttps://youtu.be/...\n(one URL per line)"
                    }
                    value={youtubeUrl}
                    onChange={(e) => setYoutubeUrl(e.target.value)}
                    rows={3}
                  />
                </div>

                <div className="form-group">
                  <label htmlFor="quality-select">Video Quality</label>
                  <select
                    id="quality-select"
                    className="form-control yt-quality-select"
                    value={selectedQuality || ""}
                    disabled={audioOnly}
                    onChange={(e) =>
                      setSelectedQuality(
                        e.target.value ? parseInt(e.target.value, 10) : null,
                      )
                    }
                  >
                    {QUALITY_OPTIONS.map((option) => (
                      <option
                        key={option.value || "best"}
                        value={option.value || ""}
                      >
                        {option.label}
                      </option>
                    ))}
                  </select>
                </div>

                <div className="form-group">
                  <div className="form-check" style={{ opacity: 0.95 }}>
                    <input
                      className="form-check-input"
                      type="checkbox"
                      id="audio-only"
                      checked={audioOnly}
                      onChange={(e) => {
                        const checked = e.target.checked;
                        setAudioOnly(checked);
                        if (checked) setPostAsWatch(false);
                      }}
                    />
                    <label className="form-check-label" htmlFor="audio-only">
                      <i
                        className="fas fa-music"
                        style={{ marginRight: "8px", color: "#12C8EA" }}
                      ></i>
                      Audio only (high quality MP3)
                    </label>
                  </div>
                  <small
                    className="form-text text-muted"
                    style={{ marginTop: "4px", display: "block" }}
                  >
                    Extracts just the audio track at the best available quality.
                    Video quality and Post as Watch are disabled in this mode.
                  </small>
                </div>

                <div className="form-group">
                  <div
                    className="form-check"
                    style={{ opacity: audioOnly ? 0.5 : 0.95 }}
                  >
                    <input
                      className="form-check-input"
                      type="checkbox"
                      id="post-as-watch"
                      checked={postAsWatch && !audioOnly}
                      disabled={!isAuthenticated || audioOnly}
                      onChange={(e) => setPostAsWatch(e.target.checked)}
                    />
                    <label className="form-check-label" htmlFor="post-as-watch">
                      <i
                        className="fas fa-video"
                        style={{ marginRight: "8px", color: "#0790B0" }}
                      ></i>
                      Post as Watch
                    </label>
                  </div>
                  <small
                    className="form-text text-muted"
                    style={{ marginTop: "4px", display: "block" }}
                  >
                    {!isAuthenticated
                      ? "Please log in to download and post to Watch."
                      : audioOnly
                        ? "Audio-only downloads are saved to Saved Videos and are not posted to Watch."
                        : postAsWatch
                          ? "HQ video + audio is uploaded to Cloudinary and posted to Watch. Caption = YouTube title."
                          : "HQ video is saved to Saved Videos only (not posted to Watch)."}
                  </small>
                </div>

                {activeJobs.length > 0 && (
                  <div className="yt-active-downloads">
                    <div className="yt-active-downloads-header">
                      <h3>
                        Downloading{waitingJobs > 0 ? ` · ${waitingJobs} waiting` : ""}
                      </h3>
                      {activeJobs.length > 1 && (
                        <button
                          type="button"
                          className="btn btn-sm btn-link yt-cancel-all"
                          onClick={handleCancelAll}
                        >
                          Cancel all
                        </button>
                      )}
                    </div>
                    <div className="yt-active-downloads-list">
                      {activeJobs.map((job) => (
                        <div
                          key={job.clientId}
                          className="download-progress-container yt-job-progress"
                        >
                          <div className="progress-info">
                            <span className="progress-stage">
                              {job.title ? `${job.title.slice(0, 50)} · ` : ""}
                              {youtubeStageLabel(job.stage)}
                            </span>
                            <span className="progress-percentage">
                              {job.progress || 0}%
                            </span>
                          </div>
                          <div className="progress-bar-wrapper">
                            <div
                              className="progress-bar-fill"
                              style={{ width: `${job.progress || 0}%` }}
                            ></div>
                          </div>
                          <button
                            type="button"
                            className="btn btn-sm btn-link yt-job-cancel"
                            onClick={() => handleCancelJob(job.clientId)}
                          >
                            Remove
                          </button>
                        </div>
                      ))}
                    </div>
                  </div>
                )}

                <div className="yt-download-actions">
                  <button
                    className="btn btn-primary yt-download-btn"
                    onClick={handleDownload}
                    disabled={!youtubeUrl.trim()}
                  >
                    <i
                      className={`fas ${audioOnly ? "fa-music" : "fa-download"}`}
                      style={{ marginRight: "8px" }}
                    ></i>
                    {audioOnly
                      ? "Download Audio"
                      : postAsWatch
                        ? "Download & Post to Watch"
                        : "Download Video"}
                    {parseYoutubeUrls(youtubeUrl).length > 1
                      ? ` (${parseYoutubeUrls(youtubeUrl).length})`
                      : ""}
                  </button>
                </div>
              </div>

              {downloadHistory.length > 0 && (
                <div className="download-history">
                  <h3 className="history-title">Recent Downloads</h3>
                  <div className="history-list">
                    {downloadHistory.slice(0, 5).map((item) => (
                      <div key={item.id} className="history-item">
                        <div className="history-item-info">
                          <i
                            className={`fas ${item.audioOnly ? "fa-music" : "fa-video"}`}
                            style={{ marginRight: "10px", color: "#94a3b8" }}
                          ></i>
                          <span className="history-item-name">
                            {item.fileName}
                          </span>
                        </div>
                        <button
                          type="button"
                          className="btn btn-sm btn-link history-download-link"
                          onClick={() => {
                            setCompletedDownload({
                              fileName: item.fileName,
                              fileUrl: item.url,
                              title: item.fileName.replace(
                                /\.(mp4|mp3|m4a|webm)$/i,
                                "",
                              ),
                              watchPosted: false,
                              saveNow: true, // asked for by a tap
                            });
                            setShowDownloadModal(true);
                          }}
                        >
                          <i className="fas fa-download"></i>
                        </button>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};

export default YtDownload;
