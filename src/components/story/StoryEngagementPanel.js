import React from 'react';
import StoryComment from './StoryComment';
import SingleReactor from './SingleReactor';
import CommentSkeleton from '../loading/CommentSkeleton';
import { SkComposerInput } from '../../skletons/parts';

const StoryEngagementPanel = ({
    story,
    activePanel,
    onPanelChange,
    commentCount = 0,
    allComments,
    setAllComments,
    setTotalComments,
    myProfile,
    myId,
    panelRef,
}) => {
    const reacts = Array.isArray(story?.reacts) ? story.reacts.filter(Boolean) : [];
    const reactCount = reacts.length;
    const isComments = activePanel === 'comments';

    return (
        <aside
            ref={panelRef}
            className="story-engagement-panel"
            aria-label="Story reacts and comments"
        >
            <div className="story-engagement-tabs" role="tablist">
                <button
                    type="button"
                    role="tab"
                    aria-selected={isComments}
                    className={`story-engagement-tab ${isComments ? 'is-active' : ''}`}
                    onClick={() => onPanelChange('comments')}
                >
                    <i className="fa fa-comments" aria-hidden="true" />
                    <span>Comments</span>
                    <span className="story-engagement-tab-count">{commentCount}</span>
                </button>
                <button
                    type="button"
                    role="tab"
                    aria-selected={!isComments}
                    className={`story-engagement-tab ${!isComments ? 'is-active' : ''}`}
                    onClick={() => onPanelChange('reacts')}
                >
                    <i className="fa fa-heart" aria-hidden="true" />
                    <span>Reacts</span>
                    <span className="story-engagement-tab-count">{reactCount}</span>
                </button>
            </div>

            {isComments ? (
                <div
                    id="story-comments"
                    className="story-engagement-body story-engagement-comments"
                    role="tabpanel"
                >
                    <StoryComment
                        story={story}
                        commentState={setTotalComments}
                        allComments={allComments}
                        setAllComments={setAllComments}
                        myProfile={myProfile}
                        authProfile={myId}
                        authProfilePicture={myProfile?.profilePic}
                    />
                </div>
            ) : (
                <div className="story-engagement-body story-engagement-reacts" role="tabpanel">
                    {reactCount === 0 ? (
                        <div className="story-comments-empty">No reacts yet</div>
                    ) : (
                        <ul className="story-reacts-list story-engagement-reacts-list">
                            {reacts.map((item, index) => (
                                <SingleReactor
                                    reactor={item}
                                    key={`${item.profile || item._id || index}-${item.type || 'react'}`}
                                />
                            ))}
                        </ul>
                    )}
                </div>
            )}
        </aside>
    );
};

export const StoryEngagementSkeleton = () => (
    <aside className="story-engagement-panel story-engagement-skeleton is-skeleton" aria-hidden="true">
        <div className="story-engagement-tabs">
            <span className="story-engagement-tab">
                <span className="sk sk-text" style={{ width: 96 }} />
            </span>
            <span className="story-engagement-tab">
                <span className="sk sk-text" style={{ width: 72 }} />
            </span>
        </div>
        <div className="story-engagement-body story-engagement-comments">
            <div className="comments story-comments-list">
                <CommentSkeleton count={4} />
            </div>
            <div className="new-comment story-new-comment">
                <div className="user-pp">
                    <div className="user-profile-img-container">
                        <div className="user-profile-img" style={{ width: 40, height: 40 }}>
                            <span className="sk sk-circle sk-fill" />
                        </div>
                    </div>
                </div>
                <div className="comment-field sk sk-composer-field">
                    <SkComposerInput className="field-comment-text single-story-comment-input" />
                </div>
            </div>
        </div>
    </aside>
);

export default StoryEngagementPanel;
