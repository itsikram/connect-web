import api, { invalidateGetCache } from "../api/api";
import { invalidateCachedResource } from "./requestCache";
import { getProfileSuccess } from "../services/actions/profileActions";

// Fired on window when I block or unblock someone, so an open chat with that
// person changes at once (ChatHeader listens for it).
export const BLOCK_STATUS_EVENT = "connect:block-status";

const idOf = (value) => String(value?._id || value || "");

/** Is `id` among the people `profile` blocked? */
export const isBlockedByMe = (profile, id) => {
  if (!id || !Array.isArray(profile?.blockedUsers)) return false;
  const target = idOf(id);
  return profile.blockedUsers.some((item) => idOf(item) === target);
};

/** `profile` with `id` added to or taken from its blocked list (same object if nothing changes). */
export const withBlocked = (profile, id, blocked) => {
  if (!profile || !id) return profile;
  const current = Array.isArray(profile.blockedUsers) ? profile.blockedUsers : [];
  if (isBlockedByMe(profile, id) === Boolean(blocked)) return profile;
  const target = idOf(id);
  return {
    ...profile,
    blockedUsers: blocked ? [...current, target] : current.filter((item) => idOf(item) !== target),
  };
};

/**
 * Blocks or unblocks `connectId` on the server, then updates my profile in the
 * store and tells open chats. Throws on failure so callers can show the error.
 */
export const setConnectBlocked = async ({ connectId, blocked, profile, dispatch }) => {
  const target = idOf(connectId);
  if (!target) throw new Error("Missing person to block.");
  const res = await api.post(blocked ? "connects/block" : "connects/unblock", { connectId: target });
  if (res?.status !== 200) throw new Error("Request was not accepted.");

  const next = withBlocked(profile, target, blocked);
  if (next && next !== profile && dispatch) dispatch(getProfileSuccess(next));
  window.dispatchEvent(
    new CustomEvent(BLOCK_STATUS_EVENT, {
      detail: { connectId: target, by: profile?._id, target, iBlocked: Boolean(blocked) },
    }),
  );
  const myId = idOf(profile?._id);
  [myId, target].filter(Boolean).forEach((id) => {
    invalidateCachedResource(`profile:${id}`);
    invalidateCachedResource(`profileLite:${id}`);
  });
  invalidateGetCache("/profile");
  return res.data;
};
