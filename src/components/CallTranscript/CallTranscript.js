import React, { useEffect, useRef, useState } from "react";
import socket from "../../common/socket";
import { createCallCaptions } from "./callCaptions";

// Finished sentences kept on screen (plus the one being spoken).
const MAX_LINES = 3;
// Personal choice, kept per account (utils/accountData.js).
const PREF_KEY = "connectCallCaptions";
const NOTICE_MS = 4000;

const readPref = () => {
  try {
    return localStorage.getItem(PREF_KEY) === "1";
  } catch {
    return false;
  }
};

const writePref = (on) => {
  try {
    if (on) localStorage.setItem(PREF_KEY, "1");
    else localStorage.removeItem(PREF_KEY);
  } catch {
    /* ignore */
  }
};

const firstName = (name) => String(name || "").trim().split(/\s+/)[0] || "";

/**
 * Live captions in a call: what the other person says, as text.
 *
 * Their words are read from the call audio this device already plays (see
 * callCaptions.js), so turning captions on needs nothing from them and opens
 * no second microphone. Older Connect versions sent their own words as
 * "call-transcript" when their user turned captions on; those still show
 * while captions are off here (while on, the same words would come twice).
 */
export default function CallTranscript({
  enabled,
  channelName,
  myId,
  peerName,
  getClient,
  isScreenUser,
}) {
  const [on, setOn] = useState(readPref);
  const [status, setStatus] = useState("off");
  const [lines, setLines] = useState([]);
  const [interim, setInterim] = useState("");
  const [notice, setNotice] = useState("");
  const sequenceRef = useRef(0);
  const getClientRef = useRef(getClient);
  const isScreenUserRef = useRef(isScreenUser);
  getClientRef.current = getClient;
  isScreenUserRef.current = isScreenUser;

  const speaker = firstName(peerName) || "Them";
  const active = Boolean(enabled && channelName);

  const addLine = (text) => {
    const value = String(text || "").trim();
    if (!value) return;
    setInterim("");
    setLines((previous) =>
      [...previous, { id: `${Date.now()}-${sequenceRef.current++}`, text: value }].slice(-MAX_LINES),
    );
  };

  useEffect(() => {
    setLines([]);
    setInterim("");
  }, [channelName]);

  useEffect(() => {
    if (!notice) return undefined;
    const timer = setTimeout(() => setNotice(""), NOTICE_MS);
    return () => clearTimeout(timer);
  }, [notice]);

  // Captions from this device.
  useEffect(() => {
    if (!active || !on) return undefined;
    const captions = createCallCaptions({
      getClient: () => getClientRef.current?.(),
      isScreenUser: (user) => Boolean(isScreenUserRef.current?.(user)),
      onPartial: (text) => setInterim(text),
      onFinal: addLine,
      onStatus: (next) => {
        setStatus(next);
        if (next === "failed") {
          setOn(false);
          setNotice("Captions are not available right now");
        }
      },
    });
    captions.start();
    return () => {
      captions.stop();
      setStatus("off");
      setInterim("");
    };
  }, [active, on, channelName]);

  // Captions an older Connect version sends of its own speech.
  useEffect(() => {
    if (!active || on) return undefined;
    const onTranscript = (payload) => {
      if (String(payload?.channelName || "") !== String(channelName)) return;
      if (String(payload?.senderId || "") === String(myId)) return;
      if (payload.isFinal) addLine(payload.text);
      else setInterim(String(payload.text || "").trim());
    };
    socket.on("call-transcript", onTranscript);
    return () => socket.off("call-transcript", onTranscript);
  }, [active, on, channelName, myId]);

  if (!active) return null;

  const toggle = () => {
    const next = !on;
    writePref(next);
    setOn(next);
    setNotice("");
    if (!next) {
      setLines([]);
      setInterim("");
    }
  };

  const waiting = on && !lines.length && !interim;
  const hint = !on
    ? ""
    : status === "reconnecting"
      ? "Captions reconnecting…"
      : status === "connecting" || status === "off"
        ? "Starting captions…"
        : `Captions will appear when ${speaker} speaks`;
  const showPanel = lines.length > 0 || Boolean(interim) || waiting || Boolean(notice);

  return (
    <div className="call-transcript">
      {showPanel ? (
        <div className="call-transcript-panel" role="log" aria-live="polite" aria-label="Live captions">
          {lines.map((line) => (
            <div className="call-transcript-line" key={line.id}>
              <strong>{speaker}: </strong>
              {line.text}
            </div>
          ))}
          {interim ? (
            <div className="call-transcript-line is-interim">
              <strong>{speaker}: </strong>
              {interim}
            </div>
          ) : null}
          {waiting && !notice ? <div className="call-transcript-hint">{hint}</div> : null}
          {notice ? <div className="call-transcript-hint">{notice}</div> : null}
        </div>
      ) : null}
      <button
        type="button"
        className={`call-transcript-toggle${on ? " is-active" : ""}`}
        onClick={toggle}
        aria-pressed={on}
        title={on ? "Turn captions off" : `Show what ${speaker} says as text`}
      >
        <i className="fas fa-closed-captioning" aria-hidden="true" />
        <span>{on ? "Captions on" : "Captions"}</span>
      </button>
    </div>
  );
}
