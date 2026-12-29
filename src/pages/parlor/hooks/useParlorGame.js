import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { keepAskingGameServer } from "../../../utils/keepAskingGameServer";

/** A state with the same epoch and a lower or equal version is old. */
export const isNewer = (current, next) => !current || current.epoch !== next.epoch || next.version > current.version;

/**
 * One game on screen: joins it (again after every reconnect), follows
 * `<key>:state` and offers the player's actions.
 *
 * joinInfo.status: "joining" | "ready" | "not_found" | "password" | "error"
 */
export const useParlorGame = ({ key, link, gameId }) => {
  const { socket, connected, request } = link;
  const [state, setState] = useState(null);
  const [joinInfo, setJoinInfo] = useState({ status: "joining", canJoin: false, invite: null });
  const [removed, setRemoved] = useState(null);
  const stateRef = useRef(null);
  const aimListeners = useRef(new Set());

  const push = useCallback(
    (next) => {
      if (!next || next.gameId !== gameId || !isNewer(stateRef.current, next)) return;
      stateRef.current = next;
      setState(next);
    },
    [gameId],
  );

  useEffect(() => {
    if (!socket) return undefined;
    const mine = (fn) => (payload) => {
      if (payload?.gameId === gameId) fn(payload);
    };
    const handlers = {
      state: push,
      aim: mine((payload) => aimListeners.current.forEach((fn) => fn(payload))),
      "game:removed": mine((payload) => setRemoved(payload.reason || "removed")),
      "seat:replaced": mine(() => setRemoved("replaced")),
    };
    const names = Object.keys(handlers);
    names.forEach((name) => socket.on(`${key}:${name}`, handlers[name]));
    return () => names.forEach((name) => socket.off(`${key}:${name}`, handlers[name]));
  }, [socket, key, gameId, push]);

  const join = useCallback(async () => {
    const result = await request(`${key}:join`, { gameId });
    if (result?.ok) {
      push(result.state);
      setJoinInfo({ status: "ready", canJoin: Boolean(result.canJoin), invite: result.invite || null });
    } else if (result?.error === "not_found" || result?.error === "password") {
      setJoinInfo({ status: result.error, canJoin: false, invite: null });
    } else {
      setJoinInfo((prev) => ({ ...prev, status: prev.status === "ready" ? "ready" : "error", message: result?.message }));
    }
    return result;
  }, [key, gameId, request, push]);

  useEffect(() => {
    if (!socket || !connected) return undefined;
    return keepAskingGameServer(join);
  }, [socket, connected, join]);

  // Leaving the table keeps the seat; this player is marked away.
  useEffect(
    () => () => {
      try {
        socket?.emit(`${key}:board:closed`, { gameId });
      } catch (_e) {}
    },
    [socket, key, gameId],
  );

  const actions = useMemo(() => {
    const act = async (name, payload = {}) => {
      const result = await request(`${key}:${name}`, { ...payload, gameId });
      if (result?.state) push(result.state);
      return result;
    };
    return {
      join,
      accept: async () => {
        const result = await act("accept");
        if (result?.ok) setJoinInfo({ status: "ready", canJoin: false, invite: null });
        return result;
      },
      decline: () => act("invites:dismiss"),
      move: (move) => act("move", { seq: stateRef.current?.match?.seq, move }),
      resign: () => act("resign"),
      answer: (what, yes) => act("answer", { what, yes }),
      rematch: () => act("rematch"),
      restart: () => act("restart"),
      pause: () => act("pause"),
      resume: () => act("resume"),
      start: (level) => act("start", { level }),
      invite: (to, seat) => act("invite", { to, seat }),
      reinvite: () => act("reinvite"),
      replaceWithComputer: (playerIndex, level) => act("replace:bot", { playerIndex, level }),
      updateSeat: (playerIndex, seat) => act("seat:update", { playerIndex, ...seat }),
      leave: () => request(`${key}:leave`, { gameId }),
    };
  }, [key, gameId, request, push, join]);

  /** Pool: shows the others where this player is aiming. Nobody waits for it. */
  const sendAim = useCallback((aim) => socket?.emit(`${key}:aim`, { gameId, aim }), [socket, key, gameId]);
  const onAim = useCallback((fn) => {
    aimListeners.current.add(fn);
    return () => aimListeners.current.delete(fn);
  }, []);

  return { state, joinInfo, removed, actions, sendAim, onAim };
};
