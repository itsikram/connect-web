import {
  createPulseEstimator,
  createPulseSession,
  readFaceColour,
  readFingerColour,
  pulseFaceRegions,
  summarisePulse,
} from "./pulseEstimator";

// Deterministic noise.
function random(seed) {
  let s = seed;
  const next = () => {
    s = (s * 1664525 + 1013904223) % 4294967296;
    return s / 4294967296;
  };
  next.gauss = () => {
    const u = Math.max(1e-9, next());
    return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * next());
  };
  return next;
}

// Blood volume 0..1 at time t (s): a sharp systolic peak and a diastolic bump.
function pulse(t, bpm, notch = 0.4) {
  const period = 60 / bpm;
  const x = (t % period) / period;
  return Math.exp(-((x - 0.2) ** 2) / (2 * 0.06 ** 2)) + notch * Math.exp(-((x - 0.48) ** 2) / (2 * 0.07 ** 2));
}

// Fingertip frames (30 fps) with the flash: red bright, green dimmer, and a
// breathing drift, exposure creep and sensor noise.
function fingerFrames({ bpm, seconds = 45, seed = 1, notch = 0.4, amp = 0.01, noise = 0.15, fps = 30 }) {
  const rnd = random(seed);
  const frames = [];
  for (let i = 0; i < seconds * fps; i++) {
    const t = i / fps;
    const p = bpm ? pulse(t, bpm, notch) : 0;
    const drift = 0.004 * Math.sin(2 * Math.PI * 0.25 * t) + 0.01 * Math.exp(-t / 3);
    const ch = (base, a) => Math.min(255, base * (1 - a * p - drift) + noise * rnd.gauss());
    frames.push({ t: i * (1000 / fps), r: ch(205, amp * 0.5), g: ch(60, amp), b: ch(20, amp) });
  }
  return frames;
}

// Face skin colour (30 fps): the pulse darkens skin mostly in green; head
// movement changes brightness in all channels.
function faceFrames({ bpm, seconds = 60, seed = 2, amp = 0.004, motion = 0.006, noise = 0.08 }) {
  const rnd = random(seed);
  const frames = [];
  for (let i = 0; i < seconds * 30; i++) {
    const t = i / 30;
    const p = bpm ? pulse(t, bpm, 0.2) : 0;
    const shade = motion * (Math.sin(2 * Math.PI * 0.27 * t) + 0.5 * Math.sin(2 * Math.PI * 0.9 * t + 1));
    const ch = (base, k) => base * (1 + shade) * (1 - amp * k * p) + noise * rnd.gauss();
    frames.push({ t: i * (1000 / 30), r: ch(170, 0.33), g: ch(120, 0.77), b: ch(100, 0.53) });
  }
  return frames;
}

function measure(frames, options, contact) {
  const session = createPulseSession(options);
  let state = null;
  for (const f of frames) {
    state = session.push(f.t, f.r, f.g, f.b, contact ? contact(f) : undefined);
    if (state.done) break;
  }
  return state;
}

