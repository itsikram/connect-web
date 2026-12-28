// What the pool table says about what just happened.
import { firstName } from "../lib/words";
import { shortName } from "../components/parts";

export const GROUP_NAMES = { solid: "Solids", stripe: "Stripes" };

const FOULS = {
  scratch: "The white went in.",
  no_hit: "No ball was touched.",
  wrong_ball: "Wrong ball first.",
  no_rail: "No ball reached a cushion.",
  bad_break: "Weak break.",
};
const LOSSES = {
  eight_early: "potted the 8 too early.",
  eight_foul: "fouled on the 8.",
  eight_wrong_pocket: "sent the 8 to the wrong pocket.",
};

export const nameOf = (state, seat) =>
  seat === state.mySeat && state.mode !== "local" ? "You" : firstName(shortName(state.players[seat]));

/** The line after a shot: { text, tone: 'foul' | 'good' | 'plain' }, or null. */
export const outcomeLine = (event, state) => {
  const shooter = nameOf(state, event.seat);
  const other = nameOf(state, 1 - event.seat);
  const has = (who) => (who === "You" ? "have" : "has");
  if (event.winner !== null) {
    if (event.reason === "eight") return { text: `${shooter} potted the 8!`, tone: "good" };
    return { text: `${shooter} ${LOSSES[event.reason] || "lost on the 8."}`, tone: "foul" };
  }
  if (event.rerack) return { text: "The 8 dropped on the break. Racked again.", tone: "plain" };
  if (event.foul === "bad_break") return { text: `${FOULS.bad_break} ${other} ${other === "You" ? "choose" : "chooses"}.`, tone: "foul" };
  if (event.foul) return { text: `Foul. ${FOULS[event.foul]} ${other} ${has(other)} ball in hand.`, tone: "foul" };
  if (event.group) return { text: `${shooter} ${has(shooter)} ${GROUP_NAMES[event.group].toLowerCase()}.`, tone: "good" };
  if (event.again) return { text: `${shooter} ${shooter === "You" ? "shoot" : "shoots"} again.`, tone: "good" };
  return null;
};

export const turnLine = (state) => {
  const name = nameOf(state, state.match.turn);
  return name === "You" ? "Your turn" : `${name}'s turn`;
};

export const choiceLine = (event, state) => {
  const name = nameOf(state, event.seat);
  if (event.choice === "rebreak") return { text: `Racked again. ${name} ${name === "You" ? "break" : "breaks"}.`, tone: "plain" };
  return { text: `${name} ${name === "You" ? "play" : "plays"} the table as it lies.`, tone: "plain" };
};
