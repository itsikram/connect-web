// "Save photo" / "Download file" for chat attachments (long-press menu on
// phones, the message toolbar on computers). Every download goes through the
// site's download queue.
import { enqueueDownload } from "./downloadQueue";
import { downloadFileWithProgress } from "./downloadFileWithProgress";
import { driveChatFile, saveDriveChatFile } from "./privateChatFiles";
import { isAudioMessage } from "./messageMedia";
import isValidUrl from "./isValiUrl";

const IMAGE_RE = /\.(jpe?g|png|gif|webp|heic|heif|bmp|avif)(?:[?#]|$)/i;
const VIDEO_RE = /\.(mp4|mov|m4v|webm|3gp|mkv)(?:[?#]|$)/i;
const DOC_RE = /\.(pdf|docx?|xlsx?|pptx?|txt|csv|zip|rar|apk)(?:[?#]|$)/i;

/** What the attachment of `msg` is: "photo", "video", "audio", "file", or null. */
export const chatSaveKind = (msg) => {
  const attachment = msg?.attachment;
  if (!attachment || typeof attachment !== "string") return null;
  const drive = driveChatFile(attachment);
  if (drive) return drive[2] === "image" ? "photo" : drive[2] === "voice" ? "audio" : "file";
  if (!isValidUrl(attachment)) return null;
  if (isAudioMessage(msg)) return "audio";
  if (VIDEO_RE.test(attachment)) return "video";
  if (DOC_RE.test(attachment)) return "file";
  // Chat attachments without a known extension are photos (that is how the
  // chat shows them).
  return IMAGE_RE.test(attachment) || !/\.[a-z0-9]{2,5}(?:[?#]|$)/i.test(attachment) ? "photo" : "file";
};

export const chatSaveLabel = (kind) =>
  ({ photo: "Save photo", video: "Save video", audio: "Save voice message" })[kind] || "Download file";

const EXT = { photo: "jpg", video: "mp4", audio: "m4a", file: "bin" };

export const chatSaveFileName = (url, kind, n = Date.now()) => {
  let base = "";
  try {
    base = decodeURIComponent(new URL(url).pathname.split("/").pop() || "");
  } catch {
    base = String(url || "").split("?")[0].split("/").pop() || "";
  }
  base = base.replace(/[\\/:*?"<>|]+/g, "_").trim();
  if (!base) return `connect-${kind}-${n}.${EXT[kind] || "bin"}`;
  return /\.[a-z0-9]{2,5}$/i.test(base) ? base : `${base}.${EXT[kind] || "bin"}`;
};

const openInNewTab = (url, name) => {
  const link = document.createElement("a");
  link.href = url;
  link.download = name;
  link.target = "_blank";
  link.rel = "noopener noreferrer";
  link.style.display = "none";
  document.body.appendChild(link);
  link.click();
  link.remove();
};

/**
 * Saves the attachment of `msg` to the computer or phone. Resolves "saved",
 * or "opened" when the file's host does not allow a direct download and it
 * was opened in a new tab instead (the browser's own save works there).
 */
export const saveChatAttachment = (msg) => {
  const kind = chatSaveKind(msg);
  if (!kind) return Promise.reject(new Error("Nothing to save"));
  const attachment = msg.attachment;
  return enqueueDownload(`chat-save-${msg._id || attachment}`, async () => {
    if (driveChatFile(attachment)) {
      await saveDriveChatFile(attachment);
      return "saved";
    }
    const name = chatSaveFileName(attachment, kind);
    try {
      await downloadFileWithProgress(attachment, name);
      return "saved";
    } catch (error) {
      if (error?.name === "AbortError") throw error;
      openInNewTab(attachment, name);
      return "opened";
    }
  });
};
