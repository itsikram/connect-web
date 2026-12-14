import React, { Fragment, useCallback } from "react";
import { Link, useNavigate } from "react-router-dom";
import { useSelector } from "react-redux";
import UserPP from "../../components/UserPP";
import { SIDEBAR_MENU_ITEMS } from "./sidebarMenuItems";
import useFeatureFlags, { filterByFeatureFlags } from "../../hooks/useFeatureFlags";
import { getProfilePath } from "../../utils/profilePath";

let LeftSidebar = () => {
  let profileData = useSelector((state) => state.profile);
  const featureFlags = useFeatureFlags();
  let navigate = useNavigate();

  let userInfo = JSON.parse(localStorage.getItem("user") || "{}");
  const profilePath = getProfilePath(
    profileData?._id ? profileData : userInfo.profile,
  );

  let goToProfilePath = useCallback(
    (e) => {
      navigate(profilePath);
    },
    [navigate, profilePath],
  );

  const renderMenuItem = (item) => {
    const iconStyle = { color: item.accent || "var(--lg-accent-text, #12c8ea)", fontSize: "28px" };
    const content = (
      <div className="ls-nav-menu-item">
        <div
          className="ls-icon"
          style={{
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            backgroundImage: "none",
            marginRight: 10,
          }}
        >
          <i
            className={`fas ${item.icon}`}
            style={iconStyle}
            aria-hidden="true"
          />
        </div>
        <div className="ls-text">{item.label}</div>
      </div>
    );

    if (item.disabled || !item.to) {
      return (
        <div
          className="text-decoration-none"
          style={{ opacity: 0.55, cursor: "not-allowed" }}
          title="Coming soon"
        >
          {content}
        </div>
      );
    }

    return (
      <Link to={item.to} className="text-decoration-none">
        {content}
      </Link>
    );
  };

  return (
    <Fragment>
      <div id="left-sidebar" className="text-left">
        <ul className="ls-nav-menu">
          <li>
            <div onClick={goToProfilePath} className="text-decoration-none">
              <div className="ls-nav-menu-item">
                <div className="ls-profile-img">
                  <UserPP
                    profilePic={profileData.profilePic}
                    profile={profileData._id} username={profileData?.username}
                  ></UserPP>
                </div>

                <div className="ls-text user-name">
                  {profileData.user && profileData.user.firstName}{" "}
                  {profileData.user && profileData.user.surname}
                </div>
              </div>
            </div>
          </li>
          {filterByFeatureFlags(SIDEBAR_MENU_ITEMS, featureFlags).map((item) => (
            <li key={item.id}>{renderMenuItem(item)}</li>
          ))}
        </ul>
      </div>
    </Fragment>
  );
};

export default LeftSidebar;
