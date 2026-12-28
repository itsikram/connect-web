import React, { useEffect, useLayoutEffect, useRef, useState } from "react";
import { CardArt } from "../components/art";
import { Avatar, Button, Dialog, shortName } from "../components/parts";
import { useSize } from "../hooks/useSize";
import { SUITS, cardName, handLayout, suitOf } from "../lib/cards";
import { firstName, scoreText } from "../lib/words";
import { ScoreTable } from "../police/PoliceTable";

export const TRICK_HOLD_MS = 1100;
const PLACES = ["bottom", "left", "top", "right"]; // turns go this way round

const sum = (list) => list.reduce((total, n) => total + n, 0);
const clamp = (value, min, max) => Math.max(min, Math.min(max, value));

/** How big the cards of the hand are and where each lies, for this much room. */
export const handSpots = (count, width, height) => {
  const rows = width < 560 && height > 480 && count > 7 ? 2 : 1;
  const perRow = rows === 2 ? Math.ceil(count / 2) : count;
  const cardWidth = Math.floor(clamp(Math.min(rows === 2 ? (width - 16) / 7 - 3 : width / 7.5, height * 0.125), 30, 92));
  const cardHeight = Math.round(cardWidth * 1.4);
  const rise = Math.round(cardHeight * 0.66);
  const spots = [];
  for (let row = 0; row < rows; row += 1) {
    const inRow = row === 0 ? perRow : count - perRow;
    handLayout(inRow, width, cardWidth, 3).left.forEach((left) => spots.push({ left, top: row * rise }));
  }
  return { spots, cardWidth, cardHeight, height: cardHeight + rise * (rows - 1) };
};

/** The last trick stays a moment, so it is seen who took it. */
const useHeldTrick = (match) => {
  const taken = sum(match.tricks);
  const before = useRef(taken);
  const [held, setHeld] = useState(null);
  useLayoutEffect(() => {
    if (taken <= before.current) {
      before.current = taken;
      return undefined;
    }
    before.current = taken;
    setHeld(match.lastTrick);
    const timer = setTimeout(() => setHeld(null), TRICK_HOLD_MS);
    return () => clearTimeout(timer);
  }, [taken]); // eslint-disable-line react-hooks/exhaustive-deps
  return match.trick.cards.length ? null : held;
};

const Seat = ({ player, match, place, turn, name }) => {
  const seat = player.seat;
  const bid = match.bids[seat];
  return (
    <div className={`callbreak-seat is-${place} ${turn ? "is-turn" : ""}`} data-testid={`callbreak-seat-${seat}`}>
      <Avatar player={player} size="sm" />
      <div>
        <strong>
          {name}
          {seat === match.dealer && (
            <span className="callbreak-dealer" title="Dealer" aria-label="Dealer">
              D
            </span>
          )}
        </strong>
        <span>
          {bid === null ? "No bid yet" : `${match.tricks[seat]} of ${bid}`} · {scoreText(match.totals[seat])}
        </span>
      </div>
      {player.isOffline && <em>Away</em>}
    </div>
  );
};

/**
 * Call Break. Only the hand of the person holding this device is ever drawn;
 * on a shared phone it waits behind "pass the phone".
 */
