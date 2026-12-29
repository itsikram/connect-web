import React, { useCallback, useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import api from "../../api/api";
import { copyText } from "../../utils/messageCopy";
import { showErrorToast } from "../../utils/toastUtils";
import { requireDeviceUnlock } from "../../utils/deviceUnlock";
import { PROFILE_IMG_REFERRER_POLICY, sanitizeProfileImageUrl } from "../../utils/profileImage";
import { formatReadTime, secureReadMs } from "../../utils/secureReadTime";
import config from "../../config/config.json";
import "./SecureMessage.css";

// Reading two secure messages back to back needs one unlock.
const UNLOCK_REUSE_MS = 30 * 1000;

export const SECURE_MESSAGE_TYPE = "secure";
export const SECURE_PLACEHOLDER = "🔒 Secure message";

export const isSecureMessage = (msg) => msg?.messageType === SECURE_MESSAGE_TYPE;

// "sealed" | "opened" | "expired" (a sealed one past its expiry is expired).
export const secureStateOf = (msg) => {
  const secure = msg?.secure || {};
  if (secure.state === "opened" || secure.openedAt) return "opened";
  if (secure.state === "expired") return "expired";
  const expiresAt = secure.expiresAt ? new Date(secure.expiresAt).getTime() : 0;
  if (expiresAt && expiresAt <= Date.now()) return "expired";
  return "sealed";
};

const timeLeftLabel = (expiresAt) => {
  const ms = new Date(expiresAt || 0).getTime() - Date.now();
  if (!Number.isFinite(ms) || ms <= 0) return "";
  const hours = Math.floor(ms / 3600000);
  if (hours >= 1) return `Expires in ${hours}h`;
  const minutes = Math.max(1, Math.floor(ms / 60000));
  return `Expires in ${minutes}m`;
};

// Away from the page for this long, the message vanishes unread.
const HIDDEN_LIMIT_MS = 60 * 1000;
// A photo that takes longer than this to load counts as failed.
const PHOTO_LOAD_LIMIT_MS = 30 * 1000;
const TICK_MS = 200;
// "Copied" and errors take the place of the hint for this long.
const NOTICE_MS = 3000;
// From here on the countdown turns amber.
const LAST_CALL_MS = 5000;
// Short messages are shown in larger type.
const SHORT_TEXT = 80;

const RING_RADIUS = 20;
const RING_LENGTH = 2 * Math.PI * RING_RADIUS;

const isImageUrl = (url) =>
  /\.(png|jpe?g|gif|webp|heic|heif|bmp|svg)(\?|$)|\/image\/upload\//i.test(String(url || ""));

/**
 * Full-screen viewer. The content only lives in this component's state: it is
 * never written to the message list, Redux or any cache.
 *
 * It stays open for as long as the message takes to read (secureReadMs), and
 * only time the message can actually be read counts: not while a photo is
 * loading, nor while the page is in the background. Pressing and holding
 * anywhere stops the time as well.
 *
 * onUnlock and onKeep ("see again later") are async; when one fails, its error
 * message is shown and the time goes on.
 */
export const SecureMessageViewer = ({ content, senderName, senderPic, onClose, onUnlock, onKeep }) => {
  const text = content?.text || "";
  const attachment = content?.attachment || "";
  const photo = attachment && isImageUrl(attachment) ? attachment : "";

  const [total] = useState(() => secureReadMs(content));
  const [leftMs, setLeftMs] = useState(total);
  const [photoState, setPhotoState] = useState(photo ? "loading" : "ready");
  const [obscured, setObscured] = useState(
    typeof document !== "undefined" && document.visibilityState !== "visible",
  );

  const [holding, setHolding] = useState(false);
  const [busy, setBusy] = useState("");
  const [notice, setNotice] = useState(null);

  // Pressed and held, or waiting for the server.
  const stoppedRef = useRef(false);
  stoppedRef.current = holding || Boolean(busy);
  const cardRef = useRef(null);
  const bodyRef = useRef(null);
  const revealRef = useRef(null);
  const loadingRef = useRef(false);
  loadingRef.current = photoState === "loading";
  const closeRef = useRef(onClose);
  closeRef.current = onClose;

  useEffect(() => {
    let last = Date.now();
    let away = document.visibilityState !== "visible";
    let read = 0;
    let hidden = 0;
    let loading = 0;

    const tick = () => {
      const now = Date.now();
      const step = Math.max(0, now - last);
      last = now;
      if (away) {
        hidden += step;
      } else if (loadingRef.current) {
        loading += step;
        if (loading >= PHOTO_LOAD_LIMIT_MS) {
          loading = 0;
          setPhotoState("failed");
        }
      } else if (!stoppedRef.current) {
        read += step;
        setLeftMs(Math.max(0, total - read));
      }
      if (read >= total || hidden >= HIDDEN_LIMIT_MS) {
        window.clearInterval(timer);
        closeRef.current?.();
      }
    };
    const timer = window.setInterval(tick, TICK_MS);

    // Hide the content whenever the tab / window is not in front (switching
    // apps, screen-capture pickers, alt-tab). The time up to this moment is
    // counted first, because browsers slow or stop timers in the background.
    const setAway = (next) => {
      tick();
      away = next;
      setObscured(next);
    };
    const hide = () => setAway(true);
    const sync = () => setAway(document.visibilityState !== "visible" || !document.hasFocus());
    revealRef.current = sync;

    const onKeyDown = (event) => {
      if (event.key === "Escape") closeRef.current?.();
      if (event.key === "PrintScreen") hide();
      if (event.key === "Tab") {
        // Keep the keyboard inside the popup.
        const stops = Array.from(cardRef.current?.querySelectorAll("button, a[href]") || []);
        if (!stops.length) return;
        const at = stops.indexOf(document.activeElement);
        const next = event.shiftKey ? (at <= 0 ? stops.length - 1 : at - 1) : (at + 1) % stops.length;
        event.preventDefault();
        stops[next].focus();
      }
    };
    const onKeyUp = (event) => {
      if (event.key === "PrintScreen") hide();
    };
    window.addEventListener("blur", hide);
    window.addEventListener("focus", sync);
    document.addEventListener("visibilitychange", sync);
    window.addEventListener("keydown", onKeyDown);
    window.addEventListener("keyup", onKeyUp);
    return () => {
      window.clearInterval(timer);
      window.removeEventListener("blur", hide);
      window.removeEventListener("focus", sync);
      document.removeEventListener("visibilitychange", sync);
      window.removeEventListener("keydown", onKeyDown);
      window.removeEventListener("keyup", onKeyUp);
    };
  }, [total]);

  // Letting go counts wherever it happens. Touch events and not pointer events:
  // those end as soon as the finger scrolls the message.
  useEffect(() => {
    if (!holding) return undefined;
    const release = () => setHolding(false);
    const events = ["mouseup", "touchend", "touchcancel", "blur"];
    events.forEach((name) => window.addEventListener(name, release));
    return () => events.forEach((name) => window.removeEventListener(name, release));
  }, [holding]);

  const hold = (event) => {
    if (event.button || event.target.closest("button, a")) return;
    setHolding(true);
  };

  useEffect(() => {
    if (!notice) return undefined;
    const timer = window.setTimeout(() => setNotice(null), NOTICE_MS);
    return () => window.clearTimeout(timer);
  }, [notice]);

  const copy = async () => {
    const copied = await copyText(text);
    setNotice({ copied, text: copied ? "Copied" : "Couldn't copy" });
  };

  const run = async (name, action) => {
    if (busy) return;
    setBusy(name);
    setNotice(null);
    try {
      await action();
    } catch (error) {
      setNotice({ text: error?.message || "Something went wrong" });
    } finally {
      setBusy("");
    }
  };

  // Move the keyboard (and a phone's on-screen keyboard) away from the
  // composer; the arrow keys then scroll a long message.
  useEffect(() => {
    const before = document.activeElement;
    bodyRef.current?.focus({ preventScroll: true });
    return () => before?.isConnected && before.focus?.({ preventScroll: true });
  }, []);

  // A long message must not let the phone's screen switch itself off. The
  // browser drops the lock when the page is hidden, so ask again on return.
  useEffect(() => {
    if (obscured || !navigator.wakeLock?.request) return undefined;
    let lock = null;
    let done = false;
    navigator.wakeLock
      .request("screen")
      .then((granted) => {
        if (done) granted.release().catch(() => {});
        else lock = granted;
      })
      .catch(() => {});
    return () => {
      done = true;
      lock?.release().catch(() => {});
    };
  }, [obscured]);

  const loading = photoState === "loading";
  const paused = obscured || loading || holding || Boolean(busy);
  const lastCall = !paused && leftMs <= LAST_CALL_MS;
  let note = "Press and hold to pause";
  if (obscured) note = "Paused while hidden";
  else if (notice) note = notice.text;
  else if (loading) note = "Time starts when the photo loads";
  else if (holding) note = "Paused";

  const actions = [
    text && { name: "copy", label: "Copy text", icon: notice?.copied ? "fa-check" : "fa-copy", onClick: copy },
    onUnlock && {
      name: "unlock",
      label: "Unlock: turn it into a normal message",
      icon: "fa-lock-open",
      onClick: () => run("unlock", onUnlock),
    },
    onKeep && {
      name: "keep",
      label: "See again later",
      icon: "fa-history",
      onClick: () => run("keep", onKeep),
    },
  ].filter(Boolean);

  return createPortal(
    <div
      className="secure-viewer-backdrop"
      onMouseDown={hold}
      onTouchStart={hold}
      onContextMenu={(e) => e.preventDefault()}
      // React sends clicks in a portal to the message bubble behind it.
      onClick={(e) => e.stopPropagation()}
    >
      <div
        ref={cardRef}
        className="secure-viewer-card"
        role="dialog"
        aria-modal="true"
        aria-label={senderName ? `Secure message from ${senderName}` : "Secure message"}
      >
        <div className="secure-viewer-head">
          <span className="secure-viewer-avatar" aria-hidden="true">
            <img
              src={sanitizeProfileImageUrl(senderPic, 96) || config.defaultProfile}
              alt=""
              referrerPolicy={PROFILE_IMG_REFERRER_POLICY}
              draggable={false}
              onError={(e) => {
                if (!e.currentTarget.src.endsWith(config.defaultProfile)) {
                  e.currentTarget.src = config.defaultProfile;
                }
              }}
            />
            <i className="fas fa-lock"></i>
          </span>
          <div className="secure-viewer-who">
            <strong>{senderName || "Secure message"}</strong>
            {senderName ? <span>Secure message</span> : null}
          </div>
        </div>

        <div
          ref={bodyRef}
          tabIndex={-1}
          className={`secure-viewer-body${obscured ? " is-obscured" : ""}`}
        >
          <div className="secure-viewer-content">
            {photo ? (
              <div className={`secure-viewer-photo is-${photoState}`}>
                {photoState === "failed" ? (
                  <>
                    <span>The photo didn't load.</span>
                    <button type="button" onClick={() => setPhotoState("loading")}>
                      Try again
                    </button>
                  </>
                ) : (
                  <img
                    src={photo}
                    alt="Secure attachment"
                    draggable={false}
                    onLoad={() => setPhotoState("ready")}
                    onError={() => setPhotoState("failed")}
                  />
                )}
                {loading ? <i className="fas fa-spinner fa-spin" aria-hidden="true"></i> : null}
              </div>
            ) : null}
            {attachment && !photo ? (
              <a className="secure-viewer-file" href={attachment} target="_blank" rel="noreferrer">
                <i className="fas fa-file" aria-hidden="true"></i> Open attachment
              </a>
            ) : null}
            {text ? (
              <p
                dir="auto"
                className={`secure-viewer-text${!attachment && text.length <= SHORT_TEXT ? " is-short" : ""}`}
              >
                {text}
              </p>
            ) : null}
          </div>
          {obscured ? (
            <button type="button" className="secure-viewer-shield" onClick={() => revealRef.current?.()}>
              <i className="fas fa-eye-slash" aria-hidden="true"></i>
              Hidden for privacy. Tap to show.
            </button>
          ) : null}
        </div>

        <p className="secure-viewer-note" role="status">
          {note}
        </p>
        <div className={`secure-viewer-foot${lastCall ? " is-last-call" : ""}`}>
          <span className="secure-viewer-ring" role="timer" aria-label={`${formatReadTime(leftMs)} left to read`}>
            <svg viewBox="0 0 44 44" aria-hidden="true">
              <circle cx="22" cy="22" r={RING_RADIUS} />
              <circle
                className="secure-viewer-ring-left"
                cx="22"
                cy="22"
                r={RING_RADIUS}
                strokeDasharray={RING_LENGTH}
                strokeDashoffset={RING_LENGTH * (1 - leftMs / total)}
              />
            </svg>
            {holding ? (
              <i className="fas fa-pause" aria-hidden="true"></i>
            ) : (
              <span aria-hidden="true">{formatReadTime(leftMs)}</span>
            )}
          </span>
          {actions.map(({ name, label, icon, onClick }) => (
            <button
              key={name}
              type="button"
              className="secure-viewer-action"
              title={label}
              aria-label={label}
              disabled={Boolean(busy) || obscured}
              onClick={onClick}
            >
              <i className={`fas ${busy === name ? "fa-spinner fa-spin" : icon}`} aria-hidden="true"></i>
            </button>
          ))}
          <button type="button" className="secure-viewer-done" onClick={onClose}>
            Done
          </button>
        </div>
      </div>
    </div>,
    document.body,
  );
};

/** The bubble content for a secure message (both sides). */
export const SecureMessageBubble = ({ msg, isMine, senderName, senderPic, onStateChange, onUnlocked }) => {
  const [opening, setOpening] = useState(false);
  const [content, setContent] = useState(null);
  const [, forceTick] = useState(0);
  const state = secureStateOf(msg);

  // Re-render once a minute so "Expires in" and expiry stay current.
  useEffect(() => {
    if (state !== "sealed") return undefined;
    const timer = window.setInterval(() => forceTick((n) => n + 1), 60000);
    return () => window.clearInterval(timer);
  }, [state]);

  const markState = useCallback(
    (nextState, openedAt = null) => onStateChange?.(msg._id, nextState, openedAt),
    [msg._id, onStateChange],
  );

  const open = async () => {
    if (opening || isMine || state !== "sealed" || msg.isOptimistic) return;
    setOpening(true);
    try {
      // The device's own lock (Windows Hello, Touch ID, fingerprint, PIN)
      // comes first, so a borrowed or unattended device can't open it.
      await requireDeviceUnlock({ reuseWithinMs: UNLOCK_REUSE_MS });
    } catch (error) {
      if (error?.code !== "cancelled") {
        showErrorToast(error?.message || "Couldn't verify it's you on this device");
      }
      setOpening(false);
      return;
    }
    try {
      const { data } = await api.post("/message/secure/open", { messageId: msg._id });
      setContent(data?.content || { text: "" });
    } catch (error) {
      const serverState = error?.response?.data?.state;
      if (serverState === "opened" || serverState === "expired") markState(serverState);
      showErrorToast(error?.response?.data?.message || "Couldn't open this secure message");
    } finally {
      setOpening(false);
    }
  };

  // The popup is gone: so is the message, here and on the server. (If this
  // request is lost, the server wipes it by itself a little later.)
  const vanish = () => {
    markState("opened", new Date().toISOString());
    api.post("/message/secure/finish", { messageId: msg._id }).catch(() => {});
  };

  // Unlock or "see again later". Closing the popup meanwhile leaves the message
  // to this request: it vanishes only if the request fails.
  const actionRef = useRef(null);
  const act = async (name, onDone) => {
    const action = { closed: false };
    actionRef.current = action;
    try {
      const { data } = await api.post(`/message/secure/${name}`, { messageId: msg._id });
      setContent(null);
      onDone(data);
    } catch (error) {
      if (action.closed) vanish();
      throw new Error(error?.response?.data?.message || "That didn't work. Please try again.");
    } finally {
      actionRef.current = null;
    }
  };
  const unlock = () => act("unlock", (data) => onUnlocked?.(data));
  const keep = () => act("keep", (data) => onStateChange?.(msg._id, "sealed", null, data.expiresAt));

  const closeViewer = () => {
    setContent(null);
    if (actionRef.current) actionRef.current.closed = true;
    else vanish();
  };

  const kept = Boolean(msg.secure?.kept);

  let icon = "fa-lock";
  let title = SECURE_PLACEHOLDER.replace("🔒 ", "");
  let detail = "";
  if (msg.isOptimistic) {
    detail = msg.sendFailed ? "Not sent" : "Sending securely…";
  } else if (state === "opened") {
    icon = "fa-lock-open";
    detail = isMine ? "Opened" : "Opened · this message has vanished";
  } else if (state === "expired") {
    icon = "fa-hourglass-end";
    detail = "Expired";
    if (isMine) detail = kept ? "Opened" : "Expired before it was opened";
  } else if (kept) {
    detail = isMine
      ? "Opened · kept to see again"
      : `Kept to see again · ${timeLeftLabel(msg.secure.expiresAt)}`;
  } else if (isMine) {
    detail = `Not opened yet · ${timeLeftLabel(msg.secure?.expiresAt) || "vanishes after it's read"}`;
  } else {
    detail = `Vanishes after reading${
      msg.secure?.expiresAt ? ` · ${timeLeftLabel(msg.secure.expiresAt)}` : ""
    }`;
  }

  const canOpen = !isMine && state === "sealed" && !msg.isOptimistic;

  return (
    <>
      <button
        type="button"
        className={`secure-bubble is-${state}${canOpen ? " can-open" : ""}${isMine ? " is-mine" : ""}`}
        onClick={canOpen ? open : undefined}
        disabled={!canOpen || opening}
        aria-label={canOpen ? "Open secure message" : `Secure message, ${detail}`}
      >
        <span className="secure-bubble-icon" aria-hidden="true">
          <i className={`fas ${opening ? "fa-spinner fa-spin" : icon}`}></i>
        </span>
        <span className="secure-bubble-copy">
          <span className="secure-bubble-title">{title}</span>
          <span className="secure-bubble-detail">{detail}</span>
        </span>
        {canOpen ? (
          <span className="secure-bubble-cta" aria-hidden="true">
            View
          </span>
        ) : null}
      </button>
      {content ? (
        <SecureMessageViewer
          content={content}
          senderName={senderName}
          senderPic={senderPic}
          onClose={closeViewer}
          onUnlock={unlock}
          onKeep={keep}
        />
      ) : null}
    </>
  );
};
