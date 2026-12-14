import React, { Fragment, useEffect, useRef } from "react";
import { Outlet, useLocation } from "react-router-dom";
import HeaderLeft from "./HeaderLeft";
import HeaderNav from "./HeaderNav";
import HeaderRight from "./HeaderRight";
import useIsMobile from "../../utils/useIsMobile";
import "./Header.css";

// Scrolled past this, the bar shrinks and its glass gets denser.
const COMPACT_AFTER = 24;
// Phones hide the bar while reading down and bring it back on the way up.
const HIDE_AFTER = 120;
const DIRECTION_STEP = 6;

/**
 * The site header: one floating glass bar.
 *
 * The <header> element keeps a constant height and reserves the space, while
 * the bar inside it shrinks, hides and returns. Pages can therefore rely on
 * --site-header-height, and scrolling never moves the content under it.
 * Scroll state lives in data attributes instead of React state, so scrolling
 * does not re-render the header (see Header.css for what they do).
 */
const Header = ({
  pendingLudoInvites = [],
  pendingChessInvites = [],
  onAIAgentOpen,
  onAIAgentVoice,
}) => {
  const { pathname } = useLocation();
  const isMobile = useIsMobile();
  const headerRef = useRef(null);
  const barRef = useRef(null);

  useEffect(() => {
    const header = headerRef.current;
    if (!header) return undefined;
    const publishHeight = () => {
      document.documentElement.style.setProperty(
        "--site-header-height",
        `${Math.ceil(header.offsetHeight)}px`,
      );
    };
    publishHeight();
    if (typeof ResizeObserver === "undefined") {
      window.addEventListener("resize", publishHeight);
      return () => window.removeEventListener("resize", publishHeight);
    }
    const observer = new ResizeObserver(publishHeight);
    observer.observe(header);
    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    const header = headerRef.current;
    if (!header) return undefined;
    let frame = 0;
    let lastY = Math.max(0, window.scrollY);

    const apply = () => {
      frame = 0;
      const y = Math.max(0, window.scrollY);
      header.toggleAttribute("data-compact", y > COMPACT_AFTER);
      if (y <= HIDE_AFTER) {
        header.removeAttribute("data-hidden");
        lastY = y;
        return;
      }
      // Ignore jitter: react only to a deliberate move in one direction.
      if (Math.abs(y - lastY) < DIRECTION_STEP) return;
      header.toggleAttribute("data-hidden", y > lastY);
      lastY = y;
    };
    const onScroll = () => {
      if (!frame) frame = window.requestAnimationFrame(apply);
    };

    // A new page always starts with the bar in view.
    header.removeAttribute("data-hidden");
    apply();
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => {
      window.removeEventListener("scroll", onScroll);
      if (frame) window.cancelAnimationFrame(frame);
    };
  }, [pathname]);

  // The light on the glass follows the pointer (mouse only).
  useEffect(() => {
    const bar = barRef.current;
    if (!bar || !window.matchMedia?.("(hover: hover) and (pointer: fine)").matches) {
      return undefined;
    }
    let frame = 0;
    let x = 0;
    const paint = () => {
      frame = 0;
      bar.style.setProperty("--sh-light-x", `${x}px`);
    };
    const onMove = (event) => {
      x = Math.round(event.clientX - bar.getBoundingClientRect().left);
      if (!frame) frame = window.requestAnimationFrame(paint);
    };
    bar.addEventListener("pointermove", onMove, { passive: true });
    return () => {
      bar.removeEventListener("pointermove", onMove);
      if (frame) window.cancelAnimationFrame(frame);
    };
  }, []);

  return (
    <Fragment>
      <header ref={headerRef} className="site-header" id="header">
        <div ref={barRef} className="sh-bar">
          {/* The blur sits on its own layer, beside the content: menus inside
              a blurred element could not blur the page themselves. */}
          <div className="sh-glass" aria-hidden="true" />
          <HeaderLeft onAIAgentOpen={onAIAgentOpen} onAIAgentVoice={onAIAgentVoice} />
          {!isMobile && <HeaderNav />}
          <HeaderRight
            pendingLudoInvites={pendingLudoInvites}
            pendingChessInvites={pendingChessInvites}
            onAIAgentOpen={onAIAgentOpen}
          />
        </div>
      </header>
      <Outlet />
    </Fragment>
  );
};

export default Header;
