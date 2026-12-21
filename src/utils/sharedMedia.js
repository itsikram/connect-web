import { messageLinks } from "./messageCopy";
import { driveChatFile } from "./privateChatFiles";

// Anything else (including a name without an extension) is an uploaded picture,
// the same way the chat bubble treats it.
const FILE_RE =
  /\.(mp4|m4v|mov|webm|mkv|avi|m3u8|mp3|m4a|aac|wav|ogg|oga|opus|flac|pdf|zip|rar|7z|apk|docx?|xlsx?|pptx?|csv|txt|json)$/i;
const AUDIO_RE = /\.(mp3|m4a|aac|wav|ogg|oga|opus|flac)$/i;
const VIDEO_RE = /\.(mp4|m4v|mov|webm|mkv|avi|m3u8)$/i;

const decoded = (value) => {
  try {
    return decodeURIComponent(value);
  } catch {
    return value;
  }
};

const fileName = (url) => decoded(url.split(/[?#]/)[0].split("/").pop() || "");

const fileIcon = (name) => {
  if (AUDIO_RE.test(name)) return "fa-music";
  if (VIDEO_RE.test(name)) return "fa-film";
  if (/\.pdf$/i.test(name)) return "fa-file-pdf";
  if (/\.(zip|rar|7z|apk)$/i.test(name)) return "fa-file-archive";
  return "fa-file-alt";
};

const attachmentItem = (message) => {
  const url = message.attachment;
  const privateKind = driveChatFile(url)?.[2];
  if (!privateKind && !/^https?:\/\//i.test(url || "")) return null;

  if (message.messageType === "audio" || privateKind === "voice") {
    return { kind: "files", url, isPrivate: !!privateKind, name: "Voice message", icon: "fa-microphone" };
  }
  if (privateKind === "file") {
    return { kind: "files", url, isPrivate: true, name: "Drive file", icon: "fa-file-alt" };
  }
  const name = privateKind ? "Drive photo" : fileName(url);
  return !privateKind && FILE_RE.test(name)
    ? { kind: "files", url, isPrivate: false, name, icon: fileIcon(name) }
    : { kind: "images", url, isPrivate: !!privateKind, name };
};

const linkItem = (url) => {
  let host = url;
  try {
    host = new URL(url).hostname.replace(/^www\./, "");
  } catch {
    // Not a complete address: show it as it was typed.
  }
  return { kind: "links", url, name: host };
};

/** Chat messages (newest first) -> the photos, files and links in them. */
export const sharedMediaItems = (messages) => {
  const items = [];
  const seenLinks = new Set();
  (Array.isArray(messages) ? messages : []).forEach((message, index) => {
    const id = message._id || message.id || index;
    const add = (item) =>
      items.push({
        ...item,
        key: `${id}:${items.length}`,
        text: message.message || "",
        timestamp: message.timestamp,
        senderId: message.senderId,
      });

    const attachment = attachmentItem(message);
    if (attachment) add(attachment);
    messageLinks({ message: message.message }).forEach((url) => {
      if (seenLinks.has(url)) return;
      seenLinks.add(url);
      add(linkItem(url));
    });
  });
  return items;
};

export const searchSharedMedia = (items, term) => {
  const needle = term.trim().toLowerCase();
  if (!needle) return items;
  return items.filter((item) =>
    `${item.name} ${item.url} ${item.text}`.toLowerCase().includes(needle),
  );
};

/** How many photos, files and links there are, for the tabs. */
export const countByKind = (items) =>
  items.reduce((counts, item) => ({ ...counts, [item.kind]: counts[item.kind] + 1 }), {
    images: 0,
    files: 0,
    links: 0,
  });

/** "PDF" for report.pdf; nothing for a voice message or a private Drive file. */
export const fileTypeLabel = (item) =>
  /\.([a-z0-9]{2,5})$/i.exec(item.name)?.[1].toUpperCase() || "";

export const isPlayable = (item) =>
  item.kind === "files" && (item.icon === "fa-microphone" || item.icon === "fa-music");

/** What comes after the site's name in a link, in letters people can read. */
export const linkPath = (url) => decoded(url.replace(/^https?:\/\/[^/]+\/?/i, ""));

const monthLabel = (date, now) => {
  if (!date) return "Earlier";
  const months = (now.getFullYear() - date.getFullYear()) * 12 + now.getMonth() - date.getMonth();
  if (months === 0) return "This month";
  if (months === 1) return "Last month";
  return date.toLocaleDateString(undefined, { month: "long", year: "numeric" });
};

/** Items (newest first) in month groups, each item with its place in the whole list. */
export const groupByMonth = (items, now = new Date()) => {
  const groups = [];
  items.forEach((item, index) => {
    const parsed = item.timestamp ? new Date(item.timestamp) : null;
    const date = parsed && !Number.isNaN(parsed.getTime()) ? parsed : null;
    const label = monthLabel(date, now);
    const last = groups[groups.length - 1];
    if (last?.label === label) last.items.push({ item, index });
    else groups.push({ label, items: [{ item, index }] });
  });
  return groups;
};
