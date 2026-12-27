import Rlike from "../assets/images/reacts/reactLike.svg";
import Rlove from "../assets/images/reacts/reactLove.svg";
import Rhaha from "../assets/images/reacts/reactHaha.svg";
import Rwow from "../assets/images/reacts/reactWow.svg";
import Rsad from "../assets/images/reacts/reactSad.svg";
import Rangry from "../assets/images/reacts/reactAngry.svg";
import Cadore from "../assets/images/reacts/chatAdore.svg";
import CinLove from "../assets/images/reacts/chatInLove.svg";
import Ckissing from "../assets/images/reacts/chatKissing.svg";
import Cfire from "../assets/images/reacts/chatFire.svg";
import Clips from "../assets/images/reacts/chatLips.svg";
import { LIVE_REACTS } from "./reactLive";

export const REACT_TYPES = ["like", "love", "haha", "wow", "sad", "angry"];

export const REACT_META = {
  like: { key: "like", label: "Like", icon: Rlike },
  love: { key: "love", label: "Love", icon: Rlove },
  haha: { key: "haha", label: "Haha", icon: Rhaha },
  wow: { key: "wow", label: "Wow", icon: Rwow },
  sad: { key: "sad", label: "Sad", icon: Rsad },
  angry: { key: "angry", label: "Angry", icon: Rangry },
};

export const REACT_LIST = REACT_TYPES.map((key) => REACT_META[key]);

// Offered on chat messages only, next to the six reactions above.
const CHAT_REACT_ICONS = {
  adore: Cadore,
  inlove: CinLove,
  kissing: Ckissing,
  fire: Cfire,
  lips: Clips,
};

export const getReactIcon = (type) =>
  REACT_META[type]?.icon || CHAT_REACT_ICONS[type] || REACT_META.like.icon;

export const getReactLabel = (type) => REACT_META[type]?.label || "Like";

/** True when the person asked their device for less motion. */
export const prefersReducedMotion = () =>
  typeof window !== "undefined" &&
  typeof window.matchMedia === "function" &&
  window.matchMedia("(prefers-reduced-motion: reduce)").matches;

const liveUrls = {};
/**
 * The reaction with its face moving (a heart that beats, a face that laughs),
 * as a picture URL. It loops while shown. Each `round` is a picture of its own,
 * so a new round starts the motion from the beginning. With less motion asked
 * for, or for a type without a moving drawing, this is the still picture.
 */
export const getLiveReactIcon = (type, round = 0) => {
  const svg = LIVE_REACTS[type];
  if (!svg || prefersReducedMotion()) return getReactIcon(type);
  if (round) return `data:image/svg+xml,${encodeURIComponent(`${svg}<!--${round}-->`)}`;
  if (!liveUrls[type]) liveUrls[type] = `data:image/svg+xml,${encodeURIComponent(svg)}`;
  return liveUrls[type];
};

// Chat reactions are saved as emoji. Those Connect has a drawing for show it,
// any other emoji stays as it is. (Same list in the app's ReactIcons.tsx.)
const EMOJI_REACTS = {
  "👍": "like",
  "❤": "love",
  "😂": "haha",
  "😆": "haha",
  "😮": "wow",
  "😲": "wow",
  "😢": "sad",
  "😡": "angry",
  "😠": "angry",
  "🥰": "adore",
  "😍": "inlove",
  "😘": "kissing",
  "🔥": "fire",
  "💋": "lips",
};
export const reactOfEmoji = (emoji) => EMOJI_REACTS[String(emoji).replace(/\uFE0F/g, "")] || null;

export const isReactType = (type) => REACT_TYPES.includes(type);

export const uniquePlacedReacts = (reacts = []) => {
  const seen = [];
  reacts.forEach((react) => {
    const type = react?.type;
    if (type && REACT_META[type] && !seen.includes(type)) {
      seen.push(type);
    }
  });
  return seen;
};

export const sameProfileId = (a, b) =>
  String(a?._id || a || "") === String(b?._id || b || "");

export const uniqueReactCount = (reacts = []) => {
  const seen = new Set();
  reacts.forEach((react) => {
    const id = String(react?.profile?._id || react?.profile || "");
    if (id) seen.add(id);
  });
  return seen.size;
};

export const emptyReactCounts = () =>
  REACT_TYPES.reduce((acc, key) => {
    acc[key] = 0;
    return acc;
  }, {});
