import { createInviteUtils } from "./createInviteUtils";

export const {
  getInviteKey: getCarromInviteKey,
  markInviteHandled: markCarromInviteHandled,
  isInviteHandled: isCarromInviteHandled,
  setActiveGameId: setActiveCarromGameId,
  getActiveGameId: getActiveCarromGameId,
  clearActiveGameId: clearActiveCarromGameId,
  clearHandledInvites: clearHandledCarromInvites,
  isUserInGame: isUserInCarromGame,
  shouldShowInviteAlert: shouldShowCarromInviteAlert,
  resolveInviteNotifications: resolveCarromInviteNotifications,
} = createInviteUtils("carrom");
