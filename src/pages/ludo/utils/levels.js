/** How strong the computer plays (server/sockets/ludo/engine.js has the same three). */
export const LEVEL_NAMES = { easy: "Easy", medium: "Medium", hard: "Hard" };
export const LEVEL_TEXT = { easy: "Relaxed, makes mistakes", medium: "A fair fight", hard: "Seldom misses a chance" };

const LAST_KEY = "ludo_last_level";

export const levelOf = (value) => (Object.prototype.hasOwnProperty.call(LEVEL_NAMES, value) ? value : "medium");

/** The level picked last time. */
export const readLevel = () => {
  try {
    return levelOf(localStorage.getItem(LAST_KEY));
  } catch (_e) {
    return "medium";
  }
};

export const rememberLevel = (level) => {
  try {
    localStorage.setItem(LAST_KEY, levelOf(level));
  } catch (_e) {}
};

/** "Hard" when all computers of a game play at one level, else "". */
export const levelIn = (players) => {
  const levels = new Set((players || []).filter((p) => p.kind === "bot").map((p) => levelOf(p.level)));
  return levels.size === 1 ? LEVEL_NAMES[[...levels][0]] : "";
};

export const computerGameName = (players) => {
  const level = levelIn(players);
  return level ? `Vs computer · ${level}` : "Vs computer";
};
