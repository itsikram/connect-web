import React, { useCallback, useEffect, useRef, useState } from "react";
import {
  createPulseSession,
  readFrameColour,
  PULSE_MIN_QUALITY,
} from "../utils/pulseEstimator";
import "./HeartRate.css";

// Menu → Heart rate: measures pulse (BPM) from a fingertip held over the
// camera, using the flash where the browser allows it. Everything runs in
// this page; no frames leave the device. Readings are kept in localStorage.

const MEASURE_SECONDS = 20; // steady contact needed for a reading
const MAX_SECONDS = 40; // keep trying this long if the reading isn't steady yet
const HISTORY_KEY = "heart_rate_history";
const HISTORY_SIZE = 10;
const SAMPLE_W = 40;
const SAMPLE_H = 30;

const loadHistory = () => {
  try {
    const items = JSON.parse(localStorage.getItem(HISTORY_KEY) || "[]");
    return Array.isArray(items) ? items.slice(0, HISTORY_SIZE) : [];
  } catch {
    return [];
  }
};

const zoneFor = (bpm) => {
  if (bpm < 60) return { label: "Low", tone: "low" };
  if (bpm <= 100) return { label: "Normal (resting)", tone: "ok" };
  return { label: "High", tone: "high" };
};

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

function drawWave(canvas, wave, colour) {
  if (!canvas) return;
  const ratio = window.devicePixelRatio || 1;
  const width = canvas.clientWidth;
  const height = canvas.clientHeight;
  if (canvas.width !== width * ratio) canvas.width = width * ratio;
  if (canvas.height !== height * ratio) canvas.height = height * ratio;
  const ctx = canvas.getContext("2d");
  ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
  ctx.clearRect(0, 0, width, height);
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

export default function HeartRate() {
  const videoRef = useRef(null);
  const waveRef = useRef(null);
  const streamRef = useRef(null);
  const loopRef = useRef({ raf: 0, vfc: 0, timer: 0, video: null });
  const sampleCanvasRef = useRef(null);

  const [phase, setPhase] = useState("idle"); // idle | starting | measuring | done | error
  const [problem, setProblem] = useState("");
  const [finger, setFinger] = useState(false);
  const [extended, setExtended] = useState(false);
  const [torch, setTorch] = useState(null); // null unknown, true on, false not available
  const [progress, setProgress] = useState(0);
  const [liveBpm, setLiveBpm] = useState(null);
  const [result, setResult] = useState(null);
  const [history, setHistory] = useState(loadHistory);

  const stopCamera = useCallback(() => {
    const loop = loopRef.current;
    cancelAnimationFrame(loop.raf);
    clearTimeout(loop.timer);
    if (loop.vfc && loop.video && loop.video.cancelVideoFrameCallback) {
      loop.video.cancelVideoFrameCallback(loop.vfc);
    }
    loopRef.current = { raf: 0, vfc: 0, timer: 0, video: null };
    const stream = streamRef.current;
    streamRef.current = null;
    if (stream) stream.getTracks().forEach((t) => t.stop());
    if (videoRef.current) videoRef.current.srcObject = null;
  }, []);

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

  const finish = useCallback(
    (summary, torchOn) => {
      stopCamera();
      setExtended(false);
      if (!summary) {
        setPhase("error");
        setProblem(
          torchOn
            ? "Couldn't get a steady reading. Cover the camera and flash fully with your fingertip, rest your hand on something, press lightly, and keep still."
            : "Couldn't get a steady reading. This browser can't turn on the flash, so the camera needs light through your finger: sit near a bright lamp or window, cover the camera fully, rest your hand on something, and keep still."
        );
        return;
      }
      const entry = { bpm: summary.bpm, quality: summary.quality, at: Date.now() };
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

  const start = useCallback(async () => {
    setProblem("");
    setResult(null);
    setLiveBpm(null);
    setProgress(0);
    setFinger(false);
    setExtended(false);
    setTorch(null);
    drawWave(waveRef.current, null, "");
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      setPhase("error");
      setProblem("This browser cannot use the camera.");
      return;
    }
    setPhase("starting");
    let stream;
    try {
      stream = await navigator.mediaDevices.getUserMedia({
        audio: false,
        video: {
          facingMode: { ideal: "environment" },
          width: { ideal: 320 },
          height: { ideal: 240 },
          frameRate: { ideal: 30 },
        },
      });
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
    // The flash: some phones only accept it once frames are flowing.
    let torchOn = false;
    try {
      const caps = track.getCapabilities ? track.getCapabilities() : {};
      if (caps.torch) {
        try {
          await track.applyConstraints({ advanced: [{ torch: true }] });
        } catch {
          await track.applyConstraints({ torch: true });
        }
        const settings = track.getSettings ? track.getSettings() : {};
        torchOn = settings.torch !== false;
      }
    } catch {
      torchOn = false;
    }
    if (streamRef.current !== stream) return; // stopped while starting
    setTorch(torchOn);
    setPhase("measuring");

    if (!sampleCanvasRef.current) sampleCanvasRef.current = document.createElement("canvas");
    const canvas = sampleCanvasRef.current;
    canvas.width = SAMPLE_W;
    canvas.height = SAMPLE_H;
    const ctx = canvas.getContext("2d", { willReadFrequently: true });
    const session = createPulseSession({ measureSeconds: MEASURE_SECONDS, maxSeconds: MAX_SECONDS });
    let lastUi = 0;
    let wasFinger = false;
    const accent =
      (waveRef.current &&
        getComputedStyle(waveRef.current).getPropertyValue("--hr-accent").trim()) ||
      "#ef4444";

    // One camera frame → one sample.
    const sample = (now) => {
      if (video.readyState < 2) return;
      ctx.drawImage(video, 0, 0, SAMPLE_W, SAMPLE_H);
      const { r, g, b } = readFrameColour(ctx, SAMPLE_W, SAMPLE_H);
      const state = session.push(now, r, g, b);
      if (state.estimate) {
        drawWave(waveRef.current, state.estimate.wave, accent);
        if (state.estimate.quality >= PULSE_MIN_QUALITY) setLiveBpm(state.estimate.bpm);
      }
      if (wasFinger && !state.finger) {
        // Finger lifted: the session starts over.
        setLiveBpm(null);
        drawWave(waveRef.current, null, accent);
      }
      wasFinger = state.finger;
      if (now - lastUi > 150 || state.done) {
        lastUi = now;
        setFinger(state.finger);
        setExtended(state.extended);
        setProgress(state.progress);
      }
      if (state.done) finish(state.result, torchOn);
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
  }, [finish, stopCamera]);

  const cancel = useCallback(() => {
    stopCamera();
    setPhase("idle");
    setExtended(false);
    setProgress(0);
    setLiveBpm(null);
  }, [stopCamera]);

  const clearHistory = () => {
    setHistory([]);
    try {
      localStorage.removeItem(HISTORY_KEY);
    } catch {
      /* ignore */
    }
  };

  const measuring = phase === "measuring" || phase === "starting";
  const shownBpm = phase === "done" && result ? result.bpm : liveBpm;
  const zone = phase === "done" && result ? zoneFor(result.bpm) : null;

  let status = "Press Start, then cover the back camera and flash with your fingertip.";
  if (phase === "starting") status = "Starting the camera…";
  else if (phase === "measuring")
    status = !finger
      ? "Place your fingertip over the camera" + (torch ? " and flash" : "")
      : extended
        ? "Almost there… keep still"
        : `Hold still… ${Math.max(0, Math.ceil(MEASURE_SECONDS * (1 - progress)))} s`;
  else if (phase === "done") status = "Done. Measure again any time.";

  return (
    <div className="hr-page">
      <div className="hr-inner">
        <h1 className="hr-title">
          <i className="fas fa-heartbeat" aria-hidden="true" /> Heart rate
        </h1>
        <p className="hr-intro">
          Measure your pulse with the camera. It all runs on this device; nothing is uploaded.
        </p>

        <div className={`hr-card hr-main${finger ? " is-finger" : ""}`}>
          <div className="hr-readout" aria-live="polite">
            <span
              className={`hr-heart${finger && shownBpm ? " is-beating" : ""}`}
              style={shownBpm ? { animationDuration: `${60 / shownBpm}s` } : undefined}
              aria-hidden="true"
            >
              <i className="fas fa-heart" />
            </span>
            <span className="hr-bpm">{shownBpm || "--"}</span>
            <span className="hr-unit">BPM</span>
          </div>
          {zone ? <div className={`hr-zone hr-zone-${zone.tone}`}>{zone.label}</div> : null}

          <canvas ref={waveRef} className="hr-wave" aria-hidden="true" />

          <div className="hr-progress" role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(progress * 100)}>
            <div className="hr-progress-fill" style={{ width: `${progress * 100}%` }} />
          </div>
          <p className="hr-status">{status}</p>
          {measuring && torch === false ? (
            <p className="hr-note">
              This browser can't turn on the flash. Sit near a bright lamp or window so light shines
              through your fingertip, or use the Connect app.
            </p>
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
          {/* Kept visible (a small preview) while measuring: iOS stops updating
              frames of a video it doesn't paint. It should look evenly red. */}
          <video
            ref={videoRef}
            className={`hr-video${measuring ? " is-on" : ""}`}
            muted
            playsInline
            autoPlay
            aria-hidden="true"
          />
        </div>

        <div className="hr-card">
          <h2 className="hr-subtitle">How to measure</h2>
          <ol className="hr-steps">
            <li>Sit down and rest for a minute.</li>
            <li>Gently cover the back camera (and flash) with your fingertip.</li>
            <li>Keep still for {MEASURE_SECONDS} seconds. Don't press hard.</li>
          </ol>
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
                  <span className="hr-history-bpm">{item.bpm} BPM</span>
                  <span className="hr-history-time">{new Date(item.at).toLocaleString()}</span>
                </li>
              ))}
            </ul>
          </div>
        ) : null}

        <p className="hr-disclaimer">
          For wellness use only. This is not a medical device and should not be used to diagnose or
          treat any condition.
        </p>
      </div>
    </div>
  );
}
