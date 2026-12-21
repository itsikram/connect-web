import React, { useCallback, useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import socket from "../common/socket";
import config from "../config/config.json";
import { createWalkieEngine, WALKIE_EVENTS } from "./walkieEngine";
import { WALKIE_OPEN_EVENT, linkLabel } from "./walkieOpen";
import { setWalkieActive } from "./walkieSession";
import { isCallBusy, onCallBusyChange, refuseIfCallBusy } from "../utils/callSession";
import { isMicBusy } from "../utils/micSession";
import { inviteAction, pageCanPlaySound, autoJoinDelayMs } from "./walkieAutoJoin";
import "./WalkieTalkie.css";

const avatarOf = (pic) => pic || config?.defaultProfile;
const onAvatarError = (e) => {
  if (config?.defaultProfile && e.currentTarget.src !== config.defaultProfile) {
    e.currentTarget.src = config.defaultProfile;
  }
};

const isTyping = (el) =>
  !!el && (el.tagName === "INPUT" || el.tagName === "TEXTAREA" || el.isContentEditable);

/**
 * Walkie-talkie for the whole web app: the floating push-to-talk panel and
 * the "X wants to talk" invite popup. Opened from the chat's call menu
 * (openWalkieTalkie) or by joining an invite.
 */
const WalkieTalkie = ({ myId }) => {
  const [session, setSession] = useState(null); // { peerId, peerName, peerPic }
  const [state, setState] = useState(null);
  const [minimized, setMinimized] = useState(false);
  const [invites, setInvites] = useState([]); // [{ channel, from, fromName, fromProfilePic }]
  const engineRef = useRef(null);
  const sessionRef = useRef(null);
  sessionRef.current = session;
  const invitesRef = useRef(invites);
  invitesRef.current = invites;
  // A call owns the microphone and speaker: no walkie-talkie during one.
  const [callBusy, setCallBusy] = useState(isCallBusy);

  const stop = useCallback(() => {
    const engine = engineRef.current;
    engineRef.current = null;
    if (engine) engine.leave();
    setSession(null);
    setState(null);
    setMinimized(false);
  }, []);

  // auto: joined by itself on an invite from someone the person joined with
  // before. It only listens, as a small pill; talking still needs a press.
  const start = useCallback(
    ({ peerId, peerName, peerPic, auto = false }) => {
      if (!peerId || String(peerId) === String(myId)) return;
      if (auto ? isCallBusy() : refuseIfCallBusy("Finish your call before using the walkie-talkie.")) return;
      if (sessionRef.current?.peerId === String(peerId)) {
        if (auto) return;
        setMinimized(false);
        engineRef.current?.adopt();
        engineRef.current?.unlockAudio();
        return;
      }
      if (auto && sessionRef.current) return;
      if (engineRef.current) engineRef.current.leave();
      const engine = createWalkieEngine({
        send: (event, payload) => socket.emit(event, payload),
        onState: (next) => {
          if (engineRef.current !== engine) return;
          if (next.status === "idle" && next.ended) {
            // It closed by itself: the other person left, or the server did
            // not let this device join by itself.
            engineRef.current = null;
            setSession(null);
            setState(null);
            setMinimized(false);
            return;
          }
          setState(next);
        },
        log: (...args) => console.debug("[walkie]", ...args),
      });
      engineRef.current = engine;
      // Opened by a click, so sound may start now.
      engine.unlockAudio();
      setSession({ peerId: String(peerId), peerName: peerName || "", peerPic: peerPic || "" });
      setMinimized(Boolean(auto));
      setInvites((prev) => prev.filter((i) => i.from !== String(peerId)));
      engine.join(peerId, { auto: Boolean(auto) });
    },
    [myId],
  );

  const startRef = useRef(start);
  startRef.current = start;

  // Socket events -> engine; invites -> join by itself, or the popup.
  useEffect(() => {
    const handlers = WALKIE_EVENTS.map((event) => {
      const fn = (payload) => engineRef.current?.handle(event, payload);
      socket.on(event, fn);
      return [event, fn];
    });
    const decide = (invite) =>
      inviteAction({
        from: invite.from,
        autoJoin: invite.autoJoin,
        sessionPeerId: sessionRef.current?.peerId,
        callBusy: isCallBusy(),
        micBusy: isMicBusy(),
        canPlaySound: pageCanPlaySound(),
        locked: false,
      });
    const ask = (invite) => setInvites((prev) => [...prev.filter((i) => i.from !== invite.from), invite]);
    const autoTimers = new Map(); // from -> timer of a join that waits a moment
    const onInvite = (invite) => {
      if (!invite?.from) return;
      const action = decide(invite);
      if (action === "ignore") return; // already talking with them
      if (action === "decline") {
        // In a call: the friend sees "can't talk right now" instead of waiting.
        socket.emit("walkie:decline", { to: invite.from });
        return;
      }
      if (action === "ask") {
        ask(invite);
        return;
      }
      const from = String(invite.from);
      if (autoTimers.has(from)) return;
      autoTimers.set(
        from,
        setTimeout(() => {
          autoTimers.delete(from);
          // Things may have changed while waiting (a call, a recording).
          const now = decide(invite);
          if (now === "join") {
            startRef.current({ peerId: from, peerName: invite.fromName, peerPic: invite.fromProfilePic, auto: true });
          } else if (now === "ask") ask(invite);
          else if (now === "decline") socket.emit("walkie:decline", { to: from });
        }, autoJoinDelayMs()),
      );
    };
    const onInviteCancel = ({ from } = {}) => {
      // They left, or another device of mine joined: nothing to join here.
      const timer = autoTimers.get(String(from));
      if (timer) clearTimeout(timer);
      autoTimers.delete(String(from));
      setInvites((prev) => prev.filter((i) => i.from !== String(from)));
    };
    const onConnect = () => engineRef.current?.rejoin();
    socket.on("walkie:invite", onInvite);
    socket.on("walkie:invite-cancel", onInviteCancel);
    socket.on("connect", onConnect);
    return () => {
      autoTimers.forEach((timer) => clearTimeout(timer));
      handlers.forEach(([event, fn]) => socket.off(event, fn));
      socket.off("walkie:invite", onInvite);
      socket.off("walkie:invite-cancel", onInviteCancel);
      socket.off("connect", onConnect);
    };
  }, []);

  // A call started (ringing, placed or answered): the walkie-talkie closes
  // at once, so the call has the microphone and speaker to itself, and the
  // people waiting for an answer are told.
  useEffect(
    () =>
      onCallBusyChange((busy) => {
        setCallBusy(Boolean(busy));
        if (!busy) return;
        stop();
        invitesRef.current.forEach((i) => socket.emit("walkie:decline", { to: i.from }));
        setInvites([]);
      }),
    [stop],
  );

  useEffect(() => {
    const onOpen = (event) => start(event.detail || {});
    window.addEventListener(WALKIE_OPEN_EVENT, onOpen);
    return () => window.removeEventListener(WALKIE_OPEN_EVENT, onOpen);
  }, [start]);

  // The AI agent stops listening while the panel is open.
  const inSession = Boolean(session);
  useEffect(() => {
    setWalkieActive(inSession);
    return () => setWalkieActive(false);
  }, [inSession]);

  // Leave the channel when the tab closes or the user signs out.
  useEffect(() => () => engineRef.current?.leave(), []);
  useEffect(() => {
    const onUnload = () => engineRef.current?.leave();
    window.addEventListener("pagehide", onUnload);
    return () => window.removeEventListener("pagehide", onUnload);
  }, []);

  // Hold Space to talk while the panel is open (not while typing).
  useEffect(() => {
    if (!session || minimized) return undefined;
    const down = (e) => {
      if (e.code !== "Space" || e.repeat || isTyping(document.activeElement)) return;
      e.preventDefault();
      engineRef.current?.pressTalk();
    };
    const up = (e) => {
      if (e.code !== "Space" || isTyping(document.activeElement)) return;
      e.preventDefault();
      engineRef.current?.releaseTalk();
    };
    const blur = () => engineRef.current?.releaseTalk();
    window.addEventListener("keydown", down);
    window.addEventListener("keyup", up);
    window.addEventListener("blur", blur);
    return () => {
      window.removeEventListener("keydown", down);
      window.removeEventListener("keyup", up);
      window.removeEventListener("blur", blur);
    };
  }, [session, minimized]);

  const press = useCallback((e) => {
    e.preventDefault();
    if (e.currentTarget.setPointerCapture && e.pointerId != null) {
      try {
        e.currentTarget.setPointerCapture(e.pointerId);
      } catch (_) {
        /* ignore */
      }
    }
    engineRef.current?.pressTalk();
  }, []);
  const release = useCallback((e) => {
    if (e) e.preventDefault();
    engineRef.current?.releaseTalk();
  }, []);

  const joinInvite = (invite) =>
    start({ peerId: invite.from, peerName: invite.fromName, peerPic: invite.fromProfilePic });
  const declineInvite = (invite) => {
    socket.emit("walkie:decline", { to: invite.from });
    setInvites((prev) => prev.filter((i) => i.from !== invite.from));
  };

  const name = session?.peerName || "your connect";
  const status = state?.status;
  const link = state?.peers?.[0]?.link;
  let statusText = "Connecting…";
  if (status === "error") statusText = state.error || "Walkie-talkie is not available.";
  else if (status === "waiting")
    statusText = state.declined
      ? `${name} can't talk right now.`
      : state.peerOnline
        ? `Waiting for ${name} to join…`
        : `${name} is offline. We'll let them know.`;
  else if (status === "ready") statusText = `Connected · ${linkLabel(link)}`;

  const talking = state?.talking;
  const canTalk = status === "ready" || status === "waiting";
  let buttonText = "Hold to talk";
  if (talking === "me") buttonText = "Talking…";
  else if (talking === "them") buttonText = `${name.split(" ")[0]} is talking`;
  else if (state?.requesting) buttonText = "…";

  const invite = callBusy ? null : invites[0];

  return createPortal(
    <>
      {invite && (
        <div className="wt-invite" role="alertdialog" aria-live="assertive" aria-labelledby="wt-invite-title">
          <img className="wt-avatar" src={avatarOf(invite.fromProfilePic)} alt="" onError={onAvatarError} />
          <div className="wt-invite-body">
            <p id="wt-invite-title" className="wt-invite-title">
              <i className="fas fa-walkie-talkie" aria-hidden="true" /> {invite.fromName || "Someone"}
            </p>
            <p className="wt-invite-text">wants to talk on walkie-talkie</p>
            <div className="wt-invite-actions">
              <button type="button" className="wt-btn wt-btn-primary" onClick={() => joinInvite(invite)}>
                Join
              </button>
              <button type="button" className="wt-btn" onClick={() => declineInvite(invite)}>
                Not now
              </button>
            </div>
          </div>
        </div>
      )}

      {session && minimized && (
        <button
          type="button"
          className={`wt-pill${talking === "them" ? " wt-pill-live" : ""}`}
          onClick={() => {
            engineRef.current?.unlockAudio();
            // Opened by the person: it now stays open like one they started.
            engineRef.current?.adopt();
            setMinimized(false);
          }}
          aria-label={`Open walkie-talkie with ${name}`}
        >
          <i className="fas fa-walkie-talkie" aria-hidden="true" />
          <span>{talking === "them" ? `${name.split(" ")[0]} is talking` : name}</span>
        </button>
      )}

      {session && !minimized && (
        <section className="wt-panel" aria-label={`Walkie-talkie with ${name}`}>
          <header className="wt-head">
            <img className="wt-avatar" src={avatarOf(session.peerPic)} alt="" onError={onAvatarError} />
            <div className="wt-head-text">
              <p className="wt-name">{name}</p>
              <p className={`wt-status wt-status-${status || "joining"}`} aria-live="polite">
                {statusText}
              </p>
            </div>
            <button type="button" className="wt-icon" onClick={() => setMinimized(true)} aria-label="Minimize">
              <i className="fas fa-minus" aria-hidden="true" />
            </button>
            <button type="button" className="wt-icon" onClick={stop} aria-label="Leave walkie-talkie">
              <i className="fas fa-times" aria-hidden="true" />
            </button>
          </header>

          <button
            type="button"
            className={`wt-ptt${talking === "me" ? " wt-ptt-me" : ""}${talking === "them" ? " wt-ptt-them" : ""}`}
            disabled={!canTalk}
            onPointerDown={press}
            onPointerUp={release}
            onPointerCancel={release}
            onLostPointerCapture={release}
            onContextMenu={(e) => e.preventDefault()}
            onKeyDown={(e) => {
              if ((e.key === "Enter") && !e.repeat) engineRef.current?.pressTalk();
            }}
            onKeyUp={(e) => {
              if (e.key === "Enter") engineRef.current?.releaseTalk();
            }}
            aria-pressed={talking === "me"}
          >
            <i className={`fas ${talking === "them" ? "fa-volume-up" : "fa-microphone"}`} aria-hidden="true" />
            <span>{buttonText}</span>
          </button>
          <p className="wt-hint">
            {state?.error && status !== "error" ? state.error : "Hold the button (or Space) and talk. Let go to listen."}
          </p>
          {typeof state?.autoJoin === "boolean" && (
            <label className="wt-auto">
              <span className="wt-auto-text">
                <span className="wt-auto-title">Auto join</span>
                <span className="wt-auto-help">
                  {state.autoJoin
                    ? `Joins by itself when ${name.split(" ")[0]} starts. You only talk when you hold the button.`
                    : `You are asked each time ${name.split(" ")[0]} wants to talk.`}
                </span>
              </span>
              <input
                type="checkbox"
                role="switch"
                className="wt-switch"
                checked={state.autoJoin}
                onChange={(e) => engineRef.current?.setAutoJoin(e.target.checked)}
                aria-label={`Auto join with ${name}`}
              />
            </label>
          )}
        </section>
      )}
    </>,
    document.body,
  );
};

export default WalkieTalkie;
