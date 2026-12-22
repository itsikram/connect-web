import React from "react";
import "./skeleton.css";

// A line of text: put it inside the real text element (h4, p, span…).
export const SkText = ({ width = "100%", style }) => (
  <span className="sk sk-text" style={{ width, ...style }} />
);

// Same boxes as <UserPP>, with a round bone instead of the picture.
export const SkAvatar = ({ size = 40 }) => (
  <div className="user-profile-img-container">
    <div
      className="user-profile-img"
      style={{
        width: size === "full" ? "100%" : size,
        height: size === "full" ? "100%" : size,
      }}
    >
      <span className="sk sk-circle sk-fill" />
    </div>
  </div>
);

// Header shared by post and video cards (author picture, name, time, icons).
// The time stays an inline element where the real one is inline (video
// cards), so the name block is exactly as tall as the real one.
export const SkCardHeader = ({ nameClass = "post-nd-container", timeClass = "post-time", nameWidth = 150, icons = 2 }) => (
  <div className="header">
    <div className="author-info">
      <div className="left">
        <div className="author-pp">
          <SkAvatar />
        </div>
        <div className={nameClass}>
          <h4 className="author-name sk-line">
            <SkText width={nameWidth} />
          </h4>
          <span className={timeClass}>
            <SkText width={74} />
          </span>
        </div>
      </div>
      <div className="right">
        {Array.from({ length: icons }).map((_, i) => (
          <span className="sk sk-circle sk-card-icon" key={i} />
        ))}
      </div>
    </div>
  </div>
);

// An invisible copy of the real comment input. It takes exactly the room the
// real one takes on every screen size, so the box around it is the right height.
export const SkComposerInput = ({ className = "field-comment-text" }) => (
  <input className={className} type="text" readOnly tabIndex={-1} aria-hidden="true" />
);

// The "write a comment" row under a card: picture and the input box.
export const SkComposer = ({ className = "new-comment" }) => (
  <div className={className}>
    <div className="user-pp">
      <SkAvatar />
    </div>
    <div className="comment-field sk sk-composer-field">
      <div className="mention-input-wrap">
        <SkComposerInput />
      </div>
    </div>
  </div>
);

// Footer shared by post and video cards (counts row and the three buttons).
// reactSize / reactBox: size of a reaction icon and of the box it sits in.
export const SkCardFooter = ({ children, reacts = 2, reactSize = 20, reactBox = 30 }) => (
  <div className="footer">
    <div className="react-count">
      <div className="reacts">
        {Array.from({ length: reacts }).map((_, i) => (
          <div className="react sk-react" key={i} style={{ width: reactSize, height: reactBox }}>
            <span className="sk sk-circle" style={{ width: reactSize, height: reactSize }} />
          </div>
        ))}
        <span className="text sk-line">
          <SkText width={46} />
        </span>
      </div>
      <div className="comment-share">
        <div className="comment">
          <div className="text sk-line">
            <SkText width={30} />
          </div>
        </div>
        <div className="shares">
          <div className="text sk-line">
            <SkText width={30} />
          </div>
        </div>
      </div>
    </div>
    <div className="like-comment-share">
      <div className="buttons-container">
        {["react-buttons", "comment", "share"].map((name) => (
          <div className={`${name} button`} key={name}>
            <span className="icon">
              <span className="sk sk-circle sk-btn-icon" />
            </span>
            <span className="text sk-line">
              <SkText width={62} />
            </span>
          </div>
        ))}
      </div>
    </div>
    {children}
  </div>
);
