import React, { Fragment, useCallback, useEffect, useState, useRef } from "react";
import { useNavigate } from "react-router-dom";
import useProfileRouteId from "../../hooks/useProfileRouteId";
import { useSelector } from "react-redux";
import CreatePost from "../post/CreatePost";
import Post from "../post/Post";
import ProfileDetails from "./ProfileDetails";
import api from "../../api/api";
import $ from 'jquery'
import PostSkeleton from "../../skletons/post/PostSkeleton";
import { fetchProfileCached, fetchProfilePostsCached, primeCachedResource } from "../../utils/requestCache";
import useProfileSection from "../../offline/useProfileSection";


let PorfilePosts = () => {
    let profile = useProfileRouteId()
    let myProfileData = useSelector(state => state.profile) || {}
    let isAuth = myProfileData._id === profile
    let [profileData, setProfileData] = useState(false)
    const [bio, setBio] = useState(myProfileData.bio)
    let navigate = useNavigate()
    let postContainer = useRef(null)
    // My own posts are also kept for when there is no internet (offline/).
    const {
        items: posts,
        setItems: setPosts,
        ready: hasLoadedPosts,
        unavailable,
    } = useProfileSection('posts', profile, () =>
        fetchProfilePostsCached(profile, { ttlMs: 60000, storageTtlMs: 180000 }))

    useEffect(() => {
        if (!profile) return;

        setBio(myProfileData.bio || '')
        fetchProfileCached(profile, { ttlMs: 60000, storageTtlMs: 300000 })
            .then((profileResponse) => {
                setProfileData(profileResponse)
                setBio(profileResponse?.bio || myProfileData.bio || '')
            })
            .catch(e => console.log(e))
    }, [profile, myProfileData.bio])



    useEffect(() => {
        // Not an empty list that only says the posts could not be loaded.
        if (!profile || !hasLoadedPosts || unavailable) return

        primeCachedResource(`profilePosts:${profile}`, posts)
    }, [hasLoadedPosts, unavailable, posts, profile])

    const handlePostDeleted = useCallback((postId) => {
        setPosts(currentPosts => currentPosts.filter(post => post?._id !== postId))
    }, [setPosts])

    const handlePostUpdated = useCallback((updatedPost) => {
        if (!updatedPost?._id) return

        setPosts(currentPosts => currentPosts.map(post =>
            post?._id === updatedPost._id ? { ...post, ...updatedPost } : post
        ))
    }, [setPosts])

    // handle edit bio functions
    let updateBioData = (e) => {
        setBio(e.target.value)
    }
    let handleEditBio = async (e) => {
        try {
            let target = e.currentTarget

            if ($(target).hasClass('edit-button')) {
                $(target).siblings('.bio-text').hide()
                $(target).siblings('.bio-text-textarea').show()
                $(target).siblings('.bio-text-textarea').val(bio)
                $(target).removeClass('edit-button')
                $(target).addClass('save-button')
                $(target).text('Save Bio')
            } else {
                let res = await api.post('/profile/update/bio', { bio })
                $(target).text('Edit Bio')
                $(target).siblings('.bio-text').show()
                $(target).removeClass('save-button')
                $(target).siblings('.bio-text-textarea').hide()
                $(target).addClass('edit-button')

            }


        } catch (e) {
            console.log(e)
        }
    }

    let handleEditProfileDetails = useCallback(e => {
        navigate('/settings/')
    }, [navigate])



    return (
        <Fragment>
            <div id="profile-post-content">
                <div className="intro">
                    <h4 className="section-title">Intro</h4>
                    <div className="profile-bio">
                        <p className="bio-text">
                            {bio}
                        </p>
                        <textarea onChange={updateBioData} value={bio} className={"bio-text-textarea"}>

                        </textarea>
                        {
                            isAuth && <div onClick={handleEditBio} className="edit-button"> Edit bio</div>
                        }

                    </div>
                    <div className="details">
                        <ProfileDetails />
                        {
                            isAuth && <div onClick={handleEditProfileDetails} className="edit-button"> Edit Details</div>

                        }
                    </div>
                </div>
                <div ref={postContainer} className="posts-container">
                    {
                        isAuth && <CreatePost setPosts={setPosts} posts={posts}></CreatePost>
                    }

                    {posts.length > 0 ? posts.map((data, index) => {
                        return <Post key={data._id} myProfile={myProfileData} postContainer={postContainer} data={data} index={index} onPostDeleted={handlePostDeleted} onPostUpdated={handlePostUpdated}></Post>
                    })
                        : unavailable ? (
                            <div className="no-posts-message text-center py-4">
                                <p>Connect to the internet to load your posts.</p>
                            </div>
                        ) : hasLoadedPosts ? (
                            <div className="no-posts-message text-center py-4">
                                <h4>No posts yet</h4>
                                <p>{isAuth ? "Share your first post to get started." : "This user hasn't posted anything yet."}</p>
                            </div>
                        ) : (
                            <PostSkeleton count={3} />
                        )
                    }

                </div>
            </div>
        </Fragment>
    )
}

export default PorfilePosts;