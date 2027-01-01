import React, { useCallback, useEffect, useRef, useState } from "react";
import { useSelector } from "react-redux";
import { drawMarks } from "../bugReport/drawMarks";
import { deleteReport, listReports, readFile, REPORTS_CHANGED, videoKey } from "../bugReport/reportStore";
import { clock, markCount, reportSummary } from "../bugReport/reportText";
import { requestBugReport, setBugButtonOn, useReporterState } from "../bugReport/reporterState";
import { canRecordScreen } from "../bugReport/screenRecorder";
import { canCopyPicture, copyPicture, copyReports } from "../bugReport/sendReport";
import { copyText } from "../utils/messageCopy";
import { showErrorToast, showSuccessToast, showWarningToast } from "../utils/toastUtils";
import "./BugReportsPage.css";

const when = (at) =>
  new Date(at).toLocaleString(undefined, { day: "numeric", month: "short", hour: "numeric", minute: "2-digit" });

const kindOf = (report) => {
  const marks = markCount(report);
  if (marks) return marks === 1 ? "1 mark" : `${marks} marks`;
  return report.video ? "video" : report.shots?.length ? "picture" : "note";
};

const Thumbnail = ({ report }) => {
  const [url, setUrl] = useState(null);
  const file = report.shots?.[0]?.file;
  useEffect(() => {
    if (!file) return undefined;
    let made = null;
    let alive = true;
    readFile(file)
      .then((blob) => {
        if (!alive || !blob) return;
        made = URL.createObjectURL(blob);
        setUrl(made);
      })
      .catch(() => {});
    return () => {
      alive = false;
      if (made) URL.revokeObjectURL(made);
    };
  }, [file]);
  return (
    <span className="bugp-thumb">
      {url ? <img src={url} alt="" /> : <i className={`fas ${report.video ? "fa-video" : file ? "fa-image" : "fa-pen"}`} aria-hidden="true" />}
      {report.video ? <small>{clock(report.video.durationMs)}</small> : null}
    </span>
  );
};

const saveFile = (blob, name) => {
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = name;
  document.body.appendChild(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 30000);
};

