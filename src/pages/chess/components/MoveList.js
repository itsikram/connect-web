import React, { useEffect, useRef } from "react";

/** The moves so far. A tap on one shows the board as it was then. */
const MoveList = ({ moves, shownPly, livePly, onLook }) => {
  const listRef = useRef(null);
  const at = shownPly ?? livePly;

  // Keep the shown move in sight without moving the page itself.
  useEffect(() => {
    const list = listRef.current;
    const move = list?.querySelector(".is-shown");
    if (!list || !move) {
      if (list) list.scrollTop = 0;
      return;
    }
    const box = list.getBoundingClientRect();
    const item = move.getBoundingClientRect();
    if (item.top < box.top || item.bottom > box.bottom) list.scrollTop += item.top - box.top - box.height / 2;
    if (item.left < box.left || item.right > box.right) list.scrollLeft += item.left - box.left - box.width / 2;
  }, [at, moves.length]);

  const pairs = [];
  for (let i = 0; i < moves.length; i += 2) pairs.push([moves[i], moves[i + 1]]);

  const move = (san, ply) =>
    san ? (
      <button
        type="button"
        className={`chess-moves__move ${ply === at ? "is-shown" : ""}`}
        onClick={() => onLook(ply)}
        aria-current={ply === at || undefined}
        aria-label={`Move ${Math.ceil(ply / 2)}, ${ply % 2 ? "White" : "Black"}: ${san}`}
      >
        {san}
      </button>
    ) : (
      <span />
    );

  return (
    <div className="chess-moves">
      <div className="chess-moves__nav">
        <button type="button" onClick={() => onLook(at - 1)} disabled={at <= 0} aria-label="One move back" title="One move back">
          <i className="fas fa-chevron-left" aria-hidden="true" />
        </button>
      </div>
      <ol className="chess-moves__list" ref={listRef}>
        {pairs.length === 0 && <li className="chess-moves__none">No moves yet</li>}
        {pairs.map(([white, black], index) => (
          <li key={index} className="chess-moves__pair">
            <span className="chess-moves__number">{index + 1}.</span>
            {move(white, index * 2 + 1)}
            {move(black, index * 2 + 2)}
          </li>
        ))}
      </ol>
      <div className="chess-moves__nav">
        <button type="button" onClick={() => onLook(at + 1)} disabled={at >= livePly} aria-label="One move forward" title="One move forward">
          <i className="fas fa-chevron-right" aria-hidden="true" />
        </button>
      </div>
    </div>
  );
};

export default MoveList;
