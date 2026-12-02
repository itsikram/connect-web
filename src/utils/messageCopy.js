// Copy helpers for chat messages (Copy text / Copy link buttons).

const LINK_PATTERN = /\b(?:https?:\/\/|www\.)[^\s<>"']+/gi;
const isWebUrl = (value) =>
  typeof value === "string" && /^https?:\/\//i.test(value);

/**
 * Links in the message text, plus the attachment when it is a public URL.
 * Private Drive attachments ("drive-chat:...") are not links anyone else can
 * open, so they are left out.
 */
export const messageLinks = (msg) => {
  const text = typeof msg?.message === "string" ? msg.message : "";
  const found = (text.match(LINK_PATTERN) || []).map((link) => {
    const trimmed = link.replace(/[.,;:!?)\]}]+$/, "");
    return /^www\./i.test(trimmed) ? `https://${trimmed}` : trimmed;
  });
  if (isWebUrl(msg?.attachment)) found.push(msg.attachment);
  return Array.from(new Set(found));
};

/** The message text; for an attachment-only message, its link. */
export const messageCopyText = (msg) => {
  const text = typeof msg?.message === "string" ? msg.message.trim() : "";
  if (text) return text;
  return isWebUrl(msg?.attachment) ? msg.attachment : "";
};

/** Copies text, with a fallback for browsers/WebViews without the Clipboard API. */
export const copyText = async (value) => {
  if (navigator.clipboard?.writeText && window.isSecureContext) {
    try {
      await navigator.clipboard.writeText(value);
      return true;
    } catch {
      // Fall through to the textarea copy below.
    }
  }
  const area = document.createElement("textarea");
  area.value = value;
  area.setAttribute("readonly", "");
  area.style.position = "fixed";
  area.style.top = "-1000px";
  area.style.opacity = "0";
  document.body.appendChild(area);
  area.select();
  let ok = false;
  try {
    ok = document.execCommand("copy");
  } catch {
    ok = false;
  }
  document.body.removeChild(area);
  return ok;
};