/** Menu > Bug reports: the switch for the bug button, and what was reported. */
const BugReportsPage = () => {
  const myId = useSelector((state) => state.profile?._id);
  const { allowed, on } = useReporterState();
  const [reports, setReports] = useState(null);
  const [copying, setCopying] = useState(null);
  const [deleting, setDeleting] = useState(null);
  const [text, setText] = useState(null);
  const chooser = useRef(null);

  const load = useCallback(() => {
    if (!myId) return;
    listReports(myId)
      .then(setReports)
      .catch(() => setReports([]));
  }, [myId]);
  useEffect(() => {
    load();
    window.addEventListener(REPORTS_CHANGED, load);
    return () => window.removeEventListener(REPORTS_CHANGED, load);
  }, [load]);

  // A screenshot from the clipboard (Windows+Shift+S, then Ctrl+V).
  useEffect(() => {
    if (!allowed) return undefined;
    const onPaste = (event) => {
      const file = Array.from(event.clipboardData?.files || []).find((entry) => entry.type.startsWith("image/"));
      if (!file) return;
      event.preventDefault();
      requestBugReport("file", { file });
    };
    document.addEventListener("paste", onPaste);
    return () => document.removeEventListener("paste", onPaste);
  }, [allowed]);

  const copy = async (list, id) => {
    if (copying) return;
    setCopying(id);
    try {
      const result = await copyReports(list);
      if (!result.copied) setText(result.text);
      else if (result.failed) showWarningToast("Copied, but the upload failed, so a link is missing. Try again, or download the picture.");
      else showSuccessToast(`Copied ${list.length === 1 ? "the message" : `${list.length} bugs in one message`}.`);
    } catch (error) {
      showErrorToast(error?.message || "The message could not be copied.");
    } finally {
      setCopying(null);
    }
  };

  const copyImage = async (report) => {
    try {
      await copyPicture(report);
      showSuccessToast("Picture copied. Paste it into the chat.");
    } catch {
      showErrorToast("This browser can't copy the picture. Use Download.");
    }
  };

  const download = async (report) => {
    try {
      for (const [index, shot] of (report.shots || []).entries()) {
        const blob = await readFile(shot.file);
        if (blob) saveFile(await drawMarks(blob, shot.marks), `${report.id}-${index + 1}.jpg`);
      }
      const video = report.video && (await readFile(videoKey(report.id)));
      if (video) saveFile(video, `${report.id}.${/mp4/.test(video.type) ? "mp4" : "webm"}`);
    } catch {
      showErrorToast("The files could not be saved.");
    }
  };

  const remove = async (report) => {
    if (deleting !== report.id) {
      setDeleting(report.id);
      return;
    }
    setDeleting(null);
    try {
      await deleteReport(report.id);
    } catch {
      showErrorToast("The report could not be deleted.");
    }
  };

  const fresh = (reports || []).filter((report) => !report.copiedAt);
  return (
    <div className="bugp-page">
      <header>
        <h1>Bug reports</h1>
        <p>Mark what is wrong, type a few words, copy the message and paste it where the bug gets fixed. Reports stay on this device until you copy them.</p>
      </header>

      {allowed ? (
        <>
          <button type="button" className="bugp-switch" role="switch" aria-checked={on} onClick={() => setBugButtonOn(!on)}>
            <span>
              <strong>Bug button on every page</strong>
              <small>Picture, video or a written note, from any page. Drag it if it is in the way. Picture at once: Alt+Shift+R.</small>
            </span>
            <span className="bugp-toggle" aria-hidden="true" />
          </button>

          <div className="bugp-new">
            <button type="button" onClick={() => requestBugReport("note")}>
              <i className="fas fa-pen" aria-hidden="true" /> Write a note
            </button>
            <button type="button" onClick={() => chooser.current?.click()}>
              <i className="fas fa-image" aria-hidden="true" /> Choose a picture
            </button>
            {canRecordScreen() ? (
              <button type="button" onClick={() => requestBugReport("video")}>
                <i className="fas fa-video" aria-hidden="true" /> Record the screen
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
                if (file) requestBugReport("file", { file });
              }}
            />
          </div>
        </>
      ) : (
        <p>Bug reports are not switched on for your account.</p>
      )}

      {fresh.length > 1 ? (
        <button type="button" className="bugp-all" disabled={Boolean(copying)} onClick={() => copy(fresh, "all")}>
          {copying === "all" ? "Uploading…" : `Copy all ${fresh.length} new bugs in one message`}
        </button>
      ) : null}

      {text != null ? (
        <div className="bugp-text">
          <p>Your browser needs one more press to copy it.</p>
          <textarea readOnly value={text} aria-label="The message" onFocus={(event) => event.target.select()} />
          <button
            type="button"
            className="bugp-all"
            onClick={async () => {
              if (await copyText(text)) {
                setText(null);
                showSuccessToast("Copied.");
              } else showErrorToast("Select the text and copy it by hand.");
            }}
          >
            Copy
          </button>
        </div>
      ) : null}

      {allowed && reports && !reports.length ? (
        <div className="bugp-empty">
          <i className="fas fa-bug" aria-hidden="true" />
          <p>No reports yet.</p>
        </div>
      ) : null}
      <ul className="bugp-list">
        {(reports || []).map((report) => (
          <li key={report.id}>
            <button type="button" className="bugp-open" onClick={() => requestBugReport("edit", { report })}>
              <Thumbnail report={report} />
              <span className="bugp-words">
                <strong>{reportSummary(report) || "No text yet"}</strong>
                <small>
                  {report.page} · {when(report.createdAt)} · {kindOf(report)}
                  {report.copiedAt ? " · copied" : ""}
                </small>
              </span>
            </button>
            <div className="bugp-actions">
              <button type="button" disabled={Boolean(copying)} onClick={() => copy([report], report.id)}>
                <i className="fas fa-copy" aria-hidden="true" /> {copying === report.id ? "Uploading…" : "Copy message"}
              </button>
              {report.shots?.length && canCopyPicture() ? (
                <button type="button" onClick={() => copyImage(report)}>
                  <i className="fas fa-image" aria-hidden="true" /> Copy picture
                </button>
              ) : null}
              {report.shots?.length || report.video ? (
                <button type="button" onClick={() => download(report)}>
                  <i className="fas fa-download" aria-hidden="true" /> Download
                </button>
              ) : null}
              <button type="button" className="is-danger" onClick={() => remove(report)} onBlur={() => setDeleting(null)}>
                <i className="fas fa-trash" aria-hidden="true" /> {deleting === report.id ? "Really delete?" : "Delete"}
              </button>
            </div>
          </li>
        ))}
      </ul>
    </div>
  );
};

export default BugReportsPage;
