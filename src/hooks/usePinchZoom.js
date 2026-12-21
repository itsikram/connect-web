import { useCallback, useEffect, useRef, useState } from 'react';

const MAX_SCALE = 4;
const DOUBLE_TAP_SCALE = 2.5;
const DOUBLE_TAP_MS = 300;
const TAP_REACH = 24;
const RESTING = { scale: 1, x: 0, y: 0 };

const clamp = (value, min, max) => Math.min(Math.max(value, min), max);

/** Keeps the zoomed picture's edges from being dragged into the screen. */
const contain = (view, stage, picture) => {
    if (view.scale <= 1) return RESTING;
    const reachX = Math.max((picture.width * view.scale - stage.width) / 2, 0);
    const reachY = Math.max((picture.height * view.scale - stage.height) / 2, 0);
    return { scale: view.scale, x: clamp(view.x, -reachX, reachX), y: clamp(view.y, -reachY, reachY) };
};

/** Zooms to `scale` with the point under the fingers staying under them. */
const zoomAt = (view, scale, from, to = from) => ({
    scale,
    x: to.x - ((from.x - view.x) / view.scale) * scale,
    y: to.y - ((from.y - view.y) / view.scale) * scale,
});

/**
 * Pinch, double-tap and drag for a photo on a touch screen. The site turns the
 * browser's own zoom off, so the viewer has to do it. Mouse events are left alone.
 */
const usePinchZoom = (resetKey) => {
    const stageRef = useRef(null);
    const [view, setView] = useState(RESTING);
    const viewRef = useRef(view);
    const gesture = useRef(null);
    const lastTap = useRef(null);

    const show = useCallback((next) => {
        viewRef.current = next;
        setView(next);
    }, []);

    useEffect(() => {
        gesture.current = null;
        lastTap.current = null;
        show(RESTING);
    }, [resetKey, show]);

    // Touch points measured from the middle of the stage
    const pointsOf = (touches) => {
        const box = stageRef.current.getBoundingClientRect();
        return Array.from(touches).slice(0, 2).map((touch) => ({
            x: touch.clientX - box.left - box.width / 2,
            y: touch.clientY - box.top - box.height / 2,
        }));
    };

    const fit = (next) => {
        const stage = stageRef.current;
        const picture = stage.querySelector('img');
        return contain(
            next,
            { width: stage.clientWidth, height: stage.clientHeight },
            { width: picture?.offsetWidth || 0, height: picture?.offsetHeight || 0 },
        );
    };

    const onTouchStart = (e) => {
        if (e.target.tagName !== 'IMG') {
            gesture.current = null;
            return;
        }
        gesture.current = { points: pointsOf(e.touches), view: viewRef.current, moved: false, at: Date.now() };
    };

    const onTouchMove = (e) => {
        const start = gesture.current;
        if (!start || start.points.length !== Math.min(e.touches.length, 2)) return;
        const now = pointsOf(e.touches);

        if (now.length === 2) {
            const spread = ([a, b]) => Math.max(Math.hypot(a.x - b.x, a.y - b.y), 1);
            const middle = ([a, b]) => ({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 });
            const scale = clamp(start.view.scale * (spread(now) / spread(start.points)), 1, MAX_SCALE);
            start.moved = true;
            show(fit(zoomAt(start.view, scale, middle(start.points), middle(now))));
            return;
        }

        const x = now[0].x - start.points[0].x;
        const y = now[0].y - start.points[0].y;
        if (Math.hypot(x, y) > 8) start.moved = true;
        if (start.view.scale > 1) show(fit({ ...start.view, x: start.view.x + x, y: start.view.y + y }));
    };

    const onTouchEnd = (e) => {
        const start = gesture.current;
        if (!start) return;
        if (e.touches.length) {
            // One finger left the pinch: carry on from here with the other
            gesture.current = { points: pointsOf(e.touches), view: viewRef.current, moved: true };
            return;
        }
        gesture.current = null;
        if (start.moved || start.points.length !== 1) {
            lastTap.current = null;
            return;
        }
        const [point] = start.points;
        const previous = lastTap.current;
        if (previous && start.at - previous.at < DOUBLE_TAP_MS
            && Math.hypot(point.x - previous.point.x, point.y - previous.point.y) < TAP_REACH) {
            lastTap.current = null;
            show(viewRef.current.scale > 1 ? RESTING : fit(zoomAt(viewRef.current, DOUBLE_TAP_SCALE, point)));
        } else {
            lastTap.current = { at: Date.now(), point };
        }
    };

    const zoomed = view.scale > 1;
    return {
        stageRef,
        zoomed,
        style: zoomed ? { transform: `translate(${view.x}px, ${view.y}px) scale(${view.scale})` } : undefined,
        touch: { onTouchStart, onTouchMove, onTouchEnd },
    };
};

export default usePinchZoom;
