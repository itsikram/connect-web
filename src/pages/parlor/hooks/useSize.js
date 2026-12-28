import { useEffect, useLayoutEffect, useState } from "react";

const FALLBACK = { width: 360, height: 560 };

/** How big a box is, so a table can lay its pieces out inside it and never scroll. */
export const useSize = () => {
  const [node, ref] = useState(null);
  const [size, setSize] = useState(FALLBACK);
  const measure = () => {
    if (!node?.clientWidth || !node.clientHeight) return;
    const next = { width: node.clientWidth, height: node.clientHeight };
    setSize((old) => (old.width === next.width && old.height === next.height ? old : next));
  };
  useLayoutEffect(measure);
  useEffect(() => {
    if (!node || typeof ResizeObserver === "undefined") return undefined;
    const observer = new ResizeObserver(measure);
    observer.observe(node);
    return () => observer.disconnect();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [node]);
  return [ref, size];
};
