import { getServerAddress } from "./offlineUtils";
import { gameMessagePreview, isGameMessage } from "./gameMessage";

// One-line preview of a chat message for toasts / OS notifications.
// Mirrors server/utils/messagePreview.js so web, Expo and push text match.
const IMAGE_RE = /\.(png|jpe?g|gif|webp|heic|heif|bmp|svg)(\?|$)|\/image\/upload\//i;
const VIDEO_RE = /\.(mp4|mov|m4v|webm|mkv|avi|3gp)(\?|$)|\/video\/upload\//i;
const AUDIO_RE = /\.(mp3|wav|ogg|m4a|aac|opus)(\?|$)|\/audio\/|voice-/i;

export function chatMessagePreview(msg = {}) {
  const text = typeof msg.message === "string" ? msg.message.trim() : "";
  const attachment = typeof msg.attachment === "string" ? msg.attachment : "";

  if (isGameMessage(msg)) return gameMessagePreview(msg);
  if (msg.messageType === "call") {
    if (text) return text;
    const label = msg.callType === "video" ? "video" : "audio";
    return msg.callEvent === "missed"
      ? `Missed ${label} call`
      : `${label === "video" ? "Video" : "Audio"} call`;
  }
  if (msg.messageType === "audio" || (attachment && AUDIO_RE.test(attachment))) {
    return text || "🎤 Voice message";
  }
  if (attachment) {
    const kind = VIDEO_RE.test(attachment)
      ? "🎥 Video"
      : IMAGE_RE.test(attachment)
        ? "📷 Photo"
        : "📎 Attachment";
    return text ? `${kind}: ${text}` : kind;
  }
  return text || "New message";
}

// Picture for an OS notification: the sender's photo, or for a secure message
// the same picture its push shows, the photo blurred under a lock (drawn by the
// server, see server/utils/securePushAvatar.js).
export function chatNotificationIcon(msg) {
  const { messageType, senderId, senderPP } = msg || {};
  if (messageType === "secure" && senderId) {
    return `${getServerAddress()}/api/push-avatar/secure/${senderId}.jpg`;
  }
  return senderPP || "";
}

// Splits into whole characters as people see them, so Bangla signs and emoji are
// not cut in two. Very old browsers have no Intl.Segmenter.
const splitLetters = (text) =>
  typeof Intl !== "undefined" && Intl.Segmenter
    ? Array.from(
        new Intl.Segmenter(undefined, { granularity: "grapheme" }).segment(text),
        (part) => part.segment,
      )
    : Array.from(text);

// Name for an OS notification: for a secure message only the first three
// letters, "Md Ikram" → "Md I•••". Mirrors maskedName in server/utils/messagePreview.js.
export function chatNotificationName(msg) {
  const { messageType, senderName } = msg || {};
  const name = String(senderName || "").trim().replace(/\s+/g, " ");
  if (messageType !== "secure") return name;
  const letters = splitLetters(name);
  const total = letters.filter((letter) => letter !== " ").length;
  if (!total) return "";
  let left = Math.min(3, total - 1);
  let shown = "";
  for (const letter of letters) {
    if (!left) break;
    shown += letter;
    if (letter !== " ") left -= 1;
  }
  return `${shown}•••`;
}

// True when the user can already see this conversation, so an extra toast /
// OS notification would just be noise.
export function isViewingChatWith(profileId) {
  if (!profileId || typeof window === "undefined") return false;
  if (typeof document !== "undefined" && document.visibilityState !== "visible") {
    return false;
  }
  const id = String(profileId);
  const path = window.location.pathname.replace(/\/+$/, "");
  if (path === `/message/${id}`) return true;
  try {
    return (
      typeof window.isStickyChatOpen === "function" &&
      Boolean(window.isStickyChatOpen(id))
    );
  } catch (_e) {
    return false;
  }
}
