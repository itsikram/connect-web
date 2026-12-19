import React, { useEffect, useRef, useState } from "react";

/**
 * A post whose media is a video file. Nothing is downloaded until the post is
 * close to the screen, and it stops when it is scrolled away.
 */
const PostVideo = ({ src, className = "" }) => {
  const videoRef = useRef(null);
  const [near, setNear] = useState(typeof IntersectionObserver === "undefined");
  const [failed, setFailed] = useState(false);

  useEffect(() => setFailed(false), [src]);

  useEffect(() => {
    const video = videoRef.current;
    if (!video || typeof IntersectionObserver === "undefined") return undefined;

    const loader = new IntersectionObserver(
      ([entry]) => {
        if (!entry.isIntersecting) return;
        setNear(true);
        loader.disconnect();
      },
      { rootMargin: "600px 0px" },
    );
    const stopper = new IntersectionObserver(
      ([entry]) => {
        // Full screen and a hidden tab also report "not visible"
        if (entry.isIntersecting || video.paused) return;
        if (document.hidden || document.fullscreenElement) return;
        video.pause();
      },
      { threshold: 0.2 },
    );
    loader.observe(video);
    stopper.observe(video);
    return () => {
      loader.disconnect();
      stopper.disconnect();
    };
  }, []);

  // One video at a time, together with the Watch players
  const pauseOthers = () => {
    document.querySelectorAll("video.post-video, video.watch-video").forEach((el) => {
      if (el !== videoRef.current && !el.paused) el.pause();
    });
  };

  const retry = () => {
    setFailed(false);
    videoRef.current?.load();
  };

  return (
    <div className={`post-video-wrap ${className}`.trim()}>
      <video
        ref={videoRef}
        className="post-video"
        // Safari shows a black box until it is asked for a frame
        src={near ? `${src}#t=0.1` : undefined}
        controls
        playsInline
        preload="metadata"
        aria-label="Post video"
        onPlay={pauseOthers}
        onError={() => near && setFailed(true)}
      />
      {failed && (
        <button
          type="button"
          className="post-image-retry"
          onClick={retry}
          aria-label="Reload post video"
          title="Reload video"
        >
          <i className="fas fa-redo" aria-hidden="true" />
        </button>
      )}
    </div>
  );
};

export default PostVideo;
