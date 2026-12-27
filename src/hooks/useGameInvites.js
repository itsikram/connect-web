import { useEffect, useRef, useState } from "react";
import socket from "../common/socket";
import { GAME_INVITES, headerInviteHook } from "../utils/gameInvites";
import { dismissToast } from "../utils/toastUtils";

const MAX_INVITES = 20;

const normalize = (x) => ({
  from: x.by ?? x.from,
  name: x.name,
  avatar: x.avatar,
  cover: x.cover,
  gameId: x.gameId,
  slotIndex: x.slotIndex,
  playerCount: x.playerCount,
  reinvite: x.reinvite === true,
  inviteId: x.inviteId,
  ts: x.ts || Date.now(),
});

/**
 * Game invites on every page. The server hosts every game and keeps each
 * player's open invites (until accepted, declined or withdrawn):
 * `<game>:invites` is the full list, `<game>:invite` a new one. A game's page
 * handles its own invites, so no toasts while it is open.
 *
 * Returns the open invites by game key, for the notification menu.
 */
export default function useGameInvites({ profileId, myId, isAuthenticated, navigate }) {
  const [pending, setPending] = useState(() =>
    Object.fromEntries(GAME_INVITES.map(({ key }) => [key, []])),
  );
  const toastsRef = useRef({}); // game key -> its toast on screen, one at a time
  const shownRef = useRef(new Map()); // game key and invite -> when its toast was shown

  useEffect(() => {
    if (!profileId || !myId || !isAuthenticated) return undefined;

    const watch = (game) => {
      const { key } = game;
      const setInvites = (update) =>
        setPending((all) => ({ ...all, [key]: update(all[key]).slice(0, MAX_INVITES) }));

      const dismissInviteToast = () => {
        const toastId = toastsRef.current[key] ?? null;
        if (toastId === null) return;
        try {
          dismissToast(toastId);
        } catch (_e) {}
        toastsRef.current[key] = null;
      };

      // Answered either way: gone from the lists here and from the server's notifications.
      const settle = (invite) => {
        dismissInviteToast();
        game.markHandled(invite.gameId, invite.from);
        setInvites((list) => list.filter((inv) => String(inv.gameId) !== String(invite.gameId)));
        game.resolve(invite.gameId, invite.from);
      };

      const accept = (invite) => {
        if (!invite?.gameId) return;
        settle(invite);
        navigate(`${game.path}/${encodeURIComponent(invite.gameId)}`, {
          state: { acceptInvite: game.acceptInvite(invite) },
        });
      };

      const decline = (invite) => {
        if (!invite?.gameId) return;
        settle(invite);
        try {
          socket?.emit(`${key}:invites:dismiss`, { gameId: invite.gameId, by: invite.from });
        } catch (_e) {}
      };

      const announce = (invite) => {
        if (window.location.pathname.startsWith(game.path)) return;
        if (!game.shouldShow(invite.gameId, invite.from, invite)) return;
        const shown = shownRef.current;
        const inviteKey = `${key}:${invite.inviteId || `${invite.gameId}:${invite.from}`}`;
        const now = Date.now();
        const lastShown = shown.get(inviteKey);
        if (lastShown && now - lastShown < 30000) return;
        shown.set(inviteKey, now);
        for (const [shownKey, at] of shown.entries()) {
          if (now - at > 60000) shown.delete(shownKey);
        }
        dismissInviteToast();
        toastsRef.current[key] = game.showToast(
          invite.name || "A connect",
          invite.avatar,
          () => accept(invite),
          () => decline(invite),
        );
      };

      const onInvite = (payload) => {
        if (!payload?.gameId) return;
        if (payload.to && String(payload.to) !== String(myId)) return;
        const invite = normalize(payload);
        setInvites((list) => [
          invite,
          ...list.filter((inv) => String(inv.gameId) !== String(invite.gameId)),
        ]);
        announce(invite);
      };

      const onInvites = (payload) => {
        const list = (Array.isArray(payload?.invites) ? payload.invites : [])
          .map(normalize)
          .filter((inv) => inv.gameId);
        setInvites(() => list);
        // An invite that is no longer open: drop its toast.
        if (!list.length) dismissInviteToast();
        if (list[0]) announce(list[0]);
      };

      const acceptHook = headerInviteHook("accept", game);
      const declineHook = headerInviteHook("decline", game);
      window[acceptHook] = accept;
      window[declineHook] = decline;

      if (socket) {
        socket.on(`${key}:invite`, onInvite);
        socket.on(`${key}:invites`, onInvites);
        if (socket.connected) {
          try {
            socket.emit(`${key}:invites:get`, {});
          } catch (_e) {}
        }
      }

      return () => {
        delete window[acceptHook];
        delete window[declineHook];
        if (socket) {
          socket.off(`${key}:invite`, onInvite);
          socket.off(`${key}:invites`, onInvites);
        }
      };
    };

    const stops = GAME_INVITES.map(watch);
    return () => stops.forEach((stop) => stop());
  }, [profileId, myId, isAuthenticated, navigate]);

  return pending;
}
