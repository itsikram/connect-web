import { useCallback, useEffect, useRef, useState } from "react";
import { dismissToast, showChessInviteToast } from "../../../utils/toastUtils";
import { markChessInviteHandled, resolveChessInviteNotifications } from "../../../utils/chessInviteUtils";

const normalize = (invite) => ({ ...invite, from: invite.from || invite.by, by: invite.by || invite.from });

/**
 * Open chess invites for this player. The server keeps them until they are
 * accepted, declined or withdrawn; a new one also shows a toast.
 */
export const useChessInvites = ({ socket, connected, me, currentGameId, onAccept, playSound }) => {
  const [invites, setInvites] = useState([]);
  const toastRef = useRef(null);
  const shownRef = useRef(new Set());
  const live = useRef({});
  live.current = { onAccept, currentGameId, playSound };

  const dropToast = useCallback(() => {
    if (toastRef.current == null) return;
    try {
      dismissToast(toastRef.current);
    } catch (_e) {}
    toastRef.current = null;
  }, []);

  const decline = useCallback(
    (invite) => {
      if (!invite?.gameId) return;
      markChessInviteHandled(invite.gameId, invite.from);
      setInvites((prev) => prev.filter((i) => i.gameId !== invite.gameId));
      socket?.emit("chess:invites:dismiss", { gameId: invite.gameId });
      resolveChessInviteNotifications(invite.gameId, invite.from);
      dropToast();
    },
    [socket, dropToast],
  );

  const accept = useCallback(
    (invite) => {
      if (!invite?.gameId) return;
      dropToast();
      setInvites((prev) => prev.filter((i) => i.gameId !== invite.gameId));
      live.current.onAccept?.(invite);
    },
    [dropToast],
  );

  useEffect(() => {
    if (!socket || !me) return undefined;
    const here = (invite) => String(invite.gameId) === String(live.current.currentGameId);
    const announce = (invite) => {
      if (here(invite)) return;
      const key = invite.inviteId || `${invite.gameId}:${invite.ts}`;
      if (shownRef.current.has(key)) return;
      shownRef.current.add(key);
      dropToast();
      live.current.playSound?.("offer");
      // The menu lists its invitations; a toast is for the middle of a game.
      if (!live.current.currentGameId) return;
      toastRef.current = showChessInviteToast(
        invite.name || "A connect",
        invite.avatar,
        () => accept(invite),
        () => decline(invite),
      );
    };
    const onList = (payload) => {
      const list = (Array.isArray(payload?.invites) ? payload.invites : []).map(normalize).filter((i) => !here(i));
      setInvites(list);
      if (list[0]) announce(list[0]);
      else dropToast();
    };
    const onOne = (payload) => {
      if (!payload?.gameId || (payload.to && String(payload.to) !== String(me))) return;
      const invite = normalize(payload);
      if (!here(invite)) setInvites((prev) => [invite, ...prev.filter((i) => i.gameId !== invite.gameId)]);
      announce(invite);
    };
    socket.on("chess:invites", onList);
    socket.on("chess:invite", onOne);
    return () => {
      socket.off("chess:invites", onList);
      socket.off("chess:invite", onOne);
    };
  }, [socket, me, accept, decline, dropToast]);

  useEffect(() => {
    if (socket && connected && me) socket.emit("chess:invites:get", {});
  }, [socket, connected, me]);

  useEffect(() => () => dropToast(), [dropToast]);

  return { invites, accept, decline };
};
