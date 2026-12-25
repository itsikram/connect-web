import { sizedImage } from "../../utils/imageUrl";
import React, { Fragment, useState, useEffect, useCallback, useMemo } from "react";
import { useDispatch, useSelector } from "react-redux";
import ModalContainer from '../modal/ModalContainer'
import UserPP from "../UserPP";
import api from "../../api/api";
import { fetchProfileHasStoryCached, prependProfilePostCache } from "../../utils/requestCache";
import { addPost } from "../../services/actions/postActions";
import CacheManager from "../../utils/cacheManager";
import { generatePostCaption, helpMeWritePost } from "../../services/geminiService";
import { WRITE_MODES } from "../../services/postWriter";
import { CAPTION_FAILED, captionPhotos } from "../../services/photoCaption";
import useSpeechToText from "../../hooks/useSpeechToText";
import "./ComposerAssist.css";
import MentionInput from "./MentionInput";

// The server takes files up to 100 MB; a bigger one would upload for minutes
// and then be refused.
const MAX_UPLOAD_BYTES = 100 * 1024 * 1024

const uploadErrorMessage = (error, what) => {
    if (error?.userMessage) return error.userMessage
    if (error?.response?.status === 413) return `This ${what} is too big. Please choose one under 100 MB.`
    if (error?.response?.data?.error) return error.response.data.error
    if (!error?.response) return 'No internet connection. Please try again when you are online.'
    return `The ${what} could not be uploaded. Please try again.`
}

