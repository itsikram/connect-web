import React, { useCallback, useMemo, useRef, useState } from "react";
import { Link } from "react-router-dom";
import api from "../../api/api";
import ModalContainer from "../modal/ModalContainer";
import CacheManager from "../../utils/cacheManager";
import { showErrorToast, showSuccessToast } from "../../utils/toastUtils";
import "./PostFeedControls.css";

// What a person can tell the feed about one post, and what the feed tells
// them back: the short reason on a suggested post, "Show more / fewer like
// this", "Snooze", and "Why am I seeing this post?".
//
// The server sends `post.feedContext` with every home feed post:
//   reason  { kind, label } | null   the line under the author's name
//   why     [{ kind, text }]         the list behind "Why am I seeing this?"

const REASON_ICONS = {
  social: "fa-user-friends",
  topic: "fa-star",
  know: "fa-user-plus",
  popular: "fa-fire",
  suggested: "fa-compass",
};

const WHY_ICONS = {
  relation: "fa-user-friends",
  interact: "fa-comments",
  topic: "fa-star",
  social: "fa-heart",
  popular: "fa-fire",
  new: "fa-clock",
  profile: "fa-map-marker-alt",
  resurfaced: "fa-comment-dots",
  suggested: "fa-compass",
};

const firstName = (author) =>
  String(author?.fullName || author?.displayName || "").trim().split(/\s+/)[0] || "this person";

const sendFeedback = (body) => api.post("/feed/feedback", body);

export const FeedReason = ({ reason }) => {
  if (!reason?.label) return null;
  return (
    <span className={`post-feed-reason kind-${reason.kind || "suggested"}`}>
      <i className={`fas ${REASON_ICONS[reason.kind] || REASON_ICONS.suggested}`} aria-hidden="true"></i>
      <span>{reason.label}</span>
    </span>
  );
};

const WhyModal = ({ post, onClose, onHide, onSnooze }) => {
  const lines = Array.isArray(post?.feedContext?.why) ? post.feedContext.why : [];
  return (
    <ModalContainer
      title="Why you're seeing this post"
      size="sm"
      isOpen
      onRequestClose={onClose}
      id="feed-why-modal"
    >
      <div className="modal-header">
        <h3 className="modal-title">Why you're seeing this post</h3>
        <button type="button" onClick={onClose} className="modal-close-btn" aria-label="Close">
          <i className="far fa-times"></i>
        </button>
      </div>
      <div className="modal-body feed-why">
        {lines.length ? (
          <ul className="feed-why-list">
            {lines.map((line) => (
              <li key={line.kind}>
                <span className="feed-why-icon" aria-hidden="true">
                  <i className={`fas ${WHY_ICONS[line.kind] || WHY_ICONS.suggested}`}></i>
                </span>
                <span>{line.text}</span>
              </li>
            ))}
          </ul>
        ) : (
          <p className="feed-why-plain">This post is from your feed.</p>
        )}
        <p className="feed-why-note">
          Your feed puts first the people you are close to, the topics you like and what is new.
          Nobody pays to be shown here.
        </p>
        <div className="feed-why-actions">
          <button type="button" className="feed-why-btn" onClick={onHide}>
            Show fewer like this
          </button>
          <button type="button" className="feed-why-btn" onClick={onSnooze}>
            Snooze {firstName(post?.author)} for 30 days
          </button>
          <Link className="feed-why-link" to="/settings/feed" onClick={onClose}>
            Feed settings
          </Link>
        </div>
      </div>
    </ModalContainer>
  );
};

// What takes the card's place once a post is hidden or its author snoozed.
const HiddenCard = ({ state, author, busy, onUndo, onSnooze }) => (
  <div className="nf-post feed-hidden-card" role="status">
    <div className="feed-hidden-text">
      <i className={`fas ${state === "snoozed" ? "fa-bell-slash" : "fa-eye-slash"}`} aria-hidden="true"></i>
      {state === "snoozed" ? (
        <span>
          <b>Snoozed for 30 days.</b> You won't see posts from {firstName(author)} in your feed until then.
        </span>
      ) : (
        <span>
          <b>Post hidden.</b> You'll see fewer posts like this.
        </span>
      )}
    </div>
    <div className="feed-hidden-actions">
      <button type="button" onClick={onUndo} disabled={busy}>
        Undo
      </button>
      {state === "hidden" ? (
        <button type="button" onClick={onSnooze} disabled={busy}>
          Snooze {firstName(author)} for 30 days
        </button>
      ) : null}
    </div>
  </div>
);

