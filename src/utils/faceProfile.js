import { FACE_PROFILE_VERSION, isFaceProfile } from "./expressionClassifier";

// What "Teach it your face" learned about this person: a few numbers per
// expression (how far the brows, eyes and mouth move), never a picture. Kept
// only in this browser and, as one of utils/accountData.js's ACCOUNT_KEYS,
// separately for each signed-in account.
const FACE_PROFILE_KEY = "emotion_face_profile";
const CHECK_KEY = "emotion_accuracy_check";

const read = (key) => {
  try {
    return JSON.parse(localStorage.getItem(key) || "null");
  } catch {
    return null;
  }
};

const write = (key, value) => {
  try {
    if (value) localStorage.setItem(key, JSON.stringify(value));
    else localStorage.removeItem(key);
    return true;
  } catch {
    return false; // storage blocked or full
  }
};

export const loadFaceProfile = () => {
  const profile = read(FACE_PROFILE_KEY);
  return isFaceProfile(profile) ? profile : null;
};

export const saveFaceProfile = (profile) => write(FACE_PROFILE_KEY, profile);

/** The last accuracy check: { at, right, wrong, unsure, total,
 * trained, steps }. */
export const loadLastCheck = () => {
  const check = read(CHECK_KEY);
  return check && check.total > 0 && check.version === FACE_PROFILE_VERSION ? check : null;
};

export const saveLastCheck = (check) =>
  write(CHECK_KEY, check && { ...check, version: FACE_PROFILE_VERSION });
