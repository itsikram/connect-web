import React from "react";
import "./ProfileSkeleton.css";
import PostSkeleton from "../post/PostSkeleton";
import { SkText } from "../parts";

const TAB_WIDTHS = [38, 44, 62, 50, 46];

// Placeholder shown on /:profile while the profile loads. It is the real
// profile page markup (header, tabs, intro, posts) with bones for the
// content, so nothing moves when the profile arrives.
// own: the signed-in person's own profile, which has no options button
// beside the tabs (so that bar is shorter).
const ProfileSkeleton = ({ tabs = 5, posts = 2, own = false }) => (
  <div className="profile-skeleton is-skeleton" aria-busy="true" aria-label="Loading profile">
    <div className="profile-header" aria-hidden="true">
      <div className="cover-photo-container">
        <span className="sk sk-square ps-cover" />
      </div>
      <div className="profile-info-container">
        <div className="profile-pic">
          <div className="profilePic-container">
            <span className="sk sk-circle ps-avatar" />
          </div>
        </div>
        <div className="profile-info">
          <div className="profile-name mt-5">
            <h3 className="full-name sk-line">
              <SkText width={210} />
            </h3>
            <div className="connects-count sk-line">
              <SkText width={92} />
            </div>
            <div className="profile-follow-stats sk-line">
              <SkText width={168} />
            </div>
          </div>
          <div className="profile-buttons">
            <div className="button normal-btn sk ps-button">{"\u00a0"}</div>
            <div className="button normal-btn sk ps-button">{"\u00a0"}</div>
          </div>
        </div>
      </div>
      <div className="profile-info-tab-navigator">
        <div className="header-nav-menu">
          <div className="header-nav-menu-container">
            {Array.from({ length: tabs }).map((_, i) => (
              <span key={i} className="header-nav-menu-item">
                <SkText width={TAB_WIDTHS[i % TAB_WIDTHS.length]} />
              </span>
            ))}
          </div>
        </div>
        <div className="options-menu-wrap">
          {!own && (
            <div className="options-dropdown">
              <button type="button" className="options-menu sk ps-options" tabIndex={-1}>
                <i className="fa fa-ellipsis-h" aria-hidden="true"></i>
              </button>
            </div>
          )}
        </div>
      </div>
    </div>

    <div className="profile-content-container" aria-hidden="true">
      <div id="profile-post-content">
        <div className="intro">
          <h4 className="section-title sk-line">
            <SkText width={64} />
          </h4>
          <div className="profile-bio">
            <p className="bio-text sk-line">
              <SkText width="78%" />
            </p>
          </div>
          <div className="details">
            <div className="details-list">
              {["72%", "58%", "66%", "48%"].map((width, i) => (
                <div className="details-list-item" key={i}>
                  <span className="ps-detail">
                    <SkText width={width} />
                  </span>
                </div>
              ))}
            </div>
          </div>
        </div>
        <div className="posts-container">
          <PostSkeleton count={posts} />
        </div>
      </div>
    </div>
  </div>
);

export default ProfileSkeleton;
