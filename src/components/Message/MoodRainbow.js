import React, { useEffect, useLayoutEffect, useRef, useState } from "react";
import socket from "../../common/socket";
import { RAINBOW_MS, createMoodWatcher, layoutMoodRainbow } from "../../utils/moodRainbow";
import "./MoodRainbow.css";

const prefersLessMotion = () =>
  window.matchMedia?.("(prefers-reduced-motion: reduce)")?.matches === true;

/**
 * Every new expression of the friend sweeps across the open chat as an arc of
 * its emoji and falls away. A newer one replaces the one that is playing.
 */
const MoodRainbow = ({ friendId }) => {
  const overlayRef = useRef(null);
  const watcherRef = useRef(null);
  if (!watcherRef.current) watcherRef.current = createMoodWatcher();
  const [burst, setBurst] = useState(null);

  useEffect(() => {
    let count = 0;
    const handleEmotionChange = (data) => {
      const emoji = watcherRef.current.next(data, friendId);
      if (!emoji || document.hidden || prefersLessMotion()) return;
      const area = overlayRef.current?.getBoundingClientRect();
      if (!area?.width || !area?.height) return;
      count += 1;
      setBurst({ id: `${friendId}-${count}`, emoji, ...layoutMoodRainbow(area.width, area.height) });
    };
    const handleVisibility = () => {
      if (document.hidden) setBurst(null);
    };
    socket.on("emotion_change", handleEmotionChange);
    document.addEventListener("visibilitychange", handleVisibility);
    return () => {
      socket.off("emotion_change", handleEmotionChange);
      document.removeEventListener("visibilitychange", handleVisibility);
      setBurst(null); // it belongs to the chat that was open
    };
  }, [friendId]);

  useLayoutEffect(() => {
    if (!burst) return undefined;
    // Only transform and opacity move, so the browser plays it off the main
    // thread and typing or scrolling does not wait for it.
    const animations = Array.from(overlayRef.current?.children || []).map((node, index) => {
      const flake = burst.flakes[index];
      return node.animate?.(
        burst.moments.map((offset, at) => ({
          offset,
          opacity: flake.opacity[at],
          transform: `translate3d(${flake.x[at]}px, ${flake.y[at]}px, 0) rotate(${flake.rotate[at]}deg) scale(${flake.scale[at]})`,
        })),
        { duration: RAINBOW_MS, fill: "both" },
      );
    });
    const timer = window.setTimeout(() => setBurst(null), RAINBOW_MS);
    return () => {
      window.clearTimeout(timer);
      animations.forEach((animation) => animation?.cancel());
    };
  }, [burst]);

  return (
    <div ref={overlayRef} className="mood-rainbow" aria-hidden="true">
      {burst?.flakes.map((flake, index) => (
        <span
          key={`${burst.id}-${index}`}
          className="mood-rainbow-emoji"
          style={{ width: burst.box, height: burst.box, fontSize: burst.size, lineHeight: `${burst.box}px` }}
        >
          {burst.emoji}
        </span>
      ))}
    </div>
  );
};

export default MoodRainbow;
