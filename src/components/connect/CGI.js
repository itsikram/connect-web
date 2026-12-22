import { sizedImage } from '../../utils/imageUrl';
import React, { Fragment, useState, useEffect } from 'react';
import { showErrorToast } from '../../utils/toastUtils';
import { Link } from "react-router-dom";
import api from '../../api/api';
import { useDispatch, useSelector } from 'react-redux';
import checkImgLoading from '../../utils/checkImgLoading';
import ConnectCacheManager from '../../utils/connectCacheManager';
import RelationshipPickerModal from '../RelationshipPickerModal';
import config from "../../config/config.json";
import VerifiedName from "../feed/VerifiedName";
import { getProfileSuccess } from '../../services/actions/profileActions';
import { getProfilePath } from "../../utils/profilePath";
import "./PeopleCard.css";

/**
 * One person in the connects lists: a compact row with the photo, the name,
 * one line that says where things stand, and the actions on the right.
 *
 *   type "req"  someone asked to connect: Confirm / Delete
 *   type "sug"  a suggestion: Add / dismiss (×); once asked: Request sent / Cancel
 *
 * The same design is in the app (src/components/connects/PersonRow.tsx).
 */
let CGI = (props) => {
    let [isPpLoaded, setIsPpLoaded] = useState(false)
    let [profilePic, setProfilePic] = useState(props?.profilePic || config?.defaultProfile)
    let [busy, setBusy] = useState(null)
    let [relationshipMode, setRelationshipMode] = useState(null)
    let [isGone, setIsGone] = useState(false)
    let [sent, setSent] = useState(null)
    let myProfile = useSelector(state => state.profile)
    let dispatch = useDispatch()
    let type = props.type;
    let fullName = props.fullName
    let profile = props.id ? props.id : ''

    let profileReqs = props.profileReqs ? props.profileReqs : false
    let wasRequested = Array.isArray(profileReqs) && profileReqs.some((id) =>
        String(id?._id || id) === String(myProfile._id)
    )
    // A request sent from this card counts at once; cancelling it undoes that.
    let isReq = sent === null ? wasRequested : sent

    // No picture: show the default one rather than a grey placeholder forever.
    useEffect(() => {
        const next = props.profilePic || config?.defaultProfile
        setProfilePic(next)
        checkImgLoading(sizedImage(next, 160), setIsPpLoaded)
    }, [props.profilePic])

    let run = async (action, work) => {
        if (busy) return
        setBusy(action)
        try {
            await work()
        } catch (error) {
            console.log(error)
            if (action === 'add') {
                showErrorToast(error?.response?.data?.message || 'Could not send the connect request')
            }
        } finally {
            setBusy(null)
        }
    }

    let handleAcceptReq = (relationTypes) => run('accept', async () => {
        let res = await api.post('/connects/reqAccept', { profile, relationTypes })
        if (res.status === 200) {
            setIsGone(true)
            if (res.data?.myProfile) {
                dispatch(getProfileSuccess({ ...myProfile, ...res.data.myProfile }))
            }
            ConnectCacheManager.removeProfile(myProfile._id, 'requests', profile)
            ConnectCacheManager.removeProfile(myProfile._id, 'suggestions', profile)
        }
    })

    let handleDeleteReq = () => run('delete', async () => {
        await api.post('/connects/reqDelete', { profile })
        setIsGone(true)
        ConnectCacheManager.removeProfile(myProfile._id, 'requests', profile)
    })

    let handleAddConnect = (relationTypes) => run('add', async () => {
        let res = await api.post('/connects/sendRequest', { profile, relationTypes })
        if (res.status === 200) setIsGone(true)
        ConnectCacheManager.removeProfile(myProfile._id, 'suggestions', profile)
        window.dispatchEvent(new Event('connect-request-updated'))
    })

    let handleRemoveRequest = () => run('remove', async () => {
        await api.post('/connects/removeRequest', { profile })
        if (isReq) setSent(false)
        else setIsGone(true)
        ConnectCacheManager.removeProfile(myProfile._id, 'suggestions', profile)
        window.dispatchEvent(new Event('connect-request-updated'))
    })

    if (isGone) return null

    const profilePath = getProfilePath(profile, "", props.username)
    const isRequest = type === "req"
    const status = isRequest
        ? 'Wants to connect'
        : isReq
            ? 'Request sent'
            : props.username
                ? `@${props.username}`
                : 'Suggested for you'

    return (
        <Fragment>
            <div className={`person-card ${isRequest ? 'person-card--request' : ''}`}>
                <Link to={profilePath} className="person-card__avatar" aria-label={`${fullName}'s profile`}>
                    {isPpLoaded ? (
                        <span
                            className="person-card__photo"
                            style={{ backgroundImage: `url(${sizedImage(profilePic, 160)})` }}
                        />
                    ) : (
                        <span className="person-card__photo sk" aria-hidden="true" />
                    )}
                </Link>

                <div className="person-card__info">
                    <Link to={profilePath} className="person-card__name">
                        <VerifiedName profile={props} className="person-card__name-row">
                            <span className="person-card__name-text">{fullName}</span>
                        </VerifiedName>
                    </Link>
                    <span className="person-card__status">
                        {isReq && !isRequest ? <i className="fas fa-clock" aria-hidden="true" /> : null}
                        {status}
                    </span>
                </div>

                <div className="person-card__actions">
                    {isRequest ? (
                        <>
                            <button
                                type="button"
                                className="pc-btn pc-btn--primary"
                                onClick={() => setRelationshipMode('accept')}
                                disabled={Boolean(busy)}
                            >
                                {busy === 'accept' ? <span className="pc-spinner" aria-label="Confirming" /> : 'Confirm'}
                            </button>
                            <button
                                type="button"
                                className="pc-btn pc-btn--icon"
                                onClick={handleDeleteReq}
                                disabled={Boolean(busy)}
                                aria-label={`Delete ${fullName}'s connect request`}
                                title="Delete request"
                            >
                                {busy === 'delete' ? <span className="pc-spinner" /> : <i className="fas fa-times" aria-hidden="true" />}
                            </button>
                        </>
                    ) : isReq ? (
                        <button
                            type="button"
                            className="pc-btn pc-btn--ghost"
                            onClick={handleRemoveRequest}
                            disabled={Boolean(busy)}
                        >
                            {busy === 'remove' ? <span className="pc-spinner" aria-label="Cancelling" /> : 'Cancel'}
                        </button>
                    ) : (
                        <>
                            <button
                                type="button"
                                className="pc-btn pc-btn--primary"
                                onClick={() => setRelationshipMode('send')}
                                disabled={Boolean(busy)}
                            >
                                {busy === 'add' ? (
                                    <span className="pc-spinner" aria-label="Adding" />
                                ) : (
                                    <>
                                        <i className="fas fa-user-plus" aria-hidden="true" />
                                        <span>Add</span>
                                    </>
                                )}
                            </button>
                            <button
                                type="button"
                                className="pc-btn pc-btn--icon"
                                onClick={handleRemoveRequest}
                                disabled={Boolean(busy)}
                                aria-label={`Remove ${fullName} from suggestions`}
                                title="Remove"
                            >
                                {busy === 'remove' ? <span className="pc-spinner" /> : <i className="fas fa-times" aria-hidden="true" />}
                            </button>
                        </>
                    )}
                </div>
            </div>

            <RelationshipPickerModal open={Boolean(relationshipMode)}
                onClose={() => setRelationshipMode(null)}
                onSubmit={(types) => {
                    const mode = relationshipMode;
                    setRelationshipMode(null);
                    if (mode === 'send') handleAddConnect(types);
                    if (mode === 'accept') handleAcceptReq(types);
                }}
                loading={busy === 'add' || busy === 'accept'} />
        </Fragment>
    )
}

export default CGI;