const CallBreakTable = ({ state, me, canAct, send, play }) => {
  const match = state.match;
  const players = state.players;
  const [tableRef, table] = useSize();
  const [feltRef, felt] = useSize();
  const [openKey, setOpenKey] = useState(null);
  const [sending, setSending] = useState(false);
  const [scores, setScores] = useState(false);
  const held = useHeldTrick(match);

  const shared = state.mode === "local" && state.mySeats.length > 1;
  const turn = state.turnSeat;
  const lastActor = useRef(state.mySeats[0]);
  if (shared && canAct) lastActor.current = turn;
  const viewSeat = shared ? lastActor.current : me >= 0 ? me : 0;
  // A new key after every move, so the cards are hidden again.
  const key = `${turn}:${match.seq}`;
  const revealed = !shared || (canAct && openKey === key);
  const cover = shared && canAct && !held && openKey !== key;
  const hand = (revealed && match.hands[viewSeat]) || null;
  const count = hand ? hand.length : match.counts[viewSeat];
  const myTurn = canAct && turn === viewSeat && revealed && !held;
  const bidding = myTurn && match.phase === "bid";
  const playing = myTurn && match.phase === "play";

  const heard = useRef(null);
  const bids = match.bids.filter((b) => b !== null).length;
  const onTable = match.trick.cards.length;
  const taken = sum(match.tricks);
  useEffect(() => {
    const before = heard.current;
    heard.current = { round: match.round, bids, onTable, taken };
    if (!before) {
      if (match.seq === 0) play("deal");
    } else if (match.round !== before.round) play("deal");
    else if (taken > before.taken) play("trick");
    else if (onTable > before.onTable) play("card");
    else if (bids > before.bids) play("bid");
  }, [match.round, bids, onTable, taken]); // eslint-disable-line react-hooks/exhaustive-deps

  const move = async (wanted) => {
    if (sending) return;
    setSending(true);
    await send(wanted);
    setSending(false);
  };

  const nameOf = (seat) => (seat === viewSeat && !shared && me >= 0 ? "You" : firstName(shortName(players[seat])));
  const relative = (seat) => (seat - viewSeat + 4) % 4;
  const layout = handSpots(count, table.width - 8, table.height);
  const trickWidth = Math.floor(clamp(Math.min(felt.width / 6.5, felt.height / 4.4), 30, 88));
  const trick = held ? held.cards : match.trick.cards;

  const turnText =
    turn === null
      ? ""
      : match.phase === "bid"
        ? nameOf(turn) === "You"
          ? "Your bid"
          : `${nameOf(turn)} is bidding`
        : nameOf(turn) === "You"
          ? "Your turn"
          : `${nameOf(turn)}'s turn`;
  const led = match.trick.cards.length ? SUITS[suitOf(match.trick.cards[0].card)].name : "";

  return (
    <div className="callbreak-table" ref={tableRef}>
      <div className="callbreak-felt" ref={feltRef} style={{ "--card": `${trickWidth}px` }}>
        {[1, 2, 3].map((offset) => {
          const seat = (viewSeat + offset) % 4;
          return (
            <Seat
              key={seat}
              player={players[seat]}
              match={match}
              place={PLACES[offset]}
              turn={turn === seat && !held}
              name={firstName(shortName(players[seat]))}
            />
          );
        })}
        <div className="callbreak-trick" aria-label="Cards on the table" role="group">
          {trick.map(({ seat, card }) => (
            <div
              key={card}
              className={`callbreak-played is-${PLACES[relative(seat)]} ${held ? `is-going to-${PLACES[relative(held.winner)]}` : ""}`}
            >
              <CardArt card={card} label={`${nameOf(seat)}: ${cardName(card)}`} />
            </div>
          ))}
        </div>

        {bidding && (
          <div className="callbreak-panel callbreak-bids" data-testid="callbreak-bids">
            <h2>How many tricks will you take?</h2>
            <div>
              {Array.from({ length: 13 }, (_, i) => i + 1).map((bid) => (
                <button key={bid} type="button" disabled={sending} onClick={() => move({ type: "bid", bid })} aria-label={`Bid ${bid}`}>
                  {bid}
                </button>
              ))}
            </div>
          </div>
        )}
        {match.phase === "roundEnd" && !held && (
          <div className="callbreak-panel" data-testid="callbreak-round">
            <h2>Round {match.round} is over</h2>
            <ul>
              {players.map((p) => {
                const points = match.history[match.history.length - 1][p.seat];
                return (
                  <li key={p.seat}>
                    <span>{nameOf(p.seat)}</span>
                    <span>
                      {match.tricks[p.seat]} of {match.bids[p.seat]}
                    </span>
                    <strong className={points < 0 ? "is-bad" : "is-good"}>{scoreText(points)}</strong>
                  </li>
                );
              })}
            </ul>
            {state.mySeat >= 0 && (
              <Button tone="main" disabled={sending} onClick={() => move({ type: "next" })}>
                Next round
              </Button>
            )}
          </div>
        )}
      </div>

      <div className="callbreak-bar">
        <Seat player={players[viewSeat]} match={match} place="bottom" turn={turn === viewSeat && !held} name={nameOf(viewSeat)} />
        <p role="status">
          {turnText}
          {playing && led ? ` · follow ${led.toLowerCase()}` : ""}
        </p>
        <Button tone="quiet" onClick={() => setScores(true)}>
          Scores
        </Button>
      </div>

      <div className="callbreak-hand" style={{ height: layout.height }} data-testid="callbreak-hand" aria-label="Your cards" role="group">
        {Array.from({ length: count }, (_, i) => {
          const card = hand ? hand[i] : null;
          const spot = layout.spots[i];
          const style = { left: spot.left, top: spot.top, width: layout.cardWidth, height: layout.cardHeight, animationDelay: `${i * 30}ms` };
          if (card === null) {
            return (
              <span key={`${match.round}-back-${i}`} className="callbreak-card is-back" style={style}>
                <CardArt />
              </span>
            );
          }
          const legal = playing && match.legal.includes(card);
          return (
            <button
              key={`${match.round}-${card}`}
              type="button"
              className={`callbreak-card ${legal ? "is-legal" : ""} ${playing && !legal ? "is-dim" : ""}`}
              style={style}
              disabled={!legal || sending}
              onClick={() => move({ type: "card", card })}
              aria-label={cardName(card)}
            >
              <CardArt card={card} />
            </button>
          );
        })}
      </div>

      {cover && (
        <div className="parlor-pass" data-testid="callbreak-pass">
          <Avatar player={players[turn]} size="lg" />
          <h2>Pass the phone to {firstName(shortName(players[turn]))}</h2>
          <p>Nobody else should look.</p>
          <Button tone="main" onClick={() => setOpenKey(key)}>
            Show my cards
          </Button>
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
          <ScoreTable players={players} history={match.history} totals={match.totals} format={scoreText} />
        </Dialog>
      )}
    </div>
  );
};

export default CallBreakTable;
