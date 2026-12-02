/* eslint-disable no-var */
// Camera heart-rate (PPG) estimator. Plain ES5 on purpose: the app embeds this
// exact source in its WebView page (expo-connect-app/src/lib/pulseEstimatorSource.ts).
// Keep the two copies identical.
//
// How it works: with a fingertip pressed over the camera (ideally with the
// flash on), each heartbeat pushes blood into the finger and the frame gets a
// little darker. addFrame() takes the average red/green/blue of the middle of
// each frame; estimate() resamples the last seconds to an even 30 Hz, turns
// it into relative change (so exposure changes don't matter), band-passes it
// to 0.6-4 Hz (36-240 BPM) with a zero-phase Butterworth filter, clips motion
// spikes, and finds the beat period by normalised autocorrelation (40-200 BPM),
// checked against peak counting.
//
// createPulseSession() wraps the whole measurement (finger detection, settling,
// periodic estimates, final summary) so pages only feed it frames.
function createPulseEstimator(options) {
  var opts = options || {};
  var RATE = 30; // resampled Hz
  var WINDOW_S = opts.windowSeconds || 8;
  var MIN_SECONDS = opts.minSeconds || 5;
  var MIN_BPM = 40;
  var MAX_BPM = 200;
  var samples = []; // { t (ms), r, g, b }

  function fingerOn(r, g, b) {
    // A fingertip over the lens fills the frame with red light: bright and
    // strongly red with the flash, darker but still red-dominant without it.
    return r > 35 && r > g * 1.4 && r > b * 1.4;
  }

  function addFrame(t, r, g, b) {
    var last = samples[samples.length - 1];
    // Drawing faster than the camera delivers repeats the same frame; a
    // repeated frame (or a clock going backwards) adds no information.
    if (last && (t <= last.t || (last.r === r && last.g === g && last.b === b))) return fingerOn(r, g, b);
    samples.push({ t: t, r: r, g: g, b: b });
    var cutoff = t - (WINDOW_S + 2) * 1000;
    while (samples.length && samples[0].t < cutoff) samples.shift();
    return fingerOn(r, g, b);
  }

  function reset() {
    samples = [];
  }

  function seconds() {
    if (samples.length < 2) return 0;
    return (samples[samples.length - 1].t - samples[0].t) / 1000;
  }

  function resample(key) {
    var end = samples[samples.length - 1].t;
    var start = Math.max(samples[0].t, end - WINDOW_S * 1000);
    var n = Math.floor(((end - start) / 1000) * RATE);
    var out = [];
    var j = 0;
    for (var i = 0; i < n; i++) {
      var t = start + (i * 1000) / RATE;
      while (j < samples.length - 2 && samples[j + 1].t < t) j++;
      var a = samples[j];
      var b = samples[j + 1] || a;
      var span = b.t - a.t;
      var f = span > 0 ? Math.min(1, Math.max(0, (t - a.t) / span)) : 0;
      out.push(a[key] + (b[key] - a[key]) * f);
    }
    return out;
  }

  // RBJ biquad coefficients, Q = 1/sqrt(2) (Butterworth).
  function biquad(type, fc) {
    var w = (2 * Math.PI * fc) / RATE;
    var cs = Math.cos(w);
    var alpha = Math.sin(w) / (2 * Math.SQRT1_2);
    var a0 = 1 + alpha;
    var b0, b1, b2;
    if (type === "low") {
      b0 = (1 - cs) / 2; b1 = 1 - cs; b2 = (1 - cs) / 2;
    } else {
      b0 = (1 + cs) / 2; b1 = -(1 + cs); b2 = (1 + cs) / 2;
    }
    return { b0: b0 / a0, b1: b1 / a0, b2: b2 / a0, a1: (-2 * cs) / a0, a2: (1 - alpha) / a0 };
  }
  var HIGH = biquad("high", 0.6);
  var LOW = biquad("low", 4);

  function runBiquad(c, x) {
    var y = new Array(x.length);
    var x1 = x[0], x2 = x[0], y1 = 0, y2 = 0;
    if (c === LOW) { y1 = x[0]; y2 = x[0]; } // start a low-pass settled
    for (var i = 0; i < x.length; i++) {
      var v = c.b0 * x[i] + c.b1 * x1 + c.b2 * x2 - c.a1 * y1 - c.a2 * y2;
      x2 = x1; x1 = x[i]; y2 = y1; y1 = v; y[i] = v;
    }
    return y;
  }

  // Zero-phase band-pass (forward + backward), with reflected padding so the
  // edges don't ring.
  function bandpass(x) {
    var pad = Math.min(x.length - 1, RATE * 2);
    var ext = [];
    var i;
    for (i = pad; i > 0; i--) ext.push(2 * x[0] - x[i]);
    for (i = 0; i < x.length; i++) ext.push(x[i]);
    for (i = x.length - 2; i >= x.length - 1 - pad; i--) ext.push(2 * x[x.length - 1] - x[i]);
    var y = runBiquad(LOW, runBiquad(HIGH, ext));
    y.reverse();
    y = runBiquad(LOW, runBiquad(HIGH, y));
    y.reverse();
    return y.slice(pad, pad + x.length);
  }

  function median(values) {
    var s = values.slice().sort(function (a, b) { return a - b; });
    return s.length ? s[Math.floor(s.length / 2)] : 0;
  }

  // Band-limited, zero-mean, unit-scale pulse wave (beats point up).
  function filtered(key) {
    var raw = resample(key);
    if (raw.length < RATE * 4) return null;
    var mean = 0;
    for (var i = 0; i < raw.length; i++) mean += raw[i];
    mean /= raw.length;
    if (!(mean > 1) || mean > 252) return null; // black, or clipped to white: no signal
    // Relative change, inverted: darker = more blood = beat.
    var rel = raw.map(function (v) { return (mean - v) / mean; });
    var wave = bandpass(rel);
    // Clip motion spikes so one bump can't dominate.
    var mad = median(wave.map(Math.abs)) * 1.4826;
    if (!(mad > 1e-7)) return null;
    var lim = mad * 3.5;
    var energy = 0;
    for (i = 0; i < wave.length; i++) {
      if (wave[i] > lim) wave[i] = lim;
      else if (wave[i] < -lim) wave[i] = -lim;
      energy += wave[i] * wave[i];
    }
    var sd = Math.sqrt(energy / wave.length);
    if (!(sd > 1e-7)) return null;
    return { wave: wave.map(function (v) { return v / sd; }), sd: sd };
  }

  // Normalised (Pearson) autocorrelation over the plausible beat periods.
  function autocorrelate(wave) {
    var minLag = Math.floor((RATE * 60) / MAX_BPM);
    var maxLag = Math.ceil((RATE * 60) / MIN_BPM);
    var n = wave.length;
    var values = [];
    for (var lag = minLag - 1; lag <= maxLag + 1 && lag < n - RATE * 2; lag++) {
      var s = 0, e1 = 0, e2 = 0;
      for (var i = 0; i + lag < n; i++) {
        s += wave[i] * wave[i + lag];
        e1 += wave[i] * wave[i];
        e2 += wave[i + lag] * wave[i + lag];
      }
      values[lag] = e1 > 0 && e2 > 0 ? s / Math.sqrt(e1 * e2) : 0;
    }
    function isPeak(l) {
      return values[l] !== undefined && values[l - 1] !== undefined && values[l + 1] !== undefined &&
        values[l] >= values[l - 1] && values[l] >= values[l + 1];
    }
    var best = -1;
    var bestLag = 0;
    for (lag = minLag; lag <= maxLag; lag++) {
      if (isPeak(lag) && values[lag] > best) { best = values[lag]; bestLag = lag; }
    }
    if (!bestLag || best <= 0) return null;
    // A strong peak at 1/2, 1/3 or 1/4 of the lag means we locked onto every
    // second (third, fourth) beat: take the shortest such period.
    for (var k = 4; k >= 2; k--) {
      var sub = Math.round(bestLag / k);
      var peak = 0;
      for (var s2 = sub - 2; s2 <= sub + 2; s2++) {
        if (s2 >= minLag && isPeak(s2) && (!peak || values[s2] > values[peak])) peak = s2;
      }
      if (peak && values[peak] > best * 0.65) { best = values[peak]; bestLag = peak; break; }
    }
    // Parabolic interpolation for a sub-sample period.
    var a = values[bestLag - 1];
    var b = values[bestLag];
    var c2 = values[bestLag + 1];
    var lagExact = bestLag;
    var d = a - 2 * b + c2;
    if (d < 0) lagExact = bestLag + Math.max(-0.5, Math.min(0.5, (0.5 * (a - c2)) / d));
    return { bpm: (60 * RATE) / lagExact, quality: Math.max(0, Math.min(1, best)) };
  }

  function countPeaks(wave) {
    var minGap = Math.floor((RATE * 60) / MAX_BPM);
    var peaks = [];
    for (var i = 2; i < wave.length - 2; i++) {
      var v = wave[i];
      if (v > 0.3 && v >= wave[i - 1] && v >= wave[i - 2] && v > wave[i + 1] && v >= wave[i + 2]) {
        if (peaks.length && i - peaks[peaks.length - 1] < minGap) {
          if (v > wave[peaks[peaks.length - 1]]) peaks[peaks.length - 1] = i;
        } else {
          peaks.push(i);
        }
      }
    }
    if (peaks.length < 3) return null;
    var gaps = [];
    for (i = 1; i < peaks.length; i++) gaps.push(peaks[i] - peaks[i - 1]);
    return (60 * RATE) / median(gaps);
  }

  // { bpm, bpmExact, quality 0..1, wave (last ~4 s, for drawing) } or null.
  function estimate() {
    if (samples.length < RATE || seconds() < MIN_SECONDS) return null;
    var best = null;
    ["r", "g"].forEach(function (key) {
      var f = filtered(key);
      if (!f) return;
      var ac = autocorrelate(f.wave);
      if (!ac) return;
      if (!best || ac.quality > best.quality) best = { bpm: ac.bpm, quality: ac.quality, wave: f.wave };
    });
    if (!best) return null;
    var peakBpm = countPeaks(best.wave);
    // Peaks and autocorrelation should agree; if not, trust it less.
    if (peakBpm && Math.abs(peakBpm - best.bpm) / best.bpm > 0.15) best.quality *= 0.75;
    best.bpmExact = best.bpm;
    best.bpm = Math.round(best.bpm);
    best.quality = Math.round(best.quality * 100) / 100;
    best.wave = best.wave.slice(-RATE * 4).map(function (v) { return Math.round(v * 100) / 100; });
    return best;
  }

  return { addFrame: addFrame, estimate: estimate, reset: reset, seconds: seconds, fingerOn: fingerOn };
}

