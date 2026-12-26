import api from "../api/api";

/**
 * Where a call stands, asked from the server: "ringing", "accepted",
 * "finished" (ended in the last minutes) or "unknown" (the server does not
 * know this call, or could not be reached: then nothing may be concluded).
 *
 * Call events only travel over the live socket. A call that arrived by push,
 * or one whose socket dropped for a moment, may have missed the other person
 * hanging up or answering.
 */
export const fetchCallState = async ({ channelName, callerId } = {}) => {
  if (!channelName) return "unknown";
  try {
    const { data } = await api.post("/notification/call/state", {
      channelName: String(channelName),
      callerId: String(callerId || ""),
    });
    return data?.state || "unknown";
  } catch (_) {
    return "unknown";
  }
};
