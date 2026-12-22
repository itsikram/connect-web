import React from 'react';
import '../post/PostSkeleton.css';
import './WatchSkeleton.css';
import { SkCardFooter, SkCardHeader, SkComposer, SkText } from '../parts';

const TITLE_WIDTHS = ['82%', '64%', '90%', '56%', '74%', '68%'];

// Placeholders for the video pages. Each one is the real card (feed card,
// album tile, single video page) with bones in place of its content.
const WatchSkeleton = ({ count = 1, variant = 'feed' }) => {
  if (variant === 'album') {
    return (
      <div className="watch-album-grid" aria-hidden="true">
        {Array(count).fill(0).map((_, index) => (
          <div key={index} className="watch-album-card watch-album-skeleton is-skeleton">
            <div className="watch-album-thumb">
              <span className="sk sk-square sk-cover" />
            </div>
            <div className="watch-album-content">
              {/* Two lines, like most video titles (the real title shows at most two). */}
              <h6 className="watch-album-title">
                <SkText width="100%" />
                <SkText width={TITLE_WIDTHS[index % TITLE_WIDTHS.length]} />
              </h6>
              <div className="watch-album-author-row">
                <div className="watch-album-author">
                  <span className="watch-album-avatar sk sk-circle" />
                  <span className="watch-album-author-name">
                    <SkText width={84} />
                  </span>
                </div>
                <span className="sk sk-circle" style={{ width: 14, height: 14 }} />
              </div>
            </div>
          </div>
        ))}
      </div>
    );
  }

  if (variant === 'single') {
    return Array(count).fill(0).map((_, index) => (
      <div key={index} className="nf-post watch-skeleton is-skeleton" aria-hidden="true">
        <SkCardHeader icons={3} />
        <div className="body">
          <div className="caption">
            <p className="sk-line mb-0"><SkText width="62%" /></p>
          </div>
          <div className="attachment">
            <span className="sk sk-square watch-skeleton-media" />
          </div>
        </div>
        <SkCardFooter>
          <div className="comments" />
          <SkComposer />
        </SkCardFooter>
      </div>
    ));
  }

  return Array(count).fill(0).map((_, index) => (
    <div key={index} className="nf-watch watch watch-skeleton is-skeleton" aria-hidden="true">
      <SkCardHeader nameClass="watch-nd-container" timeClass="watch-time" nameWidth={index % 2 ? 124 : 156} icons={3} />
      <div className="body">
        <p className="caption sk-line">
          <SkText width={index % 2 ? '54%' : '72%'} />
        </p>
        <span className="sk sk-square watch-skeleton-media" />
      </div>
      <SkCardFooter reacts={1} reactSize={23} reactBox={23}>
        <div className="comments" />
        <SkComposer />
      </SkCardFooter>
    </div>
  ));
};

export default WatchSkeleton;
