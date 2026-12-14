import React, { memo, useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { NavLink, useLocation } from "react-router-dom";
import { MOBILE_TABS } from "../MobileBottomNav/mobileTabs";

/**
 * The desktop tabs: the same ones, with the same names and icons, as the
 * phone's bottom bar. A glass lens slides to the tab you are on. Unread
 * messages are counted on the message button at the right, so not here too.
 */
const HeaderNav = () => {
  const { pathname } = useLocation();
  const navRef = useRef(null);
  const [lens, setLens] = useState(null);

  const placeLens = useCallback(() => {
    const active = navRef.current?.querySelector(".sh-tab.is-active");
    setLens((current) => {
      if (!active) return current && { ...current, shown: false };
      const x = active.offsetLeft;
      const width = active.offsetWidth;
      if (current?.shown && current.x === x && current.width === width) return current;
      return { x, width, shown: true };
    });
  }, []);

  useLayoutEffect(placeLens, [placeLens, pathname]);

  useEffect(() => {
    if (typeof ResizeObserver === "undefined") return undefined;
    const observer = new ResizeObserver(placeLens);
    observer.observe(navRef.current);
    return () => observer.disconnect();
  }, [placeLens]);

  return (
    <nav className="sh-nav" aria-label="Main" ref={navRef}>
      {lens && (
        <span
          className={`sh-lens${lens.shown ? " is-shown" : ""}`}
          style={{ width: lens.width, transform: `translateX(${lens.x}px)` }}
          aria-hidden="true"
        />
      )}
      {MOBILE_TABS.map((tab) => (
        <NavLink
          key={tab.to}
          to={tab.to}
          // Only Home is exact: an open chat or video still belongs to its tab.
          end={tab.to === "/"}
          className={({ isActive }) => `sh-tab${isActive ? " is-active" : ""}`}
          title={tab.label}
          data-speak={tab.say}
          data-speak-bn={tab.sayBn}
        >
          <i className={`fas ${tab.icon}`} aria-hidden="true" />
          <span className="sh-tab-label">{tab.label}</span>
        </NavLink>
      ))}
    </nav>
  );
};

export default memo(HeaderNav);
