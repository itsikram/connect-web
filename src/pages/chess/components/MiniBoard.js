import React, { memo, useMemo } from "react";
import { fileIndex, placementOf, rankIndex } from "../lib/boardFeed";
import { PieceArt } from "./Piece";

/** A small picture of a position. */
const MiniBoard = memo(({ fen, flipped, lastMove }) => {
  const pieces = useMemo(() => placementOf(fen), [fen]);
  const style = (square) => {
    const x = flipped ? 7 - fileIndex(square) : fileIndex(square);
    const y = flipped ? rankIndex(square) : 7 - rankIndex(square);
    return { left: `${x * 12.5}%`, top: `${y * 12.5}%` };
  };
  return (
    <span className="chess-mini" aria-hidden="true">
      {[lastMove?.from, lastMove?.to].filter(Boolean).map((square) => (
        <span key={square} className="chess-mini__last" style={style(square)} />
      ))}
      {pieces.map((piece) => (
        <span key={piece.square} className="chess-mini__piece" style={style(piece.square)}>
          <PieceArt type={piece.type} color={piece.color} />
        </span>
      ))}
    </span>
  );
});

export default MiniBoard;