describe("fingertip", () => {
  test.each([
    [72, 0.4],
    [48, 0.3],
    [44, 0.2], // a genuinely slow pulse still reads (slow readings need matching beats)
    [150, 0.6],
    [110, 0.65],
  ])("measures %i BPM (diastolic bump %f)", (bpm, notch) => {
    const state = measure(fingerFrames({ bpm, notch, seed: bpm }), { mode: "finger" });
    expect(state.done).toBe(true);
    expect(state.result).not.toBeNull();
    expect(Math.abs(state.result.bpm - bpm)).toBeLessThanOrEqual(2);
    expect(state.elapsed).toBeLessThan(25);
  });

  test("works at 15 fps with uneven frame times", () => {
    const rnd = random(7);
    const frames = fingerFrames({ bpm: 84, fps: 15 }).map((f) => ({ ...f, t: f.t + rnd() * 8 }));
    const state = measure(frames, { mode: "finger" });
    expect(state.result).not.toBeNull();
    expect(Math.abs(state.result.bpm - 84)).toBeLessThanOrEqual(2);
  });

  test("gives no reading from noise alone", () => {
    const state = measure(fingerFrames({ bpm: 0, noise: 0.4 }), { mode: "finger", maxSeconds: 40 });
    expect(state.done).toBe(true);
    expect(state.result).toBeNull();
  });

  test("starts over when the finger is lifted", () => {
    const frames = fingerFrames({ bpm: 70, seconds: 50 });
    const session = createPulseSession({ mode: "finger" });
    let state;
    let restarted = false;
    for (const f of frames) {
      const lifted = f.t > 8000 && f.t < 10000; // 2 s off the camera
      state = lifted ? session.push(f.t, 120, 120, 120) : session.push(f.t, f.r, f.g, f.b);
      if (lifted && !state.contact) restarted = true;
      if (state.done) break;
    }
    expect(restarted).toBe(true);
    expect(state.result).not.toBeNull();
    expect(Math.abs(state.result.bpm - 70)).toBeLessThanOrEqual(2);
    // The 20 s count started again after the lift.
    expect(state.elapsed).toBeGreaterThanOrEqual(20);
  });

  test("live value appears while measuring and matches the pulse", () => {
    const session = createPulseSession({ mode: "finger" });
    const lives = [];
    for (const f of fingerFrames({ bpm: 90 })) {
      const state = session.push(f.t, f.r, f.g, f.b);
      if (state.live) lives.push(state.live);
      if (state.done) break;
    }
    expect(lives.length).toBeGreaterThan(5);
    expect(Math.abs(lives[lives.length - 1] - 90)).toBeLessThanOrEqual(3);
  });
});

describe("face", () => {
  test.each([58, 75, 96, 124])("measures %i BPM with head movement", (bpm) => {
    const state = measure(faceFrames({ bpm, seed: bpm }), { mode: "face" }, () => true);
    expect(state.done).toBe(true);
    expect(state.result).not.toBeNull();
    expect(Math.abs(state.result.bpm - bpm)).toBeLessThanOrEqual(3);
  });

  test("gives no reading from movement alone", () => {
    const state = measure(faceFrames({ bpm: 0, motion: 0.01, seconds: 65 }), { mode: "face" }, () => true);
    expect(state.done).toBe(true);
    expect(state.result).toBeNull();
  });

  test("needs the face in view", () => {
    const state = measure(faceFrames({ bpm: 70, seconds: 20 }), { mode: "face" }, () => false);
    expect(state.contact).toBe(false);
    expect(state.elapsed).toBe(0);
  });
});

describe("estimator", () => {
  test("ignores repeated frames and needs a few seconds", () => {
    const est = createPulseEstimator({ mode: "finger" });
    expect(est.addFrame(0, 200, 60, 20)).toBe(true);
    expect(est.addFrame(33, 200, 60, 20)).toBe(false); // same frame drawn again
    expect(est.addFrame(40, 201, 60, 20)).toBe(true);
    expect(est.addFrame(35, 202, 60, 20)).toBe(false); // clock went back
    expect(est.estimate()).toBeNull();
  });
});

describe("summarisePulse", () => {
  const at = (t, bpm, quality) => ({ t, bpm, bpmExact: bpm, quality });

  test("median of agreeing good estimates", () => {
    const readings = [0, 500, 1000, 1500, 2000, 4500, 5000].map((t, i) => at(t, 70 + (i % 3) - 1, 0.8));
    expect(summarisePulse(readings, { minQuality: 0.5, spanSeconds: 4 })).toEqual({ bpm: 70, quality: 0.8 });
  });

  test("needs agreement over the time span", () => {
    const readings = [0, 500, 1000, 1500, 2000].map((t) => at(t, 70, 0.8));
    expect(summarisePulse(readings, { minQuality: 0.5, spanSeconds: 4 })).toBeNull();
  });

  test("rejects estimates that jump around", () => {
    const readings = [60, 90, 61, 120, 75, 95, 62, 110].map((bpm, i) => at(i * 600, bpm, 0.7));
    expect(summarisePulse(readings, { minQuality: 0.5 })).toBeNull();
  });

  test("accepts a noisier signal that holds one rate for long", () => {
    const readings = [];
    for (let i = 0; i < 20; i++) readings.push(at(i * 500, 80 + (i % 2), 0.35));
    expect(summarisePulse(readings, { minQuality: 0.5, spanSeconds: 4 })).toEqual({ bpm: 81, quality: 0.35 });
  });
});

