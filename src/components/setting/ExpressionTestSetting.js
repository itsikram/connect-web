import React, { useCallback, useEffect, useRef, useState } from 'react';
import { ENTER_THRESHOLDS, EXPRESSION_EMOJI } from '../../utils/expressionClassifier';
import { startOnDeviceExpressionDetection } from '../../utils/onDeviceExpressions';
import { isCallBusy, onCallBusyChange } from '../../utils/callSession';
import { describeMediaError } from '../../utils/mediaPermissions';
import './ExpressionTestSetting.css';

// Settings → Expression test: runs the same on-device detection a chat uses
// (MediaPipe Face Landmarker + expressionClassifier.js) on this camera and
// shows what it sees: the label a friend would get, every emotion score
// against its threshold, the face measurements behind them, speech
// detection, frame rate and per-frame time, and a log of label changes.
// Nothing is sent to anyone from this page.

const EMOTIONS = ['Smiling', 'Surprised', 'Fear', 'Angry', 'Sad', 'Disgust'];
const FEATURES = [
    ['smile', 'Smile'],
    ['jawOpen', 'Jaw open'],
    ['browInnerUp', 'Inner brows up'],
    ['browOuterUp', 'Outer brows up'],
    ['browDown', 'Brows down'],
    ['eyeWide', 'Eyes wide'],
    ['eyeSquint', 'Eyes squint'],
    ['frown', 'Mouth corners down'],
    ['sneer', 'Nose sneer'],
    ['press', 'Lips pressed'],
    ['stretch', 'Mouth stretch'],
    ['upperUp', 'Upper lip up'],
];
const UI_REFRESH_MS = 125;
const HISTORY_SIZE = 25;
// Face points drawn on the preview: outline, brows, eyes, nose, lips.
const OVERLAY_POINTS = [
    10, 338, 297, 332, 284, 251, 389, 356, 454, 323, 361, 288, 397, 365, 379, 378, 400, 377, 152, 148, 176,
    149, 150, 136, 172, 58, 132, 93, 234, 127, 162, 21, 54, 103, 67, 109, 70, 63, 105, 66, 107, 336, 296,
    334, 293, 300, 33, 160, 158, 133, 153, 144, 362, 385, 387, 263, 373, 380, 1, 4, 61, 291, 0, 17, 13, 14,
    78, 308, 39, 269, 181, 405,
];

const percent = (value) => `${Math.round(Math.max(0, Math.min(1, Number(value) || 0)) * 100)}%`;
const clock = (ms) => new Date(ms).toLocaleTimeString([], { hour12: false });

const Bar = ({ label, value, threshold, active }) => (
    <div className={`expr-bar${active ? ' active' : ''}`}>
        <span className="expr-bar-label">{label}</span>
        <span className="expr-bar-track" role="meter" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round((value || 0) * 100)} aria-label={label}>
            <span className="expr-bar-fill" style={{ width: percent(value) }} />
            {threshold ? <span className="expr-bar-mark" style={{ left: percent(threshold) }} title={`Shown from ${percent(threshold)}`} /> : null}
        </span>
        <span className="expr-bar-value">{percent(value)}</span>
    </div>
);

