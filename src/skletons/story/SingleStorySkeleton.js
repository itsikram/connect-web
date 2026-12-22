import React from 'react';
import '../skeleton.css';

// Same layout as the story viewer in SingleStory: real boxes, bones inside.
const SingleStorySkeleton = () => {
    return (
        <div className="single-story-container single-story-skeleton is-skeleton" aria-hidden="true">
            <div className="single-story">
                <div className="story-top">
                    <div className="story-author-details">
                        <div className="author-pp-container">
                            <div className="user-profile-img-container">
                                <div className="user-profile-img" style={{ width: 40, height: 40 }}>
                                    <span className="sk sk-circle sk-fill" />
                                </div>
                            </div>
                        </div>
                        <div className="author-name">
                            <h3 className="sk-line"><span className="sk sk-text" style={{ width: 140 }} /></h3>
                        </div>
                    </div>
                    <div className="story-options">
                        <span className="option-button sk ss-skeleton-option" />
                        <span className="option-button sk ss-skeleton-option" />
                    </div>
                </div>
                <div className="single-story-image-container ss-skeleton-media">
                    <span className="sk sk-square sk-cover" />
                </div>
            </div>

            <div className="single-story-meta-container">
                <div className="single-story-reacts-buttons">
                    {Array.from({ length: 6 }).map((_, index) => (
                        <div className="single-story-react-button sk ss-skeleton-react" key={index} />
                    ))}
                </div>
            </div>
        </div>
    );
};

export default SingleStorySkeleton;
