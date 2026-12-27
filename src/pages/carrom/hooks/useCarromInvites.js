import { useChessInvites } from "../../chess/hooks/useChessInvites";
import { showCarromInviteToast } from "../../../utils/toastUtils";
import { markCarromInviteHandled, resolveCarromInviteNotifications } from "../../../utils/carromInviteUtils";

const CARROM = {
  prefix: "carrom",
  showToast: showCarromInviteToast,
  markHandled: markCarromInviteHandled,
  resolveNotifications: resolveCarromInviteNotifications,
};

/** Open carrom invites for this player. They behave exactly like the chess ones. */
export const useCarromInvites = (options) => useChessInvites({ ...options, game: CARROM });
