import { useCallback, useEffect, useMemo, useReducer, useRef, useState } from "react";
import { createBoardFeed } from "../lib/boardFeed";

// How long to wait before asking again for a game that did not open.
const JOIN_AGAIN_MS = 4000;

/**
 * One server-hosted chess game on screen: joins its room (again after every
 * reconnect), follows `chess:state`, and offers the player's actions.
 *
 * joinInfo.status: "joining" | "ready" | "not_found" | "error"
 */
export const useChessGame = ({ socket, connected, request, gameId, onEvent, onRemoved }) => {
  const [, render] = useReducer((n) => n + 1, 0);
  const live = useRef({});
  live.current = { onEvent, onRemoved };

  const [feed] = useState(() =>
    createBoardFeed({
      onChange: () => render(),
      onEvent: (kind, detail) => live.current.onEvent?.(kind, detail),
    }),
  );
  useEffect(() => () => feed.dispose(), [feed]);

  const [joinInfo, setJoinInfo] = useState({ status: "joining", seat: -1, canJoin: false, invite: null });

  useEffect(() => {
    if (!socket || !gameId) return undefined;
    const mine = (fn) => (payload) => {
      if (payload?.gameId === gameId) fn(payload);
    };
    const onState = mine((state) => feed.push(state));
    const onGameRemoved = mine((payload) => live.current.onRemoved?.(payload.reason || "removed"));
    const onReplaced = mine(() => live.current.onRemoved?.("replaced"));
    socket.on("chess:state", onState);
    socket.on("chess:game:removed", onGameRemoved);
    socket.on("chess:seat:replaced", onReplaced);
    return () => {
      socket.off("chess:state", onState);
      socket.off("chess:game:removed", onGameRemoved);
      socket.off("chess:seat:replaced", onReplaced);
    };
  }, [socket, gameId, feed]);

  const join = useCallback(async () => {
    if (!gameId) return null;
    const result = await request("chess:join", { gameId });
    if (result?.ok) {
      if (result.state) feed.push(result.state);
      setJoinInfo({
        status: "ready",
        seat: Number.isInteger(result.seat) ? result.seat : -1,
        canJoin: Boolean(result.canJoin),
        invite: result.invite || null,
      });
    } else if (result?.error === "not_found") {
      setJoinInfo({ status: "not_found", seat: -1, canJoin: false, invite: null });
    } else {
      setJoinInfo((prev) => ({ ...prev, status: prev.status === "ready" ? "ready" : "error", message: result?.message }));
    }
    return result;
  }, [gameId, request, feed]);

  // Join when the board opens and after every reconnect (a new socket is not
  // in the game's room yet, and the game may have moved on meanwhile).
  useEffect(() => {
    if (!socket || !gameId || !connected) return undefined;
    let closed = false;
    let timer;
    const open = async () => {
      const result = await join();
      // Refused for the moment, or no answer at all: ask again until it opens.
      if (closed || result?.ok || result?.error === "not_found") return;
      timer = setTimeout(open, JOIN_AGAIN_MS);
    };
    open();
    return () => {
      closed = true;
      clearTimeout(timer);
    };
  }, [socket, gameId, connected, join]);

  // Leaving the board keeps the seat; the server marks this player away.
  useEffect(
    () => () => {
      if (socket && gameId) {
        try {
          socket.emit("chess:board:closed", { gameId });
        } catch (_e) {}
      }
    },
    [socket, gameId],
  );

  const actions = useMemo(() => {
    const act = async (event, payload = {}) => {
      const result = await request(event, { ...payload, gameId });
      if (result?.state) feed.push(result.state);
      return result;
    };
    return {
      join,
      accept: async () => {
        const result = await act("chess:accept");
        if (result?.ok) setJoinInfo({ status: "ready", seat: result.seat, canJoin: false, invite: null });
        return result;
      },
      decline: () => act("chess:invites:dismiss"),
      /** Shows the move at once; it goes back if the server refuses it. */
      move: async ({ from, to, promotion }) => {
        const ply = feed.getState()?.ply;
        if (!feed.playLocal({ from, to, promotion })) return { ok: false, error: "illegal_move" };
        const result = await act("chess:move", { ply, from, to, promotion });
        if (!result?.ok) {
          feed.rejectLocal();
          // No answer: the move may have arrived all the same, so ask.
          if (!result?.state) join();
        }
        return result;
      },
      undo: () => act("chess:undo"),
      draw: () => act("chess:draw"),
      resign: () => act("chess:resign"),
      answer: (what, yes) => act("chess:answer", { what, yes }),
      rematch: () => act("chess:rematch"),
      restart: () => act("chess:restart"),
      pause: () => act("chess:pause"),
      resume: () => act("chess:resume"),
      start: (level) => act("chess:start", { level }),
      invite: (to) => act("chess:invite", { to }),
      reinvite: () => act("chess:reinvite"),
      replaceWithComputer: (level) => act("chess:replace:bot", { level }),
      updateSeat: (playerIndex, seat) => act("chess:seat:update", { playerIndex, ...seat }),
      leave: () => request("chess:leave", { gameId }),
      reload: () => act("chess:state:get"),
      lookAt: (ply) => feed.lookAt(ply),
    };
  }, [feed, gameId, join, request]);

  return { snapshot: feed.snapshot(), joinInfo, actions };
};
