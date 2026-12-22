import React from "react";
import { SkAvatar, SkText } from "../parts";

const NAME_WIDTHS = ["52%", "38%", "61%", "44%", "57%", "35%"];

// One row of the "Views" list on a post page (SingleReactor) as a skeleton.
export const ViewerRowSkeleton = ({ index = 0 }) => (
  <li className="sp-reacts-item sp-reacts-item--pending is-skeleton" aria-hidden="true">
    <div className="reactor-pp">
      <SkAvatar />
    </div>
    <div className="react-details">
      <span className="reactor-name sk-line">
        <SkText width={NAME_WIDTHS[index % NAME_WIDTHS.length]} />
      </span>
    </div>
  </li>
);

// The whole list, in the real <ul>.
const ViewerSkeleton = ({ count = 6 }) => (
  <ul className="sp-reacts sp-reacts--skeleton" aria-hidden="true">
    {Array.from({ length: count }).map((_, index) => (
      <ViewerRowSkeleton key={index} index={index} />
    ))}
  </ul>
);

export default ViewerSkeleton;
