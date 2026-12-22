import React from "react";
import PostSkeleton from "./PostSkeleton";
import ViewerSkeleton from "./ViewerSkeleton";
import CommentSkeleton from "../../components/loading/CommentSkeleton";
import { SkComposer, SkText } from "../parts";
import "../../components/post/SinglePost.css";
import "../../components/post/CommentStyles.css";

// The post page while the post loads: the real page layout (post panel,
// comments panel, views panel) with bones for the content.
const SinglePostSkeleton = () => {
  return (
    <div
      className="sp-layout sp-page-skeleton is-skeleton"
      role="status"
      aria-live="polite"
      aria-busy="true"
    >
      <span className="visually-hidden">Loading post</span>

      <div className="sp-main-col">
        <section className="sp-panel sp-post-panel" aria-hidden="true">
          <PostSkeleton count={1} composer={false} />
        </section>
      </div>

      <aside className="sp-side-col" aria-hidden="true">
        <section className="sp-panel sp-comments-panel">
          <div className="sp-panel-head">
            <h2 className="section-title sk-line">
              <SkText width={84} />
            </h2>
            <span className="sp-panel-count sk sp-skel-count" />
          </div>
          <div className="sp-comments-container">
            <div className="comments">
              <CommentSkeleton count={4} />
            </div>
            <SkComposer />
          </div>
        </section>

        <section className="sp-panel sp-views-panel">
          <div className="sp-panel-head">
            <h2 className="section-title sk-line">
              <SkText width={52} />
            </h2>
            <div className="sp-panel-head-actions">
              <span className="sp-panel-count sk sp-skel-count" />
            </div>
          </div>
          <ViewerSkeleton count={5} />
        </section>
      </aside>
    </div>
  );
};

export default SinglePostSkeleton;
