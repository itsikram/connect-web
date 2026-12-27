import React, { useEffect, useRef, useState } from "react";
import {
  REACT_LIST,
  getLiveReactIcon,
  getReactIcon,
  getReactLabel,
  prefersReducedMotion,
} from "../../utils/reactTypes";
import { LIVE_REACT_SECONDS } from "../../utils/reactLive";
import "./ReactPicker.css";

// The last press or key, so a reaction only bounces when the person chose it,
// not when a page loads one they gave earlier.
let lastPress = { at: 0, target: null };
if (typeof document !== "undefined") {
  const note = (event) => {
    lastPress = { at: Date.now(), target: event.target };
  };
  document.addEventListener("pointerdown", note, true);
  document.addEventListener("keydown", note, true);
}
const pressedNear = (element, levels = 4) => {
  if (!element || !lastPress.target || Date.now() - lastPress.at > 1500) return false;
  let box = element;
  for (let i = 0; i < levels && box.parentElement; i += 1) box = box.parentElement;
  return box.contains(lastPress.target);
};

let rounds = 0;
/**
 * Counts up each time `chosen` changes to a reaction the person just picked
 * (or, with `fresh`, once when it first shows), and back to 0 after one round
 * of its moving face. Use the count as the round of getLiveReactIcon.
 */
export const useReactBurst = (chosen, ref, { fresh = false } = {}) => {
  const [round, setRound] = useState(0);
  const last = useRef(fresh ? null : chosen);
  useEffect(() => {
    if (last.current === chosen) return undefined;
    last.current = chosen;
    if (!chosen || prefersReducedMotion()) return undefined;
    if (!fresh && !pressedNear(ref.current)) return undefined;
    rounds += 1;
    setRound(rounds);
    const seconds = Math.min(2.6, Math.max(1.2, LIVE_REACT_SECONDS[chosen] || 1.2));
    const timer = window.setTimeout(() => setRound(0), seconds * 1000);
    return () => window.clearTimeout(timer);
  }, [chosen, fresh, ref]);
  return round;
};

/**
 * A reaction picture that bounces and moves its face for one round when
 * `chosen` becomes its type (see useReactBurst); otherwise it is still.
 */
export const ReactBurstImg = ({ type, chosen = type, fresh = false, className = "", alt, ...rest }) => {
  const ref = useRef(null);
  const round = useReactBurst(chosen, ref, { fresh });
  return (
    <img
      key={round ? `burst-${round}` : "still"}
      ref={ref}
      src={round ? getLiveReactIcon(type, round) : getReactIcon(type)}
      className={`${className}${round ? " react-burst" : ""}`.trim() || undefined}
      alt={alt}
      draggable={false}
      {...rest}
    />
  );
};

export const ReactPicker = ({
  reactType,
  onSelect,
  className = "post-react-container",
}) => (
  <div className={`${className} react-picker`}>
    {REACT_LIST.map((react, index) => (
      <div
        key={react.key}
        className={`react react-${react.key} ${reactType === react.key ? "reacted" : ""}`}
        onClick={(e) => onSelect(react.key, e)}
        title={react.label}
        style={{ "--i": index }}
      >
        <img src={getLiveReactIcon(react.key)} alt={react.label} />
      </div>
    ))}
  </div>
);

// The reactions under a post. Ones added while the post is on screen pop in.
export const PlacedReactIcons = ({ placedReacts = [] }) => {
  const first = useRef(null);
  if (first.current === null) first.current = new Set(placedReacts);
  const isNew = (key) => !first.current.has(key);
  return (
    <>
      {REACT_LIST.filter((react) => placedReacts.includes(react.key)).map(
        (react) => (
          <div className={`react${isNew(react.key) ? " react-new" : ""}`} key={react.key}>
            <img src={react.icon} alt={react.label} />
          </div>
        ),
      )}
    </>
  );
};

export const CurrentReactIcon = ({ reactType }) => {
  const type = typeof reactType === "string" && reactType ? reactType : "like";
  return (
    <ReactBurstImg
      type={type}
      chosen={reactType ? type : null}
      alt={getReactLabel(type)}
    />
  );
};

export default ReactPicker;
