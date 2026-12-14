import { sizedImage } from "../utils/imageUrl";
import React, { Fragment, useCallback } from "react";
import { useNavigate } from "react-router-dom";
import config from "../config/config.json";
import { PROFILE_IMG_REFERRER_POLICY, sanitizeProfileImageUrl } from "../utils/profileImage";
import { getProfilePath } from "../utils/profilePath";
import { usePresence } from "../utils/presence";

const default_pp_src = config.defaultProfile;


let UserPP = ({profilePic, profile, username, active, hasStory,size = 40}) => {
    // Half as wide again as the circle: a landscape photo is cropped to fill it
    const displaySrc = sizedImage(sanitizeProfileImageUrl(profilePic), (Number(size) || 200) * 1.5) || default_pp_src;
    let navigate = useNavigate();

    var profileId = profile;
    // Avatars that show an online dot follow live socket presence.
    const livePresence = usePresence(active !== undefined ? profileId : null);
    if (livePresence) active = livePresence.isActive;

    let goToProfile = useCallback(e => {
        navigate(getProfilePath(e.currentTarget.dataset.id, "", username))
    },[navigate, username])

    const handleImgError = (e) => {
        if (e?.currentTarget && !String(e.currentTarget.src || '').includes('default-profile-pic')) {
            e.currentTarget.src = default_pp_src;
        }
    };


    return (
        <Fragment>
            <div className='user-profile-img-container'>
                {
                    active && <div className='active-icon active'></div>
                }

          <div style={{ height: size == 'full' ? '100%' : size, width: size == 'full' ? '100%' : size }} className={`user-profile-img ${hasStory == true ? 'has-story' : ''}`}>
                    <div data-id={profileId} onClick={goToProfile}>
                        <img
                            src={displaySrc}
                            alt=''
                            decoding="async"
                            referrerPolicy={PROFILE_IMG_REFERRER_POLICY}
                            onError={handleImgError}
                        />
                    </div>
                </div>
            </div>
        </Fragment>
    )
}

export default UserPP;
