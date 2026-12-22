import React from "react";
import "../skeleton.css";

// Placeholder for a chat picture or video while it loads.
const ImageSkleton = ({
  count = 1,
  compact = false,
  className = "",
}) => {
  return Array.from({ length: count }).map((_, index) => (
    <div
      key={index}
      className={`sk msg-media-skeleton ${compact ? "is-compact" : ""} ${className}`.trim()}
      aria-hidden="true"
    />
  ));
};

export default ImageSkleton;
