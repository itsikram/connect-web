import React from 'react';
import '../skeleton.css';

// Same tile as StoryCard: the real .nf-story box with its avatar and picture
// replaced by bones, so the story row never changes height when stories load.
const StoryListSkleton = ({ count = 1 }) => {
  return Array(count).fill(0).map((_, index) => (
    <div key={index} className="nf-story is-skeleton" aria-hidden="true">
      <div className="nf-story-pp-container">
        <span className="sk sk-circle nf-story-skeleton-pp" />
      </div>
      <div className="nf-story-image-container">
        <span className="sk sk-square sk-cover" />
      </div>
    </div>
  ));
};

export default StoryListSkleton;