/**
 * Feed controls for one post card.
 *
 *   const feed = usePostFeed(post, { isAuth, onAction: closeMenu });
 *   feed.reasonLine   under the post time
 *   feed.menuItems    <li>s for the three-dot menu of someone else's post
 *   feed.hiddenCard   shown in place of the card after "hide" or "snooze"
 *   feed.whyModal     the "Why am I seeing this?" dialog, when open
 *   feed.hide()       for the card's X button
 */
export const usePostFeed = (post, { isAuth = false, onAction } = {}) => {
  // null | "hidden" | "snoozed"
  const [state, setState] = useState(null);
  const [busy, setBusy] = useState(false);
  const [whyOpen, setWhyOpen] = useState(false);
  // A snooze started from a hidden card goes back to that card when undone.
  const hiddenFirstRef = useRef(false);
  const postId = post?._id;
  const author = post?.author;
  const authorId = author?._id;
  const context = post?.feedContext;

  const run = useCallback(async (body, { next, back }) => {
    setState(next);
    setBusy(true);
    try {
      const res = await sendFeedback(body);
      if (res?.status !== 200) throw new Error("Unexpected response");
      return true;
    } catch (error) {
      setState(back);
      showErrorToast(error?.response?.data?.message || "That didn't work. Check your connection and try again.");
      return false;
    } finally {
      setBusy(false);
    }
  }, []);

  const hide = useCallback(async () => {
    if (!postId) return;
    onAction?.();
    setWhyOpen(false);
    hiddenFirstRef.current = true;
    const done = await run({ postId, action: "hide" }, { next: "hidden", back: null });
    // So the post is not painted from the remembered feed on the next visit.
    if (done) CacheManager.removeCachedPost(postId);
  }, [onAction, postId, run]);

  const snooze = useCallback(async () => {
    if (!postId) return;
    onAction?.();
    setWhyOpen(false);
    const back = state;
    if (!back) hiddenFirstRef.current = false;
    const done = await run({ postId, action: "snooze" }, { next: "snoozed", back });
    if (done) CacheManager.removeCachedPost(postId);
  }, [onAction, postId, run, state]);

  const undo = useCallback(async () => {
    if (state === "snoozed") {
      await run(
        { action: "unsnooze", authorId },
        { next: hiddenFirstRef.current ? "hidden" : null, back: "snoozed" },
      );
      return;
    }
    hiddenFirstRef.current = false;
    await run({ postId, action: "undo" }, { next: null, back: "hidden" });
  }, [authorId, postId, run, state]);

  const showMore = useCallback(async () => {
    if (!postId) return;
    onAction?.();
    try {
      await sendFeedback({ postId, action: "more" });
      showSuccessToast("Got it. You'll see more posts like this.");
    } catch (error) {
      showErrorToast(error?.response?.data?.message || "That didn't work. Check your connection and try again.");
    }
  }, [onAction, postId]);

  const openWhy = useCallback(() => {
    onAction?.();
    setWhyOpen(true);
  }, [onAction]);
  const closeWhy = useCallback(() => setWhyOpen(false), []);

  const reasonLine = useMemo(
    () => (context?.reason ? <FeedReason reason={context.reason} /> : null),
    [context],
  );

  const name = firstName(author);
  const menuItems = useMemo(
    () =>
      isAuth ? null : (
        <>
          <li onClick={showMore}>Show more like this</li>
          <li onClick={hide}>Show fewer like this</li>
          <li onClick={snooze}>Snooze {name} for 30 days</li>
          {context ? <li onClick={openWhy}>Why am I seeing this?</li> : null}
        </>
      ),
    [context, hide, isAuth, name, openWhy, showMore, snooze],
  );

  return {
    isHidden: Boolean(state),
    hide,
    reasonLine,
    menuItems,
    hiddenCard: state ? (
      <HiddenCard state={state} author={author} busy={busy} onUndo={undo} onSnooze={snooze} />
    ) : null,
    whyModal: whyOpen ? <WhyModal post={post} onClose={closeWhy} onHide={hide} onSnooze={snooze} /> : null,
  };
};

export default usePostFeed;
