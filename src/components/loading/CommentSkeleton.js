import React from 'react';
import './LoadingComponents.css';
import '../../skletons/skeleton.css';

const NAME_WIDTHS = [112, 86, 134, 98];
const TEXT_WIDTHS = [[220, 150], [180], [240, 96], [160]];

const Avatar = () => (
  <div className="author-pp">
    <div className="user-profile-img-container">
      <div className="user-profile-img" style={{ width: 40, height: 40 }}>
        <span className="sk sk-circle sk-fill" />
      </div>
    </div>
  </div>
);

const Actions = () => (
  <div className="comment-react">
    <div className="like button sk-line"><span className="sk sk-text" style={{ width: 26 }} /></div>
    <div className="reply button sk-line"><span className="sk sk-text" style={{ width: 32 }} /></div>
    <time className="comment-time sk-line"><span className="sk sk-text" style={{ width: 44 }} /></time>
  </div>
);

/**
 * Placeholder for a comment while comments load. It is the real comment
 * markup (SingleComment) with bones for the name, text and actions, so it has
 * the same size as a real comment.
 */
const CommentSkeleton = ({ count = 1 }) => {
  return (
    <>
      {Array.from({ length: count }, (_, index) => (
        <div key={index} className="comment-container is-skeleton" aria-hidden="true">
          <Avatar />
          <div className="comment-info">
            <div className="comment-box">
              <div className="name-comment">
                <div className="author-name sk-line">
                  <span className="sk sk-text" style={{ width: NAME_WIDTHS[index % NAME_WIDTHS.length] }} />
                </div>
                <div className="comment-text">
                  <span className="expandable-text comment-text-body mb-0">
                    {TEXT_WIDTHS[index % TEXT_WIDTHS.length].map((width, line) => (
                      <span className="sk-line" key={line}>
                        <span className="sk sk-text" style={{ width }} />
                      </span>
                    ))}
                  </span>
                </div>
              </div>
            </div>
            <Actions />
          </div>
        </div>
      ))}
    </>
  );
};

/**
 * Placeholder for a reply: the real reply markup (SingleReply) with bones.
 */
export const ReplySkeleton = ({ count = 1 }) => {
  return (
    <div className="replies-thread" aria-hidden="true">
      {Array.from({ length: count }, (_, index) => (
        <div key={index} className="reply-container is-skeleton">
          <Avatar />
          <div className="comment-info">
            <div className="comment-box">
              <div className="name-comment">
                <div className="author-name sk-line">
                  <span className="sk sk-text" style={{ width: NAME_WIDTHS[(index + 1) % NAME_WIDTHS.length] }} />
                </div>
                <span className="expandable-text comment-text sk-line">
                  <span className="sk sk-text" style={{ width: index % 2 ? 120 : 170 }} />
                </span>
              </div>
            </div>
            <Actions />
          </div>
        </div>
      ))}
    </div>
  );
};

export default CommentSkeleton;