const ExpressionTestSetting = () => {
    const videoRef = useRef(null);
    const canvasRef = useRef(null);
    const streamRef = useRef(null);
    const detectorRef = useRef(null);
    const runIdRef = useRef(0);
    const latestRef = useRef(null);
    const framesRef = useRef([]);
    const lastChangeAtRef = useRef(0);

    const [phase, setPhase] = useState('idle'); // idle | starting | running | error
    const [problem, setProblem] = useState(null);
    const [view, setView] = useState(null);
    const [stats, setStats] = useState({ fps: 0, ms: 0, delegate: '', size: '' });
    const [history, setHistory] = useState([]);
    const [callBusy, setCallBusy] = useState(isCallBusy);

    useEffect(() => onCallBusyChange((busy) => setCallBusy(Boolean(busy))), []);

    const drawOverlay = useCallback((frame) => {
        const canvas = canvasRef.current;
        const video = videoRef.current;
        if (!canvas || !video) return;
        const width = video.clientWidth;
        const height = video.clientHeight;
        if (canvas.width !== width || canvas.height !== height) {
            canvas.width = width;
            canvas.height = height;
        }
        const ctx = canvas.getContext('2d');
        ctx.clearRect(0, 0, width, height);
        const points = frame.landmarks;
        if (!points || !frame.width || !frame.height) return;
        // The preview is object-fit: cover; map normalised points the same way.
        const scale = Math.max(width / frame.width, height / frame.height);
        const offsetX = (width - frame.width * scale) / 2;
        const offsetY = (height - frame.height * scale) / 2;
        const reliable = frame.inspect?.reliable !== false;
        ctx.fillStyle = reliable ? 'rgba(0, 212, 255, 0.9)' : 'rgba(248, 113, 113, 0.9)';
        for (const index of OVERLAY_POINTS) {
            const point = points[index];
            if (!point) continue;
            ctx.beginPath();
            ctx.arc(offsetX + point.x * frame.width * scale, offsetY + point.y * frame.height * scale, 2, 0, Math.PI * 2);
            ctx.fill();
        }
    }, []);

    const stop = useCallback(() => {
        runIdRef.current += 1;
        detectorRef.current?.stop();
        detectorRef.current = null;
        streamRef.current?.getTracks().forEach((track) => track.stop());
        streamRef.current = null;
        if (videoRef.current) videoRef.current.srcObject = null;
        canvasRef.current?.getContext('2d')?.clearRect(0, 0, canvasRef.current.width, canvasRef.current.height);
        latestRef.current = null;
        framesRef.current = [];
        setPhase('idle');
    }, []);

    const start = useCallback(async () => {
        if (isCallBusy()) return;
        const runId = ++runIdRef.current;
        setProblem(null);
        setView(null);
        setHistory([]);
        setPhase('starting');
        try {
            const stream = await navigator.mediaDevices.getUserMedia({
                video: { facingMode: 'user', width: { ideal: 640 }, height: { ideal: 480 } },
                audio: false,
            });
            if (runId !== runIdRef.current) {
                stream.getTracks().forEach((track) => track.stop());
                return;
            }
            streamRef.current = stream;
            const video = videoRef.current;
            video.srcObject = stream;
            await video.play().catch(() => {});
            const startedAt = performance.now();
            lastChangeAtRef.current = 0;
            const detector = await startOnDeviceExpressionDetection(video, {
                onChange: (out) => {
                    const now = Date.now();
                    const since = lastChangeAtRef.current ? now - lastChangeAtRef.current : null;
                    lastChangeAtRef.current = now;
                    setHistory((items) =>
                        [{ at: now, since, label: out.label, expression: out.expression, emoji: out.emoji, confidence: out.confidence }, ...items].slice(0, HISTORY_SIZE),
                    );
                },
                onFrame: (frame) => {
                    latestRef.current = frame;
                    framesRef.current.push({ at: frame.at, ms: frame.ms });
                    drawOverlay(frame);
                },
                onError: (error) => {
                    if (runId !== runIdRef.current) return;
                    stop();
                    setProblem({ title: 'Detection stopped', message: error?.message || String(error) });
                    setPhase('error');
                },
            });
            if (runId !== runIdRef.current) {
                detector.stop();
                return;
            }
            detectorRef.current = detector;
            setStats((current) => ({ ...current, loadMs: Math.round(performance.now() - startedAt) }));
            setPhase('running');
        } catch (error) {
            if (runId !== runIdRef.current) return;
            const isCamera = error?.name && /NotAllowed|NotFound|NotReadable|Overconstrained|Security|Abort/.test(error.name);
            stop();
            setProblem(
                isCamera
                    ? describeMediaError(error, 'camera')
                    : { title: 'The face model could not load', message: error?.message || String(error) },
            );
            setPhase('error');
        }
    }, [drawOverlay, stop]);

    // A call takes the camera: stop the test.
    useEffect(() => {
        if (callBusy && (phase === 'running' || phase === 'starting')) stop();
    }, [callBusy, phase, stop]);

    useEffect(() => () => stop(), [stop]);

    // The page re-renders a few times a second, not on every frame.
    useEffect(() => {
        if (phase !== 'running') return undefined;
        const timer = setInterval(() => {
            const frame = latestRef.current;
            if (!frame) return;
            const now = performance.now();
            const recent = framesRef.current.filter((item) => now - item.at <= 2000);
            framesRef.current = recent;
            const span = recent.length > 1 ? (recent[recent.length - 1].at - recent[0].at) / 1000 : 0;
            const fps = span > 0 ? (recent.length - 1) / span : 0;
            const ms = recent.length ? recent.reduce((sum, item) => sum + item.ms, 0) / recent.length : 0;
            setStats((current) => ({
                ...current,
                fps,
                ms,
                delegate: frame.delegate,
                size: frame.width && frame.height ? `${frame.width}×${frame.height}` : '',
            }));
            setView({ result: frame.result, inspect: frame.inspect });
        }, UI_REFRESH_MS);
        return () => clearInterval(timer);
    }, [phase]);

    const inspect = view?.inspect;
    const result = view?.result;
    const faceState = !inspect
        ? 'Waiting for the first frame…'
        : !inspect.face
            ? 'No face in view'
            : inspect.reliable === false
                ? 'Head turned too far — frame skipped'
                : 'Face found';
    const waiting =
        inspect?.reliable && result && (inspect.candidate !== result.label || inspect.candidateExpression !== result.expression)
            ? `${inspect.candidate}${inspect.candidateExpression && inspect.candidateExpression !== 'none' ? ` • ${inspect.candidateExpression}` : ''} (${Math.round(inspect.pendingMs)} ms)`
            : null;

    return (
        <div className="profile-setting expression-test-setting">
            <div className="setting-field-container">
                <h3>Expression test</h3>
                <p className="setting-section-desc">
                    Check the real-time expression detection your friends see in chats. It runs on this device only; nothing is sent from this page.
                </p>

                <div className="expr-layout">
                    <div className="expr-camera">
                        <div className={`expr-preview${phase === 'running' ? ' live' : ''}`}>
                            <video ref={videoRef} muted playsInline aria-label="Camera preview" />
                            <canvas ref={canvasRef} aria-hidden="true" />
                            {phase !== 'running' ? (
                                <div className="expr-preview-cover">
                                    {phase === 'starting' ? (
                                        <span>Starting camera and loading the face model…</span>
                                    ) : (
                                        <span className="expr-preview-icon" aria-hidden="true"><i className="fas fa-smile"></i></span>
                                    )}
                                </div>
                            ) : null}
                        </div>

                        <div className="expr-actions">
                            {phase === 'running' || phase === 'starting' ? (
                                <button type="button" className="btn btn-secondary" onClick={stop}>Stop test</button>
                            ) : (
                                <button type="button" className="btn btn-primary" onClick={start} disabled={callBusy}>
                                    Start test
                                </button>
                            )}
                        </div>
                        {callBusy ? <div className="expr-banner warn">A call is using the camera. Try again after it ends.</div> : null}
                        {problem ? (
                            <div className="expr-banner bad">
                                <strong>{problem.title}.</strong> {problem.message}
                            </div>
                        ) : null}

                        <dl className="expr-stats">
                            <div><dt>Frames / s</dt><dd>{phase === 'running' ? stats.fps.toFixed(1) : '—'}</dd></div>
                            <div><dt>Time / frame</dt><dd>{phase === 'running' ? `${Math.round(stats.ms)} ms` : '—'}</dd></div>
                            <div><dt>Runs on</dt><dd>{phase === 'running' && stats.delegate ? stats.delegate : '—'}</dd></div>
                            <div><dt>Camera</dt><dd>{phase === 'running' && stats.size ? stats.size : '—'}</dd></div>
                            <div><dt>Model ready in</dt><dd>{stats.loadMs ? `${(stats.loadMs / 1000).toFixed(1)} s` : '—'}</dd></div>
                        </dl>
                    </div>

                    <div className="expr-readout">
                        <div className="expr-current" aria-live="polite">
                            <span className="expr-current-emoji" aria-hidden="true">
                                {result?.label ? result.emoji || EXPRESSION_EMOJI[result.label] : '·'}
                            </span>
                            <div>
                                <div className="expr-current-label">
                                    {result?.label || (phase === 'running' ? 'Looking for a face…' : 'Not running')}
                                    {result?.expression && result.expression !== 'none' ? <span className="expr-current-extra"> • {result.expression}</span> : null}
                                </div>
                                <div className="expr-current-meta">
                                    {phase === 'running' ? faceState : 'Press Start test'}
                                    {result?.label ? ` · confidence ${percent(result.confidence)}` : ''}
                                </div>
                                {waiting ? <div className="expr-current-meta">Next: {waiting}</div> : null}
                            </div>
                        </div>

                        <section className="expr-section">
                            <h4>Emotion scores <small>marker = needed to show</small></h4>
                            {EMOTIONS.map((name) => (
                                <Bar
                                    key={name}
                                    label={`${EXPRESSION_EMOJI[name]} ${name}`}
                                    value={inspect?.scores?.[name] || 0}
                                    threshold={ENTER_THRESHOLDS[name]}
                                    active={inspect?.emotion === name}
                                />
                            ))}
                        </section>

                        <section className="expr-section">
                            <h4>Speech and laughter</h4>
                            <div className="expr-flags">
                                <span className={`expr-flag${inspect?.speaking ? ' on' : ''}`}>🗣️ Speaking</span>
                                <span className={`expr-flag${inspect?.laughing ? ' on' : ''}`}>😂 Laughing</span>
                                <span className="expr-flag-note">
                                    Jaw moves in 1.5 s: {inspect?.jawTransitions ?? 0} · range {percent(inspect?.jawAmplitude || 0)}
                                </span>
                            </div>
                        </section>

                        <section className="expr-section">
                            <h4>Face measurements <small>after the resting face is taken away</small></h4>
                            <div className="expr-feature-grid">
                                {FEATURES.map(([key, label]) => (
                                    <Bar key={key} label={label} value={inspect?.features?.[key] || 0} />
                                ))}
                            </div>
                        </section>

                        <section className="expr-section">
                            <h4>Label changes</h4>
                            {history.length ? (
                                <ol className="expr-history">
                                    {history.map((item) => (
                                        <li key={item.at}>
                                            <span className="expr-history-time">{clock(item.at)}</span>
                                            <span className="expr-history-label">
                                                {item.emoji} {item.label}
                                                {item.expression && item.expression !== 'none' ? ` • ${item.expression}` : ''}
                                            </span>
                                            <span className="expr-history-since">
                                                {item.since !== null ? `+${(item.since / 1000).toFixed(1)} s` : 'first'}
                                            </span>
                                        </li>
                                    ))}
                                </ol>
                            ) : (
                                <p className="expr-note">Make a face: smile, raise your brows, talk. Each change appears here.</p>
                            )}
                        </section>
                    </div>
                </div>
            </div>
        </div>
    );
};

export default ExpressionTestSetting;
