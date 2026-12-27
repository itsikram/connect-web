import { useCallback, useEffect, useMemo, useReducer, useRef, useState } from "react";
import { createTableFeed } from "../lib/tableFeed";
import { isStill } from "../lib/view";

// How long to wait before asking again for a game that did not open.
const JOIN_AGAIN_MS = 4000;

/**
 * One server-hosted carrom game on screen: joins its room (again after every
 * reconnect), follows `carrom:state`, and offers the player's actions.
 *
 * joinInfo.status: "joining" | "ready" | "not_found" | "error"
 */
export const useCarromGame = ({ socket, connected, request, gameId, onEvent, onAim, onRemoved }) => {
  const [, render] = useReducer((n) => n + 1, 0);
  const live = useRef({});
  live.current = { onEvent, onAim, onRemoved };

  const [feed] = useState(() =>
    createTableFeed({
      onChange: () => render(),
      onEvent: (kind, detail) => live.current.onEvent?.(kind, detail),
      instant: isStill,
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
    const onOtherAim = mine((payload) => live.current.onAim?.(payload));
    const onGameRemoved = mine((payload) => live.current.onRemoved?.(payload.reason || "removed"));
    const onReplaced = mine(() => live.current.onRemoved?.("replaced"));
    socket.on("carrom:state", onState);
    socket.on("carrom:aim", onOtherAim);
    socket.on("carrom:game:removed", onGameRemoved);
    socket.on("carrom:seat:replaced", onReplaced);
    return () => {
      socket.off("carrom:state", onState);
      socket.off("carrom:aim", onOtherAim);
      socket.off("carrom:game:removed", onGameRemoved);
      socket.off("carrom:seat:replaced", onReplaced);
    };
  }, [socket, gameId, feed]);

  const join = useCallback(async () => {
    if (!gameId) return null;
    const result = await request("carrom:join", { gameId });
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
          socket.emit("carrom:board:closed", { gameId });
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
        const result = await act("carrom:accept");
        if (result?.ok) setJoinInfo({ status: "ready", seat: result.seat, canJoin: false, invite: null });
        return result;
      },
      decline: () => act("carrom:invites:dismiss"),
      /** Plays the shot at once; everything goes back if the server refuses it. */
      shoot: async ({ x, dx, dy, power }) => {
        const shots = feed.getState()?.shots;
        if (!feed.shootLocal({ x, dx, dy, power })) return { ok: false, error: "bad_shot" };
        const result = await act("carrom:shoot", { shots, x, dx, dy, power });
        if (!result?.ok) {
          const undone = feed.rejectLocal(shots);
          // No answer, but the board that came since has the shot on it.
          if (!undone && !result?.state && feed.getLatest()?.shots > shots) return { ok: true };
          // It may have arrived all the same, so ask.
          if (!result?.state) join();
        }
        return result;
      },
      resign: () => act("carrom:resign"),
      answer: (what, yes) => act("carrom:answer", { what, yes }),
      rematch: () => act("carrom:rematch"),
      restart: () => act("carrom:restart"),
      pause: () => act("carrom:pause"),
      resume: () => act("carrom:resume"),
      start: (level) => act("carrom:start", { level }),
      invite: (to) => act("carrom:invite", { to }),
      reinvite: () => act("carrom:reinvite"),
      replaceWithComputer: (level) => act("carrom:replace:bot", { level }),
      updateSeat: (playerIndex, seat) => act("carrom:seat:update", { playerIndex, ...seat }),
      leave: () => request("carrom:leave", { gameId }),
      replay: () => feed.replay(),
      skip: () => feed.skip(),
    };
  }, [feed, gameId, join, request]);

  /** Lets the other person see this player aim. Nobody waits for an answer. */
  const shareAim = useCallback((aim) => socket?.emit("carrom:aim", { gameId, ...aim }), [socket, gameId]);

  return { snapshot: feed.snapshot(), joinInfo, actions, shareAim };
};
