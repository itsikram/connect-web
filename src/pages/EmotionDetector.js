import React, { useCallback, useEffect, useRef, useState } from "react";
import { Link } from "react-router-dom";
import {
  CHECK_ORDER,
  EXPRESSION_EMOJI,
  EXPRESSION_LABELS,
  TRAIN_ORDER,
  buildFaceProfile,
  createGuidedRun,
  ownMood,
  scoreCheck,
} from "../utils/expressionClassifier";
import { preloadFaceLandmarker, startOnDeviceExpressionDetection } from "../utils/onDeviceExpressions";
import {
  loadFaceProfile,
  loadLastCheck,
  saveFaceProfile,
  saveLastCheck,
} from "../utils/faceProfile";
import { isCallBusy, onCallBusyChange } from "../utils/callSession";
import { describeMediaError } from "../utils/mediaPermissions";
import "./EmotionDetector.css";

// Menu → Emotions: the same on-device detection a chat uses when face mode is
// on (MediaPipe Face Landmarker + expressionClassifier.js), on this camera.
// - Live: the mood right now, how sure it is, and how the session went.
// - Teach it your face: the person makes each face once; the detector then
//   compares with their own faces, here and in chats.
// - Accuracy check: asks for faces in a mixed order and counts how many were
//   read right, so the number is measured on this face and camera.
// Nothing is sent to anyone from this page.

// How to make each face, in plain words.
const FACE_HINTS = {
  Neutral: { name: "Relaxed", hint: "Rest your face, lips closed" },
  Smiling: { name: "Happy", hint: "Give a big smile" },
  Surprised: { name: "Surprised", hint: "Eyebrows up, mouth open" },
  Angry: { name: "Angry", hint: "Eyebrows down, lips tight" },
  Sad: { name: "Sad", hint: "Mouth corners down, inner brows up" },
  Fear: { name: "Scared", hint: "Eyes wide, mouth stretched sideways" },
  Disgust: { name: "Disgusted", hint: "Wrinkle your nose, lift your top lip" },
};
// What people read for a label; Laughing and Speaking keep their own names.
const nameOf = (label) => FACE_HINTS[label]?.name || (label === "Unsure" ? "Not sure" : label);
const emojiOf = (label) => EXPRESSION_EMOJI[label] || "🤔";

const UI_REFRESH_MS = 125;
const HISTORY_SIZE = 12;
// Face points drawn on the preview: outline, brows, eyes, nose, lips.
const OVERLAY_POINTS = [
  10, 338, 297, 332, 284, 251, 389, 356, 454, 323, 361, 288, 397, 365, 379, 378, 400, 377, 152, 148, 176,
  149, 150, 136, 172, 58, 132, 93, 234, 127, 162, 21, 54, 103, 67, 109, 70, 63, 105, 66, 107, 336, 296,
  334, 293, 300, 33, 160, 158, 133, 153, 144, 362, 385, 387, 263, 373, 380, 1, 4, 61, 291, 0, 17, 13, 14,
  78, 308, 39, 269, 181, 405,
];

const toPercent = (value) => Math.round(Math.max(0, Math.min(1, Number(value) || 0)) * 100);
const clock = (ms) => new Date(ms).toLocaleTimeString([], { hour12: false });

const MoodBar = ({ label, value, active }) => (
  <div className={`emo-bar${active ? " is-active" : ""}`}>
    <span className="emo-bar-label">
      <span aria-hidden="true">{EXPRESSION_EMOJI[label]}</span> {nameOf(label)}
    </span>
    <span
      className="emo-bar-track"
      role="meter"
      aria-label={nameOf(label)}
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={toPercent(value)}
    >
      <span className="emo-bar-fill" style={{ width: `${toPercent(value)}%` }} />
    </span>
    <span className="emo-bar-value">{toPercent(value)}%</span>
  </div>
);

