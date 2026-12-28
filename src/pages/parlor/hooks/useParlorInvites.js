import { useMemo } from "react";
import { useChessInvites } from "../../chess/hooks/useChessInvites";
import { PARLOR_INVITES } from "../../../utils/parlorInviteUtils";
import { PARLOR_TOASTS } from "../../../utils/toastUtils";

/** Open invites of one of the three games. They behave exactly like the chess ones. */
export const useParlorInvites = (key, options) => {
  const game = useMemo(
    () => ({
      prefix: key,
      showToast: PARLOR_TOASTS[key],
      markHandled: PARLOR_INVITES[key].markInviteHandled,
      resolveNotifications: PARLOR_INVITES[key].resolveInviteNotifications,
    }),
    [key],
  );
  return useChessInvites({ ...options, game });
};
