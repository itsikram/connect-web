import React, {Fragment, useCallback, useEffect,useState} from "react";
import { useNavigate } from "react-router-dom";
import useProfileRouteId from "../../hooks/useProfileRouteId";
import { useSelector } from "react-redux";
import CreatePost from "../post/CreatePost";
import Watch from "../watch/Watch";
import ProfileDetails from "./ProfileDetails";
import api from "../../api/api";
import $ from 'jquery'
import PostSkeleton from "../../skletons/post/PostSkeleton";
import { useRef } from "react";
import { fetchProfileCached } from "../../utils/requestCache";
import useProfileSection from "../../offline/useProfileSection";


let ProfileVideos = () => {
    let profile = useProfileRouteId()
    let myProfileData = useSelector(state => state.profile) || {}
    let isAuth = myProfileData._id === profile || myProfileData.username === profile
    let [profileData, setProfileData] = useState(false)
    const { items: watches, setItems: setWatches, ready, unavailable } = useProfileSection('videos', profile, () =>
        api.get('/watch/myWatchs', { params: { profile } })
            .then(res => (Array.isArray(res.data) ? res.data : res.data?.watchs || [])))
    const nfWatches = useRef();
    useEffect(() => {
        fetchProfileCached(profile, { ttlMs: 60000, storageTtlMs: 300000 })
            .then((profileResponse) => {
                setProfileData(profileResponse)
            }).catch(e => console.log(e))

    },[profile])


    return(
        <Fragment>
            <div id="profile-post-content">
                <div className="intro">
                    <h4 className="section-title">Intro</h4>

                    <div className="details">
                        <ProfileDetails/>
                        {
                            // isAuth &&   <div onClick={handleEditProfileDetails} className="edit-button"> Edit Details</div>

                        }
                    </div>
                </div>
                <div className="posts-container" ref={nfWatches}>
                    {
                        // isAuth && <CreatePost setNewsFeed={setWatches}></CreatePost>
                    }
                    
                    {watches.length > 0 ? watches.map((data,index) => {
                        return <Watch
                            key={data._id || index}
                            myProfile={myProfileData}
                            watch={data}
                            pipPlaylist={watches
                                .filter((item) => item?._id && item?.videoUrl)
                                .map((item) => ({
                                    id: String(item._id),
                                    watchId: String(item._id),
                                    url: item.videoUrl,
                                    title: item.caption || `${item.author?.user?.firstName || "Watch"} video`,
                                    thumbnail: item.thumbnail || "",
                                    playCount: 1,
                                }))}
                            onDelete={(deletedId) => setWatches(prev => prev.filter(item => item._id !== deletedId))}
                        ></Watch>
                    })
                    : ready ?
                    <div className="no-posts-message text-center py-4">
                        <p>{unavailable ? 'Connect to the internet to load your videos.' : 'No videos yet'}</p>
                    </div>
                    :
                    <PostSkeleton  count={3}/>
                
                }
                    
                </div>
            </div>
        </Fragment>
    )
}

export default ProfileVideos;