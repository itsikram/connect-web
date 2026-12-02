// "Help me write" for the post composer: rewrites the user's own draft in a
// chosen style. The prompt building, mention protection and reply cleanup are
// pure so they can be unit tested; the network call is injected.

export const POST_CAPTION_MAX = 500;

export const WRITE_MODES = [
  {
    id: "improve",
    label: "Improve",
    icon: "fa-magic",
    instruction:
      "Improve the clarity, flow and wording. Keep the same meaning, tone and length.",
  },
  {
    id: "fix",
    label: "Fix spelling & grammar",
    icon: "fa-spell-check",
    instruction:
      "Only fix spelling, grammar and punctuation. Do not change the wording, tone or style otherwise.",
  },
  {
    id: "shorter",
    label: "Make shorter",
    icon: "fa-compress-alt",
    instruction:
      "Make it noticeably shorter and punchier while keeping the main point.",
  },
  {
    id: "longer",
    label: "Make longer",
    icon: "fa-expand-alt",
    instruction:
      "Expand it with a little more detail or feeling, without inventing facts, names, places or events.",
  },
  {
    id: "friendly",
    label: "More friendly",
    icon: "fa-smile",
    instruction: "Rewrite it in a warmer, more casual and friendly tone.",
  },
  {
    id: "professional",
    label: "More professional",
    icon: "fa-briefcase",
    instruction: "Rewrite it in a clear, polished, professional tone.",
  },
  {
    id: "emoji",
    label: "Add emojis",
    icon: "fa-grin-stars",
    instruction:
      "Keep the text as it is and add a few fitting emojis where they feel natural. Do not overdo it.",
  },
];

const MODE_BY_ID = WRITE_MODES.reduce((map, mode) => {
  map[mode.id] = mode;
  return map;
}, {});

export const getWriteMode = (id) => MODE_BY_ID[id] || null;

// Mentions are stored as @[Display Name](profileId). Models tend to mangle
// the id, so swap each one for a short placeholder and put it back after.
const MENTION_RE = /@\[([^\]]+)\]\(([^)\s]+)\)/g;
const placeholderFor = (index) => `[[M${index + 1}]]`;

export const protectMentions = (text = "") => {
  const mentions = [];
  const protectedText = String(text).replace(MENTION_RE, (match) => {
    const existing = mentions.indexOf(match);
    if (existing !== -1) return placeholderFor(existing);
    mentions.push(match);
    return placeholderFor(mentions.length - 1);
  });
  return { text: protectedText, mentions };
};

export const restoreMentions = (text = "", mentions = []) => {
  let result = String(text);
  const missing = [];
  mentions.forEach((mention, index) => {
    const placeholder = placeholderFor(index);
    if (result.includes(placeholder)) {
      result = result.split(placeholder).join(mention);
    } else {
      missing.push(mention);
    }
  });
  // Any placeholder the model invented (e.g. [[M9]]) is dropped.
  result = result.replace(/\[\[M\d+\]\]/g, "").replace(/[ \t]{2,}/g, " ");
  // A tag must never be silently lost: keep dropped ones at the end.
  if (missing.length) {
    result = `${result.trim()} ${missing.join(" ")}`;
  }
  return result.trim();
};

const languageName = (preferredLanguage) =>
  preferredLanguage === "bn" ? "Bangla" : "English";

export const buildRewriteRequest = ({
  draft = "",
  mode = "improve",
  preferredLanguage = "eng",
} = {}) => {
  const writeMode = getWriteMode(mode) || MODE_BY_ID.improve;
  const { text, mentions } = protectMentions(draft);
  const mentionRule = mentions.length
    ? " The draft contains placeholders like [[M1]] that stand for tagged people: keep every placeholder exactly as written, once each."
    : "";
  return {
    mentions,
    system:
      `You help people write social-media posts on Connect. ${writeMode.instruction}` +
      ` Write in the same language as the draft; if unclear, use ${languageName(preferredLanguage)}.` +
      " Never add facts, names, links or hashtags that are not in the draft, unless the instruction asks for emojis." +
      mentionRule +
      ` Return ONLY the rewritten post text, with no quotes, labels or explanations. Stay under ${POST_CAPTION_MAX} characters.`,
    messages: [{ role: "user", content: `Draft:\n${text}` }],
    temperature: writeMode.id === "fix" ? 0.2 : 0.7,
    maxTokens: 400,
  };
};

export const cleanRewrite = (raw = "") => {
  let text = String(raw ?? "").trim();
  const fenced = text.match(/^```[a-z]*\s*([\s\S]*?)```$/i);
  if (fenced) text = fenced[1].trim();
  text = text
    .replace(/^(?:here(?:'s| is)[^:\n]*|rewritten(?: post)?|draft)\s*:\s*/i, "")
    .trim();
  const quoted = text.match(/^["“”'‘’]([\s\S]*)["“”'‘’]$/);
  if (quoted && !/["“”]/.test(quoted[1])) text = quoted[1].trim();
  return text;
};

// Cut to the caption limit without leaving half a mention behind.
export const truncateCaption = (text = "", max = POST_CAPTION_MAX) => {
  const value = String(text);
  if (value.length <= max) return value;
  let cut = value.slice(0, max);
  const openTag = cut.lastIndexOf("@[");
  if (openTag !== -1 && !/^@\[[^\]]+\]\([^)\s]+\)/.test(cut.slice(openTag))) {
    cut = cut.slice(0, openTag);
  }
  return cut.trimEnd();
};

/**
 * Rewrites `draft` with the given mode. `complete` receives
 * { system, messages, temperature, maxTokens, operationLabel, timeoutMs }
 * and resolves with the model's text. Throws with a user-facing message.
 */
export const rewritePostDraft = async ({
  draft,
  mode,
  preferredLanguage,
  complete,
}) => {
  const source = String(draft || "").trim();
  if (!source) throw new Error("Write a few words first, then let AI polish them.");
  if (typeof complete !== "function") throw new Error("AI is not available right now.");

  const request = buildRewriteRequest({ draft: source, mode, preferredLanguage });
  const raw = await complete({
    system: request.system,
    messages: request.messages,
    temperature: request.temperature,
    maxTokens: request.maxTokens,
    operationLabel: "Help me write",
    timeoutMs: 30000,
  });
  const rewritten = restoreMentions(cleanRewrite(raw), request.mentions);
  if (!rewritten) throw new Error("AI returned an empty draft. Please try again.");
  return truncateCaption(rewritten);
};
