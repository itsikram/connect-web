import { screenImage, sizedImage } from "../../utils/imageUrl";
import React, { useState, useEffect, useCallback, useRef } from "react";
import Moment from 'react-moment';
import { Link } from 'react-router-dom';
import SingleReply from "./SingleReply";
import UserPP from "../UserPP";
import api from '../../api/api';
import { ReplySkeleton } from "../loading/CommentSkeleton";
import LoadingSpinner, { TypingIndicator } from "../loading/LoadingSpinner";
import {
    getProfileDisplayName,
    getReactProfileId,
    hasProfileReact,
    splitMentionTokens,
} from './commentUtils';
import './CommentStyles.css';
import ExpandableText from './ExpandableText';
import MentionInput from './MentionInput';
import { ReactPicker } from './ReactPicker';

const SingleComment = ({ comment, postData, myProfile, isEditMode, parentType = 'post', onRemove }) => {
    const myId = myProfile?._id;
    const isPostAuthor = parentType === 'post' && Boolean(postData?.author && myId) &&
        String(postData.author?._id || postData.author) === String(myId);
    const authorName = getProfileDisplayName(comment?.author);
    const [reacts, setReacts] = useState(Array.isArray(comment?.reacts) ? comment.reacts : []);
    const [isReply, setIsReply] = useState(false);
    const [replies, setReplies] = useState(Array.isArray(comment?.replies) ? comment.replies : []);
    const [isEdit, setIsEdit] = useState(false);
    const [optionsOpen, setOptionsOpen] = useState(false);
    const [updatedComment, setUpdatedComment] = useState(comment?.body || '');
    const [replyData, setReplyData] = useState({ body: '', attachment: null });
    const [isLiking, setIsLiking] = useState(false);
    const [showReactPicker, setShowReactPicker] = useState(false);
    const reactTimerRef = useRef(null);
    const longPressRef = useRef(false);
    const [isSubmittingReply, setIsSubmittingReply] = useState(false);
    const [isUpdating, setIsUpdating] = useState(false);
    const [isDeleting, setIsDeleting] = useState(false);
    const [isLoadingReplies] = useState(false);
    const [removed, setRemoved] = useState(false);
    const [lightboxOpen, setLightboxOpen] = useState(false);

    const post = postData;

    useEffect(() => {
        const reacts = Array.isArray(comment?.reacts) ? comment.reacts : [];
        setReacts(reacts);
        setUpdatedComment(comment?.body || '');
        setReplies(Array.isArray(comment?.replies) ? comment.replies : []);
    }, [comment, myId]);

    useEffect(() => {
        if (!optionsOpen) return undefined;
        const close = (e) => {
            if (!e.target.closest?.(`.comment-id-${comment?._id} .options-icon`)) {
                setOptionsOpen(false);
            }
        };
        document.addEventListener('mousedown', close);
        return () => document.removeEventListener('mousedown', close);
    }, [optionsOpen, comment?._id]);

    useEffect(() => {
        if (!lightboxOpen) return undefined;
        const onKey = (e) => {
            if (e.key === 'Escape') setLightboxOpen(false);
        };
        document.addEventListener('keydown', onKey);
        const prevOverflow = document.body.style.overflow;
        document.body.style.overflow = 'hidden';
        return () => {
            document.removeEventListener('keydown', onKey);
            document.body.style.overflow = prevOverflow;
        };
    }, [lightboxOpen]);

    const deleteComment = async (e) => {
        e?.stopPropagation?.();
        if (isDeleting || !comment?._id) return;
        setIsDeleting(true);
        try {
            const dltRes = await api.post('/comment/deleteComment', {
                commentId: comment._id,
                postId: post?._id,
                parentType,
            });
            if (dltRes.status === 200) {
                setRemoved(true);
                if (typeof onRemove === 'function') {
                    onRemove(comment._id);
                }
            }
        } catch (error) {
            console.log(error);
        } finally {
            setIsDeleting(false);
        }
    };

    const submitReply = useCallback(async () => {
        if (isSubmittingReply) return;
        const body = (replyData.body || '').trim();
        if (!body || !comment?._id) return;

        setIsSubmittingReply(true);
        try {
            const uploadReplyRes = await api.post('/comment/addReply', {
                replyMsg: body,
                authorId: myProfile._id,
                commentId: comment._id,
            });
            if (uploadReplyRes.status === 200 && uploadReplyRes.data) {
                const newReplyData = uploadReplyRes.data;
                if (!newReplyData.author) newReplyData.author = myProfile;
                if (!Array.isArray(newReplyData.reacts)) newReplyData.reacts = [];
                setIsReply(false);
                setReplyData({ body: '', attachment: null });
                setReplies((prev) => {
                    const list = Array.isArray(prev) ? prev : [];
                    if (list.some((r) => r?._id === newReplyData._id)) return list;
                    return [...list, newReplyData];
                });
            }
        } catch (error) {
            console.error('Error submitting reply:', error);
        } finally {
            setIsSubmittingReply(false);
        }
    }, [isSubmittingReply, replyData.body, comment?._id, myProfile]);

    const handleReplyKeyUp = async (e) => {
        if (e.key === 'Enter' || e.keyCode === 13) {
            e.preventDefault();
            await submitReply();
        }
    };

    const handleCommentLikeBtnClick = async (reactionType = 'like') => {
        if (isLiking || !comment?._id) return;
        const previousReacts = reacts;
        const currentReact = previousReacts.find(
            (react) => String(getReactProfileId(react)) === String(myId),
        );
        const alreadyReacted = Boolean(currentReact);
        const shouldRemove = alreadyReacted && (currentReact?.type || 'like') === reactionType;
        const optimisticReacts = [
            ...previousReacts.filter((react) => String(getReactProfileId(react)) !== String(myId)),
            ...(shouldRemove ? [] : [{ profile: myId, type: reactionType }]),
        ];

        setIsLiking(true);
        setReacts(optimisticReacts);
        try {
            if (shouldRemove) {
                const updated = await api.post('/comment/removeReact', { commentId: comment._id, reactorId: myId });
                if (updated.status === 200) {
                    setReacts(
                        Array.isArray(updated.data?.reacts)
                            ? updated.data.reacts
                            : Array.isArray(updated.data?.comment?.reacts)
                                ? updated.data.comment.reacts
                                : optimisticReacts,
                    );
                } else {
                    setReacts(previousReacts);
                }
            } else {
                const updated = await api.post('/comment/addReact', {
                    commentId: comment._id,
                    reactorId: myId,
                    reactType: reactionType,
                });
                if (updated.status === 200) {
                    setReacts(
                        Array.isArray(updated.data?.reacts)
                            ? updated.data.reacts
                            : Array.isArray(updated.data?.comment?.reacts)
                                ? updated.data.comment.reacts
                                : optimisticReacts,
                    );
                } else {
                    setReacts(previousReacts);
                }
            }
        } catch (error) {
            setReacts(previousReacts);
            console.error('Error updating like:', error);
        } finally {
            setIsLiking(false);
        }
    };

    const startReactLongPress = () => {
        longPressRef.current = false;
        reactTimerRef.current = window.setTimeout(() => {
            longPressRef.current = true;
            setShowReactPicker(true);
        }, 450);
    };

    const cancelReactLongPress = () => {
        if (reactTimerRef.current) {
            window.clearTimeout(reactTimerRef.current);
            reactTimerRef.current = null;
        }
    };

    const handleReactClick = () => {
        if (longPressRef.current) {
            longPressRef.current = false;
            return;
        }
        handleCommentLikeBtnClick();
    };

    const handleUpdateComment = useCallback(async () => {
        if (isUpdating || !comment?._id) return;
        setIsUpdating(true);
        try {
            const res = await api.post('comment/updateComment', {
                commentId: comment._id,
                body: updatedComment,
            });
            if (res.status === 200) {
                setUpdatedComment(res.data.body);
                setIsEdit(false);
            }
        } catch (error) {
            console.error('Error updating comment:', error);
        } finally {
            setIsUpdating(false);
        }
    }, [isUpdating, comment?._id, updatedComment]);

    if (removed || !comment?.author) return null;

    const renderBody = (text) => splitMentionTokens(text).map((part, index) =>
        part.profileId
            ? <Link key={`${part.profileId}-${index}`} className="comment-mention" to={`/${part.profileId}`}>{part.text}</Link>
            : <React.Fragment key={`text-${index}`}>{part.text}</React.Fragment>
    );
    const visibleReplies = Array.isArray(replies) ? replies.filter(Boolean) : [];
    const hasBody = Boolean((updatedComment || '').trim());
    const attachmentUrl = comment.attachment;
    const currentReact = reacts.find(
        (react) => String(getReactProfileId(react)) === String(myId),
    );

    return (
        <>
        <div className={`comment-container comment-id-${comment._id}${attachmentUrl ? ' has-media' : ''}`}>
            <div className="author-pp">
                <UserPP profilePic={comment.author.profilePic} profile={comment.author._id} username={comment.author?.username} />
            </div>
            <div className="comment-info">
                <div className="comment-box">
                    <div className={`name-comment ${!hasBody && attachmentUrl ? 'name-only' : ''}`}>
                        <div className="author-name">
                            <Link to={`/${comment.author._id}`}>{authorName}</Link>
                        </div>
                        {(hasBody || isEdit) && (
                        <div className="comment-text">
                            {isEdit ? (
                                <div className="comment-editor">
                                    <textarea
                                        onChange={(e) => setUpdatedComment(e.target.value)}
                                        className="form-control w-100"
                                        value={updatedComment}
                                        disabled={isUpdating}
                                    />
                                    <div className="comment-editor-actions">
                                        <button
                                            type="button"
                                            onClick={() => { setIsEdit(false); setUpdatedComment(comment.body || ''); }}
                                            className="btn btn-secondary"
                                            disabled={isUpdating}
                                        >
                                            Cancel
                                        </button>
                                        <button
                                            type="button"
                                            onClick={handleUpdateComment}
                                            className={`btn btn-primary ${isUpdating ? 'loading-button' : ''}`}
                                            disabled={isUpdating}
                                        >
                                            {isUpdating ? (
                                                <>
                                                    <LoadingSpinner size="small" inline={true} />
                                                    <span style={{ marginLeft: '4px' }}>Updating...</span>
                                                </>
                                            ) : (
                                                'Update'
                                            )}
                                        </button>
                                    </div>
                                </div>
                            ) : (
                                <ExpandableText className="comment-text-body mb-0">
                                    {renderBody(updatedComment)}
                                </ExpandableText>
                            )}
                        </div>
                        )}
                    </div>
                    {attachmentUrl && (
                        <button
                            type="button"
                            className="comment-attachment-container"
                            onClick={() => setLightboxOpen(true)}
                            aria-label="View photo"
                        >
                            <img src={sizedImage(attachmentUrl, 320)} alt="" decoding="async" />
                            <span className="comment-attachment-expand" aria-hidden="true">
                                <i className="fas fa-expand"></i>
                            </span>
                        </button>
                    )}

                    {(String(comment.author._id) === String(myId) || isPostAuthor || isEditMode) && (
                        <div className={`options-icon comment-options ${optionsOpen ? 'is-open' : ''}`}>
                            <button
                                type="button"
                                className="comment-options-btn"
                                onClick={(e) => { e.stopPropagation(); setOptionsOpen((v) => !v); }}
                                aria-label="Comment options"
                                aria-expanded={optionsOpen}
                            >
                                <i className="fas fa-ellipsis-h"></i>
                            </button>
                            <div className={`options-container ${optionsOpen ? 'open' : ''}`} role="menu">
                                {(String(comment.author._id) === String(myId) || isEditMode) && (
                                    <button
                                        type="button"
                                        onClick={(e) => { e.stopPropagation(); setIsEdit(true); setOptionsOpen(false); }}
                                        className="comment-option text-primary"
                                        role="menuitem"
                                    >
                                        Edit Comment
                                    </button>
                                )}
                                <button
                                    type="button"
                                    onClick={deleteComment}
                                    className={`comment-option text-danger ${isDeleting ? 'loading-button' : ''}`}
                                    disabled={isDeleting}
                                    role="menuitem"
                                >
                                    {isDeleting ? (
                                        <>
                                            <LoadingSpinner size="small" inline={true} />
                                            <span style={{ marginLeft: '4px' }}>Deleting...</span>
                                        </>
                                    ) : (
                                        'Delete Comment'
                                    )}
                                </button>
                            </div>
                        </div>
                    )}
                </div>

                <div className="comment-react">
                    <div
                        className={`like button ${hasProfileReact(reacts, myId) ? 'reacted' : ''} ${isLiking ? 'loading-button' : ''}`}
                        onClick={handleReactClick}
                        onMouseDown={startReactLongPress}
                        onMouseUp={cancelReactLongPress}
                        onMouseLeave={cancelReactLongPress}
                        onTouchStart={startReactLongPress}
                        onTouchEnd={cancelReactLongPress}
                        data-id={comment._id}
                        role="button"
                        tabIndex={0}
                        onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); handleCommentLikeBtnClick(); } }}
                    >
                        {isLiking ? '…' : <>{currentReact?.type ? currentReact.type.charAt(0).toUpperCase() + currentReact.type.slice(1) : 'Like'}{reacts.length > 0 ? ` · ${reacts.length}` : ''}</>}
                    </div>
                    {showReactPicker && (
                        <ReactPicker
                            reactType={reacts.find((react) => String(getReactProfileId(react)) === String(myId))?.type}
                            onSelect={(type) => {
                                setShowReactPicker(false);
                                handleCommentLikeBtnClick(type);
                            }}
                            className="comment-react-picker"
                        />
                    )}
                    <div
                        className="reply button"
                        data-id={comment._id}
                        onClick={() => setIsReply((v) => !v)}
                        role="button"
                        tabIndex={0}
                        onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); setIsReply((v) => !v); } }}
                    >
                        Reply
                    </div>
                    <time className="comment-time" dateTime={comment.createdAt} title={comment.createdAt ? new Date(comment.createdAt).toLocaleString() : undefined}>
                        <Moment fromNow>{comment.createdAt}</Moment>
                    </time>
                    {visibleReplies.length > 0 && (
                        <span className="reply-count">
                            · {visibleReplies.length} {visibleReplies.length === 1 ? 'reply' : 'replies'}
                        </span>
                    )}
                </div>

                {isReply && (
                    <div className="new-reply">
                        <div className="replying-to-label">
                            Replying to <strong>{authorName}</strong>
                            <button
                                type="button"
                                className="cancel-reply-btn"
                                onClick={() => { setIsReply(false); setReplyData({ body: '', attachment: null }); }}
                                aria-label="Cancel reply"
                            >
                                <i className="fas fa-times"></i>
                            </button>
                        </div>
                        <div className={`comment-field ${isSubmittingReply ? 'loading-input' : ''}`}>
                            <MentionInput
                                myProfileId={myProfile?._id}
                                onKeyDown={handleReplyKeyUp}
                                onChange={(e) => setReplyData((s) => ({ ...s, body: e.target.value }))}
                                className="field-comment-text"
                                type="text"
                                value={replyData.body || ''}
                                data-comment={comment._id}
                                placeholder={isSubmittingReply ? 'Posting reply...' : `Reply to ${authorName}`}
                                disabled={isSubmittingReply}
                            />
                            {isSubmittingReply && (
                                <div className="reply-loading-overlay">
                                    <TypingIndicator text="Posting..." />
                                </div>
                            )}
                            <div
                                onClick={isSubmittingReply ? null : submitReply}
                                data-comment={comment._id}
                                className={`comment-attachment send-reply-btn ${isSubmittingReply ? 'loading-button' : ''}`}
                                role="button"
                                tabIndex={isSubmittingReply ? -1 : 0}
                                onKeyDown={(e) => {
                                    if (!isSubmittingReply && (e.key === 'Enter' || e.key === ' ')) {
                                        e.preventDefault();
                                        submitReply();
                                    }
                                }}
                                title={isSubmittingReply ? 'Posting...' : 'Send reply'}
                            >
                                <span className="icon">
                                    {isSubmittingReply ? (
                                        <LoadingSpinner size="small" variant="primary" />
                                    ) : (
                                        <i className="far fa-paper-plane"></i>
                                    )}
                                </span>
                            </div>
                        </div>
                    </div>
                )}

                {isLoadingReplies && <ReplySkeleton count={2} />}

                {!isLoadingReplies && visibleReplies.length > 0 && (
                    <div className="replies-thread">
                        {visibleReplies.map((item, index) => (
                            <SingleReply
                                isEditMode={isEditMode}
                                setReplies={setReplies}
                                replies={visibleReplies}
                                comment={comment}
                                item={item}
                                isPostAuthor={isPostAuthor}
                                key={item._id || item.createdAt || `reply-${index}`}
                                myProfile={myProfile}
                            />
                        ))}
                    </div>
                )}
            </div>
        </div>
        {lightboxOpen && attachmentUrl && (
            <div
                className="comment-media-lightbox"
                onClick={() => setLightboxOpen(false)}
                role="dialog"
                aria-modal="true"
                aria-label="Photo"
            >
                <button
                    type="button"
                    className="comment-media-lightbox-close"
                    onClick={() => setLightboxOpen(false)}
                    aria-label="Close"
                >
                    <i className="fas fa-times"></i>
                </button>
                <img
                    src={screenImage(attachmentUrl)}
                    alt=""
                    onClick={(e) => e.stopPropagation()}
                />
            </div>
        )}
        </>
    );
};

export default React.memo(SingleComment);
