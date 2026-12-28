import React, { Fragment, useEffect, useMemo, useRef, useState } from "react";
import {
  NavLink,
  Outlet,
  useParams,
  Link,
  useLocation,
  useNavigate,
} from "react-router-dom";
import $ from "jquery";
import { fetchProfileCached, primeCachedResource } from "../utils/requestCache";
import { getProfilePath, getProfileSlug } from "../utils/profilePath";
import ProfileSkeleton from "../skletons/profile/ProfileSkeleton";
import api from "../api/api";
import { useSelector } from "react-redux";
import ProfileButtons from "../components/Profile/ProfileButtons";
import CoverPic from "../components/Profile/CoverPic";
import ProfilePic from "../components/Profile/ProfilePic";
import OptionsDropdown from "../components/post/OptionsDropdown";
import ReportModal from "../components/modal/ReportModal";
import VerifiedName from "../components/feed/VerifiedName";
import { useDispatch } from "react-redux";
import { getProfileSuccess } from "../services/actions/profileActions";
import { getSessionProfileId } from "../utils/bootCache";
import { showErrorToast } from "../utils/toastUtils";
import { screenImage } from "../utils/imageUrl";
import { sanitizeProfileImageUrl } from "../utils/profileImage";
import {
  isOfflineError,
  readMyProfile,
  saveMyProfile,
  saveMyProfilePicture,
} from "../offline/myProfileCache";
import { setSectionOffline, useProfileOffline } from "../offline/offlineState";

