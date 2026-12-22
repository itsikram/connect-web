import React, { Fragment } from "react";
import "../skeleton.css";

// Fixed (non-random) shapes so the skeleton doesn't jitter between renders,
// while still reading like a real conversation rather than a uniform block.
const BUBBLE_WIDTHS = [170, 110, 220, 90, 130, 190, 100, 150];
const SENT_PATTERN = [false, false, true, false, true, true, false, true];
const TWO_LINE_PATTERN = [false, true, false, false, false, true, false, false];
const ATTACH_PATTERN = [false, false, false, false, true, false, false, false];

const Avatar = () => (
  <div className="chat-message-profilePic">
    <div className="user-profile-img-container">
      <div className="user-profile-img" style={{ width: 40, height: 40 }}>
        <span className="sk sk-circle sk-fill" />
      </div>
    </div>
  </div>
);

const SkeletonRow = ({ index }) => {
  const isSent = SENT_PATTERN[index % SENT_PATTERN.length];
  const width = BUBBLE_WIDTHS[index % BUBBLE_WIDTHS.length];
  const twoLines = TWO_LINE_PATTERN[index % TWO_LINE_PATTERN.length];
  const hasAttachment = ATTACH_PATTERN[index % ATTACH_PATTERN.length];

  // The bubble is the real .chat-message box with the real text and time
  // elements inside it (invisible), so it has the true padding, radius and
  // line height. The bubble itself is the bone.
  const bubble = (
    <div className="chat-message msg-skeleton-bubble">
      {hasAttachment ? (
        <div className="msg-skeleton-media" />
      ) : (
        <div className="message-container mb-0">
          <span className="message-text msg-skeleton-text" style={{ width }}>
            {"\u00a0"}
            {twoLines && <br />}
            {twoLines && "\u00a0"}
          </span>
        </div>
      )}
      <div className="message-meta">
        <span className="message-time msg-skeleton-text">{"\u00a0"}</span>
      </div>
    </div>
  );

  return (
    <div
      className={`chat-message-container ${isSent ? "message-sent" : "message-receive"} msg-skeleton-row`}
      aria-hidden="true"
    >
      {!isSent && <Avatar />}
      {bubble}
      {isSent && <Avatar />}
    </div>
  );
};

// Placeholder rows that reuse the real chat classes (chat-message-container /
// chat-message / chat-message-profilePic), so they match the bubbles of
// SingleMessage in both the main chat and the sticky chat box.
const SingleMsgSkleton = ({ count = 1 }) => {
  return (
    <Fragment>
      {Array.from({ length: count }).map((_, index) => (
        <SkeletonRow key={index} index={index} />
      ))}
    </Fragment>
  );
};

export default SingleMsgSkleton;