const EmotionDetector = () => {
  const videoRef = useRef(null);
  const canvasRef = useRef(null);
  const streamRef = useRef(null);
  const detectorRef = useRef(null);
  const runIdRef = useRef(0);
  const latestRef = useRef(null);
  const framesRef = useRef([]);
  // The shown label's share of the session: { label: ms }.
  const moodMsRef = useRef({});
  const moodAtRef = useRef(null);
  // The guided run in progress: { kind: "train" | "check", run }.
  const guidedRef = useRef(null);

  const [phase, setPhase] = useState("idle"); // idle | starting | running | error
  const [problem, setProblem] = useState(null);
  const [view, setView] = useState(null);
  const [stats, setStats] = useState({ fps: 0, ms: 0, delegate: "", size: "" });
  const [history, setHistory] = useState([]);
  const [moods, setMoods] = useState({});
  const [guided, setGuided] = useState(null); // { kind, ...run.state() }
  const [profile, setProfile] = useState(loadFaceProfile);
  const [check, setCheck] = useState(loadLastCheck);
  const [notice, setNotice] = useState(null);
  const [callBusy, setCallBusy] = useState(isCallBusy);

  useEffect(() => onCallBusyChange((busy) => setCallBusy(Boolean(busy))), []);
  // The model gets ready while the person reads the page, so Start is quick.
  useEffect(() => {
    preloadFaceLandmarker();
  }, []);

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
    const ctx = canvas.getContext("2d");
    ctx.clearRect(0, 0, width, height);
    const points = frame.landmarks;
    if (!points || !frame.width || !frame.height) return;
    // The preview is object-fit: cover; map normalised points the same way.
    const scale = Math.max(width / frame.width, height / frame.height);
    const offsetX = (width - frame.width * scale) / 2;
    const offsetY = (height - frame.height * scale) / 2;
    ctx.fillStyle =
      frame.inspect?.reliable === false ? "rgba(248, 113, 113, 0.9)" : "rgba(18, 200, 234, 0.9)";
    for (const index of OVERLAY_POINTS) {
      const point = points[index];
      if (!point) continue;
      ctx.beginPath();
      ctx.arc(
        offsetX + point.x * frame.width * scale,
        offsetY + point.y * frame.height * scale,
        2,
        0,
        Math.PI * 2,
      );
      ctx.fill();
    }
  }, []);

  const countMood = useCallback((frame) => {
    const label = frame.inspect?.face ? ownMood(frame.result?.label, frame.inspect) : null;
    const last = moodAtRef.current;
    // A gap (tab hidden, nobody in view) is not time spent in a mood.
    if (last !== null && label && frame.at - last < 1000) {
      moodMsRef.current[label] = (moodMsRef.current[label] || 0) + (frame.at - last);
    }
    moodAtRef.current = label ? frame.at : null;
  }, []);

  const finishGuided = useCallback((kind, run) => {
    guidedRef.current = null;
    setGuided(null);
    if (kind === "train") {
      const built = buildFaceProfile(run.steps(), Date.now());
      if (!built.profile) {
        setNotice({ tone: "bad", text: "That didn't work: the faces looked too much alike. Try again with bigger expressions and good light on your face." });
        return;
      }
      const saved = saveFaceProfile(built.profile);
      detectorRef.current?.setFaceProfile?.(built.profile);
      setProfile(built.profile);
      const weak = built.weak.map(nameOf).join(", ");
      setNotice(
        weak
          ? { tone: "warn", text: `Saved. Hard to tell from your relaxed face: ${weak}. The built-in reading is used for ${built.weak.length > 1 ? "those" : "that"}; teach it again with a bigger expression to improve it.` }
          : { tone: "good", text: saved ? "Saved. It now knows your faces, here and in chats with face mode on." : "Learned for now, but this browser would not save it." },
      );
      return;
    }
    const result = { ...scoreCheck(run.steps()), at: Date.now(), trained: Boolean(loadFaceProfile()) };
    saveLastCheck(result);
    setCheck(result);
  }, []);

  const stop = useCallback(() => {
    runIdRef.current += 1;
    detectorRef.current?.stop();
    detectorRef.current = null;
    guidedRef.current = null;
    streamRef.current?.getTracks().forEach((track) => track.stop());
    streamRef.current = null;
    if (videoRef.current) videoRef.current.srcObject = null;
    const canvas = canvasRef.current;
    canvas?.getContext("2d")?.clearRect(0, 0, canvas.width, canvas.height);
    latestRef.current = null;
    framesRef.current = [];
    moodAtRef.current = null;
    setGuided(null);
    setView(null);
    setPhase("idle");
  }, []);

  const start = useCallback(async () => {
    if (isCallBusy()) return false;
    const runId = ++runIdRef.current;
    const current = () => runId === runIdRef.current;
    setProblem(null);
    setNotice(null);
    setView(null);
    setHistory([]);
    setMoods({});
    moodMsRef.current = {};
    setPhase("starting");
    try {
      if (!navigator.mediaDevices?.getUserMedia) {
        throw Object.assign(new Error("This browser cannot open the camera."), { name: "NotFoundError" });
      }
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: "user", width: { ideal: 640 }, height: { ideal: 480 }, frameRate: { ideal: 30 } },
        audio: false,
      });
      if (!current()) {
        stream.getTracks().forEach((track) => track.stop());
        return false;
      }
      streamRef.current = stream;
      const video = videoRef.current;
      video.srcObject = stream;
      await video.play().catch(() => {});
      const startedAt = performance.now();
      const fail = (title, message) => {
        if (!current()) return;
        stop();
        setProblem({ title, message });
        setPhase("error");
      };
      // Unplugged, or taken by another app.
      stream.getVideoTracks?.().forEach((track) =>
        track.addEventListener?.("ended", () =>
          fail("The camera stopped", "Another app may be using it. Press Start to try again."),
        ),
      );
      const detector = await startOnDeviceExpressionDetection(video, {
        retryNow: true,
        onFrame: (frame) => {
          latestRef.current = frame;
          framesRef.current.push({ at: frame.at, ms: frame.ms });
          countMood(frame);
          drawOverlay(frame);
          guidedRef.current?.run.add(frame.inspect, frame.at);
          const { changed, label, expression } = frame.result;
          if (!changed || !label) return;
          const mood = ownMood(label, frame.inspect);
          setHistory((items) => [{ at: Date.now(), label: mood, expression }, ...items].slice(0, HISTORY_SIZE));
        },
        onError: (error) => fail("Detection stopped", error?.message || String(error)),
      });
      if (!current()) {
        detector.stop();
        return false;
      }
      detectorRef.current = detector;
      setStats((value) => ({ ...value, loadMs: Math.round(performance.now() - startedAt) }));
      setPhase("running");
      return true;
    } catch (error) {
      if (!current()) return false;
      const isCamera =
        error?.name && /NotAllowed|NotFound|NotReadable|Overconstrained|Security|Abort/.test(error.name);
      stop();
      setProblem(
        isCamera
          ? describeMediaError(error, "camera")
          : {
              title: "The face model could not load",
              message: "Check your internet connection and try again. It is downloaded once, then kept on this device.",
            },
      );
      setPhase("error");
      return false;
    }
  }, [countMood, drawOverlay, stop]);

  const startGuided = useCallback(
    async (kind) => {
      setNotice(null);
      if (phase !== "running" && !(await start())) return;
      const run = createGuidedRun(kind === "train" ? TRAIN_ORDER : CHECK_ORDER());
      guidedRef.current = { kind, run };
      setGuided({ kind, ...run.state(performance.now()) });
      videoRef.current?.scrollIntoView?.({ block: "center", behavior: "smooth" });
    },
    [phase, start],
  );

  const cancelGuided = useCallback(() => {
    guidedRef.current = null;
    setGuided(null);
  }, []);

  const forgetFace = useCallback(() => {
    saveFaceProfile(null);
    detectorRef.current?.setFaceProfile?.(null);
    setProfile(null);
    setNotice({ tone: "good", text: "Forgotten. It uses the built-in reading again." });
  }, []);

  // A call takes the camera.
  useEffect(() => {
    if (callBusy && (phase === "running" || phase === "starting")) stop();
  }, [callBusy, phase, stop]);

  useEffect(() => () => stop(), [stop]);

  // The page re-renders a few times a second, not on every frame.
  useEffect(() => {
    if (phase !== "running") return undefined;
    const timer = setInterval(() => {
      const now = performance.now();
      const active = guidedRef.current;
      if (active) {
        const state = active.run.state(now);
        if (state.phase === "done") finishGuided(active.kind, active.run);
        else setGuided({ kind: active.kind, ...state });
      }
      const frame = latestRef.current;
      if (!frame) return;
      const recent = framesRef.current.filter((item) => now - item.at <= 2000);
      framesRef.current = recent;
      const span = recent.length > 1 ? (recent[recent.length - 1].at - recent[0].at) / 1000 : 0;
      setStats((value) => ({
        ...value,
        fps: span > 0 ? (recent.length - 1) / span : 0,
        ms: recent.length ? recent.reduce((sum, item) => sum + item.ms, 0) / recent.length : 0,
        delegate: frame.delegate,
        size: frame.width && frame.height ? `${frame.width}×${frame.height}` : "",
      }));
      setMoods({ ...moodMsRef.current });
      setView({ result: frame.result, inspect: frame.inspect });
    }, UI_REFRESH_MS);
    return () => clearInterval(timer);
  }, [phase, finishGuided]);

  const running = phase === "running";
  const busy = running || phase === "starting";
  const inspect = view?.inspect;
  const result = inspect?.face ? view?.result : null;
  const trouble = !running
    ? null
    : !inspect
      ? "Getting ready…"
      : !inspect.face
        ? "I can't see a face. Look at the camera."
        : inspect.reliable === false
          ? "Turn your face to the camera."
          : null;
  // The big line under the camera. Not sure is said as it is, with what it
  // leans to; "Relaxed" is only for a face that is.
  const mood = trouble ? null : ownMood(result?.label, inspect);
  const maybe = inspect?.maybe;
  const leaning = mood === "Unsure" && maybe ? maybe : null;
  // The bar that stands out: the mood read, or the one it leans to.
  const feeling = running && !trouble ? ownMood(inspect.emotion, inspect) : null;
  const leading = feeling === "Unsure" ? maybe : feeling;
  const named = Boolean(result?.expression) && result.expression !== "none";
  const now = !mood
    ? { label: running ? "Looking…" : "Not running", meta: trouble || (running ? "One moment" : "Press Start and look at the camera") }
    : mood === "Unsure"
      ? leaning
        ? { emoji: emojiOf(leaning), label: `Maybe ${nameOf(leaning).toLowerCase()}`, meta: `${toPercent(inspect.probabilities[leaning])}% sure` }
        : { emoji: emojiOf(mood), label: "Not sure", meta: "No clear mood on your face" }
      : {
          emoji: result.emoji,
          label: `${nameOf(mood)}${named ? ` • ${result.expression}` : ""}`,
          meta: maybe && !named
            ? `Maybe ${nameOf(maybe).toLowerCase()}, ${toPercent(inspect.probabilities[maybe])}% sure`
            : `${toPercent(result.confidence)}% sure`,
        };
  const totalMs = Object.values(moods).reduce((sum, ms) => sum + ms, 0);
  const moodShare = Object.entries(moods)
    .map(([label, ms]) => ({ label, share: ms / (totalMs || 1) }))
    .filter((item) => item.share >= 0.01)
    .sort((a, b) => b.share - a.share);
  const ask = guided ? FACE_HINTS[guided.label] : null;

  return (
    <div className="emo-page">
      <div className="emo-inner">
        <h1 className="emo-title">
          <i className="fas fa-smile" aria-hidden="true" /> Emotion detector
        </h1>
        <p className="emo-intro">
          See your mood live. It all runs on this device; your camera picture is never sent or saved.
        </p>

        <div className="emo-columns">
          <section className="emo-card emo-camera" aria-label="Camera">
            <div className={`emo-preview${running ? " is-live" : ""}`}>
              <video ref={videoRef} muted playsInline aria-label="Camera preview" />
              <canvas ref={canvasRef} aria-hidden="true" />
              {!running ? (
                <div className="emo-cover">
                  {phase === "starting" ? (
                    <span>
                      <span className="emo-spinner" aria-hidden="true" />
                      Starting… The first time takes a little longer.
                    </span>
                  ) : (
                    <span className="emo-cover-icon" aria-hidden="true">
                      😊
                    </span>
                  )}
                </div>
              ) : null}
              {guided ? (
                <div className={`emo-ask is-${guided.phase}`} role="status">
                  <span className="emo-ask-step">
                    {guided.index + 1} of {guided.total}
                  </span>
                  <span className="emo-ask-emoji" aria-hidden="true">
                    {EXPRESSION_EMOJI[guided.label]}
                  </span>
                  <strong>{guided.phase === "hold" ? `Hold it: ${ask.name}` : `Make this face: ${ask.name}`}</strong>
                  <span>{guided.lost ? "I can't see your face. Look at the camera." : ask.hint}</span>
                  <span className="emo-ask-track" aria-hidden="true">
                    <span style={{ width: `${toPercent(guided.phase === "hold" ? guided.progress : 0)}%` }} />
                  </span>
                </div>
              ) : null}
            </div>

            {!guided ? (
              <div className="emo-now" aria-live="polite">
                {now.emoji ? (
                  <span className={`emo-now-emoji${mood === "Unsure" ? " is-unsure" : ""}`} aria-hidden="true">
                    {now.emoji}
                  </span>
                ) : null}
                <div>
                  <div className="emo-now-label">{now.label}</div>
                  <div className="emo-now-meta">{now.meta}</div>
                </div>
              </div>
            ) : null}

            <div className="emo-actions">
              {guided ? (
                <button type="button" className="emo-btn" onClick={cancelGuided}>
                  Cancel
                </button>
              ) : busy ? (
                <button type="button" className="emo-btn" onClick={stop}>
                  <i className="fas fa-stop" aria-hidden="true" /> Stop
                </button>
              ) : (
                <button type="button" className="emo-btn is-primary" onClick={start} disabled={callBusy}>
                  <i className="fas fa-play" aria-hidden="true" /> Start
                </button>
              )}
            </div>
            {callBusy ? (
              <p className="emo-banner is-warn">A call is using the camera. Try again after it ends.</p>
            ) : null}
            {problem ? (
              <p className="emo-banner is-bad" role="alert">
                <strong>{problem.title}.</strong> {problem.message}
              </p>
            ) : null}
            {notice ? (
              <p className={`emo-banner is-${notice.tone}`} role="status">
                {notice.text}
              </p>
            ) : null}
          </section>

          <div className="emo-side">
            <section className="emo-card">
              <h2>What it sees</h2>
              {EXPRESSION_LABELS.map((label) => (
                <MoodBar
                  key={label}
                  label={label}
                  value={running && !trouble ? inspect?.probabilities?.[label] : 0}
                  active={label === leading}
                />
              ))}
            </section>

            <section className="emo-card">
              <h2>Make it accurate for you</h2>
              <p className="emo-note">
                Faces differ, so first teach it yours: make 7 faces, about 25 seconds. Chats with face mode on use it too.
              </p>
              <div className="emo-row">
                <button
                  type="button"
                  className={`emo-btn${profile ? "" : " is-primary"}`}
                  onClick={() => startGuided("train")}
                  disabled={callBusy || phase === "starting" || Boolean(guided)}
                >
                  {profile ? "Teach it again" : "Teach it your face"}
                </button>
                {profile && !guided ? (
                  <button type="button" className="emo-link" onClick={forgetFace}>
                    Forget my face
                  </button>
                ) : null}
              </div>
              {profile ? (
                <p className="emo-note">Taught on {new Date(profile.at).toLocaleDateString()}. Saved only on this device.</p>
              ) : null}

              <h3>Accuracy check</h3>
              {check ? (
                <div className="emo-check">
                  <strong className="emo-check-score">
                    {check.right} right · {check.wrong} wrong · {check.unsure} not sure
                  </strong>
                  <span>
                    Of {check.total} faces on {new Date(check.at).toLocaleDateString()}
                    {check.trained ? "" : ", before teaching it your face"}.
                    {check.unsure ? " Not sure means it said so instead of guessing: make the face bigger, with light on your face." : ""}
                  </span>
                </div>
              ) : (
                <p className="emo-note">It asks for 14 faces in a mixed order and counts what it reads right, wrong, and is not sure of.</p>
              )}
              {check && check.right < check.total ? (
                <ul className="emo-misses">
                  {check.steps
                    .filter((step) => !step.ok)
                    .map((step, index) => (
                      <li key={`${step.label}-${index}`}>
                        {EXPRESSION_EMOJI[step.label]} {nameOf(step.label)}:{" "}
                        {step.unsure
                          ? step.leaned
                            ? "leaned that way, but not sure enough"
                            : "not sure"
                          : `read as ${step.seen ? `${EXPRESSION_EMOJI[step.seen]} ${nameOf(step.seen)}` : "nothing"}`}
                      </li>
                    ))}
                </ul>
              ) : null}
              <button
                type="button"
                className="emo-btn"
                onClick={() => startGuided("check")}
                disabled={callBusy || phase === "starting" || Boolean(guided)}
              >
                {check ? "Check again" : "Check accuracy"}
              </button>
            </section>
          </div>
        </div>

        {moodShare.length ? (
          <section className="emo-card">
            <h2>This session</h2>
            <div className="emo-share" aria-hidden="true">
              {moodShare.map(({ label, share }) => (
                <span key={label} className={`emo-mood-${label}`} style={{ width: `${share * 100}%` }} />
              ))}
            </div>
            <ul className="emo-share-list">
              {moodShare.map(({ label, share }) => (
                <li key={label}>
                  <span className={`emo-dot emo-mood-${label}`} aria-hidden="true" /> {emojiOf(label)}{" "}
                  {nameOf(label)} {toPercent(share)}%
                </li>
              ))}
            </ul>
            {history.length ? (
              <ol className="emo-history" aria-label="Changes">
                {history.map((item, index) => (
                  <li key={`${item.at}-${index}`}>
                    <span>{clock(item.at)}</span>
                    <span>
                      {emojiOf(item.label)} {nameOf(item.label)}
                      {item.expression && item.expression !== "none" ? ` • ${item.expression}` : ""}
                    </span>
                  </li>
                ))}
              </ol>
            ) : null}
          </section>
        ) : null}

        <p className="emo-foot">
          To show your mood to the person you are chatting with, turn on{" "}
          <Link to="/settings/message">Face mode in Chats settings</Link>. They see a mood only when the detector is
          sure of it. It reads faces, not feelings.
        </p>

        {running ? (
          <p className="emo-tech">
            {stats.fps.toFixed(0)} frames a second · {Math.round(stats.ms)} ms each · {stats.delegate || "–"}
            {stats.size ? ` · ${stats.size}` : ""}
            {stats.loadMs ? ` · ready in ${(stats.loadMs / 1000).toFixed(1)} s` : ""}
          </p>
        ) : null}
      </div>
    </div>
  );
};

export default EmotionDetector;
