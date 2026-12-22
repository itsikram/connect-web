import React from "react";
import "../../components/post/PostCard.css";
import "./PostSkeleton.css";
import { SkCardFooter, SkCardHeader, SkComposer, SkText } from "../parts";

// Caption lines and picture height vary a little from card to card, like a
// real feed, but stay the same from render to render.
const VARIANTS = [
  { caption: ["92%", "64%"], media: "landscape", name: 148 },
  { caption: ["78%"], media: "square", name: 116 },
  { caption: ["88%", "96%", "42%"], media: "none", name: 172 },
];

// The real post card (.nf-post) with bones in place of its content, so the
// card has the true padding, borders and row heights.
// composer: the "write a comment" row (the post page has it in its own panel).
const PostSkeleton = ({ count = 1, composer = true }) => {
  return Array(count)
    .fill(0)
    .map((_, index) => {
      const variant = VARIANTS[index % VARIANTS.length];
      return (
        <div
          key={index}
          className="nf-post post-skeleton is-skeleton"
          aria-hidden="true"
        >
          <SkCardHeader nameWidth={variant.name} />

          <div className="body">
            <p className="caption">
              {variant.caption.map((width, line) => (
                <span className="sk-line" key={line}>
                  <SkText width={width} />
                </span>
              ))}
            </p>
            {variant.media !== "none" && (
              <div className="attachment">
                <span className={`sk sk-square post-skeleton-media post-skeleton-media--${variant.media}`} />
              </div>
            )}
          </div>

          <SkCardFooter>
            {composer && (
              <>
                {/* Always there in a real card, even with no comments yet. */}
                <div className="comments" />
                <div className="new-comment-assist" />
                <SkComposer />
              </>
            )}
          </SkCardFooter>
        </div>
      );
    });
};

export default PostSkeleton;
