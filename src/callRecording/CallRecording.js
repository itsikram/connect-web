import React from "react";
import { createPortal } from "react-dom";
import { Link } from "react-router-dom";
import { formatCallDuration } from "../components/CallScreen/CallScreen";
import useCallRecording from "./useCallRecording";
import "./callRecording.css";

/*
 * Call recording on the call screen (a child of CallScreen, like the
 * captions): the Record button, the "Recording" badge both people see, the
 * "<name> wants to record this call" question, and short notices.
 *
 * The question and the badge are put straight on the page (over the call
 * screen, or over whatever page is open while the call is minimized).
 */
export default function CallRecording({ minimized = false, connected = true, ...options }) {
  const rec = useCallRecording(options);
  const recordingMine = rec.mine === "recording";
  const badgeOn = recordingMine || rec.theirs;
  const badgeText = recordingMine
    ? `Recording ${formatCallDuration(rec.elapsedMs / 1000)}`
    : `${rec.peer} is recording ${formatCallDuration(rec.theirElapsedMs / 1000)}`;

  const badge = badgeOn ? (
    <div className={`crec-badge${minimized ? " is-floating" : ""}`} role="status" aria-live="polite">
      <span className="crec-dot" aria-hidden="true" />
      <span>{badgeText}</span>
    </div>
  ) : null;

  let label = "Record";
  let onClick = rec.request;
  let icon = "fa-dot-circle";
  if (rec.mine === "asking") {
    label = `Asking ${rec.peer}… Cancel`;
    onClick = rec.cancel;
    icon = "fa-times";
  } else if (rec.mine === "starting") {
    label = "Starting…";
    onClick = undefined;
  } else if (recordingMine) {
    label = "Stop recording";
    onClick = rec.stop;
    icon = "fa-stop-circle";
  } else if (rec.mine === "saving") {
    label = "Saving…";
    onClick = undefined;
  }

  const question = rec.prompt ? (
    <div className="crec-ask-backdrop">
      <div className="crec-ask" role="alertdialog" aria-modal="true" aria-labelledby="crec-ask-title" aria-describedby="crec-ask-text">
        <div className="crec-ask-icon" aria-hidden="true">
          <i className="fas fa-phone-record" />
        </div>
        <h3 id="crec-ask-title">{`${rec.prompt.name || rec.peer} wants to record this call`}</h3>
        <p id="crec-ask-text">
          {rec.prompt.kind === "video"
            ? "Your voice and video will be saved on their device. You'll see a badge while it records."
            : "Your voice will be saved on their device. You'll see a badge while it records."}
        </p>
        <div className="crec-ask-actions">
          <button type="button" className="crec-btn" onClick={rec.decline}>Decline</button>
          <button type="button" className="crec-btn is-primary" onClick={rec.allow} autoFocus>Allow</button>
        </div>
      </div>
    </div>
  ) : null;

  const portal = typeof document !== "undefined" ? document.body : null;

  return (
    <>
      <div className="crec">
        {rec.notice && !minimized ? (
          <div className="crec-notice" role="status">
            <span>{rec.notice.text}</span>
            {rec.notice.link ? (
              <Link to={rec.notice.link} className="crec-notice-link" onClick={rec.dismissNotice}>
                View
              </Link>
            ) : null}
          </div>
        ) : null}
        <button
          type="button"
          className={`crec-toggle${recordingMine ? " is-recording" : ""}${rec.mine === "asking" ? " is-asking" : ""}`}
          onClick={onClick}
          disabled={!onClick || (!connected && rec.mine === "idle")}
          aria-pressed={recordingMine}
          title={rec.mine === "idle" ? `Record this call (${rec.peer} is asked first)` : label}
        >
          <i className={`fas ${icon}`} aria-hidden="true" />
          <span>{label}</span>
        </button>
      </div>
      {portal && badge ? createPortal(badge, portal) : null}
      {portal && question ? createPortal(question, portal) : null}
    </>
  );
}