let CreatePost = ({ setPosts = null }) => {
    let profileData = useSelector(state => state.profile)
    let preferredLanguage = useSelector(state => state.setting?.language || 'eng')
    let profileId = profileData._id

    let dispatch = useDispatch()


    // setting visibilty state for post modal container
    let [isPostModal, setPostModal] = useState(false)
    let [isUploading, setIsUploading] = useState(false)
    let [isSubmitting, setIsSubmitting] = useState(false)
    // Shown in the composer: what went wrong with an upload or with posting.
    const [submitError, setSubmitError] = useState('')
    // The "Add Photos/Videos" area; it also opens by itself once media is attached.
    const [isAttachOpen, setAttachOpen] = useState(false)
    // Closing the composer makes a running upload's result unwanted.
    const uploadRunRef = React.useRef(0)
    const uploadAttachmentRef = React.useRef(null)
    const uploadInputRef = React.useRef(null)

    let handleCpFieldClick = (e) => {
        setPostModal(true)
    }
    let closeCreatePostModal = () => {
        uploadRunRef.current += 1
        setPostModal(false)
        setPostData(postDataInit)
        setAttachmentType(false)
        setIsUploading(false)
        setSubmitError('')
        setAttachOpen(false)
        setShowAudienceMenu(false)
        setShowTagMenu(false)
    }

    useEffect(() => {
        const openComposer = (event) => {
            setPostModal(true);
            const caption = event?.detail?.caption;
            const audience = event?.detail?.audience;
            const file = event?.detail?.file;
            if (caption || audience) {
                setPostData((prev) => ({
                    ...prev,
                    caption: caption != null && caption !== "" ? caption : prev.caption,
                    audience:
                        audience != null ? parseInt(audience, 10) : prev.audience,
                }));
                if (caption) setAttachmentType("caption");
            }
            if (file) {
                const asFile = file instanceof File
                    ? file
                    : new File([file], file.name || "camera-capture.jpg", {
                        type: file.type || "image/jpeg",
                    });
                window.setTimeout(() => {
                    uploadAttachmentRef.current?.(asFile.type || "image/jpeg", asFile);
                }, 50);
            }
        };
        window.addEventListener("openCreatePost", openComposer);
        return () => window.removeEventListener("openCreatePost", openComposer);
    }, []);

    const getAudienceLabel = (audience) => {
        switch(audience) {
            case 1: return 'Public'
            case 2: return 'Connects'
            case 3: return 'Only Me'
            default: return 'Only Me'
        }
    }

    const getAudienceIcon = (audience) => {
        switch(audience) {
            case 1: return 'fas fa-globe'
            case 2: return 'fas fa-users'
            case 3: return 'fas fa-lock'
            default: return 'fas fa-lock'
        }
    }

    const handleAudienceSelect = (audience) => {
        setPostData(state => ({
            ...state,
            audience: parseInt(audience, 10)
        }))
        setShowAudienceMenu(false)
    }

    const postDataInit = useMemo(() => ({
        caption: '',
        attachments: null,
        urls: null,
        gallery: [],
        location: '',
        feelings: '',
        audience: 3 // Default: Only Me
    }), [])

    let [postData, setPostData] = useState(postDataInit)
    let [attachmentType, setAttachmentType] = useState(false)
    const [showAudienceMenu, setShowAudienceMenu] = useState(false)
    const [showTagMenu, setShowTagMenu] = useState(false)
    const [tagProfiles, setTagProfiles] = useState([])
    const [isLoadingTagProfiles, setIsLoadingTagProfiles] = useState(false)
    const [isWritingCaption, setIsWritingCaption] = useState(false)
    // "Help me write": rewrite the draft in a chosen style, with one-step undo.
    const [showWriteMenu, setShowWriteMenu] = useState(false)
    const [writingMode, setWritingMode] = useState(null)
    const [captionBeforeRewrite, setCaptionBeforeRewrite] = useState(null)
    const [writeError, setWriteError] = useState('')
    const writeRequestRef = React.useRef(0)
    const latestCaptionRef = React.useRef('')
    latestCaptionRef.current = postData.caption
    const photoUrls = postData.type === 'image' ? [postData.urls, ...(postData.gallery || [])].filter(Boolean) : []
    const latestPhotosRef = React.useRef('')
    latestPhotosRef.current = photoUrls.join(' ')
    const isRewriting = writingMode !== null

    const resetHelpMeWrite = useCallback(() => {
        writeRequestRef.current += 1
        setShowWriteMenu(false)
        setWritingMode(null)
        setIsWritingCaption(false)
        setCaptionBeforeRewrite(null)
        setWriteError('')
    }, [])

    // Every way the composer closes (cancel or a successful post) starts the
    // next draft clean and ignores any rewrite still in flight.
    useEffect(() => {
        if (!isPostModal) resetHelpMeWrite()
    }, [isPostModal, resetHelpMeWrite])

    const openTagMenu = async () => {
        setShowTagMenu(true)
        if (tagProfiles.length || isLoadingTagProfiles || !profileId) return

        setIsLoadingTagProfiles(true)
        try {
            const response = await api.get('/connects/getConnects', { params: { profile: profileId } })
            setTagProfiles(Array.isArray(response.data)
                ? response.data.filter(profile => profile?._id)
                : [])
        } catch (error) {
            console.error('Unable to load profiles for post tags:', error)
            setTagProfiles([])
        } finally {
            setIsLoadingTagProfiles(false)
        }
    }

    const selectTagProfile = (profile) => {
        const displayName = profile.fullName || profile.displayName || profile.username || 'User'
        const mention = `@[${displayName}](${profile._id})`
        setPostData(state => ({
            ...state,
            caption: `${state.caption}${state.caption ? ' ' : ''}${mention} `,
        }))
        setShowTagMenu(false)
        setAttachmentType('caption')
    }

    const appendSpeechCaption = useCallback((text) => {
        if (!text) return
        setPostData((prev) => ({
            ...prev,
            caption: `${prev.caption || ""}${prev.caption ? " " : ""}${text}`.trim().slice(0, 500),
        }))
        setAttachmentType("caption")
    }, [])

    const { listening, interim, supported: speechSupported, toggle: toggleSpeech } =
        useSpeechToText({ onFinal: appendSpeechCaption })

    const handleHelpMeWrite = useCallback(async (modeId) => {
        setShowWriteMenu(false)
        if (isRewriting || isWritingCaption) return
        const draft = String(postData.caption || '')
        if (!draft.trim()) {
            setWriteError('Write a few words first, then let AI polish them.')
            return
        }
        const requestId = ++writeRequestRef.current
        setWritingMode(modeId)
        setWriteError('')
        try {
            const rewritten = await helpMeWritePost({ draft, mode: modeId, preferredLanguage })
            if (requestId !== writeRequestRef.current) return
            // Never overwrite words typed (or dictated) while AI was working.
            if (latestCaptionRef.current !== draft) {
                setWriteError('Your draft changed while AI was writing, so it was kept. Try again.')
                return
            }
            if (rewritten !== draft) {
                setCaptionBeforeRewrite(draft)
                setPostData((prev) => ({ ...prev, caption: rewritten }))
                setAttachmentType((prev) => prev || 'caption')
            }
        } catch (error) {
            if (requestId !== writeRequestRef.current) return
            console.warn('Help me write failed:', error)
            setWriteError(error?.message || 'AI could not rewrite your post right now.')
        } finally {
            if (requestId === writeRequestRef.current) setWritingMode(null)
        }
    }, [isRewriting, isWritingCaption, postData.caption, preferredLanguage])

    const undoHelpMeWrite = useCallback(() => {
        if (captionBeforeRewrite === null) return
        setPostData((prev) => ({ ...prev, caption: captionBeforeRewrite }))
        setCaptionBeforeRewrite(null)
        setWriteError('')
    }, [captionBeforeRewrite])

    const handleWriteCaption = async () => {
        if (isWritingCaption || isRewriting || isUploading) return
        const draft = String(postData.caption || '')
        const requestId = ++writeRequestRef.current
        setIsWritingCaption(true)
        setWriteError('')
        try {
            const caption = photoUrls.length
                ? await captionPhotos({
                    urls: photoUrls,
                    draft,
                    feeling: postData.feelings,
                    location: postData.location,
                    language: preferredLanguage === 'bn' ? 'bn' : 'eng',
                })
                : await generatePostCaption(
                    draft.trim()
                        ? `Improve this current caption while preserving its meaning, tone, and key details. Current caption draft: "${draft.trim()}"`
                        : postData.type === "video"
                          ? "Write a short caption for a video I just uploaded."
                          : "Write a short natural caption for Connect.",
                    preferredLanguage,
                    { stockLine: false },
                ).catch((error) => {
                    console.warn("Caption generation failed:", error)
                    throw new Error(CAPTION_FAILED)
                })
            if (requestId !== writeRequestRef.current) return
            // Never overwrite words typed (or dictated) while AI was working.
            if (latestCaptionRef.current !== draft) {
                setWriteError('Your draft changed while AI was writing, so it was kept. Try again.')
                return
            }
            if (latestPhotosRef.current !== photoUrls.join(' ')) {
                setWriteError('Your photos changed while AI was writing. Try again.')
                return
            }
            setCaptionBeforeRewrite(draft.trim() && caption !== draft ? draft : null)
            setPostData((prev) => ({ ...prev, caption }))
            setAttachmentType((prev) => prev || 'caption')
        } catch (error) {
            if (requestId === writeRequestRef.current) setWriteError(error?.message || CAPTION_FAILED)
        } finally {
            if (requestId === writeRequestRef.current) setIsWritingCaption(false)
        }
    }

    const [hasStory, setHasStory] = useState(false);

    useEffect(() => {
        if (!profileId) return;

        fetchProfileHasStoryCached(profileId, { ttlMs: 60000, storageTtlMs: 300000 })
            .then((data) => {
                let storyStatus = data?.hasStory

                if (storyStatus == 'yes') {
                    setHasStory(true)

                }
                if (storyStatus == 'no') {
                    setHasStory(false)
                }
            })

    }, [profileId])

    // Close audience menu when clicking outside
    useEffect(() => {
        const handleClickOutside = (event) => {
            if (showAudienceMenu && !event.target.closest('.cpm-audience-selector-wrapper')) {
                setShowAudienceMenu(false)
            }
            if (showTagMenu && !event.target.closest('.cpm-tag-selector-wrapper')) {
                setShowTagMenu(false)
            }
            if (showWriteMenu && !event.target.closest('.cpm-write-wrapper')) {
                setShowWriteMenu(false)
            }
        }

        if (showAudienceMenu || showTagMenu || showWriteMenu) {
            document.addEventListener('mousedown', handleClickOutside)
        }

        return () => {
            document.removeEventListener('mousedown', handleClickOutside)
        }
    }, [showAudienceMenu, showTagMenu, showWriteMenu])


    let profileName = profileData.user && profileData.user.firstName + ' ' + profileData.user.surname || ''


    let firstName = profileData.user?.firstName || ''
    let textInputPlaceHoder = firstName ? `What's on your mind, ${firstName}?` : "What's on your mind?"

    const feelingsOptions = [
        { label: 'None', value: '' },
        { label: 'Happy', value: 'happy' },
        { label: 'Sad', value: 'sad' },
        { label: 'Excited', value: 'excited' },
        { label: 'Angry', value: 'angry' },
        { label: 'Blessed', value: 'blessed' },
        { label: 'Loved', value: 'loved' },
        { label: 'Grateful', value: 'grateful' },
        { label: 'Bored', value: 'bored' },
        { label: 'Tired', value: 'tired' },
        { label: 'Calm', value: 'calm' },
        { label: 'Confident', value: 'confident' },
        { label: 'Curious', value: 'curious' },
        { label: 'Hopeful', value: 'hopeful' },
        { label: 'Proud', value: 'proud' },
        { label: 'Relaxed', value: 'relaxed' },
        { label: 'Silly', value: 'silly' },
        { label: 'Surprised', value: 'surprised' },
        { label: 'Worried', value: 'worried' },
        { label: 'Motivated', value: 'motivated' },
    ]


    // handling attachment button toggle

    let cpmAttachmentControllerToggle = () => setAttachOpen((open) => !open)

    // handle caption field change 
    let handleCaptionField = useCallback((e) => {
        const target = e?.target || {}
        const name = target.name || 'caption'
        let value = target.value ?? ''

        if (attachmentType === false && name === 'caption') {
            setAttachmentType('caption')
        }

        if (name === 'audience') {
            value = parseInt(value, 10)
        }

        if (name === 'caption') {
            setCaptionBeforeRewrite(null)
            setWriteError('')
        }
        setSubmitError('')

        setPostData(state => ({
            ...state,
            [name]: value,
        }))
    }, [attachmentType])

    // handle photo field update

    let handleAttachmentChange = useCallback((e) => {
        let attachments = Array.from(e.target.files || [])
        const attachmentTypes = new Set(attachments.map((file) => file.type.split('/')[0]))
        if (attachmentTypes.size > 1 || (postData.type === 'image' && attachmentTypes.has('video'))) {
            e.target.value = ''
            window.alert('Please select images only when adding to an image post.')
            return
        }
        if (attachments.length) {
            // The pictures already chosen stay as they are while more upload.
            handleUploadAttachment(attachments[0].type, attachments)
        }

    }, [postData])

    // handling post submit 

    let preventDefault = (e) => {
        e.preventDefault()
    }

    let handleUploadAttachment = async (type, attachments) => {
        const files = Array.isArray(attachments) ? attachments : [attachments]
        let fileType = String(type || '').split('/')[0]
        const what = fileType === 'video' ? 'video' : 'photo'
        const run = ++uploadRunRef.current
        setSubmitError('')
        setIsUploading(true)
        try {
            if (fileType !== 'image' && fileType !== 'video') {
                throw Object.assign(new Error('unsupported file'), { userMessage: 'Please choose a photo or a video.' })
            }
            if (files.some((file) => file.size > MAX_UPLOAD_BYTES)) {
                throw Object.assign(new Error('file too big'), { userMessage: `This ${what} is too big. Please choose one under 100 MB.` })
            }

            switch (fileType) {

                case 'image':
                    const uploadedImageUrls = []
                    for (const image of files) {
                        const imageFormData = new FormData();
                        imageFormData.append('image', image);
                        imageFormData.append('type', image.type || 'image/jpeg');
                        const uploadImageRes = await api.post('/upload/', imageFormData, {
                            headers: { 'content-type': 'multipart/form-data' }
                        })
                        if (uploadImageRes.status !== 200 || !uploadImageRes.data.secure_url) {
                            throw new Error('Image upload failed')
                        }
                        uploadedImageUrls.push(uploadImageRes.data.secure_url)
                    }
                    if (run !== uploadRunRef.current) return
                    setAttachmentType(fileType)
                    setPostData(state => {
                        const existingImageUrls = state.type === 'image'
                            ? [state.urls, ...(state.gallery || [])].filter(Boolean)
                            : []
                        const allImageUrls = [...existingImageUrls, ...uploadedImageUrls]
                        return {
                            ...state,
                            urls: allImageUrls[0] || null,
                            gallery: allImageUrls.slice(1),
                            type: fileType,
                        }
                    })

                    break;
                case 'video':
                    const attachment = files[0]
                    let watchUploadFormData = new FormData();
                    watchUploadFormData.append('attachment', attachment);
                    watchUploadFormData.append('type', attachment.type || 'video/mp4');

                    let uploadWatchRes = await api.post('/upload/video', watchUploadFormData, {
                        headers: {
                            'content-type': 'multipart/form-data'
                        }
                    })

                    if (uploadWatchRes.status !== 200 || !uploadWatchRes.data.secure_url) {
                        throw new Error('Video upload failed')
                    }
                    if (run !== uploadRunRef.current) return
                    var uploadedWatchUrl = uploadWatchRes.data.secure_url;
                    setAttachmentType(fileType)
                    setPostData(state => {
                        return {
                            ...state,
                            type: fileType,
                            urls: uploadedWatchUrl,
                            gallery: [],
                        }
                    })
                    break;
            }

        } catch (error) {
            console.log('Error uploading attachment:', error)
            // What was already attached stays; the person is told what failed.
            if (run === uploadRunRef.current) setSubmitError(uploadErrorMessage(error, what))
        } finally {
            if (run === uploadRunRef.current) setIsUploading(false)
            if (uploadInputRef.current) {
                uploadInputRef.current.value = ''
            }
        }

    }

    uploadAttachmentRef.current = handleUploadAttachment;

    const removeSelectedImage = (index) => {
        const images = [postData.urls, ...(postData.gallery || [])].filter(Boolean)
        const remainingImages = images.filter((_, imageIndex) => imageIndex !== index)
        setPostData((state) => ({
            ...state,
            urls: remainingImages[0] || null,
            gallery: remainingImages.slice(1),
            type: remainingImages.length ? 'image' : null,
        }))
        setAttachmentType(remainingImages.length ? 'image' : false)
        if (uploadInputRef.current) uploadInputRef.current.value = ''
    }

    const removeSelectedVideo = () => {
        setPostData(state => ({ ...state, urls: null, gallery: [], type: null }))
        setAttachmentType(false)
        if (uploadInputRef.current) uploadInputRef.current.value = ''
    }

    const hasMedia = Boolean(postData.urls)
    // Something to say: words, media, a feeling or a place.
    const hasContent = Boolean(
        String(postData.caption || '').trim() || hasMedia || postData.feelings || String(postData.location || '').trim()
    )
    const canPost = hasContent && !isUploading && !isSubmitting

    let handlePostSubmit = useCallback(async (e) => {
        e.preventDefault()
        if (isUploading || isSubmitting) return
        if (!hasContent) {
            setSubmitError('Write something or add a photo or video first.')
            return
        }
        setIsSubmitting(true)
        setSubmitError('')

        try {
            let postFormData = new FormData()
            postFormData.append('caption', postData.caption || '')
            // No media is sent as an empty value, never as the text "null".
            postFormData.append('photos', postData.urls || '')
            postFormData.append('gallery', JSON.stringify(postData.type === 'image' ? postData.gallery || [] : []))
            postFormData.append('feelings', postData.feelings || '')
            postFormData.append('location', postData.location || '')
            postFormData.append('audience', postData.audience || 3)

            let res = await api.post('/post/create/', postFormData, {
                headers: {
                    'content-type': 'multipart/form-data'
                }
            })

            if (res.status === 200 && res.data?.post) {
                dispatch(addPost(res.data.post))
                CacheManager.prependCachedPost(res.data.post)
                prependProfilePostCache(profileId, res.data.post)
                setPostData(postDataInit)
                setAttachmentType(false)
                setAttachOpen(false)
                if (setPosts) {
                    setPosts(posts => [res.data.post, ...posts])
                }
                setPostModal(false)
            } else {
                setSubmitError('Your post could not be shared. Please try again.')
            }
        } catch (error) {
            console.log('Error creating post:', error)
            // The draft stays in the composer, so trying again loses nothing.
            setSubmitError(
                error?.response?.data?.message ||
                (error?.response
                    ? 'Your post could not be shared. Please try again.'
                    : 'No internet connection. Your post is still here: try again when you are online.')
            )
        } finally {
            setIsSubmitting(false)
        }

    }, [dispatch, hasContent, isSubmitting, isUploading, postData, postDataInit, profileId, setPosts])



    return (
        <Fragment>
            <div className="nf-create-post">
                <div className="top">
                    <div className="profile-pic">
                        <UserPP profilePic={profileData.profilePic} hasStory={hasStory} profile={profileData._id} username={profileData?.username}></UserPP>
                    </div>
                    <div onClick={handleCpFieldClick} className="cp-field">
                        <input readOnly placeholder={textInputPlaceHoder} className="cp-input" />
                    </div>
                </div>
                <div className="bottom">
                    <ul onClick={handleCpFieldClick} className="button-container">
                        <li className="photo-button">
                            <div className="button-icon"></div>
                            <div className="button-text">Photo/video</div>

                        </li>
                        <li className="live-button">
                            <div className="button-icon"></div>
                            <div className="button-text">Live Video</div>

                        </li>
                    </ul>
                </div>
                {isPostModal && (
                <ModalContainer
                    isOpen
                    id="create-post-modal"
                    onRequestClose={closeCreatePostModal}
                    title="Create A Post"
                >
                    <div className="modal-header">
                        <div className="modal-title">
                            Create a Post
                        </div>
                        <div onClick={closeCreatePostModal} className="modal-close-btn" role="button" aria-label="Close">
                            <i className="fas fa-times"></i>
                        </div>
                    </div>
                    <div className="modal-body">
                        <div className="cp-modal-container">
                            <div className="cpm-header">
                                <div className="cpm-profilePic">
                                    <UserPP profilePic={profileData.profilePic} hasStory={hasStory} profile={profileData._id} username={profileData?.username}></UserPP>
                                </div>
                                <div className="cpm-username">
                                    <h3>{profileName}</h3>
                                </div>
                            </div>
                            <div className="cpm-meta-options">
                                <div className="cpm-feelings-container">
                                    <select
                                        name="feelings"
                                        onChange={handleCaptionField}
                                        className="form-control cpm-meta-select"
                                        value={postData.feelings || ''}
                                    >
                                        {feelingsOptions.map((feeling) => (
                                            <option key={feeling.value || 'none'} value={feeling.value}>
                                                {feeling.label}
                                            </option>
                                        ))}
                                    </select>
                                </div>
                                <div className="cpm-location-container">
                                    <input 
                                        type="text" 
                                        name="location" 
                                        onChange={handleCaptionField} 
                                        className="form-control cpm-meta-input" 
                                        placeholder="Add location..." 
                                        value={postData.location}
                                    />
                                </div>
                            </div>
                            <div className="cpm-tag-audience-row">
                                <div className="cpm-tag-selector-wrapper">
                                    <span className="cpm-meta-label">Tag:</span>
                                    <button
                                        type="button"
                                        className={`cpm-tag-button ${postData.caption.includes('@[') ? 'has-tags' : ''}`}
                                        onClick={openTagMenu}
                                        aria-expanded={showTagMenu}
                                        aria-haspopup="listbox"
                                    >
                                        <i className="fas fa-user-plus"></i>
                                        <span>{postData.caption.includes('@[') ? 'Profiles tagged' : 'Tag profiles'}</span>
                                    </button>
                                    {showTagMenu && (
                                        <div className="cpm-tag-menu" role="listbox" aria-label="Connected profiles">
                                            {isLoadingTagProfiles ? (
                                                <div className="cpm-tag-empty">Loading profiles...</div>
                                            ) : tagProfiles.length ? (
                                                tagProfiles.map(profile => {
                                                    const displayName = profile.fullName || profile.displayName || profile.username || 'User'
                                                    return (
                                                        <button
                                                            type="button"
                                                            role="option"
                                                            className="cpm-tag-option"
                                                            key={profile._id}
                                                            onClick={() => selectTagProfile(profile)}
                                                        >
                                                            <img src={sizedImage(profile.profilePic, 48)} alt="" />
                                                            <span>
                                                                <strong>{displayName}</strong>
                                                                {profile.username ? <small>@{profile.username}</small> : null}
                                                            </span>
                                                        </button>
                                                    )
                                                })
                                            ) : (
                                                <div className="cpm-tag-empty">No connected profiles to tag yet.</div>
                                            )}
                                        </div>
                                    )}
                                </div>
                                <div className="cpm-audience-selector-wrapper cpm-inline-audience">
                                    <span className="cpm-meta-label">Audience:</span>
                                    <button
                                        type="button"
                                        className="cpm-audience-button"
                                        onClick={() => setShowAudienceMenu((prev) => !prev)}
                                        aria-expanded={showAudienceMenu}
                                        aria-haspopup="true"
                                    >
                                        <i className={getAudienceIcon(postData.audience || 3)}></i>
                                        <span>{getAudienceLabel(postData.audience || 3)}</span>
                                        <i className="fas fa-chevron-down"></i>
                                    </button>
                                    {showAudienceMenu && (
                                        <div className="cpm-audience-menu">
                                            {[1, 2, 3].map(audience => (
                                                <div
                                                    key={audience}
                                                    className={`cpm-audience-option ${postData.audience === audience ? 'active' : ''}`}
                                                    onClick={() => handleAudienceSelect(audience)}
                                                >
                                                    <i className={getAudienceIcon(audience)}></i>
                                                    <div className="audience-option-content">
                                                        <span className="audience-option-title">{getAudienceLabel(audience)}</span>
                                                        <span className="audience-option-desc">
                                                            {audience === 1 ? 'Anyone can see this post' : audience === 2 ? 'Only your connects can see this' : 'Only you can see this'}
                                                        </span>
                                                    </div>
                                                    {postData.audience === audience && <i className="fas fa-check"></i>}
                                                </div>
                                            ))}
                                        </div>
                                    )}
                                </div>
                            </div>
                            <form className="cpm-form" onSubmit={preventDefault}>
                                <div className="cpm-form-text">
                                    <MentionInput
                                        name="caption" 
                                        onChange={handleCaptionField} 
                                        placeholder={listening && interim ? interim : textInputPlaceHoder} 
                                        className="cpm-form-text-input" 
                                        value={listening && interim ? `${postData.caption}${postData.caption ? " " : ""}${interim}` : postData.caption}
                                        myProfileId={profileId}
                                        multiline
                                        rows="4"
                                    />
                                    <div className="cpm-composer-assist">
                                        <button
                                            type="button"
                                            className="cpm-assist-chip"
                                            onClick={handleWriteCaption}
                                            disabled={isWritingCaption || isRewriting || isUploading}
                                        >
                                            <i className={`fas ${isWritingCaption ? "fa-spinner fa-spin" : "fa-magic"}`}></i>
                                            <span>{isWritingCaption ? "Writing…" : "Write caption"}</span>
                                        </button>
                                        <div className="cpm-write-wrapper">
                                            <button
                                                type="button"
                                                className="cpm-assist-chip"
                                                onClick={() => setShowWriteMenu((open) => !open)}
                                                disabled={isRewriting || isWritingCaption}
                                                aria-expanded={showWriteMenu}
                                                aria-haspopup="menu"
                                                title={postData.caption.trim() ? 'Rewrite your draft with AI' : 'Write a few words first'}
                                            >
                                                <i className={`fas ${isRewriting ? "fa-spinner fa-spin" : "fa-pen-fancy"}`}></i>
                                                <span>{isRewriting ? "Rewriting…" : "Help me write"}</span>
                                            </button>
                                            {showWriteMenu && (
                                                <div className="cpm-write-menu" role="menu" aria-label="Help me write">
                                                    {WRITE_MODES.map((mode) => (
                                                        <button
                                                            type="button"
                                                            role="menuitem"
                                                            key={mode.id}
                                                            className="cpm-write-option"
                                                            onClick={() => handleHelpMeWrite(mode.id)}
                                                            disabled={!postData.caption.trim()}
                                                        >
                                                            <i className={`fas ${mode.icon}`}></i>
                                                            <span>{mode.label}</span>
                                                        </button>
                                                    ))}
                                                    {!postData.caption.trim() && (
                                                        <div className="cpm-write-hint">Write a few words first, then pick a style.</div>
                                                    )}
                                                </div>
                                            )}
                                        </div>
                                        {captionBeforeRewrite !== null && !isRewriting && (
                                            <button
                                                type="button"
                                                className="cpm-assist-chip"
                                                onClick={undoHelpMeWrite}
                                            >
                                                <i className="fas fa-undo"></i>
                                                <span>Undo</span>
                                            </button>
                                        )}
                                        {speechSupported && (
                                            <button
                                                type="button"
                                                className={`cpm-assist-chip ${listening ? "is-live" : ""}`}
                                                onClick={toggleSpeech}
                                            >
                                                <i className={`fas ${listening ? "fa-stop" : "fa-microphone"}`}></i>
                                                <span>{listening ? "Listening…" : "Voice to post"}</span>
                                            </button>
                                        )}
                                    </div>
                                    {writeError && (
                                        <div className="cpm-write-error" role="status">{writeError}</div>
                                    )}
                                </div>
                                <div
                                    className="cpm-attachment-control"
                                    style={{ display: isAttachOpen || hasMedia || isUploading ? 'block' : 'none' }}
                                >
                                    <div className={`cpm-attachment-preview ${hasMedia || isUploading ? 'show' : ''}`}>
                                        {isUploading && (
                                            <div className="upload-progress">
                                                <div className="upload-spinner"></div>
                                                <span>Uploading media...</span>
                                            </div>
                                        )}
                                        {postData.type === 'video' && !isUploading && (
                                            <div className="attachment-preview-wrapper">
                                                <video style={{width: '100%', maxHeight: '400px', borderRadius: '8px'}} src={postData.urls} controls></video>
                                                <button 
                                                    type="button" 
                                                    className="remove-attachment-btn"
                                                    aria-label="Remove video"
                                                    onClick={removeSelectedVideo}
                                                >
                                                    <i className="fas fa-times"></i>
                                                </button>
                                            </div>
                                        )}
                                        {postData.type === 'image' && !isUploading && postData.urls && (
                                            <div className="attachment-preview-gallery">
                                                {[postData.urls, ...(postData.gallery || [])].map((url, index) => (
                                                    <div className="attachment-preview-wrapper" key={`${url}-${index}`}>
                                                        <img src={url} alt={`attachment preview ${index + 1}`} />
                                                        <button
                                                            type="button"
                                                            className="remove-attachment-btn"
                                                            aria-label={`Remove image ${index + 1}`}
                                                            onClick={() => removeSelectedImage(index)}
                                                        >
                                                            <i className="fas fa-times"></i>
                                                        </button>
                                                    </div>
                                                ))}
                                            </div>
                                        )}
                                        {postData.type === 'image' && !isUploading && postData.urls && (
                                            <button
                                                type="button"
                                                className="add-more-images-btn"
                                                onClick={() => uploadInputRef.current?.click()}
                                            >
                                                <i className="fas fa-plus"></i>
                                                <span>Add more images</span>
                                            </button>
                                        )}
                                    </div>
                                    <div className="cpm-attachment-upload" style={{ display: hasMedia || isUploading ? 'none' : undefined }}>
                                        <div className="cpm-attachment-upload-overlay">
                                            <span className="plus-icon"></span>
                                            <span className="overlay-text">Add Photos/Videos</span>
                                        </div>
                                        <input 
                                            onChange={handleAttachmentChange} 
                                            ref={uploadInputRef}
                                            name="photos_vidoes" 
                                            type="file" 
                                            multiple={true}
                                            accept="image/*,video/*"
                                        ></input>
                                    </div>
                                </div>
                                <div className="cpm-attachment">
                                    <span className="cpm-button-text">Add to your post</span>

                                    <div className="post-meta-buttons">
                                        <div
                                            onClick={cpmAttachmentControllerToggle}
                                            className="attachment-button-file"
                                            role="button"
                                            tabIndex={0}
                                            aria-label="Add photos or videos"
                                            aria-expanded={isAttachOpen || hasMedia}
                                        >

                                        </div>
                                    </div>

                                </div>
                                {submitError && (
                                    <div className="cpm-write-error cpm-submit-error" role="alert">{submitError}</div>
                                )}
                                <div className="cpm-submit-section">
                                    <div className="cpm-submit-button">
                                        <button 
                                            onClick={handlePostSubmit} 
                                            className={`cpm-submit-btn ${canPost ? '' : 'disabled'}`} 
                                            disabled={!canPost} 
                                            title={hasContent ? undefined : 'Write something or add a photo or video first'}
                                            type="submit"
                                        >  
                                            {isUploading ? (
                                                <>
                                                    <i className="fas fa-spinner fa-spin"></i>
                                                    <span>Uploading Media...</span>
                                                </>
                                            ) : isSubmitting ? (
                                                <>
                                                    <i className="fas fa-spinner fa-spin"></i>
                                                    <span>Posting...</span>
                                                </>
                                            ) : (
                                                <>
                                                    <i className="fas fa-paper-plane"></i>
                                                    <span>Post</span>
                                                </>
                                            )}
                                        </button>
                                    </div>
                                </div>
                            </form>
                        </div>
                    </div>
                </ModalContainer>
                )}
            </div>
        </Fragment>
    )
}

export default CreatePost;