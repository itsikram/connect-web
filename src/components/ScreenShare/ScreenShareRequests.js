import React, { useCallback, useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import socket from "../../common/socket";
import config from "../../config/config.json";
import { showInfoToast, showSuccessToast } from "../../utils/toastUtils";
import {
  SCREEN_SHARE_EVENTS,
  SCREEN_SHARE_UNSUPPORTED_MESSAGE,
  canShareScreen,
  expectScreenShareCall,
  findScreenShareCallWith,
  rememberRequestedName,
  requestedNameOf,
} from "../../rtc/screenShare";
import { shareScreenWith } from "../../rtc/shareScreenWith";
import "./ScreenShareRequests.css";

/**
 * "Request screen share", both directions, for the whole app:
 *  - asking: sends the request (from the call screen or the chat menu),
 *    shows "Waiting for X…" with Cancel, then "declined" / "no answer";
 *  - being asked: a popup "X is asking you to share your screen" with
 *    Accept (opens the screen picker and shares into the call with X,
 *    starting one if needed) and Decline.
 */
const ScreenShareRequests = ({ myId }) => {
  // Requests I received, oldest first; the first one is on screen.
  const [incoming, setIncoming] = useState([]);
  // Requests I sent and am waiting on: peerId -> { peerId, name, pic, requestId }
  const [outgoing, setOutgoing] = useState({});
  const outgoingRef = useRef(outgoing);
  outgoingRef.current = outgoing;
  const supported = canShareScreen();

  const removeOutgoing = useCallback((peerId) => {
    setOutgoing((prev) => {
      if (!prev[peerId]) return prev;
      const next = { ...prev };
      delete next[peerId];
      return next;
    });
  }, []);

  // Asking someone (window event from the call screen / chat menu).
  useEffect(() => {
    const onRequest = (event) => {
      const { peerId, peerName, peerPic, channelName } = event.detail || {};
      if (!peerId) return;
      if (outgoingRef.current[peerId]) {
        showInfoToast(`You already asked ${peerName || "them"}. Waiting for an answer…`, {
          toastId: `screen-share-wait-${peerId}`,
        });
        return;
      }
      rememberRequestedName(peerId, peerName);
      setOutgoing((prev) => ({
        ...prev,
        [peerId]: { peerId, name: peerName || "", pic: peerPic || "", requestId: null },
      }));
      socket.emit("screen-share-request", { to: String(peerId), channelName: channelName || undefined });
    };
    window.addEventListener(SCREEN_SHARE_EVENTS.REQUEST, onRequest);
    return () => window.removeEventListener(SCREEN_SHARE_EVENTS.REQUEST, onRequest);
  }, []);

  useEffect(() => {
    const nameOf = (peerId) =>
      outgoingRef.current[peerId]?.name || requestedNameOf(peerId) || "They";

    const onStatus = ({ to, requestId, status } = {}) => {
      if (!to) return;
      const peerId = String(to);
      if (status === "sent") {
        // Also reaches my other devices: show the wait there too.
        setOutgoing((prev) => ({
          ...prev,
          [peerId]: { ...(prev[peerId] || { peerId, name: requestedNameOf(peerId), pic: "" }), requestId },
        }));
      } else if (status === "pending") {
        setOutgoing((prev) => ({
          ...prev,
          [peerId]: { ...(prev[peerId] || { peerId, name: requestedNameOf(peerId), pic: "" }), requestId },
        }));
        showInfoToast(`You already asked ${nameOf(peerId)}. Waiting for an answer…`, {
          toastId: `screen-share-wait-${peerId}`,
        });
      } else if (status === "offline") {
        showInfoToast(`${nameOf(peerId)} isn't online right now.`, { toastId: `screen-share-offline-${peerId}` });
        removeOutgoing(peerId);
      } else {
        removeOutgoing(peerId);
      }
    };

    const onResponse = ({ from, status } = {}) => {
      if (!from) return;
      const peerId = String(from);
      if (!outgoingRef.current[peerId]) return; // I did not ask
      const name = nameOf(peerId);
      removeOutgoing(peerId);
      if (status === "accepted") {
        // Their call (if we are not in one already) is answered for me.
        if (!findScreenShareCallWith(peerId)) expectScreenShareCall(peerId);
        showSuccessToast(`${name} accepted. Their screen will appear shortly.`, {
          toastId: `screen-share-answer-${peerId}`,
        });
      } else if (status === "declined") {
        showInfoToast(`Request declined. ${name} didn't share their screen.`, {
          toastId: `screen-share-answer-${peerId}`,
        });
      } else if (status === "timeout") {
        showInfoToast(`${name} didn't answer your screen share request.`, {
          toastId: `screen-share-answer-${peerId}`,
        });
      }
    };

    const onIncomingRequest = (req = {}) => {
      if (!req.requestId || !req.from) return;
      setIncoming((prev) => {
        // One popup per person: a newer request replaces theirs.
        const rest = prev.filter((r) => r.requestId !== req.requestId && r.from !== req.from);
        // Expiry by this device's clock (the server's may differ).
        const ttl = req.expiresAt ? Math.max(5000, Math.min(120000, req.expiresAt - Date.now())) : 30000;
        return [...rest, { ...req, localExpiresAt: Date.now() + Math.max(ttl, 30000) + 2000 }];
      });
    };

    const onCancelled = ({ requestId } = {}) => {
      if (!requestId) return;
      setIncoming((prev) => prev.filter((r) => r.requestId !== requestId));
    };

    socket.on("screen-share-request-status", onStatus);
    socket.on("screen-share-request-response", onResponse);
    socket.on("screen-share-request", onIncomingRequest);
    socket.on("screen-share-request-cancelled", onCancelled);
    return () => {
      socket.off("screen-share-request-status", onStatus);
      socket.off("screen-share-request-response", onResponse);
      socket.off("screen-share-request", onIncomingRequest);
      socket.off("screen-share-request-cancelled", onCancelled);
    };
  }, [removeOutgoing]);

  // Drop a popup whose request expired while nobody was looking (the
  // server's cancel can be missed while offline).
  useEffect(() => {
    if (!incoming.length) return undefined;
    const timer = setInterval(() => {
      const now = Date.now();
      setIncoming((prev) => prev.filter((r) => r.localExpiresAt > now));
    }, 2000);
    return () => clearInterval(timer);
  }, [incoming.length]);

  const current = incoming[0] || null;

  const respond = (req, accepted, reason) => {
    socket.emit("screen-share-response", {
      to: String(req.from),
      requestId: req.requestId,
      accepted,
      ...(reason ? { reason } : {}),
    });
    setIncoming((prev) => prev.filter((r) => r.requestId !== req.requestId));
  };

  const accept = () => {
    if (!current) return;
    if (!supported) {
      showInfoToast(SCREEN_SHARE_UNSUPPORTED_MESSAGE, { toastId: "screen-share-unsupported" });
      return;
    }
    const req = current;
    // Opens the picker inside this click; shares into the call with them,
    // or calls them and shares once it connects.
    shareScreenWith({
      myId,
      peerId: req.from,
      peerName: req.fromName,
      peerPic: req.fromProfilePic,
    });
    respond(req, true);
  };

  const decline = () => {
    if (!current) return;
    respond(current, false, supported ? undefined : "unsupported");
  };

  const cancelOutgoing = (peerId) => {
    const entry = outgoingRef.current[peerId];
    socket.emit("screen-share-request-cancel", {
      to: String(peerId),
      ...(entry?.requestId ? { requestId: entry.requestId } : {}),
    });
    removeOutgoing(peerId);
  };

  const waiting = Object.values(outgoing);
  if (!current && !waiting.length) return null;
  if (typeof document === "undefined") return null;

  return createPortal(
    <div className="ssr-layer">
      {waiting.map((w) => (
        <div key={w.peerId} className="ssr-waiting" role="status">
          <span className="ssr-spinner" aria-hidden="true" />
          <span className="ssr-waiting-text">
            Waiting for {w.name || "them"} to share their screen…
          </span>
          <button type="button" className="ssr-link" onClick={() => cancelOutgoing(w.peerId)}>
            Cancel
          </button>
        </div>
      ))}
      {current && (
        <div
          className="ssr-popup"
          role="alertdialog"
          aria-live="assertive"
          aria-labelledby="ssr-title"
        >
          <img
            className="ssr-avatar"
            src={current.fromProfilePic || config?.defaultProfile}
            alt=""
            onError={(e) => {
              if (config?.defaultProfile && e.currentTarget.src !== config.defaultProfile) {
                e.currentTarget.src = config.defaultProfile;
              }
            }}
          />
          <div className="ssr-body">
            <p id="ssr-title" className="ssr-title">
              <strong>{current.fromName || "Someone"}</strong> is asking you to share your screen
            </p>
            {!supported && <p className="ssr-note">{SCREEN_SHARE_UNSUPPORTED_MESSAGE}</p>}
            <div className="ssr-actions">
              <button type="button" className="ssr-btn ssr-decline" onClick={decline}>
                Decline
              </button>
              <button
                type="button"
                className="ssr-btn ssr-accept"
                onClick={accept}
                disabled={!supported}
                title={supported ? "Choose what to share" : SCREEN_SHARE_UNSUPPORTED_MESSAGE}
              >
                Accept
              </button>
            </div>
          </div>
        </div>
      )}
    </div>,
    document.body,
  );
};

export default ScreenShareRequests;
