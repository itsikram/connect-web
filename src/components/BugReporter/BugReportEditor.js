import React, { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { frameOf, pictureFrom, REPORTER_ATTRIBUTE } from "../../bugReport/capturePage";
import { describeElement, elementAtPoint, elementInBox } from "../../bugReport/pageElements";
import { newShotKey, readFile, saveReport, videoKey } from "../../bugReport/reportStore";
import { clock } from "../../bugReport/reportText";
import { copyReports } from "../../bugReport/sendReport";
import { copyText } from "../../utils/messageCopy";
import { showErrorToast, showSuccessToast, showWarningToast } from "../../utils/toastUtils";

const TAP = 0.012; // a drag shorter than this part of the picture is a tap
const VIDEO = "video";

const inside = (value) => Math.min(1, Math.max(0, value));
const boxOf = (a, b) => ({
  x: Math.min(a.x, b.x),
  y: Math.min(a.y, b.y),
  w: Math.abs(a.x - b.x),
  h: Math.abs(a.y - b.y),
});
const aroundPoint = ({ x, y }, shot) => {
  const w = 0.24;
  const h = Math.min(0.24, (w * shot.w * 0.4) / shot.h);
  return { x: inside(Math.min(1 - w, x - w / 2)), y: inside(Math.min(1 - h, y - h / 2)), w, h };
};

/** The picture with its marks; drag to draw one, tap to take what is there. */
const Stage = ({ shot, url, elements, active, onAdd, onPick }) => {
  const ref = useRef(null);
  const areaRef = useRef(null);
  const [size, setSize] = useState(null);
  const [drawing, setDrawing] = useState(null);

  // As big as fits, never cut off.
  useLayoutEffect(() => {
    const area = areaRef.current;
    const fit = () => {
      const scale = Math.min(area.clientWidth / shot.w, area.clientHeight / shot.h);
      setSize({ width: Math.floor(shot.w * scale), height: Math.floor(shot.h * scale) });
    };
    fit();
    if (typeof ResizeObserver === "undefined") return undefined;
    const observer = new ResizeObserver(fit);
    observer.observe(area);
    return () => observer.disconnect();
  }, [shot.w, shot.h]);

  const point = (event) => {
    const box = ref.current.getBoundingClientRect();
    return { x: inside((event.clientX - box.left) / box.width), y: inside((event.clientY - box.top) / box.height) };
  };
  const down = (event) => {
    if (event.button > 0 || event.target.closest(".bugr-mark-number")) return;
    event.preventDefault();
    ref.current.setPointerCapture?.(event.pointerId);
    const start = point(event);
    setDrawing({ from: start, to: start });
  };
  const move = (event) => drawing && setDrawing({ ...drawing, to: point(event) });
  const up = (event) => {
    if (!drawing) return;
    const to = point(event);
    const box = boxOf(drawing.from, to);
    setDrawing(null);
    if (box.w < TAP && box.h < TAP) {
      const element = elementAtPoint(elements, to.x, to.y);
      const { x, y, w, h } = element || aroundPoint(to, shot);
      onAdd({ x, y, w, h, on: element ? describeElement(element.node) : "" });
      return;
    }
    const element = elementInBox(elements, box);
    onAdd({ ...box, on: element ? describeElement(element.node) : "" });
  };

  const place = (box) => ({
    left: `${box.x * 100}%`,
    top: `${box.y * 100}%`,
    width: `${box.w * 100}%`,
    height: `${box.h * 100}%`,
  });
  return (
    <div className="bugr-stage" ref={areaRef}>
      <div
        className="bugr-picture"
        ref={ref}
        style={size || undefined}
        onPointerDown={down}
        onPointerMove={move}
        onPointerUp={up}
        onPointerCancel={() => setDrawing(null)}
      >
        {url ? <img src={url} alt="What was on the screen" draggable={false} /> : null}
        {(shot.marks || []).map((mark, index) => (
          <div key={index} className={`bugr-mark${active === index ? " is-active" : ""}`} style={place(mark)}>
            <button type="button" className="bugr-mark-number" onClick={() => onPick(index)} aria-label={`Mark ${index + 1}`}>
              {index + 1}
            </button>
          </div>
        ))}
        {drawing ? <div className="bugr-mark is-drawing" style={place(boxOf(drawing.from, drawing.to))} /> : null}
      </div>
    </div>
  );
};

const VideoStage = ({ url, durationMs, onMark, busy }) => {
  const ref = useRef(null);
  const [now, setNow] = useState(0);
  const [playing, setPlaying] = useState(false);
  const length = Math.max(0.1, (durationMs || 0) / 1000);
  const seek = (value) => {
    ref.current.pause();
    ref.current.currentTime = value;
    setNow(value);
  };
  return (
    <div className="bugr-video">
      {/* eslint-disable-next-line jsx-a11y/media-has-caption */}
      <video
        ref={ref}
        src={url || undefined}
        muted
        playsInline
        preload="auto"
        onTimeUpdate={(event) => setNow(event.currentTarget.currentTime)}
        onPlay={() => setPlaying(true)}
        onPause={() => setPlaying(false)}
      />
      <div className="bugr-video-bar">
        <button type="button" className="bugr-round" onClick={() => (playing ? ref.current.pause() : ref.current.play().catch(() => {}))} aria-label={playing ? "Pause" : "Play"}>
          <i className={`fas ${playing ? "fa-pause" : "fa-play"}`} aria-hidden="true" />
        </button>
        <input type="range" min={0} max={length} step={0.05} value={Math.min(now, length)} onChange={(event) => seek(Number(event.target.value))} aria-label="Moment in the video" />
        <span className="bugr-video-time">{clock(now * 1000)} / {clock(durationMs)}</span>
        <button
          type="button"
          className="bugr-primary"
          disabled={busy}
          onClick={() => {
            ref.current.pause();
            onMark(ref.current);
          }}
        >
          Mark this moment
        </button>
      </div>
    </div>
  );
};

const BugReportEditor = ({ draft, onClose, onOpenList }) => {
  const [report, setReport] = useState(draft.report);
  const [urls, setUrls] = useState({});
  const [view, setView] = useState(draft.report.video ? VIDEO : 0);
  const [active, setActive] = useState(null);
  const [working, setWorking] = useState("");
  const [asking, setAsking] = useState(false);
  const [message, setMessage] = useState(null);
  const [height, setHeight] = useState(null);
  const files = useRef({ ...draft.files });
  const made = useRef([]);
  const fields = useRef({});
  const chooser = useRef(null);
  const dialog = useRef(null);
  const edited = useRef(false);

  const show = useCallback((key, blob) => {
    const url = URL.createObjectURL(blob);
    made.current.push(url);
    setUrls((now) => ({ ...now, [key]: url }));
  }, []);

  useEffect(() => {
    let alive = true;
    const keys = [...draft.report.shots.map((shot) => shot.file), ...(draft.report.video ? [videoKey(draft.report.id)] : [])];
    keys.forEach(async (key) => {
      const blob = draft.files[key] || (await readFile(key).catch(() => null));
      if (alive && blob) show(key, blob);
    });
    const urlsMade = made.current;
    return () => {
      alive = false;
      urlsMade.forEach((url) => URL.revokeObjectURL(url));
    };
  }, [draft, show]);

  // Escape and paste work at once, before anything in the editor is pressed.
  useEffect(() => {
    if (!dialog.current?.contains(document.activeElement)) dialog.current?.focus();
  }, []);

  // The keyboard of a phone covers part of the page: stay above it.
  useEffect(() => {
    const viewport = window.visualViewport;
    if (!viewport) return undefined;
    const fit = () => setHeight(viewport.height);
    fit();
    viewport.addEventListener("resize", fit);
    return () => viewport.removeEventListener("resize", fit);
  }, []);

  const shot = view === VIDEO ? null : report.shots[view];
  // Only words so far: no picture and no video.
  const noteOnly = !report.video && !report.shots.length;
  const pictureName = (entry, index) => (entry.timeMs != null ? clock(entry.timeMs) : `Picture ${index + 1}`);
  const hasWords = Boolean(report.note.trim()) || report.shots.some((entry) => entry.marks.length);

  const change = (next) => {
    edited.current = true;
    setAsking(false);
    setReport(next);
  };
  // A changed picture has to be uploaded again.
  const changeShot = (index, marks) =>
    change((now) => ({
      ...now,
      copiedAt: null,
      shots: now.shots.map((entry, at) => (at === index ? { ...entry, marks, link: undefined } : entry)),
    }));

  const addMark = (mark) => {
    const next = shot.marks.length;
    changeShot(view, [...shot.marks, { ...mark, text: "" }]);
    setActive(next);
  };
  const focusMark = (index) => {
    setActive(index);
    fields.current[index]?.focus();
  };
  // Drawing a mark goes straight on to its words.
  useEffect(() => {
    if (active != null) fields.current[active]?.focus();
  }, [active, view]);

  const markMoment = async (video) => {
    try {
      setWorking("mark");
      const picture = await frameOf(video);
      const file = newShotKey(report.id);
      files.current[file] = picture.blob;
      show(file, picture.blob);
      const entry = { file, w: picture.w, h: picture.h, timeMs: Math.round(video.currentTime * 1000), marks: [] };
      const next = report.shots.length;
      change((now) => ({ ...now, copiedAt: null, shots: [...now.shots, entry] }));
      setActive(null);
      setView(next);
    } catch (error) {
      showErrorToast("Play the video for a moment first.");
    } finally {
      setWorking("");
    }
  };
  const addPicture = async (file) => {
    if (working) return;
    setWorking("mark");
    try {
      const picture = await pictureFrom(file);
      const key = newShotKey(report.id);
      files.current[key] = picture.blob;
      show(key, picture.blob);
      const next = report.shots.length;
      change((now) => ({ ...now, copiedAt: null, shots: [...now.shots, { file: key, w: picture.w, h: picture.h, marks: [] }] }));
      setActive(null);
      setView(next);
    } catch {
      showErrorToast("This picture can't be opened.");
    } finally {
      setWorking("");
    }
  };
  const onPaste = (event) => {
    const file = Array.from(event.clipboardData?.files || []).find((entry) => entry.type.startsWith("image/"));
    if (!file) return;
    event.preventDefault();
    addPicture(file);
  };
  const removeShot = (index) => {
    change((now) => ({ ...now, copiedAt: null, shots: now.shots.filter((_, at) => at !== index) }));
    setActive(null);
    setView(report.video ? VIDEO : 0);
  };

  const store = async () => {
    await saveReport(report, files.current);
    files.current = {};
    edited.current = false;
    return report;
  };
  const save = async () => {
    setWorking("save");
    try {
      await store();
      showSuccessToast("Saved in Bug reports. Copy the message when you are ready.");
      onClose();
    } catch (error) {
      setWorking("");
      showErrorToast(error?.message || "The report could not be saved.");
    }
  };
  const copy = async () => {
    setWorking("copy");
    try {
      // Not awaited before copyReports starts: the browser must still see the press.
      const saving = store();
      const result = await copyReports([report], saving);
      if (result.failed) showWarningToast("The upload failed, so a link is missing. Try again, or download the picture in Bug reports.");
      if (result.copied) {
        if (!result.failed) showSuccessToast("Copied. Paste it where the bug gets fixed.");
        onClose();
        return;
      }
      setReport(result.reports[0]);
      setMessage(result.text);
    } catch (error) {
      showErrorToast(error?.message || "The message could not be copied.");
    }
    setWorking("");
  };
  const close = () => {
    if ((hasWords || report.video) && (edited.current || !draft.saved) && !asking) setAsking(true);
    else onClose();
  };

  const onKeyDown = (event) => {
    // The page's own keys (play, next, search) stay quiet meanwhile.
    event.stopPropagation();
    if (event.key === "Escape") close();
    if (event.key === "Enter" && (event.ctrlKey || event.metaKey) && !working) copy();
  };

  return createPortal(
    <div
      ref={dialog}
      tabIndex={-1}
      className="bugr-editor"
      role="dialog"
      aria-modal="true"
      aria-label="Report a bug"
      style={height ? { height } : undefined}
      onKeyDown={onKeyDown}
      onPaste={onPaste}
      {...{ [REPORTER_ATTRIBUTE]: "" }}
    >
      <header className="bugr-top">
        <button type="button" className={`bugr-plain${asking ? " is-danger" : ""}`} onClick={close} disabled={Boolean(working)}>
          {asking ? "Discard it?" : draft.saved ? "Close" : "Discard"}
        </button>
        <span className="bugr-spacer" />
        <button type="button" className="bugr-plain" onClick={save} disabled={Boolean(working)}>
          {working === "save" ? "Saving…" : "Save for later"}
        </button>
        <button type="button" className="bugr-primary" onClick={copy} disabled={Boolean(working)}>
          {working === "copy" ? "Uploading…" : "Copy message"}
        </button>
      </header>

      {message != null ? (
        <div className="bugr-message">
          <p>Your browser needs one more press to copy it.</p>
          <textarea readOnly value={message} aria-label="The message" onFocus={(event) => event.target.select()} />
          <div className="bugr-message-actions">
            <button type="button" className="bugr-plain" onClick={onOpenList}>Bug reports</button>
            <button
              type="button"
              className="bugr-primary"
              onClick={async () => {
                if (!(await copyText(message))) {
                  showErrorToast("Select the text and copy it by hand.");
                  return;
                }
                saveReport({ ...report, copiedAt: Date.now() }).catch(() => {});
                showSuccessToast("Copied. Paste it where the bug gets fixed.");
                onClose();
              }}
            >
              Copy
            </button>
          </div>
        </div>
      ) : (
        <div className={`bugr-body${noteOnly ? " is-note" : ""}`}>
          {noteOnly ? null : <div className="bugr-main">
            {report.video || report.shots.length > 1 ? (
              <div className="bugr-tabs" role="tablist" aria-label="Video and marked moments">
                {report.video ? <button type="button" role="tab" aria-selected={view === VIDEO} onClick={() => setView(VIDEO)}>Video</button> : null}
                {report.shots.map((entry, index) => (
                  <button key={entry.file} type="button" role="tab" aria-selected={view === index} onClick={() => { setActive(null); setView(index); }}>
                    {pictureName(entry, index)}
                  </button>
                ))}
              </div>
            ) : null}
            {view === VIDEO ? (
              <VideoStage url={urls[videoKey(report.id)]} durationMs={report.video?.durationMs} onMark={markMoment} busy={Boolean(working)} />
            ) : shot ? (
              <Stage key={shot.file} shot={shot} url={urls[shot.file]} elements={shot.file === draft.report.shots[0]?.file ? draft.elements : []} active={active} onAdd={addMark} onPick={focusMark} />
            ) : null}
          </div>}

          <aside className="bugr-side">
            {shot ? (
              <>
                <p className="bugr-hint">
                  {shot.marks.length ? "Draw another mark, or tap a part of the picture." : "Drag a box around what is wrong, or tap it. Then type."}
                </p>
                {shot.marks.map((mark, index) => (
                  <div key={index} className={`bugr-row${active === index ? " is-active" : ""}`}>
                    <span className="bugr-number" aria-hidden="true">{index + 1}</span>
                    <textarea
                      ref={(node) => { fields.current[index] = node; }}
                      rows={2}
                      value={mark.text}
                      placeholder="What should be different?"
                      aria-label={`Text of mark ${index + 1}`}
                      onFocus={() => setActive(index)}
                      onChange={(event) => changeShot(view, shot.marks.map((entry, at) => (at === index ? { ...entry, text: event.target.value } : entry)))}
                    />
                    <button
                      type="button"
                      className="bugr-round"
                      aria-label={`Remove mark ${index + 1}`}
                      onClick={() => {
                        setActive(null);
                        changeShot(view, shot.marks.filter((_, at) => at !== index));
                      }}
                    >
                      <i className="fas fa-trash" aria-hidden="true" />
                    </button>
                  </div>
                ))}
              </>
            ) : noteOnly ? null : (
              <p className="bugr-hint">Stop where it goes wrong and press “Mark this moment”. Claude can look at pictures but not at a video, so mark at least one moment.</p>
            )}
            <textarea
              className="bugr-note"
              rows={2}
              value={report.note}
              placeholder={noteOnly ? "What is wrong, and what should happen instead?" : "About the whole page (optional)"}
              aria-label={noteOnly ? "The note" : "About the whole page"}
              autoFocus={noteOnly}
              onChange={(event) => {
                const note = event.target.value;
                change((now) => ({ ...now, note, copiedAt: null }));
              }}
            />
            <div className="bugr-add">
              <button type="button" className="bugr-plain" onClick={() => chooser.current?.click()} disabled={Boolean(working)}>
                <i className="fas fa-image" aria-hidden="true" /> Add a picture
              </button>
              {shot ? (
                <button type="button" className="bugr-plain is-danger" onClick={() => removeShot(view)}>
                  {shot.timeMs != null ? "Remove this moment" : "Remove this picture"}
                </button>
              ) : null}
              <input
                ref={chooser}
                type="file"
                accept="image/*"
                hidden
                onChange={(event) => {
                  const file = event.target.files?.[0];
                  event.target.value = "";
                  if (file) addPicture(file);
                }}
              />
            </div>
            {noteOnly ? null : (
              <p className="bugr-small">“Copy message” uploads {report.video ? "the video and pictures" : "the picture"}. Anyone who has the link in the message can open it.</p>
            )}
          </aside>
        </div>
      )}
    </div>,
    document.body,
  );
};

export default BugReportEditor;
