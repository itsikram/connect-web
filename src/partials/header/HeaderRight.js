import React, {
  Fragment,
  memo,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { Link, useLocation, useNavigate } from "react-router-dom";
import { shallowEqual, useDispatch, useSelector } from "react-redux";
import api from "../../api/api";
import NotificationMenu from "../../components/notification/NotificationMenu";
import ConfirmLogoutDialog from "../../components/ConfirmLogout/ConfirmLogoutDialog";
import config from "../../config/config.json";
import { useAuth } from "../../hooks/useAuth";
import { useAccounts } from "../../hooks/useAccounts";
import { HeaderAccounts } from "../../components/accounts/AccountSwitcher";
import { loadSettings } from "../../services/actions/settingsActions";
import { applyThemeMode } from "../../utils/applyThemeMode";
import { getProfilePath } from "../../utils/profilePath";
import {
  PROFILE_IMG_REFERRER_POLICY,
  sanitizeProfileImageUrl,
} from "../../utils/profileImage";
import { showErrorToast } from "../../utils/toastUtils";
import useIsMobile from "../../utils/useIsMobile";
import { isTabRoute } from "../MobileBottomNav/mobileTabs";
import HeaderMessageMenu from "./HeaderMessageMenu";
import {
  formatBadgeCount,
  selectUnreadMessageCount,
  selectUnseenNotificationCount,
} from "./headerSelectors";

const EMPTY_LIST = [];

const THEMES = [
  { mode: "light", label: "Light", icon: "fa-sun" },
  { mode: "dark", label: "Dark", icon: "fa-moon" },
  { mode: "default", label: "Auto", icon: "fa-adjust" },
];

const selectNotifications = (state) =>
  Array.isArray(state.notification) ? state.notification : EMPTY_LIST;

const selectProfileHeader = (state) => {
  const profile = state.profile;
  if (!profile) return null;
  return {
    _id: profile._id,
    username: profile.username,
    profilePic: profile.profilePic,
    fullName: profile.fullName,
    firstName: profile.user?.firstName,
    surname: profile.user?.surname,
  };
};

const HeaderNotificationPanel = memo(function HeaderNotificationPanel({
  profileId,
  dispatch,
  onClose,
  pendingLudoInvites,
  pendingChessInvites,
}) {
  const notificationData = useSelector(selectNotifications);
  const headerNotifications = useMemo(
    () => notificationData.filter((n) => n?.type !== "message"),
    [notificationData],
  );

  return (
    <NotificationMenu
      notifications={headerNotifications}
      profileId={profileId}
      dispatch={dispatch}
      onClose={onClose}
      pendingLudoInvites={pendingLudoInvites}
      pendingChessInvites={pendingChessInvites}
    />
  );
});

/** Light / Dark / Auto. Applies at once and is saved to the account. */
const ThemeSwitch = () => {
  const dispatch = useDispatch();
  const settings = useSelector((state) => state.setting);
  const current = settings?.themeMode || "dark";

  const choose = async (themeMode) => {
    if (themeMode === current) return;
    applyThemeMode(themeMode);
    dispatch(loadSettings({ ...settings, themeMode }));
    try {
      await api.post("setting/update", { themeMode });
    } catch (error) {
      console.error("Unable to save the theme:", error);
      applyThemeMode(current);
      dispatch(loadSettings({ ...settings, themeMode: current }));
      showErrorToast("Could not save the theme. Please try again.");
    }
  };

  return (
    <div className="sh-theme" role="group" aria-label="Theme">
      {THEMES.map(({ mode, label, icon }) => (
        <button
          key={mode}
          type="button"
          className={`sh-theme-option${mode === current ? " is-active" : ""}`}
          aria-pressed={mode === current}
          onClick={() => choose(mode)}
        >
          <i className={`fas ${icon}`} aria-hidden="true" />
          {label}
        </button>
      ))}
    </div>
  );
};

const Badge = ({ count }) =>
  count > 0 ? (
    <span className="sh-badge" aria-hidden="true">
      {formatBadgeCount(count)}
    </span>
  ) : null;

const withCount = (label, count) => (count > 0 ? `${label}, ${count} unread` : label);

const HeaderRight = ({
  pendingLudoInvites = EMPTY_LIST,
  pendingChessInvites = EMPTY_LIST,
  onAIAgentOpen,
}) => {
  const dispatch = useDispatch();
  const navigate = useNavigate();
  const location = useLocation();
  const { user, logout, isAuthenticated } = useAuth();
  const profileData = useSelector(selectProfileHeader, shallowEqual);
  const totalNotifications = useSelector(selectUnseenNotificationCount);
  const totalMessages = useSelector(selectUnreadMessageCount);
  const isMobile = useIsMobile();
  const { unreadElsewhere } = useAccounts();

  // Which menu is open: null, "messages", "notifications" or "profile".
  const [openMenu, setOpenMenu] = useState(null);
  const rootRef = useRef(null);
  const triggersRef = useRef({});
  const closeMenu = useCallback(() => setOpenMenu(null), []);
  const toggleMenu = (name) =>
    setOpenMenu((current) => (current === name ? null : name));

  useEffect(closeMenu, [location, closeMenu]);

  // The message menu is desktop-only; phones have the Message tab instead.
  useEffect(() => {
    if (isMobile) setOpenMenu((current) => (current === "messages" ? null : current));
  }, [isMobile]);

  useEffect(() => {
    const openNotifications = () => setOpenMenu("notifications");
    window.addEventListener("openNotificationMenu", openNotifications);
    return () => window.removeEventListener("openNotificationMenu", openNotifications);
  }, []);

  useEffect(() => {
    if (!openMenu) return undefined;
    const onPointerDown = (event) => {
      if (!rootRef.current?.contains(event.target)) closeMenu();
    };
    const onKeyDown = (event) => {
      if (event.key !== "Escape" || event.defaultPrevented) return;
      closeMenu();
      triggersRef.current[openMenu]?.focus();
    };
    document.addEventListener("mousedown", onPointerDown);
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("mousedown", onPointerDown);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [openMenu, closeMenu]);

  // Log out asks first (see ConfirmLogoutDialog).
  const [confirmLogout, setConfirmLogout] = useState(false);
  const cancelLogout = useCallback(() => setConfirmLogout(false), []);
  const askLogout = () => {
    closeMenu();
    setConfirmLogout(true);
  };
  // "Log out" picked in the header search asks the same question.
  useEffect(() => {
    const ask = () => setConfirmLogout(true);
    window.addEventListener("askLogout", ask);
    return () => window.removeEventListener("askLogout", ask);
  }, []);
  const confirmLogoutNow = useCallback(() => {
    setConfirmLogout(false);
    if (!logout()?.switchedTo) navigate("/login");
  }, [logout, navigate]);

  if (!isAuthenticated) return null;

  const profilePath = getProfilePath(profileData?._id ? profileData : user?.profile);
  const profileName =
    profileData?.fullName ||
    [profileData?.firstName, profileData?.surname].filter(Boolean).join(" ") ||
    "Your profile";
  const avatar =
    sanitizeProfileImageUrl(profileData?.profilePic, 96) || config?.defaultProfile;

  const triggerProps = (name) => ({
    type: "button",
    ref: (node) => {
      triggersRef.current[name] = node;
    },
    onClick: () => toggleMenu(name),
    "aria-expanded": openMenu === name,
    "aria-haspopup": "true",
  });
  const buttonClass = (name) => `sh-btn${openMenu === name ? " is-open" : ""}`;

  return (
    <Fragment>
      <div className="sh-right" ref={rootRef} data-open={openMenu !== null}>
        {/* Pages with a back button have no room for it on phones; holding
            the logo opens the agent there too. */}
        {(!isMobile || isTabRoute(location.pathname)) && (
          <button
            type="button"
            className="sh-btn sh-ai"
            onClick={() => {
              closeMenu();
              onAIAgentOpen?.();
            }}
            aria-label="Open AI Agent"
            title="AI Agent"
            data-speak="AI Agent. Ask anything, or tell it what to do."
            data-speak-bn="এআই এজেন্ট। যা খুশি জিজ্ঞেস করুন।"
          >
            <i className="far fa-sparkles" aria-hidden="true" />
          </button>
        )}

        {!isMobile && (
          <button
            {...triggerProps("messages")}
            className={buttonClass("messages")}
            aria-label={withCount("Messages", totalMessages)}
            title="Messages"
          >
            <i className="far fa-comment-dots" aria-hidden="true" />
            <Badge count={totalMessages} />
          </button>
        )}

        <button
          {...triggerProps("notifications")}
          className={buttonClass("notifications")}
          aria-label={withCount("Notifications", totalNotifications)}
          title="Notifications"
          data-speak="Notifications. See what is new."
          data-speak-bn="নোটিফিকেশন। নতুন কী হলো দেখুন।"
        >
          <i className="far fa-bell" aria-hidden="true" />
          <Badge count={totalNotifications} />
        </button>

        <button
          {...triggerProps("profile")}
          className={`${buttonClass("profile")} sh-avatar`}
          aria-label={withCount("Your profile, accounts, settings and log out", unreadElsewhere)}
          title={profileName}
          data-speak="Your profile, settings and log out."
          data-speak-bn="আপনার প্রোফাইল, সেটিংস আর লগ আউট।"
        >
          <img src={avatar} alt="" referrerPolicy={PROFILE_IMG_REFERRER_POLICY} />
          {unreadElsewhere > 0 && <span className="acc-dot" aria-hidden="true" />}
        </button>

        {openMenu === "messages" && (
          <div className="sh-panel sh-panel-messages">
            <div className="sh-panel-head">
              <h2>Messages</h2>
              <Link
                to="/settings/message"
                className="sh-panel-action"
                aria-label="Message settings"
                title="Message settings"
              >
                <i className="far fa-cog" aria-hidden="true" />
              </Link>
            </div>
            <HeaderMessageMenu onChatSelect={closeMenu} />
          </div>
        )}

        {openMenu === "notifications" && (
          <div className="sh-panel sh-panel-notifications">
            <HeaderNotificationPanel
              profileId={profileData?._id}
              dispatch={dispatch}
              onClose={closeMenu}
              pendingLudoInvites={pendingLudoInvites}
              pendingChessInvites={pendingChessInvites}
            />
          </div>
        )}

        {openMenu === "profile" && (
          <div className="sh-panel sh-panel-profile">
            <Link to={profilePath} className="sh-profile-card">
              <img src={avatar} alt="" referrerPolicy={PROFILE_IMG_REFERRER_POLICY} />
              <span className="sh-profile-copy">
                <strong>{profileName}</strong>
                <span>View your profile</span>
              </span>
              <i className="far fa-chevron-right" aria-hidden="true" />
            </Link>
            <HeaderAccounts onDone={closeMenu} />
            <ThemeSwitch />
            <Link to="/wallet" className="sh-row">
              <i className="far fa-wallet" aria-hidden="true" />
              Wallet
            </Link>
            <Link to="/settings" className="sh-row">
              <i className="far fa-cog" aria-hidden="true" />
              Settings
            </Link>
            <button type="button" className="sh-row is-danger" onClick={askLogout}>
              <i className="far fa-sign-out-alt" aria-hidden="true" />
              Log out
            </button>
          </div>
        )}
      </div>
      <ConfirmLogoutDialog
        open={confirmLogout}
        onConfirm={confirmLogoutNow}
        onCancel={cancelLogout}
      />
    </Fragment>
  );
};

export default memo(HeaderRight);
