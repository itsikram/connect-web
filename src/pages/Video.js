import React, { Fragment, useState, useEffect, useCallback } from "react";
import { Link } from "react-router-dom";
import Watch from "../components/watch/Watch";
import CreateWatch from "../components/watch/CreateWatch";
import { useSelector } from "react-redux";
import WatchSkeleton from "../skletons/watch/WatchSkeleton";
import Ls from "../partials/sidebar/Ls";
import Rs from "../partials/sidebar/Rs";
import useIsMobile from "../utils/useIsMobile";
import WatchCacheManager, {
  WATCH_CACHE_EVENT,
} from "../utils/watchCacheManager";

const Video = () => {
  let myProfile = useSelector((state) => state.profile);
  let myId = myProfile._id;
  let isMobile = useIsMobile();
  const cachedFeed = myId ? WatchCacheManager.getCachedFeed(myId) : null;
  const [watches, setWatches] = useState(
    Array.isArray(cachedFeed) ? cachedFeed : [],
  );
  const [isLoading, setIsLoading] = useState(!Array.isArray(cachedFeed));
  // The server ranks the videos for this person; more of the same list can
  // be asked for once the first ones are on the page.
  const [hasMore, setHasMore] = useState(false);
  const [isLoadingMore, setIsLoadingMore] = useState(false);
  const [activeView, setActiveView] = useState("feed");

  const handleTabKeyDown = useCallback(
    (e) => {
      // Left/Right arrow navigate between Feed and Album
      const views = ["feed", "album"];
      const idx = views.indexOf(activeView);
      if (e.key === "ArrowRight") {
        setActiveView(views[(idx + 1) % views.length]);
      } else if (e.key === "ArrowLeft") {
        setActiveView(views[(idx - 1 + views.length) % views.length]);
      }
    },
    [activeView],
  );

  const commitWatches = useCallback(
    (updater) => {
      setWatches((prev) => {
        const next = typeof updater === "function" ? updater(prev) : updater;
        const list = Array.isArray(next) ? next : [];
        if (myId) WatchCacheManager.setCachedFeed(myId, list);
        return list;
      });
    },
    [myId],
  );

  const refreshFeed = useCallback(async () => {
    if (!myId) return;

    const cached = WatchCacheManager.getCachedFeed(myId);
    if (Array.isArray(cached)) {
      setWatches(cached);
      setIsLoading(false);
    } else {
      setIsLoading(true);
    }

    try {
      const list = await WatchCacheManager.refreshFeed(myId);
      setWatches(Array.isArray(list) ? list : []);
      setHasMore(WatchCacheManager.feedHasMore(myId));
    } catch (error) {
      console.error("Error loading watch feed:", error);
      if (!Array.isArray(cached)) setWatches([]);
    } finally {
      setIsLoading(false);
    }
  }, [myId]);

  useEffect(() => {
    refreshFeed();
  }, [refreshFeed]);

  useEffect(() => {
    const onCacheUpdate = (event) => {
      if (event.detail?.profileId !== myId || event.detail?.list !== "feed") {
        return;
      }
      setWatches(Array.isArray(event.detail.items) ? event.detail.items : []);
      setIsLoading(false);
    };

    window.addEventListener(WATCH_CACHE_EVENT, onCacheUpdate);
    return () => window.removeEventListener(WATCH_CACHE_EVENT, onCacheUpdate);
  }, [myId]);

  const loadMore = useCallback(async () => {
    if (!myId || isLoadingMore) return;
    setIsLoadingMore(true);
    try {
      const more = await WatchCacheManager.loadMoreFeed(myId, watches);
      if (Array.isArray(more) && more.length) {
        commitWatches((prev) => {
          const known = new Set(prev.map((item) => item?._id));
          return [...prev, ...more.filter((item) => !known.has(item._id))];
        });
      }
      // A failed request keeps the button, so it can be pressed again.
      if (more !== null) setHasMore(WatchCacheManager.feedHasMore(myId));
    } finally {
      setIsLoadingMore(false);
    }
  }, [commitWatches, isLoadingMore, myId, watches]);

  const handleWatchUpdate = useCallback(
    (watchId, updates) => {
      commitWatches((prev) =>
        prev.map((item) =>
          item._id === watchId ? { ...item, ...updates } : item,
        ),
      );
    },
    [commitWatches],
  );

  const styles = `
        /* Shell and tab styles */
        .watch-view-shell {
            margin-top: 10px;
        }
        .watch-view-toggle {
            display: inline-flex;
            align-items: center;
            gap: 8px;
            padding: 6px;
            padding-top: 10px;
            border-radius: 999px;
            background: linear-gradient(180deg, rgba(255,255,255,0.02), rgba(2,6,23,0.04));
            border: 1px solid rgba(148, 163, 184, 0.08);
            margin-bottom: 0px;
            box-shadow: 0 4px 18px rgba(2,6,23,0.06);
        }
        .watch-view-button {
            border: none;
            background: transparent;
            color: rgba(100, 116, 139, 0.95);
            font-size: 0.95rem;
            font-weight: 700;
            letter-spacing: 0.01em;
            padding: 10px 18px;
            border-radius: 42px;
            transition: all 0.18s cubic-bezier(.2,.9,.2,1);
            min-width: 100px;
            text-transform: capitalize;
            cursor: pointer;
            outline: none;
        }
        .watch-view-button[role="tab"]:focus {
            box-shadow: 0 6px 20px rgba(7,144,176,0.18);
        }
        .watch-view-button.active {

            transform: translateY(-2px);

            color: var(--lg-accent-text, #12c8ea) !important;
              background: linear-gradient(135deg, rgba(18, 200, 234, 0.2), rgba(18, 200, 234, 0.12));
              box-shadow: 0 2px 8px rgba(18, 200, 234, 0.25), inset 0 1px 0 rgba(255, 255, 255, 0.1);
              border: 1px solid rgba(18, 200, 234, 0.2);
        }

        /* Album grid - polished card layout */
        .watch-album-grid {
            display: grid;
            grid-template-columns: repeat(auto-fit, minmax(220px, 1fr));
            gap: 20px;
            margin-top: 18px;
        }
        .watch-album-card {
            position: relative;
            display: flex;
            flex-direction: column;
            overflow: hidden;
            border-radius: 14px;
            background: linear-gradient(180deg, rgba(255,255,255,0.02), rgba(2,6,23,0.04));
            border: 1px solid rgba(148, 163, 184, 0.06);
            box-shadow: 0 8px 30px rgba(2,6,23,0.06);
            text-decoration: none;
            color: inherit;
            transition: transform 0.22s ease, box-shadow 0.22s ease, border-color 0.22s ease;
            min-height: 260px;
            overflow: hidden;
        }
        .watch-album-card:focus, .watch-album-card:hover {
            transform: translateY(-6px);
            box-shadow: 0 26px 48px rgba(2,6,23,0.16);
            border-color: rgba(6, 172, 206, 0.18);
            text-decoration: none;
        }
        .watch-album-thumb {
            position: relative;
            width: 100%;
            aspect-ratio: 16 / 10;
            background: #0f1724;
            overflow: hidden;
            display: flex;
            align-items: center;
            justify-content: center;
        }
        .watch-album-thumb img {
            display: block;
            width: 100%;
            height: 100%;
            object-fit: cover;
            transition: transform 0.6s ease;
        }
        .watch-album-card:hover .watch-album-thumb img {
            transform: scale(1.06);
        }
        .watch-album-play {
            position: absolute;
            left: 50%;
            top: 50%;
            transform: translate(-50%, -50%);
            z-index: 3;
            width: 56px;
            height: 56px;
            border-radius: 50%;
            display: inline-flex;
            align-items: center;
            justify-content: center;
            opacity: 0.98;
            color: #fff !important;
            background: linear-gradient(135deg, rgba(18, 200, 234, 0.5), rgba(18, 200, 234, 0.5));
            box-shadow: 0 2px 8px rgba(18, 200, 234, 0.25), inset 0 1px 0 rgba(255, 255, 255, 0.5);
            border: 1px solid rgba(18, 200, 234, 0.2);
        }
        .watch-album-play i { font-size: 18px; }
        .watch-album-thumb::after {
            content: "";
            position: absolute;
            inset: 0;
            background: linear-gradient(180deg, rgba(0,0,0,0.0) 30%, rgba(0,0,0,0.42) 100%);
            pointer-events: none;
        }
        .watch-album-overlay {
            position: absolute;
            left: 12px;
            top: 12px;
            z-index: 2;
            display: flex;
            align-items: center;
            gap: 8px;
            background: rgba(0,0,0,0.35);
            border-radius: 999px;
            padding: 6px 10px;
            color: #f9fbfb;
            font-size: 0.78rem;
            font-weight: 600;
            backdrop-filter: blur(6px);
        }
        .watch-album-content {
            display: flex;
            flex: 1;
            flex-direction: column;
            padding: 14px 16px 16px;
            background: transparent;
        }
        .watch-album-title {
            margin: 0 0 8px;
            font-size: 1rem;
            line-height: 1.35;
            font-weight: 700;
            color: #fff;
            display: -webkit-box;
            -webkit-line-clamp: 2;
            -webkit-box-orient: vertical;
            overflow: hidden;
        }
        .watch-album-author-row {
            display: flex;
            align-items: center;
            justify-content: space-between;
            gap: 10px;
            color: rgba(100, 116, 139, 0.95);
            font-size: 0.82rem;
            margin-top: auto;
        }
        .watch-album-avatar {
            width: 32px;
            height: 32px;
            border-radius: 50%;
            display: inline-flex;
            align-items: center;
            justify-content: center;
            font-size: 0.79rem;
            font-weight: 700;
            color: #ffffff;
            transform: translateY(-2px);
            color: #fff !important;
            background: linear-gradient(135deg, rgba(18, 200, 234, 0.5), rgba(18, 200, 234, 0.5));
            box-shadow: 0 2px 8px rgba(18, 200, 234, 0.25), inset 0 1px 0 rgba(255, 255, 255, 0.5);
            border: 1px solid rgba(18, 200, 234, 0.2);
            margin-right: 10px;
        }
        .watch-album-author-name {
            white-space: nowrap;
            overflow: hidden;
            text-overflow: ellipsis;
        }

        /* Feed skeletons to mirror watch feed cards */
        .watch-feed-skeleton {
            pointer-events: none;
            animation: watchFeedSkeletonPulse 1.6s ease-in-out infinite;
            --watch-skel: rgba(148, 163, 184, 0.38);
            --watch-skel-mid: rgba(148, 163, 184, 0.28);
            --watch-skel-media: linear-gradient(120deg, rgba(30,41,59,0.65), rgba(51,65,85,0.75), rgba(30,41,59,0.65));
        }
        html[data-theme="light"] .watch-feed-skeleton,
        [data-theme="light"] .watch-feed-skeleton {
            --watch-skel: rgba(0, 0, 0, 0.08);
            --watch-skel-mid: rgba(0, 0, 0, 0.05);
            --watch-skel-media: linear-gradient(120deg, #eff4f6, #e5edf0, #eff4f6);
        }
        .watch-feed-skeleton .watch-feed-skeleton-avatar {
            width: 48px;
            height: 48px;
            border-radius: 50%;
            background: var(--watch-skel);
        }
        .watch-feed-skeleton .watch-feed-skeleton-line {
            display: block;
            height: 11px;
            border-radius: 999px;
            background: var(--watch-skel);
            margin-bottom: 8px;
        }
        .watch-feed-skeleton .watch-feed-skeleton-line.name { width: 160px; }
        .watch-feed-skeleton .watch-feed-skeleton-line.time { width: 90px; margin-bottom: 0; }
        .watch-feed-skeleton .watch-feed-skeleton-dot {
            width: 28px;
            height: 28px;
            border-radius: 50%;
            background: var(--watch-skel-mid);
            margin-left: 8px;
        }
        .watch-feed-skeleton .watch-feed-skeleton-line.caption { width: 88%; margin-left: 10px !important }
        .watch-feed-skeleton .watch-feed-skeleton-line.caption.short { width: 56%; margin-left: 10px !important }
        .watch-feed-skeleton .watch-feed-skeleton-media {
            width: 100%;
            aspect-ratio: 16 / 9;
            border-radius: 12px;
            background: var(--watch-skel-media);
            background-size: 200% 100%;
        }
        .watch-feed-skeleton .watch-feed-skeleton-meta {
            display: flex;
            gap: 8px;
            margin: 12px 0;
        }
        .watch-feed-skeleton .watch-feed-skeleton-pill {
            width: 74px;
            height: 10px;
            border-radius: 999px;
            background: var(--watch-skel);
            display: inline-block;
        }
        .watch-feed-skeleton .watch-feed-skeleton-actions {
            display: grid;
            grid-template-columns: repeat(3, 1fr);
            gap: 10px;
            margin-top: 10px;
        }
        .watch-feed-skeleton .watch-feed-skeleton-btn {
            height: 34px;
            border-radius: 10px;
            background: var(--watch-skel-mid);
            display: block;
        }
        @keyframes watchFeedSkeletonPulse {
            0% { opacity: 0.68; }
            50% { opacity: 1; }
            100% { opacity: 0.68; }
        }

        /* Album skeletons to mirror real grid cards */
        .watch-album-card-skeleton {
            pointer-events: none;
            animation: watchAlbumSkeletonPulse 1.6s ease-in-out infinite;
            --watch-skel: rgba(148, 163, 184, 0.42);
            --watch-skel-thumb: linear-gradient(120deg, rgba(30,41,59,0.65), rgba(51,65,85,0.75), rgba(30,41,59,0.65));
            --watch-skel-play: rgba(15, 23, 42, 0.72);
        }
        html[data-theme="light"] .watch-album-card-skeleton,
        [data-theme="light"] .watch-album-card-skeleton {
            --watch-skel: rgba(0, 0, 0, 0.08);
            --watch-skel-thumb: linear-gradient(120deg, #eff4f6, #e5edf0, #eff4f6);
            --watch-skel-play: rgba(255, 255, 255, 0.92);
        }
        .watch-album-card-skeleton .watch-album-thumb {
            background: var(--watch-skel-thumb);
            background-size: 200% 100%;
        }
        .watch-album-card-skeleton .watch-album-thumb::after {
            background: linear-gradient(180deg, rgba(0,0,0,0.02) 35%, rgba(0,0,0,0.18) 100%);
        }
        html[data-theme="light"] .watch-album-card-skeleton .watch-album-thumb::after,
        [data-theme="light"] .watch-album-card-skeleton .watch-album-thumb::after {
            background: linear-gradient(180deg, rgba(255,255,255,0.04) 35%, rgba(0,0,0,0.06) 100%);
        }
        .watch-album-card-skeleton .watch-album-play {
            width: 54px;
            height: 54px;
            background: var(--watch-skel-play);
            border: 1px solid rgba(148, 163, 184, 0.24);
            box-shadow: none;
        }
        .watch-album-overlay-skeleton {
            background: rgba(15,23,42,0.45);
            border: 1px solid rgba(148,163,184,0.16);
        }
        html[data-theme="light"] .watch-album-overlay-skeleton,
        [data-theme="light"] .watch-album-overlay-skeleton {
            background: rgba(255,255,255,0.78);
            border: 1px solid rgba(0,0,0,0.08);
        }
        .watch-album-pill {
            width: 42px;
            height: 10px;
            border-radius: 999px;
            background: var(--watch-skel);
            display: inline-block;
        }
        .watch-album-line {
            height: 11px;
            border-radius: 999px;
            background: var(--watch-skel);
            display: block;
            margin-bottom: 8px;
        }
        .watch-album-line.short {
            width: 68%;
        }
        .watch-album-line.author {
            width: 88px;
            margin-bottom: 0;
        }
        .watch-album-line.icon {
            width: 20px;
            margin-bottom: 0;
        }
        @keyframes watchAlbumSkeletonPulse {
            0% { opacity: 0.68; }
            50% { opacity: 1; }
            100% { opacity: 0.68; }
        }

        @media (max-width: 992px) {
            .watch-album-grid { grid-template-columns: repeat(auto-fit, minmax(180px, 1fr)); }
        }
        @media (max-width: 768px) {
            .watch-view-toggle { width: 100%; justify-content: space-between; }
            .watch-view-button { flex: 1; min-width: 0; }
            .watch-album-grid { grid-template-columns: repeat(auto-fit, minmax(160px, 1fr)); gap: 14px; }
        }
    `;

  return (
    <Fragment>
      <style>{styles}</style>
      <div
        className="container mb-3"
        style={
          isMobile
            ? { maxWidth: "100%", width: "100%" }
            : { maxWidth: "90%", width: "90%" }
        }
      >
        <div className="row">
          <div className="col-xl-3 d-none d-xl-block">{!isMobile && <Ls />}</div>
          <div className="col-12 col-lg-8 offset-lg-2 col-xl-6 offset-xl-0">
            <div className="watch-view-shell">
              <div
                className="watch-view-toggle"
                role="tablist"
                aria-label="Watch view toggle"
              >
                <button
                  type="button"
                  role="tab"
                  tabIndex={activeView === "feed" ? 0 : -1}
                  className={`watch-view-button ${activeView === "feed" ? "active" : ""}`}
                  onClick={() => setActiveView("feed")}
                  onKeyDown={handleTabKeyDown}
                  aria-selected={activeView === "feed"}
                >
                  Feed
                </button>
                <button
                  type="button"
                  role="tab"
                  tabIndex={activeView === "album" ? 0 : -1}
                  className={`watch-view-button ${activeView === "album" ? "active" : ""}`}
                  onClick={() => setActiveView("album")}
                  onKeyDown={handleTabKeyDown}
                  aria-selected={activeView === "album"}
                >
                  Album
                </button>
              </div>

              <CreateWatch setWatches={commitWatches} />

              {activeView === "feed" ? (
                watches.length > 0 ? (
                  watches.map((video, i) => (
                    <Watch
                      key={video._id || i}
                      watch={video}
                      type="watch"
                      pipPlaylist={watches
                        .filter((item) => item?._id && item?.videoUrl)
                        .map((item) => ({
                          id: String(item._id),
                          watchId: String(item._id),
                          url: item.videoUrl,
                          title:
                            item.caption ||
                            `${item.author?.user?.firstName || "Watch"} video`,
                          thumbnail: item.thumbnail || "",
                          playCount: 1,
                        }))}
                      onDelete={(deletedId) =>
                        commitWatches((prev) =>
                          prev.filter((item) => item._id !== deletedId),
                        )
                      }
                      onUpdate={handleWatchUpdate}
                    />
                  ))
                ) : isLoading ? (
                  <WatchSkeleton count={3} />
                ) : (
                  <p className="text-center text-muted mt-4 mb-0">
                    No videos to watch right now
                  </p>
                )
              ) : watches.length > 0 ? (
                <div className="watch-album-grid">
                  {watches.map((video, i) => {
                    const authorName = video?.author?.user
                      ? `${video.author.user.firstName || ""} ${video.author.user.surname || ""}`.trim()
                      : "Creator";
                    const initials =
                      authorName
                        .split(" ")
                        .filter(Boolean)
                        .slice(0, 2)
                        .map((part) => part[0]?.toUpperCase())
                        .join("") || "C";
                    const poster =
                      video.thumbnail ||
                      video.author?.profilePic ||
                      "https://images.unsplash.com/photo-1492691527719-9d1e07e534b4?auto=format&fit=crop&w=900&q=80";

                    return (
                      <Link
                        key={video._id || i}
                        to={`/watch/${video._id}`}
                        className="watch-album-card"
                        aria-label={video.caption || "Watch video"}
                      >
                        <div className="watch-album-thumb">
                          <img
                            src={poster}
                            alt={video.caption || "Watch video"}
                            loading="lazy"
                          />
                          <div className="watch-album-play" aria-hidden="true">
                            <i className="fas fa-play"></i>
                          </div>
                          <div className="watch-album-overlay">
                            <span>
                              <i className="fas fa-heart"></i>{" "}
                              {video.reacts?.length || 0}
                            </span>
                            <span>
                              <i className="fas fa-comment"></i>{" "}
                              {video.comments?.length || 0}
                            </span>
                          </div>
                        </div>
                        <div className="watch-album-content">
                          <h6 className="watch-album-title">
                            {video.caption || "Untitled video"}
                          </h6>
                          <div className="watch-album-author-row">
                            <div className="watch-album-author">
                              <span className="watch-album-avatar">
                                {initials}
                              </span>
                              <span className="watch-album-author-name">
                                {authorName}
                              </span>
                            </div>
                            <span>
                              <i className="fas fa-play-circle"></i>
                            </span>
                          </div>
                        </div>
                      </Link>
                    );
                  })}
                </div>
              ) : isLoading ? (
                <WatchSkeleton count={6} variant="album" />
              ) : (
                <p className="text-center text-muted mt-4 mb-0">
                  No videos to watch right now
                </p>
              )}

              {hasMore && watches.length > 0 ? (
                <div className="text-center mt-3">
                  <button
                    type="button"
                    className="watch-view-button active"
                    onClick={loadMore}
                    disabled={isLoadingMore}
                  >
                    {isLoadingMore ? "Loading..." : "More videos"}
                  </button>
                </div>
              ) : null}
            </div>
          </div>
          <div className="col-xl-3 d-none d-xl-block">{!isMobile && <Rs />}</div>
        </div>
      </div>
    </Fragment>
  );
};

export default Video;
