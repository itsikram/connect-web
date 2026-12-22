import {
  createPulseCamera,
  createPulseClock,
  createPulseEstimator,
  createPulseFaceTracker,
  createPulseFrameLoop,
  createPulseSession,
  readFaceColour,
  readFingerColour,
  pulseFaceRegions,
  pulseLook,
  pulseWithin,
  summarisePulse,
  PULSE_MODES,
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
      const lifted = f.t > 8000 && f.t < 12000; // 4 s off the camera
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

  test("carries on when the finger slips for a moment", () => {
    const session = createPulseSession({ mode: "finger" });
    let state;
    let away = false;
    let restarted = false;
    for (const f of fingerFrames({ bpm: 76, seconds: 50 })) {
      const slipped = (f.t > 9000 && f.t < 11000) || (f.t > 15000 && f.t < 16500);
      state = slipped ? session.push(f.t, 120, 120, 120) : session.push(f.t, f.r, f.g, f.b);
      if (state.away) away = true;
      if (slipped && !state.contact) restarted = true;
      if (state.done) break;
    }
    expect(away).toBe(true); // the page says "keep your fingertip on the camera"
    expect(restarted).toBe(false);
    expect(state.result).not.toBeNull();
    expect(Math.abs(state.result.bpm - 76)).toBeLessThanOrEqual(2);
    expect(state.elapsed).toBeLessThan(26); // the count did not start again
  });

  test("reads through bumps from a shifting finger", () => {
    const frames = fingerFrames({ bpm: 82, seconds: 60, seed: 5 }).map((f) => {
      // Every 5 s the finger shifts: half a second of a change far bigger than a beat.
      const phase = (f.t % 5000) / 500;
      const bump = phase < 1 ? 1 + 0.12 * Math.sin(Math.PI * phase) : 1;
      return { ...f, r: Math.min(255, f.r * bump), g: f.g * bump, b: f.b * bump };
    });
    const state = measure(frames, { mode: "finger" });
    expect(state.result).not.toBeNull();
    expect(Math.abs(state.result.bpm - 82)).toBeLessThanOrEqual(2);
    expect(state.elapsed).toBeLessThan(30);
  });

  test("reads from blue when the flash clips red and green", () => {
    const frames = fingerFrames({ bpm: 68, seed: 9 }).map((f) => ({ t: f.t, r: 255, g: 255, b: f.g * 2 }));
    const state = measure(frames, { mode: "finger" }, () => true);
    expect(state.result).not.toBeNull();
    expect(Math.abs(state.result.bpm - 68)).toBeLessThanOrEqual(2);
  });

  test("a scan without a fingertip ends by itself", () => {
    const session = createPulseSession({ mode: "finger" });
    let state;
    for (let t = 0; t < 120000 && !(state && state.done); t += 33) state = session.push(t, 120, 125, 130, false);
    expect(state.done).toBe(true);
    expect(state.result).toBeNull();
    expect(state.reason).toBe("no-contact");
    expect(state.contact).toBe(false);
  });

  test("says when the picture is too dark, and ends early if it stays so", () => {
    const rnd = random(4);
    const session = createPulseSession({ mode: "finger" });
    let state;
    const hints = new Set();
    let t = 0;
    for (; t < 120000 && !(state && state.done); t += 33) {
      state = session.push(t, 9 + rnd(), 3 + rnd(), 3 + rnd(), true);
      if (state.hint) hints.add(state.hint);
    }
    expect([...hints]).toEqual(["dark"]);
    expect(state.reason).toBe("dark");
    expect(t / 1000).toBeLessThan(PULSE_MODES.finger.maxSeconds); // did not wait the full time
  });

  test("says when the flash washes the picture out", () => {
    const session = createPulseSession({ mode: "finger" });
    let state;
    const hints = new Set();
    for (let t = 0; t < 120000 && !(state && state.done); t += 33) {
      state = session.push(t, 255, t % 2 ? 2 : 3, 0, true); // red clipped, green and blue black
      if (state.hint) hints.add(state.hint);
    }
    expect([...hints]).toEqual(["bright"]);
    expect(state.reason).toBe("bright");
  });

  test("an unsteady scan ends with advice instead of running on", () => {
    const state = measure(fingerFrames({ bpm: 0, noise: 0.4, seconds: 90 }), { mode: "finger" });
    expect(state.done).toBe(true);
    expect(state.result).toBeNull();
    expect(state.reason).toBe("unsteady");
    expect(state.elapsed).toBeLessThanOrEqual(PULSE_MODES.finger.maxSeconds + 1);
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

  test("carries on when the face is lost for a moment", () => {
    // Out of view for 1.2 s at 12 s (a turn of the head): the scan goes on.
    const frames = faceFrames({ bpm: 82, seed: 5 });
    const lost = (f) => f.t >= 12000 && f.t < 13200;
    const session = createPulseSession({ mode: "face" });
    let state = null;
    let restarted = false;
    let before = 0;
    for (const f of frames) {
      state = session.push(f.t, f.r, f.g, f.b, !lost(f));
      if (state.elapsed < before - 0.5) restarted = true;
      before = state.elapsed;
      if (state.done) break;
    }
    expect(restarted).toBe(false);
    expect(state.done).toBe(true);
    expect(Math.abs(state.result.bpm - 82)).toBeLessThanOrEqual(3);
    expect(state.elapsed).toBeLessThan(40);
  });

  test("a scan without a face ends by itself", () => {
    const state = measure(faceFrames({ bpm: 70, seconds: 100 }), { mode: "face" }, () => false);
    expect(state.done).toBe(true);
    expect(state.result).toBeNull();
    expect(state.reason).toBe("no-contact");
  });

  test("says when the face is too dark to measure", () => {
    // A face in a dark room: a quarter of the usual brightness, camera noise as large as ever.
    const dim = faceFrames({ bpm: 0, seconds: 70, noise: 0.5 }).map((f) => ({ t: f.t, r: f.r * 0.3, g: f.g * 0.3, b: f.b * 0.3 }));
    const session = createPulseSession({ mode: "face" });
    const hints = new Set();
    let state = null;
    for (const f of dim) {
      state = session.push(f.t, f.r, f.g, f.b, true);
      if (state.hint) hints.add(state.hint);
      if (state.done) break;
    }
    expect([...hints]).toEqual(["dark"]);
    expect(state.done).toBe(true);
    expect(state.result).toBeNull();
    expect(state.reason).toBe("dark");
  });

  test("an unsteady face scan says what helps, then ends with advice", () => {
    const session = createPulseSession({ mode: "face" });
    const hints = new Set();
    let state = null;
    for (const f of faceFrames({ bpm: 0, motion: 0.01, seconds: 70 })) {
      state = session.push(f.t, f.r, f.g, f.b, true);
      if (state.hint) hints.add(state.hint);
      if (state.done) break;
    }
    expect([...hints]).toEqual(["still"]);
    expect(state.result).toBeNull();
    expect(state.reason).toBe("unsteady");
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

  test("a mode can ask for more agreeing estimates over a longer time", () => {
    const readings = [0, 500, 1000, 1500, 2000, 4500, 5000].map((t) => at(t, 70, 0.8));
    const strict = { minQuality: 0.5, spanSeconds: 4, strong: { count: 12, spanSeconds: 6 } };
    expect(summarisePulse(readings, strict)).toBeNull();
    const more = [];
    for (let i = 0; i < 14; i++) more.push(at(i * 500, 70 + (i % 2), 0.8));
    expect(summarisePulse(more, strict)).toEqual({ bpm: 71, quality: 0.8 });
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

  // What different phones show with a fingertip on the lens and the flash on.
  test.each([
    ["orange, red clipped", () => [255, 215, 100]],
    ["yellow, red and green clipped", () => [255, 255, 130]],
    ["pink (pale finger)", () => [202, 160, 145]],
    ["pure red, the rest black", () => [255, 2, 0]],
    ["one side washed out by the flash", (x) => (x > 52 ? [255, 255, 250] : x > 44 ? [255, 255 - (52 - x) * 12, 200 - (52 - x) * 10] : [255, 150, 60])],
    ["a smooth gradient away from the flash", (x) => [255 - x, 90 - x / 2, 30]],
  ])("a fingertip can look %s", (name, colourAt) => {
    const c = readFingerColour(fakeContext(80, 60, colourAt), 80, 60);
    expect(c.covered).toBe(true);
    expect(c.look).toBe("finger");
  });

  test("a covered lens with hardly any light is covered, and dark", () => {
    const c = readFingerColour(fakeContext(80, 60, (x, y) => [14 + ((x + y) % 3), 4, 3]), 80, 60);
    expect(c.covered).toBe(true);
    expect(c.look).toBe("dark");
  });

  test("everything washed out to white is not a reading surface", () => {
    const c = readFingerColour(fakeContext(80, 60, () => [255, 255, 255]), 80, 60);
    expect(c.covered).toBe(false);
    expect(c.look).toBe("bright");
  });

  test("an open view with detail is not a fingertip, even in warm light", () => {
    // Warm-lit furniture: every colour passes as skin, but the picture has edges.
    const room = (x, y) => ((Math.floor(x / 7) + Math.floor(y / 6)) % 2 ? [210, 170, 120] : [120, 80, 50]);
    const c = readFingerColour(fakeContext(80, 60, room), 80, 60);
    expect(c.covered).toBe(false);
    expect(c.look).toBe("open");
  });

  test("grey, white and bluish things are not a fingertip", () => {
    expect(pulseLook(128, 128, 128)).toBe("other");
    expect(pulseLook(240, 240, 235)).toBe("other");
    expect(pulseLook(90, 110, 160)).toBe("other");
    expect(readFingerColour(fakeContext(80, 60, () => [150, 150, 150]), 80, 60).covered).toBe(false);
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

  test("with landmarks, the colour of the light does not matter", () => {
    // Skin under a screen or a cool lamp looks bluish; the detector already says it is a face.
    const bluish = readFaceColour(fakeContext(320, 240, () => [96, 104, 132]), 320, 240, landmarks());
    expect(bluish.covered).toBe(true);
    expect(bluish.look).toBe("face");
    expect(Math.round(bluish.b)).toBe(132);
    // Dark skin in a dim room.
    const dim = readFaceColour(fakeContext(320, 240, () => [44, 31, 27]), 320, 240, landmarks());
    expect(dim.covered).toBe(true);
  });

  test("says when the face is washed out or black", () => {
    const bright = readFaceColour(fakeContext(320, 240, () => [255, 252, 240]), 320, 240, landmarks());
    expect(bright.covered).toBe(false);
    expect(bright.look).toBe("bright");
    const dark = readFaceColour(fakeContext(320, 240, () => [9, 7, 6]), 320, 240, landmarks());
    expect(dark.covered).toBe(false);
    expect(dark.look).toBe("dark");
  });

  test("camera noise at the edge of an eyebrow or a glint does not shake the colour", () => {
    // Half skin, half a shadow just at the brightness limit: one grey level of
    // noise used to move a tenth of the pixels in or out of the average.
    const skin = [180, 130, 110];
    const read = (shade) =>
      readFaceColour(
        fakeContext(320, 240, (x) => (x % 10 === 0 ? [skin[0] * shade, skin[1] * shade, skin[2] * shade] : skin)),
        320,
        240,
        landmarks()
      );
    const a = read(0.648);
    const b = read(0.652);
    expect(Math.abs(a.g - b.g)).toBeLessThan(0.15);
  });

  test("without landmarks uses the oval guide and checks for skin", () => {
    const wall = readFaceColour(fakeContext(320, 240, () => [90, 110, 160]), 320, 240, null);
    expect(wall.covered).toBe(false);
    const faceInOval = readFaceColour(fakeContext(320, 240, () => [175, 125, 105]), 320, 240, null);
    expect(faceInOval.covered).toBe(true);
    expect(faceInOval.regions[0].name).toBe("guide");
  });
});

describe("face tracker", () => {
  const face = (dx = 0, dy = 0) => {
    const points = Array.from({ length: 478 }, () => ({ x: 0.5 + dx, y: 0.5 + dy }));
    points[33] = { x: 0.4 + dx, y: 0.42 + dy };
    points[263] = { x: 0.6 + dx, y: 0.42 + dy };
    points[10] = { x: 0.5 + dx, y: 0.2 + dy };
    points[152] = { x: 0.5 + dx, y: 0.78 + dy };
    return points;
  };

  test("the measured areas stay put while the landmarks only tremble", () => {
    const tracker = createPulseFaceTracker();
    const first = face();
    tracker.update(first, 1000, 40);
    tracker.update(face(0.001, -0.001), 1100, 40);
    tracker.update(face(-0.0015, 0.001), 1200, 40);
    expect(tracker.current(1210)).toBe(first);
  });

  test("follows the face when it really moves", () => {
    const tracker = createPulseFaceTracker();
    tracker.update(face(), 1000, 40);
    const moved = face(0.03, 0);
    tracker.update(moved, 1100, 40);
    expect(tracker.current(1110)).toBe(moved);
  });

  test("one missed detection keeps the face; two in a row give it up", () => {
    const tracker = createPulseFaceTracker();
    const first = face();
    tracker.update(first, 1000, 40);
    tracker.update(null, 1300, 40);
    expect(tracker.current(1900)).toBe(first); // detectors miss a frame now and then
    tracker.update(null, 1600, 40);
    expect(tracker.current(1610)).toBeNull(); // gone: don't measure what is behind it
    tracker.update(first, 1900, 40);
    expect(tracker.current(1910)).toBe(first);
    // No news from the detector at all: given up after a while.
    expect(tracker.current(1900 + 1600)).toBeNull();
    tracker.update(first, 4000, 40);
    tracker.reset();
    expect(tracker.current(4010)).toBeNull();
  });

  test("leaves most of the time to the camera, however slow the detector", () => {
    const share = (spent) => {
      const tracker = createPulseFaceTracker();
      for (let i = 0; i < 10; i++) tracker.update(face(), 1000 + i * 500, spent);
      return spent / (spent + tracker.nextDelay());
    };
    expect(share(8)).toBeLessThan(0.1); // fast phone: 10 detections a second
    expect(share(60)).toBeLessThanOrEqual(0.21);
    expect(share(350)).toBeLessThanOrEqual(0.21);
    const tracker = createPulseFaceTracker();
    tracker.update(face(), 1000, 8);
    expect(tracker.nextDelay()).toBeGreaterThanOrEqual(90);
  });

  test("on a slow phone the landmarks stay usable until the next detection", () => {
    const tracker = createPulseFaceTracker();
    let t = 0;
    for (let i = 0; i < 6; i++) {
      tracker.update(face(), t, 600);
      // the whole wait for the next detection, and the detection itself
      expect(tracker.current(t + tracker.nextDelay() + 600)).not.toBeNull();
      t += tracker.nextDelay() + 600;
    }
  });
});

describe("frame clock", () => {
  test("uses capture times when they are sane, and never goes back", () => {
    const clock = createPulseClock();
    const a = clock(1000, 5000); // capture clock is 4 s ahead: only differences count
    const b = clock(1040, 5033);
    const c = clock(1070, 5066.5);
    expect(b - a).toBeCloseTo(33, 5);
    expect(c - b).toBeCloseTo(33.5, 5);
    // A stuck capture clock: fall back to the callback time and keep moving.
    const d = clock(1500, 5066.5);
    const e = clock(1533, 5066.5);
    expect(d).toBe(1500);
    expect(e).toBe(1533);
    expect(clock(1533, undefined)).toBeGreaterThan(e); // same instant twice still moves on
  });
});

describe("frame loop", () => {
  beforeEach(() => jest.useFakeTimers());
  afterEach(() => jest.useRealTimers());

  test("a timer supplies frames when the browser has no frame callback", () => {
    let now = 0;
    const times = [];
    const loop = createPulseFrameLoop({}, (t) => times.push(t), () => now);
    for (let i = 0; i < 30; i++) {
      now += 33;
      jest.advanceTimersByTime(33);
    }
    expect(times.length).toBe(30);
    loop.stop();
    now += 330;
    jest.advanceTimersByTime(330);
    expect(times.length).toBe(30);
  });

  test("the timer takes over when frame callbacks stop coming", () => {
    let now = 0;
    let pending = null;
    const video = {
      requestVideoFrameCallback: (fn) => { pending = fn; return 1; },
      cancelVideoFrameCallback: jest.fn(),
    };
    const times = [];
    const loop = createPulseFrameLoop(video, (t) => times.push(t), () => now);
    // Ten real frames, each with its capture time.
    for (let i = 0; i < 10; i++) {
      now += 33;
      const fire = pending;
      pending = null;
      fire(now, { captureTime: now - 60 });
      jest.advanceTimersByTime(33);
    }
    expect(times.length).toBe(10); // the timer stayed quiet while frames came
    // The WebView stops reporting frames (video scrolled out of view).
    for (let i = 0; i < 30; i++) {
      now += 33;
      jest.advanceTimersByTime(33);
    }
    expect(times.length).toBeGreaterThan(30);
    for (let i = 1; i < times.length; i++) expect(times[i]).toBeGreaterThan(times[i - 1]);
    loop.stop();
    expect(video.cancelVideoFrameCallback).toHaveBeenCalled();
  });
});

describe("camera care", () => {
  // A track that records what was applied; calls resolve at once.
  function fakeTrack({ exposure = { min: -2, max: 2, step: 0.5 }, torch = true } = {}) {
    const track = {
      applied: [],
      settings: { torch, exposureCompensation: 0 },
      getCapabilities: () => (exposure ? { torch: true, exposureCompensation: exposure } : { torch: true }),
      getSettings: () => track.settings,
      applyConstraints: (c) => {
        track.applied.push(c);
        c.advanced.forEach((set) => Object.assign(track.settings, set));
        return { then: (ok) => ok() };
      },
    };
    return track;
  }

  test("leaves a usable picture alone", () => {
    const track = fakeTrack();
    const camera = createPulseCamera(track, { torch: true });
    for (let t = 0; t < 20000; t += 33) camera.update(t, 255, 60, 20);
    expect(track.applied).toEqual([]);
  });

  test("lowers the exposure step by step while the flash washes everything out", () => {
    const track = fakeTrack();
    const camera = createPulseCamera(track, { torch: true });
    let t = 0;
    for (; t < 5000; t += 33) camera.update(t, 255, 2, 0); // red clipped, the rest black
    expect(track.applied.length).toBeGreaterThanOrEqual(2);
    expect(track.settings.exposureCompensation).toBeLessThan(0);
    // Every change keeps the flash on (a new set of constraints replaces the old one).
    track.applied.forEach((c) => expect(c.advanced[0]).toEqual({ torch: true }));
    const reached = track.settings.exposureCompensation;
    for (; t < 10000; t += 33) camera.update(t, 190, 1, 0); // red is usable now
    expect(track.settings.exposureCompensation).toBe(reached);
    for (; t < 60000; t += 33) camera.update(t, 255, 0, 0);
    expect(track.settings.exposureCompensation).toBe(-2); // stops at the camera's limit
  });

  test("gives exposure back when the picture gets dark, never above where it began", () => {
    const track = fakeTrack();
    const camera = createPulseCamera(track, { torch: true });
    let t = 0;
    for (; t < 6000; t += 33) camera.update(t, 255, 2, 0);
    expect(track.settings.exposureCompensation).toBeLessThan(0);
    for (; t < 40000; t += 33) camera.update(t, 20, 4, 3);
    expect(track.settings.exposureCompensation).toBe(0);
  });

  test("puts the flash back on if the phone switched it off", () => {
    const track = fakeTrack();
    const camera = createPulseCamera(track, { torch: true });
    camera.update(0, 200, 60, 20);
    track.settings.torch = false;
    for (let t = 33; t < 5000; t += 33) camera.update(t, 200, 60, 20);
    expect(track.settings.torch).toBe(true);
  });

  test("does nothing on a camera without exposure control or flash", () => {
    const track = fakeTrack({ exposure: null, torch: false });
    const camera = createPulseCamera(track, { torch: false });
    for (let t = 0; t < 8000; t += 33) camera.update(t, 255, 1, 0);
    expect(track.applied).toEqual([]);
    expect(camera.canExpose()).toBe(false);
  });

  test("a camera that refuses the change is left alone afterwards", () => {
    const track = fakeTrack();
    track.applyConstraints = (c) => {
      track.applied.push(c);
      return { then: (ok, fail) => fail(new Error("not supported")) };
    };
    const camera = createPulseCamera(track, { torch: false });
    for (let t = 0; t < 20000; t += 33) camera.update(t, 255, 1, 0);
    expect(track.applied.length).toBe(1);
    expect(camera.canExpose()).toBe(false);
  });
});

describe("pulseWithin", () => {
  beforeEach(() => jest.useFakeTimers());
  afterEach(() => jest.useRealTimers());

  test("passes an answer through, and a failure too", async () => {
    await expect(pulseWithin(Promise.resolve(7), 1000, "late")).resolves.toBe(7);
    await expect(pulseWithin(Promise.reject(new Error("no")), 1000, "late")).rejects.toThrow("no");
    await expect(pulseWithin(5, 1000, "late")).resolves.toBe(5); // not a promise
    expect(jest.getTimerCount()).toBe(0); // no timer left behind
  });

  test("gives the fallback when a call never answers", async () => {
    const waiting = pulseWithin(new Promise(() => {}), 1500, "late");
    jest.advanceTimersByTime(1499);
    let settled = false;
    waiting.then(() => {
      settled = true;
    });
    await Promise.resolve();
    expect(settled).toBe(false);
    jest.advanceTimersByTime(1);
    await expect(waiting).resolves.toBe("late");
  });
});
