import React, { useEffect, useRef, useState } from "react";
import { Chit } from "../components/art";
import { Avatar, Button, Dialog, shortName } from "../components/parts";
import { firstName, guessText } from "../lib/words";

/**
 * Chor Police: four players around four chits. On a shared phone a hidden chit
 * is only shown after "pass the phone", and folds away again.
 */
const PoliceTable = ({ state, me, canAct, send, play }) => {
  const match = state.match;
  const { chits, phase, police, last, totals } = match;
  const players = state.players;
  const [peek, setPeek] = useState(null); // { seat, seq, open }
  const [scores, setScores] = useState(false);
  const [sending, setSending] = useState(false);

  const shared = state.mode === "local" && state.mySeats.length > 1;
  const reveal = phase !== "guess";
  const peeking = peek && peek.seq === match.seq ? peek : null;

  const heard = useRef(null);
  useEffect(() => {
    const before = heard.current;
    heard.current = { round: match.round, phase };
    if (!before) {
      if (phase === "guess") play("deal");
    } else if (match.round !== before.round) play("deal");
    else if (before.phase === "guess" && phase !== "guess") play(last?.correct ? "right" : "wrong");
  }, [match.round, phase]); // eslint-disable-line react-hooks/exhaustive-deps

  const move = async (wanted) => {
    setSending(true);
    await send(wanted);
    setSending(false);
  };

  const nameOf = (seat) => firstName(shortName(players[seat]));
  const mine = (seat) => !shared && seat === me;
  const guessing = canAct && phase === "guess";
  const names = players.map(shortName);
  const headline = reveal
    ? guessText(last, names, shared ? -1 : me)
    : guessing
      ? shared
        ? `${nameOf(police)}, find the chor`
        : "Find the chor"
      : `${nameOf(police)} is looking for the chor`;

  return (
    <div className="police-table">
      <p className={`police-headline ${reveal ? (last?.correct ? "is-right" : "is-wrong") : ""}`} role="status">
        {headline}
      </p>
      <ol className="police-seats">
        {players.map((player, seat) => {
          // What everybody sees, and what this person alone may see.
          const open = reveal || seat === police || seat === match.babu || mine(seat);
          const role = open ? chits[seat] : null;
          const secret = !reveal && seat !== police && seat !== match.babu;
          const suspect = guessing && secret;
          const gained = reveal && last ? last.points[seat] : null;
          return (
            <li
              key={seat}
              className={`police-seat ${seat === police ? "is-police" : ""} ${suspect ? "is-suspect" : ""} ${reveal && last?.guess === seat ? "is-named" : ""}`}
              data-testid={`police-seat-${seat}`}
            >
              <div className="police-seat__who">
                <Avatar player={player} size="sm" />
                <span>{mine(seat) ? "You" : shortName(player)}</span>
                <strong aria-label={`${totals[seat]} points`}>{totals[seat]}</strong>
                {secret && shared && state.mySeats.includes(seat) && (
                  <button
                    type="button"
                    className="police-peek"
                    onClick={() => setPeek({ seat, seq: match.seq, open: false })}
                    aria-label={`See the chit of ${nameOf(seat)}`}
                    title="See my chit"
                  >
                    <i className="fas fa-eye" aria-hidden="true" />
                  </button>
                )}
              </div>
              <div className="police-seat__chit" key={`${match.round}-${role || "folded"}`}>
                <Chit role={role} />
                {gained !== null && <span className={`police-gain ${gained ? "" : "is-none"}`}>+{gained}</span>}
              </div>
              {suspect ? (
                <Button tone="main" disabled={sending} onClick={() => move({ type: "guess", seat })} aria-label={`Name ${nameOf(seat)} as the chor`}>
                  Chor!
                </Button>
              ) : (
                <span className="police-seat__note">
                  {mine(seat) && secret ? "Only you see this" : player.isOffline ? "Away" : ""}
                </span>
              )}
            </li>
          );
        })}
      </ol>
      <div className="police-foot">
        <Button tone="quiet" onClick={() => setScores(true)}>
          Scores
        </Button>
        {phase === "reveal" && state.mySeat >= 0 && (
          <Button tone="main" disabled={sending} onClick={() => move({ type: "next" })} className="police-next">
            Next round
          </Button>
        )}
      </div>

      {peeking && (
        <div className="parlor-pass" data-testid="police-pass">
          {peeking.open ? (
            <>
              <div className="parlor-pass__chit">
                <Chit role={chits[peeking.seat]} />
              </div>
              <h2>{nameOf(peeking.seat)}, keep it to yourself</h2>
              <Button tone="main" onClick={() => setPeek(null)}>
                Hide my chit
              </Button>
            </>
          ) : (
            <>
              <Avatar player={players[peeking.seat]} size="lg" />
              <h2>Pass the phone to {nameOf(peeking.seat)}</h2>
              <p>Nobody else should look.</p>
              <Button
                tone="main"
                onClick={() => {
                  play("reveal");
                  setPeek({ ...peeking, open: true });
                }}
              >
                Open my chit
              </Button>
              <Button tone="quiet" onClick={() => setPeek(null)}>
                Back
              </Button>
            </>
          )}
        </div>
      )}

      {scores && (
        <Dialog
          title="Scores"
          onClose={() => setScores(false)}
          className="parlor-dialog--sheet"
          actions={
            <Button tone="main" wide onClick={() => setScores(false)}>
              Close
            </Button>
          }
        >
          <ScoreTable players={players} history={match.history} totals={totals} format={String} />
        </Dialog>
      )}
    </div>
  );
};

export const ScoreTable = ({ players, history, totals, format }) => (
  <div className="parlor-scores">
    <table>
      <thead>
        <tr>
          <th scope="col">Round</th>
          {players.map((p) => (
            <th scope="col" key={p.seat}>
              {firstName(shortName(p))}
            </th>
          ))}
        </tr>
      </thead>
      <tbody>
        {history.map((points, round) => (
          <tr key={round}>
            <th scope="row">{round + 1}</th>
            {points.map((value, seat) => (
              <td key={seat}>{format(value)}</td>
            ))}
          </tr>
        ))}
      </tbody>
      <tfoot>
        <tr>
          <th scope="row">Total</th>
          {totals.map((value, seat) => (
            <td key={seat}>{format(value)}</td>
          ))}
        </tr>
      </tfoot>
    </table>
  </div>
);

export default PoliceTable;
