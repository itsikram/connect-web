import React, { useCallback, useEffect, useRef, useState } from "react";
import {
  createPulseSession,
  readFaceColour,
  readFingerColour,
  PULSE_FACE_GUIDE,
  PULSE_MODES,
} from "../utils/pulseEstimator";
import "./HeartRate.css";

// Menu → Heart rate: measures pulse (BPM) with the camera, two ways:
// - Fingertip: a fingertip over the back camera, with the flash on where the
//   browser allows it (most accurate; phones).
// - Face: the front camera watches the skin of the forehead and cheeks
//   (laptops, iPhones, any device without a usable flash). Face landmarks
//   come from the on-device MediaPipe model the chat already uses; without
//   it the page measures inside an oval guide.
// Everything runs in this page; no frames leave the device. Readings are
// kept in localStorage.

const HISTORY_KEY = "heart_rate_history";
const MODE_KEY = "heart_rate_mode";
const HISTORY_SIZE = 10;
const FINGER_SAMPLE_W = 40;
const FINGER_SAMPLE_H = 30;
const FACE_SAMPLE_W = 320;
const FACE_MODEL_WAIT_MS = 20000; // then measure inside the oval guide instead
const LANDMARKS_STALE_MS = 700;
const MIN_FACE_SIZE = 0.09; // outer eye corners apart, as a share of the frame width

const loadHistory = () => {
  try {
    const items = JSON.parse(localStorage.getItem(HISTORY_KEY) || "[]");
    return Array.isArray(items) ? items.slice(0, HISTORY_SIZE) : [];
  } catch {
    return [];
  }
};

const initialMode = () => {
  try {
    const saved = localStorage.getItem(MODE_KEY);
    if (saved === "finger" || saved === "face") return saved;
  } catch {
    /* storage blocked */
  }
  // Phones have a back camera (and usually a flash); computers don't.
  const coarse = typeof window !== "undefined" && window.matchMedia && window.matchMedia("(pointer: coarse)").matches;
  return coarse ? "finger" : "face";
};

const zoneFor = (bpm) => {
  if (bpm < 60) return { label: "Low", tone: "low" };
  if (bpm <= 100) return { label: "Normal (resting)", tone: "ok" };
  return { label: "High", tone: "high" };
};

const signalLabel = (quality) => (quality >= 0.7 ? "Strong signal" : quality >= 0.45 ? "Good signal" : "Fair signal");

const cameraProblem = (error) => {
  const name = error && error.name;
  if (name === "NotAllowedError" || name === "SecurityError")
    return "Camera access was blocked. Allow the camera for this site and try again.";
  if (name === "NotFoundError" || name === "OverconstrainedError")
    return "No camera was found on this device.";
  if (name === "NotReadableError")
    return "The camera is busy. Close other apps or calls using it and try again.";
  return `The camera could not start (${(error && (error.message || name)) || "unknown error"}).`;
};

const torchCapable = (track) => {
  try {
    return Boolean(track && track.getCapabilities && track.getCapabilities().torch);
  } catch {
    return false;
  }
};

const stopStream = (stream) => stream && stream.getTracks().forEach((t) => t.stop());

// Phones with several back cameras sometimes open one without the flash
// beside it: try the other back cameras for one that has it.
async function preferTorchCamera(stream, constraints) {
  const track = stream.getVideoTracks()[0];
  const supported = navigator.mediaDevices.getSupportedConstraints
    ? navigator.mediaDevices.getSupportedConstraints()
    : {};
  if (!supported.torch || torchCapable(track)) return stream;
  let devices = [];
  try {
    devices = await navigator.mediaDevices.enumerateDevices();
  } catch {
    return stream;
  }
  const current = track.getSettings ? track.getSettings().deviceId : "";
  const backs = devices
    .filter(
      (d) =>
        d.kind === "videoinput" && d.deviceId && d.deviceId !== current && /back|rear|environment/i.test(d.label || "")
    )
    .slice(0, 3);
  if (!backs.length) return stream;
  // Most phones can't open two cameras at once.
  stopStream(stream);
  const { facingMode, ...rest } = constraints;
  for (const device of backs) {
    let candidate;
    try {
      candidate = await navigator.mediaDevices.getUserMedia({
        audio: false,
        video: { ...rest, deviceId: { exact: device.deviceId } },
      });
    } catch {
      continue;
    }
    if (torchCapable(candidate.getVideoTracks()[0])) return candidate;
    stopStream(candidate);
  }
  return navigator.mediaDevices.getUserMedia({ audio: false, video: constraints });
}

