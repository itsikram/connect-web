import React from "react";
import { COURT_PATHS, RANKS, ROLE_ART, SUIT_PATHS, cardName, isRed, rankOf, suitOf } from "../lib/cards";
import { ROLE_NAMES } from "../lib/words";
import { POINTS } from "../lib/police";

/** A playing card drawn for Connect. Without `card` it lies face down. */
export const CardArt = ({ card, label }) => {
  if (card === undefined || card === null) {
    return (
      <svg className="parlor-card" viewBox="0 0 50 70" aria-hidden="true">
        <rect x="0.5" y="0.5" width="49" height="69" rx="5" fill="#0f5e78" stroke="#dff7fd" />
        <rect x="4" y="4" width="42" height="62" rx="3" fill="none" stroke="#58d8f0" strokeOpacity="0.55" />
        <path d="M25 17l13 18-13 18-13-18z" fill="#12c8ea" fillOpacity="0.45" />
        <circle cx="25" cy="35" r="6" fill="#dff7fd" />
      </svg>
    );
  }
  const suit = suitOf(card);
  const rank = rankOf(card);
  const color = isRed(card) ? "#c8202f" : "#17202b";
  const court = COURT_PATHS[rank];
  return (
    <svg className="parlor-card" viewBox="0 0 50 70" role="img" aria-label={label || cardName(card)}>
      <rect x="0.5" y="0.5" width="49" height="69" rx="5" fill="#fbfaf6" stroke="#b9c2cc" />
      <text x="10" y="17" textAnchor="middle" fill={color} fontSize={rank === 8 ? 15 : 17} fontWeight="700">
        {RANKS[rank]}
      </text>
      <path d={SUIT_PATHS[suit]} transform="translate(3.8 19) scale(0.52)" fill={color} />
      {court ? (
        <g>
          <rect x="18" y="29" width="27" height="35" rx="3" fill={isRed(card) ? "#fde7c4" : "#d8ecf7"} />
          <path d={court} transform="translate(19.5 31)" fill={color} />
          <path d={SUIT_PATHS[suit]} transform="translate(25.5 52) scale(0.5)" fill={color} />
        </g>
      ) : (
        <path d={SUIT_PATHS[suit]} transform={rank === 12 ? "translate(14 28) scale(1.35)" : "translate(19 34) scale(1.05)"} fill={color} />
      )}
    </svg>
  );
};

/** A chit of Chor Police: open with its role, or folded. */
export const Chit = ({ role }) => {
  if (!role) {
    return (
      <svg className="police-chit is-folded" viewBox="0 0 60 72" role="img" aria-label="Folded chit">
        <path d="M6 6h48v60H6z" fill="#f4ecd8" stroke="#c9b98f" />
        <path d="M6 6l24 30L54 6M6 66l24-30 24 30" fill="#ebe0c2" stroke="#c9b98f" />
        <text x="30" y="43" textAnchor="middle" fontSize="20" fontWeight="800" fill="#8a7a4f">
          ?
        </text>
      </svg>
    );
  }
  const art = ROLE_ART[role];
  return (
    <svg className="police-chit is-open" viewBox="0 0 60 72" role="img" aria-label={`${ROLE_NAMES[role]}, ${POINTS[role]} points`}>
      <path d="M6 6h48v60H6z" fill={art.soft} stroke={art.color} strokeWidth="1.5" />
      <path d={art.path} transform="translate(15 10) scale(1.25)" fill={art.color} fillRule="evenodd" />
      <text x="30" y="50" textAnchor="middle" fontSize="11" fontWeight="800" fill={art.color}>
        {ROLE_NAMES[role]}
      </text>
      <text x="30" y="62" textAnchor="middle" fontSize="9" fontWeight="700" fill="#3f3f46">
        {POINTS[role]}
      </text>
    </svg>
  );
};

/** The picture at the top of each menu. */
export const PoliceHero = () => (
  <div className="parlor-hero__art police-hero" aria-hidden="true">
    {["babu", "police", "dakat", "chor"].map((role) => (
      <Chit key={role} role={role} />
    ))}
  </div>
);

export const CallBreakHero = () => (
  <div className="parlor-hero__art callbreak-hero" aria-hidden="true">
    {[9, 24, 37, 12].map((card) => (
      <CardArt key={card} card={card} />
    ))}
  </div>
);

export const PoolHero = () => (
  <svg className="parlor-hero__art pool-hero" viewBox="0 0 160 80" aria-hidden="true">
    <rect x="4" y="4" width="152" height="72" rx="10" fill="#6b3f22" />
    <rect x="12" y="12" width="136" height="56" rx="4" fill="#0b7285" />
    {[
      [12, 12],
      [80, 11],
      [148, 12],
      [12, 68],
      [80, 69],
      [148, 68],
    ].map((p) => (
      <circle key={p.join()} cx={p[0]} cy={p[1]} r="5" fill="#07121c" />
    ))}
    <circle cx="48" cy="40" r="7" fill="#f8f5ea" />
    <circle cx="108" cy="40" r="7" fill="#17202b" />
    <circle cx="108" cy="40" r="3" fill="#fff" />
    <circle cx="121" cy="33" r="7" fill="#f5b81f" />
    <circle cx="121" cy="47" r="7" fill="#c8202f" />
  </svg>
);