// A 2D context stub over an RGBA buffer.
function fakeContext(width, height, colourAt) {
  const data = new Uint8ClampedArray(width * height * 4);
  for (let y = 0; y < height; y++)
    for (let x = 0; x < width; x++) {
      const [r, g, b] = colourAt(x, y);
      const p = (y * width + x) * 4;
      data[p] = r;
      data[p + 1] = g;
      data[p + 2] = b;
      data[p + 3] = 255;
    }
  return {
    getImageData(x0, y0, w, h) {
      const out = new Uint8ClampedArray(w * h * 4);
      for (let y = 0; y < h; y++)
        for (let x = 0; x < w; x++) {
          const from = ((y0 + y) * width + (x0 + x)) * 4;
          out.set(data.subarray(from, from + 4), (y * w + x) * 4);
        }
      return { data: out };
    },
  };
}

describe("readFingerColour", () => {
  test("a lit fingertip covers the frame", () => {
    const c = readFingerColour(fakeContext(40, 30, (x) => [230 - x, 70, 30]), 40, 30);
    expect(c.covered).toBe(true);
    expect(c.r).toBeGreaterThan(200);
  });

  test("a red-ish scene with a bright window is not a fingertip", () => {
    const c = readFingerColour(fakeContext(40, 30, (x) => (x < 22 ? [200, 60, 40] : [240, 240, 235])), 40, 30);
    expect(c.covered).toBe(false);
  });

  test("a dark fingertip without the flash still counts", () => {
    const c = readFingerColour(fakeContext(40, 30, (x, y) => (y < 6 ? [30, 8, 6] : [70, 18, 12])), 40, 30);
    expect(c.covered).toBe(true);
  });
});

describe("readFaceColour", () => {
  // MediaPipe-style landmarks for a face in the middle of the frame.
  const landmarks = () => {
    const points = Array.from({ length: 468 }, () => ({ x: 0.5, y: 0.5 }));
    points[33] = { x: 0.4, y: 0.42 };
    points[263] = { x: 0.6, y: 0.42 };
    points[10] = { x: 0.5, y: 0.2 };
    points[152] = { x: 0.5, y: 0.78 };
    return points;
  };

  test("measures forehead and cheeks from landmarks", () => {
    const skin = [180, 130, 110];
    const ctx = fakeContext(320, 240, (x, y) => (y < 40 ? [40, 30, 25] : skin)); // dark hair at the top
    const c = readFaceColour(ctx, 320, 240, landmarks());
    expect(c.covered).toBe(true);
    expect(c.regions.map((q) => q.name)).toEqual(["forehead", "cheek1", "cheek2"]);
    expect(Math.round(c.r)).toBe(180);
    expect(Math.round(c.g)).toBe(130);
    expect(c.size).toBeCloseTo(0.2, 5);
  });

  test("regions follow a tilted head", () => {
    const pts = landmarks();
    pts[33] = { x: 0.4, y: 0.46 };
    pts[263] = { x: 0.6, y: 0.38 };
    const found = pulseFaceRegions(pts, 320, 240);
    expect(found.regions).toHaveLength(3);
    expect(found.regions[0].uy).toBeLessThan(0);
  });

  test("without landmarks uses the oval guide and checks for skin", () => {
    const wall = readFaceColour(fakeContext(320, 240, () => [90, 110, 160]), 320, 240, null);
    expect(wall.covered).toBe(false);
    const faceInOval = readFaceColour(fakeContext(320, 240, () => [175, 125, 105]), 320, 240, null);
    expect(faceInOval.covered).toBe(true);
    expect(faceInOval.regions[0].name).toBe("guide");
  });
});