async function openCamera(mode) {
  const video =
    mode === "face"
      ? { facingMode: { ideal: "user" }, width: { ideal: 640 }, height: { ideal: 480 }, frameRate: { ideal: 30 } }
      : { facingMode: { ideal: "environment" }, width: { ideal: 320 }, height: { ideal: 240 }, frameRate: { ideal: 30 } };
  const stream = await navigator.mediaDevices.getUserMedia({ audio: false, video });
  return mode === "finger" ? preferTorchCamera(stream, video) : stream;
}

// Some phones only accept the flash once frames are flowing.
async function turnOnTorch(track) {
  if (!torchCapable(track)) return false;
  try {
    await track.applyConstraints({ advanced: [{ torch: true }] });
  } catch {
    try {
      await track.applyConstraints({ torch: true });
    } catch {
      return false;
    }
  }
  const settings = track.getSettings ? track.getSettings() : {};
  return settings.torch !== false;
}

function sizeCanvas(canvas) {
  const ratio = window.devicePixelRatio || 1;
  const width = canvas.clientWidth;
  const height = canvas.clientHeight;
  if (canvas.width !== Math.round(width * ratio)) canvas.width = Math.round(width * ratio);
  if (canvas.height !== Math.round(height * ratio)) canvas.height = Math.round(height * ratio);
  const ctx = canvas.getContext("2d");
  ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
  ctx.clearRect(0, 0, width, height);
  return { ctx, width, height };
}

function drawWave(canvas, wave, colour) {
  if (!canvas) return;
  const { ctx, width, height } = sizeCanvas(canvas);
  if (!wave || wave.length < 2) return;
  ctx.strokeStyle = colour;
  ctx.lineWidth = 2.5;
  ctx.lineJoin = "round";
  ctx.beginPath();
  const mid = height / 2;
  const scale = height / 6;
  wave.forEach((v, i) => {
    const x = (i / (wave.length - 1)) * width;
    const y = mid - Math.max(-3, Math.min(3, v)) * scale;
    if (i === 0) ctx.moveTo(x, y);
    else ctx.lineTo(x, y);
  });
  ctx.stroke();
}

// The skin areas being measured (or the oval guide), over the face preview.
// `regions` are in pixels of the sampled frame (sampleW wide).
function drawFaceOverlay(canvas, regions, sampleW, sampleH, tracking, colour) {
  if (!canvas) return;
  const { ctx, width, height } = sizeCanvas(canvas);
  const sx = width / sampleW;
  const sy = height / sampleH;
  ctx.lineWidth = 2;
  if (!tracking) {
    ctx.setLineDash([6, 6]);
    ctx.strokeStyle = "rgba(255,255,255,0.85)";
    ctx.beginPath();
    ctx.ellipse(
      PULSE_FACE_GUIDE.x * width,
      PULSE_FACE_GUIDE.y * height,
      PULSE_FACE_GUIDE.rx * width,
      PULSE_FACE_GUIDE.ry * height,
      0,
      0,
      Math.PI * 2
    );
    ctx.stroke();
    ctx.setLineDash([]);
    return;
  }
  ctx.strokeStyle = colour;
  (regions || []).forEach((q) => {
    const vx = -q.uy;
    const vy = q.ux;
    const corners = [
      [-1, -1],
      [1, -1],
      [1, 1],
      [-1, 1],
    ].map(([a, b]) => [
      (q.x + q.ux * q.hu * a + vx * q.hv * b) * sx,
      (q.y + q.uy * q.hu * a + vy * q.hv * b) * sy,
    ]);
    ctx.beginPath();
    corners.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y)));
    ctx.closePath();
    ctx.stroke();
  });
}

