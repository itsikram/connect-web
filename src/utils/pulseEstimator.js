/* eslint-disable no-var */
// Camera heart-rate (PPG) estimator. Plain ES5 on purpose: the app embeds this
// exact source in its WebView page (expo-connect-app/src/lib/pulseEstimatorSource.ts).
// Keep the two copies identical.
//
// How it works: with a fingertip pressed over the camera (and the flash on),
// each heartbeat pushes blood into the finger and the frame gets a little
// darker. addFrame() takes the average red/green/blue of the middle of each
// frame; estimate() resamples the last seconds to an even 30 Hz, removes the
// slow drift, smooths it, and finds the beat period by autocorrelation
// (40-200 BPM), checked against peak counting.
function createPulseEstimator(options) {
  var opts = options || {};
  var RATE = 30; // resampled Hz
  var WINDOW_S = opts.windowSeconds || 8;
  var MIN_BPM = 40;
  var MAX_BPM = 200;
  var samples = []; // { t (ms), r, g, b }

  function fingerOn(r, g, b) {
    // A lit fingertip fills the frame with bright, strongly red light.
    return r > 70 && r > g * 1.6 && r > b * 1.6;
  }

  function addFrame(t, r, g, b) {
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

  function movingAverage(values, width) {
    var out = new Array(values.length);
    var half = Math.floor(width / 2);
    var sum = 0;
    var count = 0;
    var lo = 0;
    var hi = -1;
    for (var i = 0; i < values.length; i++) {
      var wantLo = Math.max(0, i - half);
      var wantHi = Math.min(values.length - 1, i + half);
      while (hi < wantHi) { hi++; sum += values[hi]; count++; }
      while (lo < wantLo) { sum -= values[lo]; lo++; count--; }
      out[i] = sum / count;
    }
    return out;
  }

  // Band-limited, zero-mean, unit-scale pulse wave (beats point up).
  function filtered(key) {
    var raw = resample(key);
    if (raw.length < RATE * 3) return null;
    var trend = movingAverage(raw, Math.round(RATE * 1.2));
    var detrended = raw.map(function (v, i) { return trend[i] - v; }); // invert: darker = beat
    var smooth = movingAverage(detrended, 5);
    var mean = 0;
    for (var i = 0; i < smooth.length; i++) mean += smooth[i];
    mean /= smooth.length;
    var energy = 0;
    for (i = 0; i < smooth.length; i++) {
      smooth[i] -= mean;
      energy += smooth[i] * smooth[i];
    }
    var sd = Math.sqrt(energy / smooth.length);
    if (!(sd > 1e-6)) return null;
    return { wave: smooth.map(function (v) { return v / sd; }), sd: sd };
  }

  function autocorrelate(wave) {
    var minLag = Math.floor((RATE * 60) / MAX_BPM);
    var maxLag = Math.ceil((RATE * 60) / MIN_BPM);
    var n = wave.length;
    var best = -1;
    var bestLag = 0;
    var values = [];
    for (var lag = minLag; lag <= maxLag && lag < n - RATE; lag++) {
      var s = 0;
      for (var i = 0; i + lag < n; i++) s += wave[i] * wave[i + lag];
      var c = s / (n - lag);
      values[lag] = c;
      if (c > best) { best = c; bestLag = lag; }
    }
    if (!bestLag) return null;
    // A strong peak at 1/2, 1/3 or 1/4 of the lag means we locked onto every
    // second (third, fourth) beat: take the shortest such period.
    for (var k = 4; k >= 2; k--) {
      var sub = Math.round(bestLag / k);
      var peak = sub;
      for (var s2 = sub - 1; s2 <= sub + 1; s2++) {
        if (values[s2] !== undefined && values[s2] > (values[peak] || -1)) peak = s2;
      }
      if (peak >= minLag && values[peak] > best * 0.8) { best = values[peak]; bestLag = peak; break; }
    }
    // Parabolic interpolation for a sub-sample period.
    var a = values[bestLag - 1];
    var b = values[bestLag];
    var c2 = values[bestLag + 1];
    var lagExact = bestLag;
    if (a !== undefined && c2 !== undefined) {
      var d = a - 2 * b + c2;
      if (d < 0) lagExact = bestLag + (0.5 * (a - c2)) / d;
    }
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
    gaps.sort(function (x, y) { return x - y; });
    return (60 * RATE) / gaps[Math.floor(gaps.length / 2)];
  }

  // { bpm, quality 0..1, wave (last ~4 s, for drawing) } or null.
  function estimate() {
    if (seconds() < 4) return null;
    var best = null;
    ['r', 'g'].forEach(function (key) {
      var f = filtered(key);
      if (!f) return;
      var ac = autocorrelate(f.wave);
      if (!ac) return;
      if (!best || ac.quality > best.quality) best = { bpm: ac.bpm, quality: ac.quality, wave: f.wave };
    });
    if (!best) return null;
    var peakBpm = countPeaks(best.wave);
    // Peaks and autocorrelation should agree; if not, trust it less.
    if (peakBpm && Math.abs(peakBpm - best.bpm) / best.bpm > 0.15) best.quality *= 0.6;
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

// Final reading: median of good estimates.
function summarisePulse(readings) {
  var good = readings.filter(function (x) { return x.quality >= 0.5; });
  if (good.length < 3) return null;
  var bpms = good.map(function (x) { return x.bpm; }).sort(function (a, b) { return a - b; });
  // Noise gives readings that jump around; a real pulse holds steady.
  var lo = bpms[Math.floor(bpms.length * 0.25)];
  var hi = bpms[Math.floor(bpms.length * 0.75)];
  if (hi - lo > Math.max(8, bpms[Math.floor(bpms.length / 2)] * 0.12)) return null;
  var q = 0;
  good.forEach(function (x) { q += x.quality; });
  return { bpm: bpms[Math.floor(bpms.length / 2)], quality: Math.round((q / good.length) * 100) / 100 };
}

/* EXPORTS (the app copy has no module system; it strips everything below) */
export { createPulseEstimator, readFrameColour, summarisePulse };
