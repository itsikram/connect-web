// Turns the states of a game into what the table shows. A shot arrives as a few
// numbers; it is played out here with the same physics as the host, and only
// then does the new board, turn and score appear. States keep their order.
import { simulate } from "../lib/poolPhysics";

export const REST_MS = 200; // a breath between the last ball stopping and the verdict
const QUIET = 45; // touches slower than this can't be heard
const SOUND_GAP_MS = 28;
const MAX_SOUNDS = 40;
const FAR_BEHIND = 2; // shots waiting: only the newest is still worth watching

const shotEventOf = (state) => {
  const action = state.lastAction;
  return action?.type === "move" && action.event ? action.event : null;
};

/** What is worth hearing: the loudest of the touches that fall together. */
const soundsOf = (events) => {
  const heard = [];
  events.forEach((event) => {
    if (event.type === "cue" || (event.type !== "pocket" && event.speed < QUIET)) return;
    const last = heard[heard.length - 1];
    if (event.type !== "pocket" && last && last.type !== "pocket" && event.t - last.t < SOUND_GAP_MS) {
      if (event.speed > last.speed) heard[heard.length - 1] = { ...event, t: last.t };
      return;
    }
    heard.push(event);
  });
  return heard.slice(0, MAX_SOUNDS);
};

/**
 * onChange()            read snapshot() again
 * onEvent(kind, detail) shot, hit, wall, pocket (sounds), outcome, choose
 * instant()             true: shots are not animated (reduced motion)
 */
export const createShotFeed = ({ onChange, onEvent, instant = () => false }) => {
  let shown = null;
  let queue = [];
  let playing = null; // { id, event, sim, next, startedAt }
  let ids = 0;
  const timers = new Set();

  const later = (ms, fn) => {
    const timer = setTimeout(() => {
      timers.delete(timer);
      fn();
    }, ms);
    timers.add(timer);
  };
  const halt = () => {
    timers.forEach((timer) => clearTimeout(timer));
    timers.clear();
    playing = null;
  };

  const finish = () => {
    const done = playing;
    halt();
    shown = done.next;
    onEvent("outcome", { event: done.event, state: done.next });
    run();
    onChange();
  };

  const play = (next, event) => {
    const sim = simulate(event.from, event.shot);
    ids += 1;
    playing = { id: ids, event, sim, next, startedAt: Date.now() };
    onEvent("shot", { event });
    if (instant()) {
      if (event.potted.length) onEvent("pocket", { speed: 0 });
      finish();
      return;
    }
    soundsOf(sim.events).forEach((sound) => later(sound.t, () => onEvent(sound.type, sound)));
    later(sim.duration + REST_MS, finish);
  };

  function run() {
    while (queue.length && !playing) {
      const next = queue.shift();
      const fresh = next.match.seq > shown.match.seq ? shotEventOf(next) : null;
      if (fresh?.type === "shot") play(next, fresh);
      else {
        shown = next;
        if (fresh?.type === "choose") onEvent("choose", { event: fresh, state: next });
      }
    }
  }

  const newest = () => queue[queue.length - 1] || playing?.next || shown;

  return {
    push(next) {
      const last = newest();
      if (last && last.epoch === next.epoch && next.version <= last.version) return;
      if (!last || last.epoch !== next.epoch) {
        // The first state, or the game was loaded again: shown as it is.
        halt();
        queue = [];
        shown = next;
      } else {
        queue.push(next);
        const shots = queue.filter((state) => shotEventOf(state)?.type === "shot");
        if (shots.length > FAR_BEHIND) queue = queue.slice(queue.indexOf(shots[shots.length - 1]));
        run();
      }
      onChange();
    },
    /** Jumps to the end of the shot on screen. */
    skip() {
      if (playing) finish();
    },
    /** Ends every wait and shows the newest state. */
    stop() {
      const last = newest();
      halt();
      queue = [];
      shown = last;
    },
    snapshot: () => ({ state: shown, playing }),
  };
};
