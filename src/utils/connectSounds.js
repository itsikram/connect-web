import { getNotificationSound } from "../config/notificationSounds";
import { getConnectChatSettings } from "./connectChatSettings";
import { normalizeRingtoneId } from "./normalizeRingtoneId";

/**
 * The ringtone to ring for a call from `callerId`: the one picked for that
 * connection (chat → User information → Sounds), else my default.
 * @param {{ userId?: string, callerId?: string, settings?: object }} opts
 *   settings: the redux `setting` slice (default ringtone + server map).
 */
export const resolveRingtoneIdForCaller = ({ userId, callerId, settings } = {}) => {
  if (userId && callerId) {
    const perConnect = getConnectChatSettings(
      userId,
      String(callerId),
      settings?.connectChatSettings,
    ).ringtone;
    if (perConnect) return perConnect;
  }
  return normalizeRingtoneId(settings?.ringtone);
};

/**
 * The message sound for `senderId`: a URL, or null when that connection is
 * set to Silent.
 */
export const resolveMessageSoundSrc = ({ userId, senderId, settings } = {}) => {
  let id = null;
  if (userId && senderId) {
    id = getConnectChatSettings(
      userId,
      String(senderId),
      settings?.connectChatSettings,
    ).notificationSound;
  }
  return getNotificationSound(id).src;
};