// Averages the middle 60% of a frame drawn into a small canvas context.
function readFrameColour(ctx, width, height) {
  var x0 = Math.floor(width * 0.2);
  var y0 = Math.floor(height * 0.2);
  var w = Math.max(1, Math.floor(width * 0.6));
  var h = Math.max(1, Math.floor(height * 0.6));
  var data = ctx.getImageData(x0, y0, w, h).data;
  var r = 0, g = 0, b = 0, n = 0;
  for (var i = 0; i < data.length; i += 4) {
    r += data[i]; g += data[i + 1]; b += data[i + 2]; n++;
  }
  return { r: r / n, g: g / n, b: b / n };
}

var PULSE_MIN_QUALITY = 0.45;

// Final reading from a run of estimates: the median of the good ones, as long
// as most of them agree (noise jumps around; a real pulse holds steady).
function summarisePulse(readings) {
  var good = readings.filter(function (x) { return x.quality >= PULSE_MIN_QUALITY; });
  if (good.length < 4) return null;
  var value = function (x) { return x.bpmExact || x.bpm; };
  var sorted = good.map(value).sort(function (a, b) { return a - b; });
  var mid = sorted[Math.floor(sorted.length / 2)];
  var tol = Math.max(5, mid * 0.08);
  var inliers = good.filter(function (x) { return Math.abs(value(x) - mid) <= tol; });
  if (inliers.length < 4 || inliers.length < good.length * 0.6) return null;
  var bpms = inliers.map(value).sort(function (a, b) { return a - b; });
  var q = 0;
  inliers.forEach(function (x) { q += x.quality; });
  return { bpm: Math.round(bpms[Math.floor(bpms.length / 2)]), quality: Math.round((q / inliers.length) * 100) / 100 };
}

