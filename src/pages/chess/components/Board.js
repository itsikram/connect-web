import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { isLightSquare, kingSquare, placementOf, targetsFrom } from "../lib/boardFeed";
import { BoardPiece, PieceArt, pieceName, placeOf } from "./Piece";
import BoardEffects from "./BoardEffects";

const FILES = "abcdefgh";
const DRAG_AFTER_PX = 5;
const SAME_TAP_MS = 350;
const PROMOTIONS = ["q", "r", "b", "n"];
const PROMOTION_NAMES = { q: "Queen", r: "Rook", b: "Bishop", n: "Knight" };
const ARROWS = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] };

const squareAt = (x, y, flipped) => {
  if (x < 0 || y < 0 || x > 7 || y > 7) return null;
  const file = flipped ? 7 - x : x;
  const rank = flipped ? y : 7 - y;
  return `${FILES[file]}${rank + 1}`;
};

/**
 * The board: tap a piece and then a square, or drag it there. `movable` is
 * the colour this player may move now, or null.
 */
const Board = ({ snapshot, flipped, movable, onMove, onRefuse, onPick, effects, result, shaking, children }) => {
  const { pieces, fen, lastMove, check } = snapshot;
  const rootRef = useRef(null);
  const [selected, setSelected] = useState(null);
  const [drag, setDrag] = useState(null); // { square, x, y, over }
  const [promoting, setPromoting] = useState(null); // { from, to, color }
  const [cursor, setCursor] = useState(null);
  const press = useRef(null);
  const askedAt = useRef(0);

  const occupied = useMemo(() => {
    const map = new Map();
    placementOf(fen).forEach((piece) => map.set(piece.square, piece));
    return map;
  }, [fen]);

  // The position changed or it is no longer our turn: nothing stays picked up.
  useEffect(() => {
    setSelected(null);
    setDrag(null);
    setPromoting(null);
    press.current = null;
  }, [fen, movable]);

  const isMine = useCallback((square) => Boolean(movable && occupied.get(square)?.color === movable), [movable, occupied]);
  const targets = useMemo(() => new Map(targetsFrom(selected ? fen : null, selected).map((t) => [t.to, t])), [fen, selected]);

  const select = (square) => {
    setSelected(square);
    if (square) onPick?.(square);
  };

  const attempt = (from, to) => {
    const target = targetsFrom(fen, from).find((t) => t.to === to);
    if (!target) return false;
    setSelected(null);
    if (target.promotion) {
      askedAt.current = Date.now();
      setPromoting({ from, to, color: movable });
    } else onMove({ from, to });
    return true;
  };

  /** A tap or a key press on a square. */
  const choose = (square) => {
    if (!movable) return;
    if (selected && selected !== square && attempt(selected, square)) return;
    if (isMine(square)) select(square === selected ? null : square);
    else {
      if (selected) onRefuse?.();
      setSelected(null);
    }
  };

  // ------------------------------------------------------------- pointer

  const pointOf = (event) => {
    const box = rootRef.current.getBoundingClientRect();
    const size = box.width / 8 || 1;
    return { x: (event.clientX - box.left) / size, y: (event.clientY - box.top) / size };
  };

  const onPointerDown = (event) => {
    if (!movable || promoting || (event.pointerType === "mouse" && event.button !== 0)) return;
    const at = pointOf(event);
    const square = squareAt(Math.floor(at.x), Math.floor(at.y), flipped);
    if (!square) return;
    press.current = { square, startX: event.clientX, startY: event.clientY, id: event.pointerId, wasSelected: selected === square, dragging: false };
    if (isMine(square)) {
      if (selected !== square) select(square);
      try {
        rootRef.current.setPointerCapture?.(event.pointerId);
      } catch (_e) {}
    }
  };

  const onPointerMove = (event) => {
    const now = press.current;
    if (!now || now.id !== event.pointerId || !isMine(now.square)) return;
    if (!now.dragging) {
      if (Math.hypot(event.clientX - now.startX, event.clientY - now.startY) < DRAG_AFTER_PX) return;
      now.dragging = true;
    }
    const at = pointOf(event);
    // On touch screens the piece floats above the finger that hides it.
    const lift = event.pointerType === "touch" ? 0.75 : 0;
    const x = Math.max(-0.5, Math.min(7.5, at.x - 0.5));
    const y = Math.max(-0.9, Math.min(7.5, at.y - 0.5 - lift));
    setDrag({ square: now.square, x, y, over: squareAt(Math.floor(at.x), Math.floor(at.y), flipped) });
  };

  const onPointerUp = (event) => {
    const now = press.current;
    press.current = null;
    if (!now || now.id !== event.pointerId) return;
    if (now.dragging) {
      const at = pointOf(event);
      const to = squareAt(Math.floor(at.x), Math.floor(at.y), flipped);
      setDrag(null);
      if (to && to !== now.square && !attempt(now.square, to)) onRefuse?.();
      return;
    }
    if (isMine(now.square)) {
      if (now.wasSelected) setSelected(null);
      return;
    }
    choose(now.square);
  };

  const onPointerCancel = () => {
    press.current = null;
    setDrag(null);
  };

  // ------------------------------------------------------------ keyboard

  const onKeyDown = (event) => {
    const step = ARROWS[event.key];
    if (event.key === "Escape" && (selected || promoting)) {
      event.stopPropagation();
      setSelected(null);
      setPromoting(null);
      return;
    }
    const at = event.target?.dataset?.square;
    if (!step || !at) return;
    event.preventDefault();
    event.stopPropagation();
    const place = placeOf(at, flipped);
    const next = squareAt(place.x + step[0], place.y + step[1], flipped);
    if (!next) return;
    setCursor(next);
    rootRef.current.querySelector(`button[data-square="${next}"]`)?.focus();
  };

  const checkedKing = check ? kingSquare(fen, String(fen).split(" ")[1]) : null;
  const beaten = result?.winner ? kingSquare(fen, result.winner === "w" ? "b" : "w") : null;
  const winnerKing = result?.winner ? kingSquare(fen, result.winner) : null;
  const tabStop = cursor || (flipped ? "e7" : "e2");

  const squares = [];
  for (let y = 0; y < 8; y += 1) {
    for (let x = 0; x < 8; x += 1) {
      const square = squareAt(x, y, flipped);
      const piece = occupied.get(square);
      const target = targets.get(square);
      const names = ["chess-square", isLightSquare(square) ? "is-light" : "is-dark"];
      if (lastMove && (lastMove.from === square || lastMove.to === square)) names.push("is-last");
      if (selected === square) names.push("is-selected");
      if (target) names.push(target.capture ? "is-capture" : "is-target");
      if (drag?.over === square && target) names.push("is-over");
      if (checkedKing === square) names.push("is-check");
      if (isMine(square)) names.push("is-mine");
      const label = [square, piece ? pieceName(piece.type, piece.color) : "empty"];
      if (target) label.push(target.capture ? "can capture" : "can move here");
      squares.push(
        <button
          key={square}
          type="button"
          className={names.join(" ")}
          data-square={square}
          tabIndex={square === tabStop ? 0 : -1}
          aria-label={label.join(", ")}
          aria-pressed={selected === square || undefined}
          onFocus={() => setCursor(square)}
          // Taps and drags are handled above; this is the keyboard and screen readers.
          onClick={(event) => {
            if (event.detail === 0) choose(square);
          }}
        >
          {x === 0 && <span className="chess-square__rank" aria-hidden="true">{square[1]}</span>}
          {y === 7 && <span className="chess-square__file" aria-hidden="true">{square[0]}</span>}
        </button>,
      );
    }
  }

  // On a phone the tap that opened the choice also clicks what is now under
  // the finger; that click is not an answer.
  const answer = (event, type) => {
    if (event.detail > 0 && Date.now() - askedAt.current < SAME_TAP_MS) return;
    const { from, to } = promoting;
    setPromoting(null);
    if (type) onMove({ from, to, promotion: type });
  };

  const promotionPlace = promoting ? placeOf(promoting.to, flipped) : null;

  return (
    <div className={`chess-frame ${shaking ? `chess-frame--${shaking}` : ""}`}>
      <div
        ref={rootRef}
        className={`chess-board ${movable ? "is-active" : ""} ${drag ? "is-dragging" : ""}`}
        role="group"
        aria-label="Chess board"
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
        onPointerCancel={onPointerCancel}
        onKeyDown={onKeyDown}
      >
        <div className="chess-board__squares">{squares}</div>
        <div className="chess-board__pieces" aria-hidden="true">
          {pieces.map((piece) => (
            <BoardPiece
              key={piece.id}
              piece={piece}
              flipped={flipped}
              drag={drag && !piece.taken && drag.square === piece.square ? drag : null}
              moving={!piece.taken && lastMove?.to === piece.square}
              fallen={beaten === piece.square && !piece.taken}
              celebrate={winnerKing === piece.square && !piece.taken}
            />
          ))}
        </div>
        <BoardEffects effects={effects} flipped={flipped} />
        {promoting && (
          <div className="chess-promotion" onPointerDown={(event) => event.stopPropagation()}>
            <button type="button" className="chess-promotion__cancel" onClick={(event) => answer(event, null)} aria-label="Cancel" />
            <div
              className={`chess-promotion__list ${promotionPlace.y > 3 ? "is-up" : ""}`}
              style={{ left: `${promotionPlace.x * 12.5}%` }}
              role="dialog"
              aria-label="Choose a piece"
            >
              {PROMOTIONS.map((type, index) => (
                <button
                  key={type}
                  type="button"
                  autoFocus={index === 0}
                  className="chess-promotion__piece"
                  style={{ animationDelay: `${index * 45}ms` }}
                  aria-label={PROMOTION_NAMES[type]}
                  onClick={(event) => answer(event, type)}
                >
                  <PieceArt type={type} color={promoting.color} />
                </button>
              ))}
            </div>
          </div>
        )}
        {children}
      </div>
    </div>
  );
};

export default Board;