export default function HeartRate() {
  const videoRef = useRef(null);
  const waveRef = useRef(null);
  const overlayRef = useRef(null);
  const streamRef = useRef(null);
  const loopRef = useRef({ raf: 0, vfc: 0, timer: 0, video: null });
  const faceRef = useRef({ landmarks: null, at: 0, detection: null, gen: 0 });
  const sampleCanvasRef = useRef(null);

  const [mode, setMode] = useState(initialMode);
  const [phase, setPhase] = useState("idle"); // idle | starting | measuring | done | error
  const [problem, setProblem] = useState("");
  const [contact, setContact] = useState(false);
  const [extended, setExtended] = useState(false);
  const [torch, setTorch] = useState(null); // null unknown, true on, false not available
  const [tracking, setTracking] = useState(null); // face: loading | landmarks | guide
  const [faceTip, setFaceTip] = useState(null); // face: find | closer | null
  const [progress, setProgress] = useState(0);
  const [liveBpm, setLiveBpm] = useState(null);
  const [result, setResult] = useState(null);
  const [history, setHistory] = useState(loadHistory);
  const [aspect, setAspect] = useState(4 / 3);

  const stopFaceTracking = useCallback(() => {
    const face = faceRef.current;
    face.gen += 1;
    if (face.detection) {
      try {
        face.detection.stop();
      } catch {
        /* already stopped */
      }
    }
    face.detection = null;
    face.landmarks = null;
    face.at = 0;
  }, []);

  const stopCamera = useCallback(() => {
    const loop = loopRef.current;
    cancelAnimationFrame(loop.raf);
    clearTimeout(loop.timer);
    if (loop.vfc && loop.video && loop.video.cancelVideoFrameCallback) {
      loop.video.cancelVideoFrameCallback(loop.vfc);
    }
    loopRef.current = { raf: 0, vfc: 0, timer: 0, video: null };
    stopFaceTracking();
    const stream = streamRef.current;
    streamRef.current = null;
    stopStream(stream);
    if (videoRef.current) videoRef.current.srcObject = null;
  }, [stopFaceTracking]);

  useEffect(() => stopCamera, [stopCamera]);

  // Stop when the tab is hidden: the camera and flash should not run unseen.
  useEffect(() => {
    const onHide = () => {
      if (document.hidden && streamRef.current) {
        stopCamera();
        setPhase("idle");
        setProblem("Measurement stopped because the page was hidden.");
      }
    };
    document.addEventListener("visibilitychange", onHide);
    return () => document.removeEventListener("visibilitychange", onHide);
  }, [stopCamera]);

  const chooseMode = (next) => {
    if (next === mode) return;
    setMode(next);
    setPhase("idle");
    setProblem("");
    setResult(null);
    setLiveBpm(null);
    setProgress(0);
    drawWave(waveRef.current, null, "");
    try {
      localStorage.setItem(MODE_KEY, next);
    } catch {
      /* ignore */
    }
  };

  const finish = useCallback(
    (summary, how) => {
      stopCamera();
      setExtended(false);
      setContact(false);
      if (!summary) {
        setPhase("error");
        setProblem(
          how.mode === "face"
            ? "Couldn't get a steady reading. Face a window or a bright lamp so your face is evenly lit, keep your head still, don't talk, and avoid flickering light."
            : how.torch
              ? "Couldn't get a steady reading. Cover the camera and flash fully with your fingertip, rest your hand on something, press lightly, and keep still."
              : "Couldn't get a steady reading. This browser can't turn on the flash, so the camera needs light through your finger: sit near a bright lamp or window, cover the camera fully and keep still. Or try Face mode."
        );
        return;
      }
      const entry = { bpm: summary.bpm, quality: summary.quality, mode: how.mode, at: Date.now() };
      setResult(entry);
      setPhase("done");
      setHistory((items) => {
        const next = [entry, ...items].slice(0, HISTORY_SIZE);
        try {
          localStorage.setItem(HISTORY_KEY, JSON.stringify(next));
        } catch {
          /* storage full or blocked */
        }
        return next;
      });
    },
    [stopCamera]
  );

  // Face landmarks for the skin areas. Resolves to "landmarks" once the
  // model runs, "guide" if it can't load in time; onLost runs if tracking
  // stops later.
  const startFaceTracking = useCallback(
    (video, onLost) => {
      const face = faceRef.current;
      const gen = ++face.gen;
      const onFrame = ({ landmarks, at }) => {
        if (face.gen !== gen || !landmarks) return;
        face.landmarks = landmarks;
        face.at = at;
      };
      const loading = import("../utils/onDeviceExpressions").then((m) =>
        m.startOnDeviceExpressionDetection(video, {
          onFrame,
          onError: () => {
            if (face.gen !== gen) return;
            face.detection = null;
            face.landmarks = null;
            onLost();
          },
        })
      );
      const timeout = new Promise((resolve) => setTimeout(() => resolve(null), FACE_MODEL_WAIT_MS));
      return Promise.race([loading.catch(() => null), timeout]).then((detection) => {
        if (face.gen !== gen) {
          if (detection) detection.stop();
          return null;
        }
        if (!detection) {
          // Too slow or unavailable (offline): a late start is not used.
          loading.then((late) => late && late.stop(), () => {});
          return "guide";
        }
        face.detection = detection;
        return "landmarks";
      });
    },
    []
  );

  const start = useCallback(async () => {
    setProblem("");
    setResult(null);
    setLiveBpm(null);
    setProgress(0);
    setContact(false);
    setExtended(false);
    setTorch(null);
    setTracking(null);
    setFaceTip(null);
    drawWave(waveRef.current, null, "");
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      setPhase("error");
      setProblem("This browser cannot use the camera.");
      return;
    }
    const how = { mode, torch: false };
    setPhase("starting");
    let stream;
    try {
      stream = await openCamera(mode);
    } catch (error) {
      setPhase("error");
      setProblem(cameraProblem(error));
      return;
    }
    streamRef.current = stream;
    const track = stream.getVideoTracks()[0];
    track.addEventListener("ended", () => {
      if (streamRef.current === stream) {
        stopCamera();
        setPhase("error");
        setProblem("The camera stopped (another app may have taken it).");
      }
    });

    const video = videoRef.current;
    video.srcObject = stream;
    try {
      await video.play();
    } catch {
      /* autoplay of a muted inline video is allowed; ignore */
    }
    if (streamRef.current !== stream) return; // stopped while starting
    if (video.videoWidth && video.videoHeight) setAspect(video.videoWidth / video.videoHeight);

    let faceMode = null; // face: "loading" until the landmarks decision
    if (mode === "finger") {
      how.torch = await turnOnTorch(track);
      if (streamRef.current !== stream) return;
      setTorch(how.torch);
    } else {
      faceMode = "loading";
      setTracking("loading");
      const useGuide = () => {
        if (streamRef.current !== stream) return;
        faceMode = "guide";
        setTracking("guide");
      };
      startFaceTracking(video, useGuide).then((decided) => {
        if (!decided || streamRef.current !== stream) return;
        faceMode = decided;
        setTracking(decided);
      });
    }
    setPhase("measuring");

    if (!sampleCanvasRef.current) sampleCanvasRef.current = document.createElement("canvas");
    const canvas = sampleCanvasRef.current;
    const ctx = canvas.getContext("2d", { willReadFrequently: true });
    const sizeSample = () => {
      const w = mode === "face" ? FACE_SAMPLE_W : FINGER_SAMPLE_W;
      const h =
        mode === "face"
          ? Math.max(2, Math.round((FACE_SAMPLE_W * (video.videoHeight || 3)) / (video.videoWidth || 4)))
          : FINGER_SAMPLE_H;
      if (canvas.width !== w) canvas.width = w;
      if (canvas.height !== h) canvas.height = h;
      return { w, h };
    };
    const session = createPulseSession({ mode });
    let lastUi = 0;
    let lastOverlay = 0;
    let wasContact = false;
    let tip = null;
    const accent =
      (waveRef.current && getComputedStyle(waveRef.current).getPropertyValue("--hr-accent").trim()) || "#ef4444";

    // One camera frame → one sample.
    const sample = (now) => {
      if (video.readyState < 2 || !video.videoWidth) return;
      const { w, h } = sizeSample();
      ctx.drawImage(video, 0, 0, w, h);
      let state;
      if (mode === "finger") {
        const c = readFingerColour(ctx, w, h);
        state = session.push(now, c.r, c.g, c.b, c.covered);
      } else {
        const face = faceRef.current;
        const fresh = faceMode === "landmarks" && performance.now() - face.at < LANDMARKS_STALE_MS;
        const c = faceMode === "loading" || (faceMode === "landmarks" && !fresh) ? null : readFaceColour(ctx, w, h, fresh ? face.landmarks : null);
        const close = !c || faceMode !== "landmarks" || c.size >= MIN_FACE_SIZE;
        tip = faceMode === "loading" ? null : !c || !c.covered ? "find" : !close ? "closer" : null;
        state = c ? session.push(now, c.r, c.g, c.b, c.covered && close) : session.push(now, 0, 0, 0, false);
        if (now - lastOverlay > 90) {
          lastOverlay = now;
          drawFaceOverlay(overlayRef.current, c && c.covered ? c.regions : null, w, h, faceMode === "landmarks", accent);
        }
      }
      if (state.estimate) drawWave(waveRef.current, state.estimate.wave, accent);
      if (wasContact && !state.contact) {
        // Finger lifted / face lost: the session starts over.
        drawWave(waveRef.current, null, accent);
      }
      wasContact = state.contact;
      if (now - lastUi > 150 || state.done) {
        lastUi = now;
        setContact(state.contact);
        setExtended(state.extended);
        setProgress(state.progress);
        setLiveBpm(state.live);
        setFaceTip(tip);
      }
      if (state.done) finish(state.result, how);
    };

    // Prefer requestVideoFrameCallback: it fires once per real camera frame
    // with its capture time. requestAnimationFrame runs at the display rate
    // (often twice the camera's), repeating frames with the wrong timestamps.
    const startRafLoop = () => {
      const tick = () => {
        if (streamRef.current !== stream) return;
        loopRef.current.raf = requestAnimationFrame(tick);
        sample(performance.now());
      };
      loopRef.current.raf = requestAnimationFrame(tick);
    };
    if (typeof video.requestVideoFrameCallback === "function") {
      let gotFrame = false;
      let useCaptureTime = null; // decided on the first frame, so one clock is used throughout
      const onFrame = (now, meta) => {
        if (streamRef.current !== stream) return;
        loopRef.current.vfc = video.requestVideoFrameCallback(onFrame);
        if (useCaptureTime === null) {
          useCaptureTime = Boolean(meta && typeof meta.captureTime === "number" && meta.captureTime > 0);
        }
        gotFrame = true;
        sample(useCaptureTime ? meta.captureTime : now);
      };
      loopRef.current.video = video;
      loopRef.current.vfc = video.requestVideoFrameCallback(onFrame);
      // Some browsers never fire it for a camera stream; fall back.
      loopRef.current.timer = setTimeout(() => {
        if (!gotFrame && streamRef.current === stream) {
          if (video.cancelVideoFrameCallback) video.cancelVideoFrameCallback(loopRef.current.vfc);
          loopRef.current.vfc = 0;
          startRafLoop();
        }
      }, 1500);
    } else {
      startRafLoop();
    }
  }, [finish, mode, startFaceTracking, stopCamera]);

  const cancel = useCallback(() => {
    stopCamera();
    setPhase("idle");
    setExtended(false);
    setProgress(0);
    setLiveBpm(null);
    setContact(false);
  }, [stopCamera]);

  const clearHistory = () => {
    setHistory([]);
    try {
      localStorage.removeItem(HISTORY_KEY);
    } catch {
      /* ignore */
    }
  };

  const face = mode === "face";
  const measuring = phase === "measuring" || phase === "starting";
  const shownBpm = phase === "done" && result ? result.bpm : liveBpm;
  const zone = phase === "done" && result ? zoneFor(result.bpm) : null;
  const seconds = PULSE_MODES[mode].measureSeconds;

  let status = face
    ? "Press Start, then look at the camera with your face evenly lit."
    : "Press Start, then cover the back camera and flash with your fingertip.";
  if (phase === "starting") status = "Starting the camera…";
  else if (phase === "measuring") {
    if (face) {
      status =
        tracking === "loading"
          ? "Getting face tracking ready…"
          : !contact
            ? faceTip === "closer"
              ? "Move a little closer to the camera"
              : tracking === "guide"
                ? "Fit your face inside the oval"
                : "Look at the camera, face in view"
            : extended
              ? "Almost there… keep still"
              : `Hold still and breathe normally… ${Math.max(0, Math.ceil(seconds * (1 - progress)))} s`;
    } else {
      status = !contact
        ? "Place your fingertip over the camera" + (torch ? " and flash" : "")
        : extended
          ? "Almost there… keep still"
          : `Hold still… ${Math.max(0, Math.ceil(seconds * (1 - progress)))} s`;
    }
  } else if (phase === "done") status = "Done. Measure again any time.";

  const steps = face
    ? [
        "Sit down and rest for a minute.",
        "Face a window or a bright lamp so your face is evenly lit, without flicker or a bright light behind you.",
        "Keep your face in the frame, about an arm's length away or closer.",
        `Keep still and don't talk for ${seconds} seconds.`,
      ]
    : [
        "Sit down and rest for a minute.",
        "Gently cover the back camera (and flash) with your fingertip.",
        `Keep still for ${seconds} seconds. Don't press hard.`,
      ];

  return (
    <div className="hr-page">
      <div className="hr-inner">
        <h1 className="hr-title">
          <i className="fas fa-heartbeat" aria-hidden="true" /> Heart rate
        </h1>
        <p className="hr-intro">
          Measure your pulse with the camera. It all runs on this device; nothing is uploaded.
        </p>

        <div className="hr-modes" role="radiogroup" aria-label="How to measure">
          {[
            { id: "finger", icon: "fas fa-fingerprint", label: "Fingertip", hint: "Back camera + flash" },
            { id: "face", icon: "fas fa-user", label: "Face", hint: "Front camera" },
          ].map((m) => (
            <button
              key={m.id}
              type="button"
              role="radio"
              aria-checked={mode === m.id}
              className={`hr-mode${mode === m.id ? " is-active" : ""}`}
              onClick={() => chooseMode(m.id)}
              disabled={measuring}
            >
              <i className={m.icon} aria-hidden="true" />
              <span className="hr-mode-label">{m.label}</span>
              <span className="hr-mode-hint">{m.hint}</span>
            </button>
          ))}
        </div>

        <div className={`hr-card hr-main${contact ? " is-finger" : ""}`}>
          <div className="hr-readout" aria-live="polite">
            <span
              className={`hr-heart${contact && shownBpm ? " is-beating" : ""}`}
              style={shownBpm ? { animationDuration: `${60 / shownBpm}s` } : undefined}
              aria-hidden="true"
            >
              <i className="fas fa-heart" />
            </span>
            <span className="hr-bpm">{shownBpm || "--"}</span>
            <span className="hr-unit">BPM</span>
          </div>
          {zone ? (
            <div className="hr-result-tags">
              <span className={`hr-zone hr-zone-${zone.tone}`}>{zone.label}</span>
              <span className="hr-signal">{signalLabel(result.quality)}</span>
            </div>
          ) : null}

          {/* Face: a real preview to aim with. Fingertip: kept visible (a small
              preview) while measuring, since iOS stops updating frames of a
              video it doesn't paint. It should look evenly red. */}
          <div
            className={`hr-face${face && measuring ? " is-on" : ""}`}
            style={face && measuring ? { aspectRatio: String(aspect) } : undefined}
          >
            <video
              ref={videoRef}
              className={`hr-video${measuring ? " is-on" : ""}${face ? " is-face" : ""}`}
              muted
              playsInline
              autoPlay
              aria-hidden="true"
            />
            {face && measuring ? <canvas ref={overlayRef} className="hr-overlay" aria-hidden="true" /> : null}
          </div>

          <canvas ref={waveRef} className="hr-wave" aria-hidden="true" />

          <div
            className="hr-progress"
            role="progressbar"
            aria-valuemin={0}
            aria-valuemax={100}
            aria-valuenow={Math.round(progress * 100)}
          >
            <div className="hr-progress-fill" style={{ width: `${progress * 100}%` }} />
          </div>
          <p className="hr-status">{status}</p>
          {measuring && !face && torch === false ? (
            <p className="hr-note">
              This browser can't turn on the flash. Sit near a bright lamp or window so light shines through your
              fingertip, try Face mode, or use the Connect app.
            </p>
          ) : null}
          {measuring && face && tracking === "guide" ? (
            <p className="hr-note">Face tracking isn't available right now, so keep your face inside the oval.</p>
          ) : null}
          {problem ? <p className="hr-problem">{problem}</p> : null}

          <div className="hr-actions">
            {measuring ? (
              <button type="button" className="hr-btn" onClick={cancel}>
                <i className="fas fa-stop" aria-hidden="true" /> Stop
              </button>
            ) : (
              <button type="button" className="hr-btn hr-btn-primary" onClick={start}>
                <i className="fas fa-play" aria-hidden="true" /> {phase === "done" ? "Measure again" : "Start"}
              </button>
            )}
          </div>
        </div>

        <div className="hr-card">
          <h2 className="hr-subtitle">How to measure</h2>
          <ol className="hr-steps">
            {steps.map((line) => (
              <li key={line}>{line}</li>
            ))}
          </ol>
          <p className="hr-note">
            {face
              ? "Fingertip mode on a phone with a flash is the most accurate."
              : "No flash, or on a computer? Face mode uses the front camera instead."}
          </p>
        </div>

        {history.length ? (
          <div className="hr-card">
            <div className="hr-history-head">
              <h2 className="hr-subtitle">Recent readings</h2>
              <button type="button" className="hr-link" onClick={clearHistory}>
                Clear
              </button>
            </div>
            <ul className="hr-history">
              {history.map((item) => (
                <li key={item.at}>
                  <span className="hr-history-bpm">
                    <i
                      className={item.mode === "face" ? "fas fa-user" : "fas fa-fingerprint"}
                      aria-label={item.mode === "face" ? "Face" : "Fingertip"}
                    />{" "}
                    {item.bpm} BPM
                  </span>
                  <span className="hr-history-time">{new Date(item.at).toLocaleString()}</span>
                </li>
              ))}
            </ul>
          </div>
        ) : null}

        <p className="hr-disclaimer">
          For wellness use only. This is not a medical device and should not be used to diagnose or treat any
          condition.
        </p>
      </div>
    </div>
  );
}