// One measurement from first touch to result. Feed it every camera frame with
// push(timeMs, r, g, b); it returns
//   { finger, elapsed (s), progress 0..1, extended, estimate (new one or null), done, result }
// It needs `measureSeconds` of steady finger contact; if the reading isn't
// steady by then it keeps going (extended) up to `maxSeconds` before giving up.
function createPulseSession(options) {
  var opts = options || {};
  var MEASURE_S = opts.measureSeconds || 20;
  var MAX_S = opts.maxSeconds || 40;
  var SETTLE_S = opts.settleSeconds === undefined ? 1.5 : opts.settleSeconds; // let exposure settle
  var LIFT_MS = opts.liftMs || 1000;
  var EVERY_MS = 500;
  var SUMMARY_S = 12;
  var estimator = createPulseEstimator();
  var readings = [];
  var fingerSince = 0;
  var lastOn = 0;
  var lastEstimate = 0;
  var finished = null;

  function restart() {
    fingerSince = 0;
    lastEstimate = 0;
    readings = [];
    estimator.reset();
  }

  function push(t, r, g, b) {
    if (finished) return finished;
    var on = estimator.fingerOn(r, g, b);
    if (on) {
      lastOn = t;
      if (!fingerSince) fingerSince = t;
      if (t - fingerSince >= SETTLE_S * 1000) estimator.addFrame(t, r, g, b);
    } else if (fingerSince && t - lastOn > LIFT_MS) {
      restart(); // finger lifted: start over
    }
    var elapsed = fingerSince ? (t - fingerSince) / 1000 : 0;
    var est = null;
    if (fingerSince && t - lastEstimate >= EVERY_MS) {
      lastEstimate = t;
      est = estimator.estimate();
      if (est) {
        est.t = t;
        readings.push(est);
      }
    }
    var state = {
      finger: Boolean(fingerSince),
      elapsed: elapsed,
      progress: Math.min(1, elapsed / MEASURE_S),
      extended: elapsed >= MEASURE_S,
      estimate: est,
      done: false,
      result: null,
    };
    if (elapsed >= MEASURE_S && est) {
      var recent = readings.filter(function (x) { return x.t >= t - SUMMARY_S * 1000; });
      var summary = summarisePulse(recent);
      if (summary || elapsed >= MAX_S) {
        state.done = true;
        state.result = summary;
        finished = state;
      }
    } else if (elapsed >= MAX_S) {
      state.done = true;
      finished = state;
    }
    return state;
  }

  return { push: push, restart: restart };
}

/* EXPORTS (the app copy has no module system; it strips everything below) */
export { createPulseEstimator, readFrameColour, summarisePulse, createPulseSession, PULSE_MIN_QUALITY };
