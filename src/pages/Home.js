import React, { Fragment, useState, useEffect, useRef, useMemo, useCallback } from "react";
import { Container, Col, Row } from 'react-bootstrap';
import { useDispatch, useSelector } from "react-redux";
import { Link, useLocation } from "react-router-dom";
import Ls from '../partials/sidebar/Ls';
import Rs from '../partials/sidebar/Rs';
import CreatePost from "../components/post/CreatePost";
import Post from '../components/post/Post'
import StoryCard from "../components/story/StoryCard";
import api from "../api/api";
import { setLoading } from "../services/actions/optionAction";
import PostSkeleton from "../skletons/post/PostSkeleton";
import StoryListSkleton from "../skletons/story/StoryListSkleton";
import { loadPosts } from "../services/actions/postActions"
import { getCachedProfile, getProfileSuccess } from "../services/actions/profileActions"
import CacheManager from "../utils/cacheManager"
import { fetchHomeStoriesCached, peekCachedResource } from "../utils/requestCache"
import { getSessionProfileId } from "../utils/bootCache"
import FeedBoostCards from "../components/feed/FeedBoostCards"
import "../components/feed/PostFeedControls.css"


// Stories last a day; a remembered list from within that day is painted at
// once while the current one loads, instead of a skeleton.
const STORY_LIFETIME_MS = 24 * 60 * 60 * 1000;
const STORIES_STALE_MS = STORY_LIFETIME_MS;

// Drops remembered stories that have run out since they were saved, so the
// cached row never links to a story the server no longer has.
const liveStoriesOnly = (list) => {
    if (!Array.isArray(list)) return null
    const cutoff = Date.now() - STORY_LIFETIME_MS
    return list.filter((story) => {
        if (!story || !story.author) return false
        const created = story.createdAt ? new Date(story.createdAt).getTime() : NaN
        return Number.isNaN(created) || created > cutoff
    })
}

// Shown once to someone the feed knows no topics for yet; closing it is remembered.
const TOPICS_PROMPT_KEY = 'feed:topicsPromptDismissed';
const topicsPromptDismissed = () => {
    try { return window.localStorage.getItem(TOPICS_PROMPT_KEY) === '1' } catch (_) { return false }
}

