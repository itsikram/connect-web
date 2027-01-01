import api from "../api/api";
import { copyText } from "../utils/messageCopy";
import { drawMarks, stackPictures } from "./drawMarks";
import { reportMessage } from "./reportText";
import { readFile, saveReport, videoKey } from "./reportStore";

/*
 * "Copy message": the marked pictures and the video go to Connect's own storage
 * (the same as pictures in posts), and their links into the text. Whoever has a
 * link can open it, which is the point: one paste carries everything.
 */

const UPLOAD_TIMEOUT_MS = 5 * 60 * 1000;

async function upload(path, field, blob, name) {
  const form = new FormData();
  form.append(field, blob, name);
  const { data } = await api.post(path, form, {
    headers: { "content-type": "multipart/form-data" },
    timeout: UPLOAD_TIMEOUT_MS,
  });
  const link = data?.secure_url || data?.url;
  if (!link) throw new Error("The upload gave no link.");
  return link;
}

const pictureOf = async (report) => {
  const marked = [];
  for (const shot of report.shots || []) {
    const picture = await readFile(shot.file);
    if (picture) marked.push(await drawMarks(picture, shot.marks));
  }
  if (!marked.length) throw new Error("This report has no picture.");
  return stackPictures(marked);
};

export const canCopyPicture = () =>
  Boolean(window.isSecureContext && navigator.clipboard?.write && typeof window.ClipboardItem === "function");

/** The marked pictures themselves, to paste into a chat. Nothing is uploaded. */
export const copyPicture = (report) =>
  // The promise, not the picture: the browser must still see the press.
  navigator.clipboard.write([new window.ClipboardItem({ "image/png": pictureOf(report) })]);

/** The report with links; what is uploaded already is not sent again. */
export async function uploadReport(report) {
  const next = { ...report, shots: (report.shots || []).map((shot) => ({ ...shot })) };
  let failed = null;
  const tasks = next.shots.map((shot, index) => async () => {
    if (shot.link) return;
    const picture = await readFile(shot.file);
    if (!picture) return;
    shot.link = await upload("/upload/", "image", await drawMarks(picture, shot.marks), `${report.id}-${index + 1}.jpg`);
  });
  if (next.video && !next.video.link) {
    tasks.push(async () => {
      const video = await readFile(videoKey(report.id));
      if (!video) return;
      const type = /mp4/.test(video.type) ? "mp4" : "webm";
      next.video = { ...next.video, link: await upload("/upload/video", "attachment", video, `${report.id}.${type}`) };
    });
  }
  for (const task of tasks) {
    try {
      await task();
    } catch (error) {
      failed = error;
    }
  }
  if (tasks.length) await saveReport(next).catch(() => {});
  return { report: next, failed };
}

/** { text, reports, failed } for the reports, uploaded. */
export async function prepareMessage(reports) {
  const done = [];
  let failed = null;
  for (const report of reports) {
    const result = await uploadReport(report);
    done.push(result.report);
    failed = failed || result.failed;
  }
  return { text: reportMessage(done), reports: done, failed };
}

/**
 * Uploads and copies. A browser only lets a page copy right after a press, and
 * the upload takes longer: newer ones take the promise of a text instead.
 * Without that, `copied` is false and the page shows the text with a button.
 * `ready`: what has to finish first (the report being saved).
 */
export async function copyReports(reports, ready) {
  const prepared = Promise.resolve(ready).then(() => prepareMessage(reports));
  let copied = false;
  if (window.isSecureContext && navigator.clipboard?.write && typeof window.ClipboardItem === "function") {
    try {
      await navigator.clipboard.write([
        new window.ClipboardItem({
          "text/plain": prepared.then(({ text }) => new Blob([text], { type: "text/plain" })),
        }),
      ]);
      copied = true;
    } catch {
      copied = false;
    }
  }
  const result = await prepared;
  if (!copied) copied = await copyText(result.text);
  const now = Date.now();
  const kept = result.reports.map((report) => ({ ...report, copiedAt: copied ? now : report.copiedAt }));
  if (copied) await Promise.all(kept.map((report) => saveReport(report).catch(() => {})));
  return { ...result, reports: kept, copied };
}
