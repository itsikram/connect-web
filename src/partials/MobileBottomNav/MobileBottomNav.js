import React, { useEffect } from "react";
import { NavLink, useLocation } from "react-router-dom";
import { useSelector } from "react-redux";
import { formatBadgeCount, selectUnreadMessageCount } from "../header/headerSelectors";
import { MOBILE_TABS, activeTabIndex, isTabRoute } from "./mobileTabs";
import "./MobileBottomNav.css";

const MobileBottomNav = () => {
  const { pathname } = useLocation();
  const unreadMessages = useSelector(selectUnreadMessageCount);
  const visible = isTabRoute(pathname);

  useEffect(() => {
    document.body.classList.toggle("has-mobile-bottom-nav", visible);
    return () => document.body.classList.remove("has-mobile-bottom-nav");
  }, [visible]);

  if (!visible) return null;

  const active = activeTabIndex(pathname);

  return (
    <nav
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