// The fixed 280px side rails only fit beside the feed on wide screens.
const SIDE_RAILS_HIDDEN_QUERY = '(max-width: 1199.98px)';
const Home = () => {

    const dispatch = useDispatch()
    const location = useLocation()
    const myProfile = useSelector(state => state.profile)
    // Same id before and after the profile loads, so the stories cache key
    // (and fetchStories) does not change mid-load.
    const effectiveProfileId = getSessionProfileId() || myProfile._id || 'guest'
    const storyContainer = useRef()
    const postContainer = useRef()
    function scrollLeft() {
        storyContainer.current.scrollBy({ left: -300, behavior: 'smooth' })

    }

    function scrollRight() {
        storyContainer.current.scrollBy({ left: 300, behavior: 'smooth' })
    }
    const [match, setMatch] = useState(window.matchMedia(SIDE_RAILS_HIDDEN_QUERY).matches)
    const [loadNewPosts, setLoadNewPosts] = useState(false);
    const [hasNewPosts, setHasNewPosts] = useState(true);
    const [showNewPostsNotification, setShowNewPostsNotification] = useState(false);
    const [newPostsCount, setNewPostsCount] = useState(0);
    const isFirstLoadRef = useRef(true);
    // The feed's order is fixed per visit; later pages ask for the same visit
    // so nothing repeats and nothing is skipped while scrolling.
    const feedVisitRef = useRef(null);
    const [showTopicsPrompt, setShowTopicsPrompt] = useState(false);

    // setting state to store posts data

    const [newsFeeds, setNewsFeed] = useState([])
    const [lastKnownStories] = useState(() => {
        const cached = liveStoriesOnly(
            peekCachedResource(`homeStories:${effectiveProfileId}`, STORIES_STALE_MS)
        )
        return cached && cached.length > 0 ? cached : null
    })
    const [stories, setStories] = useState(lastKnownStories || [])
    const [storiesLoading, setStoriesLoading] = useState(lastKnownStories === null)
    const [lastVisitPost, setLastVisitPost] = useState(false)
    const [feedLoaded, setFeedLoaded] = useState(false)
    const [pageNumber, setPageNumber] = useState(0)
    const newsFeedPosts = useSelector(state => state.post)

    const uniqueNewsFeedPosts = useMemo(() => {
        if (!Array.isArray(newsFeedPosts)) return []
        const seen = new Set()
        return newsFeedPosts.filter((post) => {
            const id = post?._id
            if (!id) return true
            if (seen.has(id)) return false
            seen.add(id)
            return true
        })
    }, [newsFeedPosts])

    const fetchProfileWithFallback = useCallback(async () => {
        if (myProfile?._id) return

        const cachedProfile = getCachedProfile()
        if (cachedProfile) {
            dispatch(getProfileSuccess(cachedProfile))
        }
    }, [dispatch, myProfile?._id])

    const refreshFeed = useCallback(async () => {
        try {
            const previousCachedPosts = CacheManager.getCachedPosts() || []
            const previousCachedPostIds = new Set(previousCachedPosts.map(post => post?._id))
            const nfRes = await api.get('/feed/posts', {
                params: {
                    page: 1
                }
            })

            if (nfRes.status === 200) {
                const latestPosts = Array.isArray(nfRes.data.posts) ? nfRes.data.posts : []
                const newPostsInFetch = isFirstLoadRef.current
                    ? []
                    : latestPosts.filter(post => !previousCachedPostIds.has(post?._id))

                dispatch(loadPosts(latestPosts, { append: false }))
                CacheManager.setCachedPosts(latestPosts)
                setPageNumber(1)
                feedVisitRef.current = nfRes.data.visit || null
                setShowTopicsPrompt(Boolean(nfRes.data.coldStart) && !topicsPromptDismissed())
                setHasNewPosts(nfRes.data.hasMore ?? nfRes.data.hasNewPost ?? false)

                if (newPostsInFetch.length > 0) {
                    setNewPostsCount(newPostsInFetch.length)
                    setShowNewPostsNotification(true)
                } else {
                    setNewPostsCount(0)
                    setShowNewPostsNotification(false)
                }
            }
        } catch (error) {
            console.error('Error refreshing news feed:', error)
        } finally {
            setLoadNewPosts(false)
            setFeedLoaded(true)
            dispatch(setLoading(false))
            isFirstLoadRef.current = false
        }
    }, [dispatch])

    const loadData = useCallback(async () => {

        if (hasNewPosts === false) return;

        const nextPage = pageNumber + 1;
        try {
            const nfRes = await api.get('/feed/posts', {
                params: {
                    page: nextPage,
                    ...(feedVisitRef.current ? { visit: feedVisitRef.current } : {}),
                }
            })
            if (nfRes.status === 200) {
                const newPosts = Array.isArray(nfRes.data.posts) ? nfRes.data.posts : []
                dispatch(loadPosts(newPosts, { append: true }))
                setPageNumber(nextPage)
                setHasNewPosts(nfRes.data.hasMore ?? nfRes.data.hasNewPost ?? false)
            }
        } catch (error) {
            console.error('Error loading news feed:', error);
        } finally {
            setLoadNewPosts(false)
            setFeedLoaded(true)
            dispatch(setLoading(false))
        }
    }, [dispatch, hasNewPosts, pageNumber])

    const dismissTopicsPrompt = useCallback(() => {
        setShowTopicsPrompt(false)
        try { window.localStorage.setItem(TOPICS_PROMPT_KEY, '1') } catch (_) { /* private mode */ }
    }, [])

    const fetchStories = useCallback(async (forceRefresh = false) => {
        try {
            const nextStories = await fetchHomeStoriesCached(effectiveProfileId, {
                forceRefresh,
            })
            if (Array.isArray(nextStories)) setStories(liveStoriesOnly(nextStories))
        } catch (error) {
            // Keep showing the remembered stories when the network fails.
            console.error('Error fetching stories:', error)
        } finally {
            setStoriesLoading(false)
        }
    }, [effectiveProfileId])

    const memoizedStories = useMemo(() => {
        return stories.map((story, index) => {
            return <StoryCard key={story?._id || `story-${index}`} data={story}></StoryCard>
        })
    }, [stories])


    useEffect(() => {
        // setHasNewPosts(true)
        const handleScroll = () => {
            const scrollTop = window.scrollY;
            const windowHeight = window.innerHeight;
            const fullHeight = document.body.scrollHeight;

            const scrolled = (scrollTop + windowHeight) / fullHeight;

            if (scrolled >= 0.8) {
                if (!loadNewPosts) {
                    setLoadNewPosts(true)
                }
            }
        };
        window.addEventListener("scroll", handleScroll);
        return () => window.removeEventListener("scroll", handleScroll);
    }, [loadNewPosts]);



    useEffect(() => {

        if (loadNewPosts) {

            if (hasNewPosts) {
                loadData()
            }

        }
    }, [hasNewPosts, loadData, loadNewPosts])

    useEffect(() => {
        dispatch(setLoading(false))

        const mediaQuery = window.matchMedia(SIDE_RAILS_HIDDEN_QUERY)
        const handleMediaChange = (e) => {
            setMatch(e.matches)
        }

        mediaQuery.addEventListener('change', handleMediaChange)
        
        // Load cached posts if available
        const cachedPosts = CacheManager.getCachedPosts();
        if (cachedPosts && cachedPosts.length > 0) {
            dispatch(loadPosts(cachedPosts, { append: false }));
            setPageNumber(1);
            setFeedLoaded(true);
        }
        
        fetchProfileWithFallback()

        return () => {
            mediaQuery.removeEventListener('change', handleMediaChange)
        }
    }, [dispatch, fetchProfileWithFallback])

    useEffect(() => {
        if (location.pathname !== '/') return

        const cachedPosts = CacheManager.getCachedPosts() || [];
        // With a cached feed it is painted now; without one the skeleton
        // shows until refreshFeed answers (not the empty-feed message).
        setFeedLoaded(cachedPosts.length > 0)
        setHasNewPosts(true)
        setPageNumber(0)
        setLoadNewPosts(false)
        if (cachedPosts.length > 0) {
            dispatch(loadPosts(cachedPosts, { append: false }));
            setPageNumber(1);
        }
        refreshFeed()
        const storyTimer = window.setTimeout(fetchStories, 250)
        return () => window.clearTimeout(storyTimer)
    }, [dispatch, fetchStories, location.pathname, refreshFeed])

    useEffect(() => {
        const handleStoryCreated = () => {
            fetchStories(true)
        }
        window.addEventListener('story:created', handleStoryCreated)
        return () => window.removeEventListener('story:created', handleStoryCreated)
    }, [fetchStories])

    useEffect(() => {
        if (!showNewPostsNotification) return

        const timeout = setTimeout(() => {
            setShowNewPostsNotification(false)
        }, 5000)

        return () => clearTimeout(timeout)
    }, [showNewPostsNotification])

    return (
        <Fragment>
            <div id="home" className="home-page">
                <Container fluid>
                    <Row>
                        <Col xl="3" className="d-none d-xl-block">
                            {!match && <Ls />}
                        </Col>

                        <Col xs="12" lg={{ span: 8, offset: 2 }} xl={{ span: 6, offset: 0 }} className="home-feed-col">

                            <CreatePost setNewsFeed={setNewsFeed}></CreatePost>

                            <div id="newsfeed-container" className="newsfeed-container">
                                {showNewPostsNotification && (
                                    <div className="alert alert-info alert-dismissible fade show" role="alert">
                                        <strong>🆕 New Posts!</strong> {newPostsCount} new {newPostsCount === 1 ? 'post' : 'posts'} available
                                        <button type="button" className="btn-close" onClick={() => setShowNewPostsNotification(false)}></button>
                                    </div>
                                )}

                                {
                                    storiesLoading ? (
                                        <div id="nf-story-container" >
                                            <div ref={storyContainer} className="nf-story-overflow-container">
                                                <StoryListSkleton count={7} />
                                            </div>
                                        </div>
                                    ) : stories.length > 0 ? (
                                        <div id="nf-story-container" >
                                            <div ref={storyContainer} className="nf-story-overflow-container">

                                                {memoizedStories}
                                            </div>

                                            <div className="nf-story-arrow-left" onClick={scrollLeft.bind(this)} >
                                                <i className="fa fa-chevron-left"></i>
                                            </div>
                                            <div className="nf-story-arrow-right" onClick={scrollRight.bind(this)} >
                                                <i className="fa fa-chevron-right"></i>
                                            </div>

                                        </div>
                                    ) : null
                                }



                                <div id="nf-post-container" ref={postContainer}>

                                    {showTopicsPrompt && (
                                        <div className="feed-topics-prompt">
                                            <p>
                                                <b>Make this feed yours</b>
                                                Pick a few topics you like and your feed will follow them.
                                            </p>
                                            <div className="feed-topics-prompt-actions">
                                                <Link to="/settings/feed">Choose topics</Link>
                                                <button type="button" aria-label="Not now" onClick={dismissTopicsPrompt}>
                                                    <i className="far fa-times" aria-hidden="true"></i>
                                                </button>
                                            </div>
                                        </div>
                                    )}

                                    {feedLoaded && (
                                        <FeedBoostCards
                                            postCount={uniqueNewsFeedPosts.length}
                                            feedLoaded={feedLoaded}
                                        />
                                    )}

                                    {
                                        uniqueNewsFeedPosts.length > 0 ?
                                            uniqueNewsFeedPosts.map((newsFeed, index) => {
                                                return <Post key={newsFeed._id || `post-${index}`} index={index} postContainer={postContainer} data={newsFeed}></Post>
                                            })
                                        : feedLoaded ? (
                                            <div className="no-posts-message text-center py-4">
                                                <h4>Your feed is waiting</h4>
                                                <p>Post something, add a connect, or answer today's question above.</p>
                                            </div>
                                        ) : (
                                            <PostSkeleton count={3} />
                                        )
                                    }
                                    {
                                        loadNewPosts && hasNewPosts && uniqueNewsFeedPosts.length > 0 && <PostSkeleton count={1} />
                                    }

                                </div>

                            </div>

                        </Col>


                        <Col xl="3" className="d-none d-xl-block">
                            {!match && <Rs></Rs>}
                        </Col>

                    </Row>

                </Container>
            </div>


        </Fragment>
    )

}

export default Home;