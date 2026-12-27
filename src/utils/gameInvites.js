import { GAMES } from "../constants/games";
import {
  markInviteHandled,
  resolveLudoInviteNotifications,
  shouldShowLudoInviteAlert,
} from "./ludoInviteUtils";
import {
  markChessInviteHandled,
  resolveChessInviteNotifications,
  shouldShowChessInviteAlert,
} from "./chessInviteUtils";
import {
  markCarromInviteHandled,
  resolveCarromInviteNotifications,
  shouldShowCarromInviteAlert,
} from "./carromInviteUtils";
import { showCarromInviteToast, showChessInviteToast, showLudoInviteToast } from "./toastUtils";

// `acceptInvite` is what the game's page finds in the route state when an
// invite was accepted elsewhere: Ludo needs the seat, the games for two don't.
const PARTS = {
  ludo: {
    shouldShow: shouldShowLudoInviteAlert,
    markHandled: markInviteHandled,
    resolve: resolveLudoInviteNotifications,
    showToast: showLudoInviteToast,
    acceptInvite: (invite) => ({ slotIndex: invite.slotIndex }),
  },
  chess: {
    shouldShow: shouldShowChessInviteAlert,
    markHandled: markChessInviteHandled,
    resolve: resolveChessInviteNotifications,
    showToast: showChessInviteToast,
    acceptInvite: () => true,
  },
  carrom: {
    shouldShow: shouldShowCarromInviteAlert,
    markHandled: markCarromInviteHandled,
    resolve: resolveCarromInviteNotifications,
    showToast: showCarromInviteToast,
    acceptInvite: () => true,
  },
};

/** Every game with what its invitations need. */
export const GAME_INVITES = GAMES.map((game) => ({ ...game, ...PARTS[game.key] }));

/** The game an invitation in the notifications is for, or undefined. */
export const gameOfInvite = (notification) =>
  GAME_INVITES.find(({ inviteType }) => inviteType === notification?.type);

/**
 * The window function that answers an invite from the notification menu:
 * acceptLudoInviteFromHeader, declineChessInviteFromHeader,
 * acceptCarromInviteFromHeader and so on. useGameInvites sets them.
 */
export const headerInviteHook = (answer, game) => `${answer}${game.name}InviteFromHeader`;
