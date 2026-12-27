import { FACE_DEVICES_KEY, getStorageItem, setStorageItem } from "./storageUtils";

// A face alone signs nobody in, because pictures of a face are easy to get. It
// only works in a browser where that account was signed in before: for each
// account with face login on, the server hands such a browser a token. The
// tokens stay when the person logs out, which is when they are needed.

const MAX_DEVICES = 20; // the server looks at no more

const read = () => {
  try {
    const saved = JSON.parse(getStorageItem(FACE_DEVICES_KEY) || "[]");
    return Array.isArray(saved) ? saved.filter((entry) => entry?.userId && entry?.token) : [];
  } catch (error) {
    return [];
  }
};

/** Without a token (face login is off) the account's old one is dropped. */
export const rememberFaceDevice = (userId, token) => {
  if (!userId) return;
  const before = read();
  const others = before.filter((entry) => entry.userId !== String(userId));
  if (!token && others.length === before.length) return;
  const next = token ? [{ userId: String(userId), token }, ...others] : others;
  setStorageItem(FACE_DEVICES_KEY, JSON.stringify(next.slice(0, MAX_DEVICES)));
};

export const faceDeviceTokens = () => read().map((entry) => entry.token);
