// Messages from one person a few minutes apart form a group: one avatar,
// one time, joined bubble corners. Same rules as the app's chatGrouping.ts.

/** Messages more than this far apart start a new group. */
export const GROUP_GAP_MS = 5 * 60 * 1000;

export const messageTime = (msg) => {
  const raw = msg?.timestamp ?? msg?.createdAt;
  const time = typeof raw === "number" ? raw : Date.parse(raw || "");
  return Number.isFinite(time) ? time : NaN;
};

export const sameDay = (a, b) => {
  if (!Number.isFinite(a) || !Number.isFinite(b)) return false;
  const x = new Date(a);
  const y = new Date(b);
  return (
    x.getFullYear() === y.getFullYear() &&
    x.getMonth() === y.getMonth() &&
    x.getDate() === y.getDate()
  );
};

/** True when `later` continues the group `earlier` belongs to. */
export const sameGroup = (earlier, later) => {
  if (!earlier || !later) return false;
  if (earlier.messageType === "call" || later.messageType === "call") return false;
  if (String(earlier.senderId) !== String(later.senderId)) return false;
  const a = messageTime(earlier);
  const b = messageTime(later);
  if (!Number.isFinite(a) || !Number.isFinite(b)) return false;
  return Math.abs(b - a) <= GROUP_GAP_MS && sameDay(a, b);
};

/** Place of list[index] in its group; the list runs oldest first. */
export const groupInfo = (list, index) => ({
  first: !sameGroup(list[index - 1], list[index]),
  last: !sameGroup(list[index], list[index + 1]),
});

/** "6:23 PM". */
export const shortTime = (value) => {
  const time = typeof value === "number" ? value : Date.parse(value || "");
  if (!Number.isFinite(time)) return "";
  const d = new Date(time);
  const h = d.getHours();
  const m = String(d.getMinutes()).padStart(2, "0");
  return `${h % 12 || 12}:${m} ${h < 12 ? "AM" : "PM"}`;
};

const FILE_NAME_RE =
  /^[^\s\\/]{1,200}\.(jpe?g|png|gif|webp|heic|heif|bmp|svg|mp4|mov|m4v|webm|3gp|mkv|mp3|m4a|aac|wav|ogg|opus|pdf|docx?|xlsx?|pptx?|txt|csv|zip|rar|apk)$/i;

/**
 * A message whose text is only the attached file's name
 * ("Screenshot_20261222_010145.jpg") says nothing: the chat hides that text.
 */
export const isFileNameCaption = (text, attachment) => {
  if (typeof text !== "string" || typeof attachment !== "string" || !attachment.trim()) return false;
  return FILE_NAME_RE.test(text.trim());
};

// Messages that already played their pop-in: a message animates once, when it
// arrives, never when the list loads or scrolls it back into view.
const shown = new Set();
const FRESH_MS = 20000;

export const shouldAnimateMessage = (ids, time, now = Date.now()) => {
  const keys = ids.filter(Boolean).map(String);
  if (!keys.length) return false;
  const seen = keys.some((key) => shown.has(key));
  keys.forEach((key) => shown.add(key));
  if (seen) return false;
  return Number.isFinite(time) && now - time < FRESH_MS && now - time > -FRESH_MS;
};
