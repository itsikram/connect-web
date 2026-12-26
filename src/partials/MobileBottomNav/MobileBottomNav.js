import React, { useEffect, useRef } from "react";
import { NavLink, useLocation } from "react-router-dom";
import { useSelector } from "react-redux";
import { formatBadgeCount, selectUnreadMessageCount } from "../header/headerSelectors";
import { MOBILE_TABS, activeTabIndex, isTabRoute } from "./mobileTabs";
import { createScrollHide, readScroll } from "../../utils/scrollHide";
import "./MobileBottomNav.css";

const HIDDEN_CLASS = "mobile-bottom-nav-hidden";

const MobileBottomNav = () => {
  const { pathname } = useLocation();
  const unreadMessages = useSelector(selectUnreadMessageCount);
  const visible = isTabRoute(pathname);
  const active = activeTabIndex(pathname);
  const slides = visible && !MOBILE_TABS[active]?.barStays;
  const navRef = useRef(null);

  useEffect(() => {
    document.body.classList.toggle("has-mobile-bottom-nav", visible);
    return () => document.body.classList.remove("has-mobile-bottom-nav");
  }, [visible]);

  // Reading down slides the bar away, scrolling up brings it back. The state
  // is a body class, so scrolling does not re-render the bar. A new page
  // always starts with the bar in view, and on Videos it stays there.
  useEffect(() => {
    if (!slides) return undefined;
    const { classList } = document.body;
    const scrollHide = createScrollHide();
    let scroller = null;
    let frame = 0;

    const show = () => {
      scrollHide.reset();
      classList.remove(HIDDEN_CLASS);
    };
    const apply = () => {
      frame = 0;
      const hide = scrollHide.update(...readScroll(scroller));
      // Never slide away from under the keyboard focus.
      if (hide && navRef.current?.querySelector(":focus-visible")) show();
      else classList.toggle(HIDDEN_CLASS, hide);
    };
    // Captured, because the scroll of a list inside the page does not bubble.
    // Only the page itself and lists marked data-hides-bottom-nav count.
    const onScroll = ({ target }) => {
      const next =
        target === document
          ? document.documentElement
          : target.hasAttribute?.("data-hides-bottom-nav") && target;
      if (!next) return;
      if (next !== scroller) {
        scroller = next;
        scrollHide.reset();
      }
      if (!frame) frame = window.requestAnimationFrame(apply);
    };
    const nav = navRef.current;
    const onFocus = ({ target }) => {
      if (target.matches(":focus-visible")) show();
    };

    document.addEventListener("scroll", onScroll, { capture: true, passive: true });
    nav?.addEventListener("focusin", onFocus);
    return () => {
      document.removeEventListener("scroll", onScroll, { capture: true });
      nav?.removeEventListener("focusin", onFocus);
      if (frame) window.cancelAnimationFrame(frame);
      classList.remove(HIDDEN_CLASS);
    };
  }, [pathname, slides]);

  if (!visible) return null;

  return (
    <nav
      ref={navRef}
      className="mobile-bottom-nav"
      aria-label="Main"
      style={{ "--mnav-count": MOBILE_TABS.length, "--mnav-active": Math.max(active, 0) }}
    >
      {/* The glass "lens" under the selected tab; it slides between tabs. */}
      {active >= 0 && <span className="mobile-bottom-nav-lens" aria-hidden="true" />}
      {MOBILE_TABS.map((tab, index) => {
        const count = tab.badge === "messages" ? unreadMessages : 0;
        return (
          <NavLink
            key={tab.to}
            to={tab.to}
            end={tab.end}
            // Follow the lens, so /message/ (trailing slash) is lit like /message.
            className={({ isActive }) =>
              `mobile-bottom-nav-item${isActive || index === active ? " is-active" : ""}`
            }
            data-speak={tab.say}
            data-speak-bn={tab.sayBn}
          >
            <span className="mobile-bottom-nav-icon">
              <i className={`fas ${tab.icon}`} aria-hidden="true" />
              {count > 0 && (
                <span className="mobile-bottom-nav-badge" aria-hidden="true">
                  {formatBadgeCount(count)}
                </span>
              )}
            </span>
            <span className="mobile-bottom-nav-label">{tab.label}</span>
            {count > 0 && <span className="visually-hidden">, {count} unread</span>}
          </NavLink>
        );
      })}
    </nav>
  );
};

export default MobileBottomNav;