let Profile = (props) => {
  let params = useParams();
  let location = useLocation();
  let navigate = useNavigate();
  let myProfileData = useSelector((state) => state.profile) || {};
  let myProfileId = myProfileData._id;
  const dispatch = useDispatch();
  const offline = useProfileOffline();
  let [profileData, setProfileData] = useState(null);
  let [profileLoading, setProfileLoading] = useState(true);
  let [loadedProfileIdentifier, setLoadedProfileIdentifier] = useState(null);
  let [relationshipTypes, setRelationshipTypes] = useState([]);
  let [isProfileOption, setIsProfileOption] = useState(false);
  let [isReportOpen, setIsReportOpen] = useState(false);

  const profileIdentifier = params.profile;
  const profileDataRef = useRef(profileData);
  profileDataRef.current = profileData;
  const isAuth =
    profileData?._id === myProfileId ||
    profileData?.username === myProfileData.username;
  const isConnect =
    Array.isArray(myProfileData.connects) &&
    myProfileData.connects.some(
      (connectData) => String(connectData?._id || connectData) === String(profileData?._id || profileIdentifier),
    );

  useEffect(() => {
    let active = true;
    const fetchProfile = async () => {
      // Same profile under a different identifier (e.g. id -> username
      // redirect): keep what we have instead of flashing the skeleton.
      const current = profileDataRef.current;
      if (
        current &&
        (String(current._id) === String(profileIdentifier) ||
          (current.username && current.username === profileIdentifier))
      ) {
        setLoadedProfileIdentifier(profileIdentifier);
        setProfileLoading(false);
        return;
      }

      setProfileData(null);
      setProfileLoading(true);
      setLoadedProfileIdentifier(null);

      const hasMyProfileData = myProfileData && myProfileData._id;
      const authProfile =
        profileIdentifier === myProfileId ||
        profileIdentifier === myProfileData.username;

      if (authProfile && hasMyProfileData) {
        if (active) {
          setProfileData({ ...myProfileData });
          setLoadedProfileIdentifier(profileIdentifier);
          setProfileLoading(false);
        }
        return;
      }

      try {
        const profileResponse = await fetchProfileCached(profileIdentifier, {
          ttlMs: 60000,
          storageTtlMs: 300000,
        });
        if (!active) return;

        if (profileResponse) {
          setProfileData(profileResponse);
        }
        setLoadedProfileIdentifier(profileIdentifier);
      } catch (e) {
        console.error("Failed to load profile:", e);
        // My own page without internet, when the app has not loaded my
        // profile yet: the copy saved in this browser.
        const ownId = getSessionProfileId();
        const saved = await readMyProfile(ownId, "profile");
        if (
          active &&
          saved &&
          (profileIdentifier === ownId || profileIdentifier === saved.username)
        ) {
          if (!myProfileData._id) dispatch(getProfileSuccess(saved));
          setProfileData(saved);
          setLoadedProfileIdentifier(profileIdentifier);
        }
      } finally {
        if (active) {
          setProfileLoading(false);
        }
      }
    };

    if (profileIdentifier) {
      fetchProfile();
    } else {
      setProfileData(null);
      setLoadedProfileIdentifier(null);
      setProfileLoading(false);
    }

    return () => {
      active = false;
    };
  }, [profileIdentifier, myProfileId, myProfileData.username]);

  useEffect(() => {
    let active = true;
    setRelationshipTypes([]);
    if (!profileData?._id || isAuth || !isConnect) return () => { active = false; };

    api.get("/connects/relationships", {
      params: { profileId: profileData._id, _t: Date.now() },
    }).then((response) => {
      if (active) {
        setRelationshipTypes(Array.isArray(response.data?.relationTypes)
          ? response.data.relationTypes
          : []);
      }
    }).catch((error) => {
      if (active) {
        console.error("Failed to load profile relationships:", error);
      }
    });

    return () => { active = false; };
  }, [profileData?._id, isAuth, isConnect]);

  // Keep my own profile and the two pictures at its top for offline use.
  const ownPage = Boolean(profileData?._id) && profileData._id === getSessionProfileId();
  useEffect(() => {
    if (!ownPage) return;
    const current = myProfileData._id === profileData._id ? myProfileData : profileData;
    saveMyProfile(current._id, "profile", current);
    saveMyProfilePicture(current._id, "cover", screenImage(current.coverPic || "", 1280));
    saveMyProfilePicture(
      current._id,
      "avatar",
      sanitizeProfileImageUrl(current.profilePic || "", 400),
    );
  }, [ownPage, profileData, myProfileData, offline]);

  // My own page asks the server each time it is opened: that brings the saved
  // copy up to date, and notices when there is no internet (also on Wi-Fi with
  // none). Without it, it asks again now and then until there is.
  useEffect(() => {
    if (!ownPage) return undefined;
    let active = true;
    let timer = null;
    let offlineSeen = false;
    const look = async () => {
      clearTimeout(timer);
      try {
        const response = await api.get("/profile", {
          params: { profileId: profileData._id },
          skipGetCache: true,
        });
        const fresh = response?.data?.profile || response?.data;
        if (!active) return;
        offlineSeen = false;
        setSectionOffline("profile", false);
        if (fresh?._id === profileData._id) {
          dispatch(getProfileSuccess(fresh));
          setProfileData((current) => (current?._id === fresh._id ? { ...current, ...fresh } : current));
        }
      } catch (error) {
        if (!active || !isOfflineError(error)) return;
        offlineSeen = true;
        setSectionOffline("profile", true);
        timer = setTimeout(look, 15000);
      }
    };
    const back = () => {
      if (offlineSeen) look();
    };
    look();
    window.addEventListener("online", back);
    return () => {
      active = false;
      clearTimeout(timer);
      window.removeEventListener("online", back);
      setSectionOffline("profile", false);
    };
  }, [ownPage, profileData?._id]);

  // Without internet, what needs it says so instead of doing nothing.
  useEffect(() => {
    if (!api.interceptors?.response?.use) return undefined;
    let last = 0;
    const id = api.interceptors.response.use(undefined, (error) => {
      const method = String(error?.config?.method || "get").toLowerCase();
      if (method !== "get" && isOfflineError(error) && Date.now() - last > 3000) {
        last = Date.now();
        showErrorToast("No internet connection.");
      }
      return Promise.reject(error);
    });
    return () => api.interceptors.response.eject(id);
  }, []);

  let profilePath = profileData ? getProfilePath(profileData) : "/";

  const isRequestedProfileLoaded =
    loadedProfileIdentifier === profileIdentifier;

  // Show the username in the URL (e.g. /programmerikram) instead of the id.
  useEffect(() => {
    if (!profileData || !isRequestedProfileLoaded) return;
    const slug = getProfileSlug(profileData);
    if (!slug || slug === profileIdentifier) return;

    const segments = location.pathname.split("/");
    // Only rewrite the top-level /:profile route (not e.g. /message/:profile).
    if (decodeURIComponent(segments[1] || "") !== profileIdentifier) return;

    primeCachedResource(`profile:${slug}`, profileData);
    segments[1] = encodeURIComponent(slug);
    navigate(
      {
        pathname: segments.join("/"),
        search: location.search,
        hash: location.hash,
      },
      { replace: true, state: location.state },
    );
  }, [
    profileData,
    isRequestedProfileLoaded,
    profileIdentifier,
    location.pathname,
    location.search,
    location.hash,
    location.state,
    navigate,
  ]);

  // Child tabs need the real profile id even when the URL holds a username.
  const outletContext = useMemo(
    () => ({ profileId: profileData?._id || null, profileData }),
    [profileData],
  );

  // handle Active classes of profile Tab  menu
  let profileTabItemClick = (e) => {
    let target = $(e.currentTarget);

    target.siblings().removeClass("active");
  };

  return (
    <Fragment>
      <div id="profile">
        {profileLoading || !isRequestedProfileLoaded ? (
          <ProfileSkeleton
            own={Boolean(
              profileIdentifier &&
                (profileIdentifier === myProfileId ||
                  profileIdentifier === myProfileData.username)
            )}
          />
        ) : !profileData ? (
          <div className="profile-loading-placeholder">
            <p className="text-center">Profile not found.</p>
          </div>
        ) : (
          <>
            {offline && ownPage && (
              <div className="profile-offline-note" role="status">
                No internet. Showing what was saved in this browser.
              </div>
            )}
            <div className="profile-header">
              <CoverPic profileData={profileData}></CoverPic>
              <div className="profile-info-container">
                <ProfilePic profileData={profileData}></ProfilePic>
                <div className="profile-info">
                  <div className="profile-name mt-5">
                    <h3 className="full-name">
                      <VerifiedName profile={profileData}>
                        {profileData.user && profileData.user.firstName}{" "}
                        {profileData.user && profileData.user.surname}
                        {profileData?.nickname && (
                          <span className="nickname">
                            ({profileData.nickname})
                          </span>
                        )}
                      </VerifiedName>
                    </h3>
                    {/* The official account is everyone's connect; its list stays private. */}
                    {!profileData.isOfficial && (
                      <div className="connects-count">
                        <Link
                          className="text-decoration-none"
                          to={getProfilePath(profileData, "connects")}
                        >
                          {profileData.connects && profileData.connects.length}{" "}
                          Connects
                        </Link>
                      </div>
                    )}
                    {relationshipTypes.length > 0 && (
                      <div className="profile-relationship">
                        Relationship: {relationshipTypes.join(", ")}
                      </div>
                    )}
                    <div className="profile-follow-stats">
                      <span>
                        {profileData.followersCount ??
                          profileData.followers?.length ??
                          0}{" "}
                        Followers
                      </span>{" "}
                      <span> | </span>
                      <span>
                        {profileData.followingCount ??
                          profileData.following?.length ??
                          0}{" "}
                        Following
                      </span>
                    </div>
                  </div>
                  <ProfileButtons
                    profileData={profileData}
                    isAuth={isAuth}
                    isConnect={isConnect}
                  ></ProfileButtons>
                </div>
              </div>
              <div className="profile-info-tab-navigator">
                <div className="header-nav-menu">
                  <div className="header-nav-menu-container">
                    <NavLink
                      to={profilePath}
                      onClick={profileTabItemClick}
                      className="header-nav-menu-item"
                    >
                      Posts
                    </NavLink>
                    <NavLink
                      to={profilePath + "about"}
                      onClick={profileTabItemClick}
                      className="header-nav-menu-item"
                    >
                      About
                    </NavLink>
                    <NavLink
                      to={profilePath + "connects"}
                      onClick={profileTabItemClick}
                      className="header-nav-menu-item"
                    >
                      {" "}
                      Connects
                    </NavLink>
                    <NavLink
                      to={profilePath + "images"}
                      onClick={profileTabItemClick}
                      className="header-nav-menu-item"
                    >
                      Images
                    </NavLink>
                    <NavLink
                      to={profilePath + "videos"}
                      onClick={profileTabItemClick}
                      className="header-nav-menu-item"
                    >
                      Videos
                    </NavLink>
                  </div>
                </div>
                <div className="options-menu-wrap">
                  {!isAuth && (
                    <OptionsDropdown
                      open={isProfileOption}
                      onToggle={() => setIsProfileOption((prev) => !prev)}
                      onClose={() => setIsProfileOption(false)}
                      ariaLabel="Profile options"
                      buttonClassName="options-menu"
                      menuClassName="post-option-menu"
                      iconClassName="fa fa-ellipsis-h"
                    >
                      <ul>
                        <li
                          onClick={() => {
                            setIsProfileOption(false);
                            setIsReportOpen(true);
                          }}
                        >
                          Report this profile
                        </li>
                      </ul>
                    </OptionsDropdown>
                  )}
                </div>
              </div>
            </div>
            <div className="profile-content-container">
              <Outlet context={outletContext} />
            </div>
          </>
        )}
      </div>

      {isReportOpen && profileData?._id && (
        <ReportModal
          isOpen={isReportOpen}
          onRequestClose={() => setIsReportOpen(false)}
          type="profile"
          targetId={profileData._id}
          targetLabel={
            [profileData.user?.firstName, profileData.user?.surname]
              .filter(Boolean)
              .join(" ") ||
            profileData.displayName ||
            "this profile"
          }
        />
      )}
    </Fragment>
  );
};

export default Profile;
