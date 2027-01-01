import React, { Suspense, lazy, useCallback, useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { useNavigate } from "react-router-dom";
import api from "../../api/api";
import { capturePage, pictureFrom, REPORTER_ATTRIBUTE } from "../../bugReport/capturePage";
import { pageInfo, watchErrors } from "../../bugReport/pageInfo";
import { newReportId, newShotKey, videoKey } from "../../bugReport/reportStore";
import { clock } from "../../bugReport/reportText";
import {
  REPORT_REQUEST,
  buttonPlace,
  checkBugAccess,
  keepButtonPlace,
  setReporterAccount,
  useReporterState,
} from "../../bugReport/reporterState";
import { canRecordScreen, startScreenRecording } from "../../bugReport/screenRecorder";
import { showErrorToast } from "../../utils/toastUtils";
import "./BugReporter.css";

const BugReportEditor = lazy(() => import("./BugReportEditor"));

/*
 * The bug button: a small menu on every page (picture of the page, video of the
 * screen, a written note, the list) for the people chosen in the admin panel,
 * until they hide it in Menu > Bug reports. Alt+Shift+R takes the picture at once.
 */

const DRAG_PX = 6;
const SIZE = 48;

const isLocked = () => document.documentElement.classList.contains("app-locked");
const inside = (value, low, high) => Math.min(Math.max(value, low), high);

const MenuItem = ({ action, icon, children }) => (
  <button type="button" role="menuitem" data-action={action}>
    <i className={`fas ${icon}`} aria-hidden="true" />
    <span>{children}</span>
  </button>
);

const BugButton = ({ busy, recording, onPicture, onVideo, onNote, onList, onStop }) => {
  const ref = useRef(null);
  const [place, setPlace] = useState(buttonPlace);
  const placeRef = useRef(place);
  placeRef.current = place;
  const [, tick] = useState(0);
  const [open, setOpen] = useState(false);
  const actions = useRef({});
  actions.current = { picture: onPicture, video: onVideo, note: onNote, list: onList, stop: onStop };

  useEffect(() => {
    if (!open) return undefined;
    const outside = (event) => !ref.current?.contains(event.target) && setOpen(false);
    const escape = (event) => event.key === "Escape" && setOpen(false);
    window.addEventListener("pointerdown", outside, true);
    window.addEventListener("keydown", escape, true);
    return () => {
      window.removeEventListener("pointerdown", outside, true);
      window.removeEventListener("keydown", escape, true);
    };
  }, [open]);

  useEffect(() => {
    if (!recording) return undefined;
    const timer = setInterval(() => tick((n) => n + 1), 500);
    return () => clearInterval(timer);
  }, [recording]);

  // Real listeners, not React's: the press must not reach the page, or the menu
  // that is to be in the picture would close first.
  useEffect(() => {
    const node = ref.current;
    let drag = null;
    let dragged = false;
    const down = (event) => {
      event.stopPropagation();
      if (event.type !== "pointerdown") {
        if (event.type === "mousedown") event.preventDefault(); // the page keeps its focus
        return;
      }
      dragged = false;
      if (event.target.closest("[role=menu]")) return;
      drag = { x: event.clientX, y: event.clientY, top: node.getBoundingClientRect().top };
    };
    const move = (event) => {
      if (!drag) return;
      event.stopPropagation();
      if (!dragged && Math.hypot(event.clientX - drag.x, event.clientY - drag.y) < DRAG_PX) return;
      if (!dragged) setOpen(false);
      dragged = true;
      const room = Math.max(1, window.innerHeight - node.offsetHeight);
      setPlace({
        side: event.clientX < window.innerWidth / 2 ? "left" : "right",
        y: inside((drag.top + event.clientY - drag.y) / room, 0, 1),
      });
    };
    const up = (event) => {
      if (!drag) return;
      event.stopPropagation();
      drag = null;
      if (dragged) keepButtonPlace(placeRef.current);
    };
    const click = (event) => {
      event.stopPropagation();
      if (dragged) {
        dragged = false;
        return;
      }
      const action = event.target.closest("button:not(:disabled)")?.dataset.action;
      if (!action) return;
      if (action === "menu") {
        setOpen((now) => !now);
        return;
      }
      setOpen(false);
      actions.current[action]?.();
    };
    const listeners = [
      ["pointerdown", down], ["mousedown", down], ["touchstart", down],
      ["click", click],
    ];
    // On the window: a quick drag is off the button before its first move.
    const following = [["pointermove", move], ["pointerup", up], ["pointercancel", up]];
    following.forEach(([name, listener]) => window.addEventListener(name, listener, true));
    listeners.forEach(([name, listener]) => node.addEventListener(name, listener, { passive: name === "touchstart" }));
    return () => {
      listeners.forEach(([name, listener]) => node.removeEventListener(name, listener));
      following.forEach(([name, listener]) => window.removeEventListener(name, listener, true));
    };
  }, []);

  const style = {
    top: `calc(${place.y} * (100% - ${SIZE}px))`,
    [place.side]: 6,
  };
  return (
    <div
      ref={ref}
      className={`bugr-button${recording ? " is-recording" : ""}`}
      style={style}
      role="group"
      aria-label="Bug button"
      {...{ [REPORTER_ATTRIBUTE]: "" }}
    >
      {recording ? (
        <button type="button" data-action="stop" aria-label="Stop the video">
          <span className="bugr-stop" aria-hidden="true" />
          <span className="bugr-time">{clock(Date.now() - recording.startedAt)}</span>
        </button>
      ) : (
        <>
          <button
            type="button"
            className="bugr-main-button"
            data-action="menu"
            disabled={busy}
            aria-haspopup="menu"
            aria-expanded={open}
            aria-label="Report a bug"
            title="Report a bug"
          >
            <i className={busy ? "fas fa-spinner fa-spin" : open ? "fas fa-times" : "fas fa-bug"} aria-hidden="true" />
          </button>
          {open ? (
            <div className={`bugr-menu is-${place.side} ${place.y > 0.5 ? "is-up" : "is-down"}`} role="menu" aria-label="Report a bug">
              <MenuItem action="picture" icon="fa-camera">Picture of this page</MenuItem>
              {canRecordScreen() ? <MenuItem action="video" icon="fa-video">Record the screen</MenuItem> : null}
              <MenuItem action="note" icon="fa-pen">Write a note</MenuItem>
              <MenuItem action="list" icon="fa-list">My reports</MenuItem>
            </div>
          ) : null}
        </>
      )}
    </div>
  );
};

const BugReporter = ({ myId }) => {
  const navigate = useNavigate();
  const { on } = useReporterState();
  const [busy, setBusy] = useState(false);
  const [recording, setRecording] = useState(null);
  const [draft, setDraft] = useState(null);
  const working = useRef(false);
  const recordingRef = useRef(null);
  const draftRef = useRef(null);
  draftRef.current = draft;

  useEffect(() => {
    setReporterAccount(myId);
    return () => setReporterAccount("");
  }, [myId]);
  // Back in this tab: the list in the admin panel may have changed.
  useEffect(() => {
    const look = () => document.visibilityState === "visible" && checkBugAccess();
    document.addEventListener("visibilitychange", look);
    return () => document.removeEventListener("visibilitychange", look);
  }, []);
  useEffect(() => {
    if (on) watchErrors(api);
  }, [on]);

  const newReport = useCallback(
    (extra) => ({
      id: newReportId(),
      ownerId: String(myId),
      createdAt: Date.now(),
      note: "",
      shots: [],
      ...pageInfo(),
      ...extra,
    }),
    [myId],
  );

  const openPicture = useCallback(
    (picture, info) => {
      const report = newReport(info);
      const file = newShotKey(report.id);
      report.shots = [{ file, w: picture.w, h: picture.h, marks: [] }];
      setDraft({ report, files: { [file]: picture.blob }, elements: picture.elements || [] });
    },
    [newReport],
  );

  const run = useCallback(async (work, failure) => {
    if (working.current || draftRef.current || recordingRef.current || isLocked()) return;
    working.current = true;
    setBusy(true);
    try {
      await work();
    } catch (error) {
      // Closing the browser's own question is not a fault.
      if (error?.name !== "NotAllowedError" && error?.name !== "AbortError") {
        console.warn("Bug report:", error);
        showErrorToast(failure);
      }
    } finally {
      working.current = false;
      setBusy(false);
    }
  }, []);

  const takePicture = useCallback(
    () =>
      run(async () => {
        const info = pageInfo();
        openPicture(await capturePage(), info);
      }, "This page can't be copied into a picture. Take a screenshot and choose it in Bug reports."),
    [openPicture, run],
  );

  const takeFile = useCallback(
    (file) =>
      run(async () => {
        openPicture(await pictureFrom(file), { page: "a picture I chose (see the picture)" });
      }, "This picture can't be opened."),
    [openPicture, run],
  );

  const takeNote = useCallback(
    () => run(async () => setDraft({ report: newReport(), files: {}, elements: [] }), "The note could not be opened."),
    [newReport, run],
  );

  const takeVideo = useCallback(
    () =>
      run(async () => {
        const info = pageInfo();
        const session = await startScreenRecording();
        recordingRef.current = session;
        setRecording({ startedAt: session.startedAt });
        session.result
          .then((video) => {
            if (!video) return;
            const report = newReport({ ...info, errors: pageInfo().errors });
            report.video = { durationMs: video.durationMs };
            setDraft({ report, files: { [videoKey(report.id)]: video.blob }, elements: [] });
          })
          .catch((error) => {
            console.warn("Bug report video:", error);
            showErrorToast("The video could not be recorded.");
          })
          .finally(() => {
            recordingRef.current = null;
            setRecording(null);
          });
      }, "The video could not be started."),
    [newReport, run],
  );

  const stopVideo = useCallback(() => recordingRef.current?.stop(), []);
  useEffect(() => () => recordingRef.current?.cancel(), []);

  useEffect(() => {
    const onRequest = ({ detail }) => {
      if (detail?.kind === "picture") takePicture();
      else if (detail?.kind === "video") takeVideo();
      else if (detail?.kind === "note") takeNote();
      else if (detail?.kind === "file" && detail.file) takeFile(detail.file);
      else if (detail?.kind === "edit" && detail.report && !draftRef.current) {
        setDraft({ report: detail.report, files: {}, elements: [], saved: true });
      }
    };
    window.addEventListener(REPORT_REQUEST, onRequest);
    return () => window.removeEventListener(REPORT_REQUEST, onRequest);
  }, [takeFile, takeNote, takePicture, takeVideo]);

  useEffect(() => {
    if (!on) return undefined;
    const onKey = (event) => {
      if (!event.altKey || !event.shiftKey || event.ctrlKey || event.metaKey || event.code !== "KeyR") return;
      event.preventDefault();
      event.stopPropagation();
      if (recordingRef.current) stopVideo();
      else takePicture();
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [on, stopVideo, takePicture]);

  return createPortal(
    <>
      {(on || recording) && !draft ? (
        <div className="bugr-layer" {...{ [REPORTER_ATTRIBUTE]: "" }}>
          <BugButton busy={busy} recording={recording} onPicture={takePicture} onVideo={takeVideo} onNote={takeNote} onList={() => navigate("/bug-reports")} onStop={stopVideo} />
        </div>
      ) : null}
      {draft ? (
        <Suspense fallback={null}>
          <BugReportEditor
            key={draft.report.id}
            draft={draft}
            onClose={() => setDraft(null)}
            onOpenList={() => {
              setDraft(null);
              navigate("/bug-reports");
            }}
          />
        </Suspense>
      ) : null}
    </>,
    document.body,
  );
};

export default BugReporter;
