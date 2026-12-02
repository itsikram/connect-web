import React, { useCallback, useEffect, useRef, useState } from "react";
import {
  createPulseEstimator,
  readFrameColour,
  summarisePulse,
} from "../utils/pulseEstimator";
import "./HeartRate.css";

// Menu → Heart rate: measures pulse (BPM) from a fingertip held over the
// camera, using the flash where the browser allows it. Everything runs in
// this page; no frames leave the device. Readings are kept in localStorage.

const MEASURE_SECONDS = 20;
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
  const loopRef = useRef(0);
  const sampleCanvasRef = useRef(null);

  const [phase, setPhase] = useState("idle"); // idle | starting | measuring | done | error
  const [problem, setProblem] = useState("");
  const [finger, setFinger] = useState(false);
  const [torch, setTorch] = useState(null); // null unknown, true on, false not available
  const [progress, setProgress] = useState(0);
  const [liveBpm, setLiveBpm] = useState(null);
  const [result, setResult] = useState(null);
  const [history, setHistory] = useState(loadHistory);

  const stopCamera = useCallback(() => {
    cancelAnimationFrame(loopRef.current);
    loopRef.current = 0;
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
    (readings) => {
      stopCamera();
      const summary = summarisePulse(readings);
      if (!summary) {
        setPhase("error");
        setProblem(
          "Couldn't get a steady reading. Cover the camera and flash fully with your fingertip, press lightly, and keep still."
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
    setTorch(null);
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
    let torchOn = false;
    try {
      const caps = track.getCapabilities ? track.getCapabilities() : {};
      if (caps.torch) {
        await track.applyConstraints({ advanced: [{ torch: true }] });
        torchOn = true;
      }
    } catch {
      torchOn = false;
    }
    setTorch(torchOn);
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
    setPhase("measuring");

    if (!sampleCanvasRef.current) sampleCanvasRef.current = document.createElement("canvas");
    const canvas = sampleCanvasRef.current;
    canvas.width = SAMPLE_W;
    canvas.height = SAMPLE_H;
    const ctx = canvas.getContext("2d", { willReadFrequently: true });
    const estimator = createPulseEstimator();
    const readings = [];
    let fingerSince = 0;
    let lastOn = 0;
    let lastEstimate = 0;
    let lastUi = 0;
    const accent =
      (waveRef.current &&
        getComputedStyle(waveRef.current).getPropertyValue("--hr-accent").trim()) ||
      "#ef4444";

    const tick = () => {
      if (streamRef.current !== stream) return;
      loopRef.current = requestAnimationFrame(tick);
      if (video.readyState < 2) return;
      const now = performance.now();
      ctx.drawImage(video, 0, 0, SAMPLE_W, SAMPLE_H);
      const { r, g, b } = readFrameColour(ctx, SAMPLE_W, SAMPLE_H);
      const on = estimator.fingerOn(r, g, b);
      if (on) {
        lastOn = now;
        if (!fingerSince) fingerSince = now;
        estimator.addFrame(now, r, g, b);
      } else if (fingerSince && now - lastOn > 800) {
        // Finger lifted: start over.
        fingerSince = 0;
        estimator.reset();
        readings.length = 0;
        lastEstimate = 0;
      }
      const elapsed = fingerSince ? (now - fingerSince) / 1000 : 0;
      if (fingerSince && now - lastEstimate > 1000) {
        lastEstimate = now;
        const est = estimator.estimate();
        if (est) {
          readings.push(est);
          drawWave(waveRef.current, est.wave, accent);
          setLiveBpm(est.quality >= 0.5 ? est.bpm : null);
        }
      }
      if (now - lastUi > 150) {
        lastUi = now;
        setFinger(Boolean(fingerSince));
        setProgress(Math.min(1, elapsed / MEASURE_SECONDS));
        if (!fingerSince) {
          setLiveBpm(null);
          drawWave(waveRef.current, null, accent);
        }
      }
      if (elapsed >= MEASURE_SECONDS) finish(readings.slice(-12));
    };
    loopRef.current = requestAnimationFrame(tick);
  }, [finish, stopCamera]);

  const cancel = useCallback(() => {
    stopCamera();
    setPhase("idle");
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
    status = finger
      ? `Hold still… ${Math.max(0, Math.ceil(MEASURE_SECONDS * (1 - progress)))} s`
      : "Place your fingertip over the camera" + (torch ? " and flash" : "");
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
              The flash can't be turned on from this browser. Measure in bright light, or use the Connect app.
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
          <video ref={videoRef} className="hr-video" muted playsInline aria-hidden="true" />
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
