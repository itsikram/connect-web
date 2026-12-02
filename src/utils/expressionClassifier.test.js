import {
  blendshapeMap,
  createExpressionClassifier,
  jawOscillation,
  poseFromLandmarks,
} from "./expressionClassifier";

const FPS = 15;
const STEP = 1000 / FPS;

// A relaxed face as Face Landmarker reports it for a typical webcam user.
const REST = {
  mouthSmileLeft: 0.03,
  mouthSmileRight: 0.04,
  jawOpen: 0.02,
  browInnerUp: 0.08,
  browOuterUpLeft: 0.05,
  browOuterUpRight: 0.05,
  browDownLeft: 0.12,
  browDownRight: 0.12,
  eyeWideLeft: 0.04,
  eyeWideRight: 0.04,
  eyeSquintLeft: 0.15,
  eyeSquintRight: 0.15,
  mouthFrownLeft: 0.01,
  mouthFrownRight: 0.01,
  noseSneerLeft: 0.01,
  noseSneerRight: 0.01,
  mouthPressLeft: 0.1,
  mouthPressRight: 0.1,
  mouthStretchLeft: 0.02,
  mouthStretchRight: 0.02,
  mouthUpperUpLeft: 0.02,
  mouthUpperUpRight: 0.02,
  mouthShrugLower: 0.1,
};

const both = (name, value) => ({ [`${name}Left`]: value, [`${name}Right`]: value });

const FACES = {
  smile: { ...both("mouthSmile", 0.75), ...both("eyeSquint", 0.35), ...both("noseSneer", 0.12) },
  surprise: {
    browInnerUp: 0.7,
    ...both("browOuterUp", 0.6),
    ...both("eyeWide", 0.4),
    jawOpen: 0.45,
  },
  fear: {
    browInnerUp: 0.6,
    ...both("eyeWide", 0.45),
    ...both("mouthStretch", 0.4),
    jawOpen: 0.15,
  },
  angry: { ...both("browDown", 0.7), ...both("eyeSquint", 0.5), ...both("mouthPress", 0.4) },
  sad: { ...both("mouthFrown", 0.4), browInnerUp: 0.3, mouthShrugLower: 0.35 },
  disgust: { ...both("noseSneer", 0.6), ...both("mouthUpperUp", 0.5), ...both("browDown", 0.25) },
};

const FRONTAL = { reliable: true };

function run(classifier, clock, ms, shapesAt, pose = FRONTAL) {
  const changes = [];
  const end = clock.t + ms;
  while (clock.t < end) {
    const shapes = typeof shapesAt === "function" ? shapesAt(clock.t) : shapesAt;
    const frame = shapes === null ? null : { blendshapes: { ...REST, ...shapes }, pose };
    const out = classifier.update(frame, clock.t);
    if (out.changed) changes.push({ t: clock.t, label: out.label, expression: out.expression });
    clock.t += STEP;
  }
  return changes;
}

function setup() {
  const classifier = createExpressionClassifier();
  const clock = { t: 1000 };
  // Settle on the user's resting face first.
  const first = run(classifier, clock, 2000, {});
  return { classifier, clock, first };
}

// Jaw opening and closing like normal speech (~3 syllables a second).
const talking = (extra = {}) => (t) => ({
  ...extra,
  jawOpen: 0.04 + 0.26 * (0.5 + 0.5 * Math.sin((2 * Math.PI * 3 * t) / 1000)),
});

describe("expression classifier", () => {
  it("starts with Neutral once a relaxed face is seen", () => {
    const { first } = setup();
    expect(first).toHaveLength(1);
    expect(first[0].label).toBe("Neutral");
    // Shown within the Neutral hold time, not after a long majority window.
    expect(first[0].t - 1000).toBeLessThanOrEqual(400);
  });

  it.each([
    ["smile", "Smiling"],
    ["surprise", "Surprised"],
    ["fear", "Fear"],
    ["angry", "Angry"],
    ["sad", "Sad"],
    ["disgust", "Disgust"],
  ])("detects %s as %s within 400 ms", (face, label) => {
    const { classifier, clock } = setup();
    const onset = clock.t;
    const changes = run(classifier, clock, 1500, FACES[face]);
    expect(changes.map((change) => change.label)).toEqual([label]);
    expect(changes[0].t - onset).toBeLessThanOrEqual(400);
  });

  it("detects a smile that is already there when the camera starts", () => {
    const classifier = createExpressionClassifier();
    const clock = { t: 0 };
    const changes = run(classifier, clock, 1000, { ...both("mouthSmile", 0.45) });
    expect(changes.map((change) => change.label)).toEqual(["Smiling"]);
  });

  it("returns to Neutral after the expression ends", () => {
    const { classifier, clock } = setup();
    run(classifier, clock, 1000, FACES.smile);
    const changes = run(classifier, clock, 1500, {});
    expect(changes.map((change) => change.label)).toEqual(["Neutral"]);
  });

  it("ignores a one-frame flicker", () => {
    const { classifier, clock } = setup();
    const onset = clock.t;
    const changes = run(classifier, clock, 1500, (t) =>
      t >= onset + 300 && t < onset + 300 + STEP ? FACES.surprise : {},
    );
    expect(changes).toEqual([]);
  });

  it("detects speaking within about a second and keeps it through the speech", () => {
    const { classifier, clock } = setup();
    const onset = clock.t;
    const changes = run(classifier, clock, 3000, talking());
    expect(changes.map((change) => change.label)).toEqual(["Speaking"]);
    expect(changes[0].t - onset).toBeLessThanOrEqual(1100);
    // and goes back to Neutral after the speech ends
    const after = run(classifier, clock, 2000, {});
    expect(after.map((change) => change.label)).toEqual(["Neutral"]);
  });

  it("reports the emotion next to Speaking", () => {
    const { classifier, clock } = setup();
    const changes = run(classifier, clock, 3000, talking({ ...both("mouthSmile", 0.45) }));
    const last = changes[changes.length - 1];
    expect(last).toMatchObject({ label: "Speaking", expression: "happy" });
  });

  it("detects laughing: a broad smile with the jaw going up and down", () => {
    const { classifier, clock } = setup();
    const changes = run(classifier, clock, 2000, talking({ ...both("mouthSmile", 0.85) }));
    expect(changes[changes.length - 1].label).toBe("Laughing");
    expect(changes[0].t - 3000).toBeLessThanOrEqual(1000);
  });

  it("does not call a resting face with low brows angry", () => {
    const classifier = createExpressionClassifier();
    const clock = { t: 0 };
    const changes = run(classifier, clock, 4000, { ...both("browDown", 0.4), ...both("eyeSquint", 0.4) });
    expect(changes.map((change) => change.label)).toEqual(["Neutral"]);
  });

  it("does not learn a held smile into the resting face for a long time", () => {
    const { classifier, clock } = setup();
    run(classifier, clock, 500, FACES.smile);
    const changes = run(classifier, clock, 20000, FACES.smile);
    expect(changes).toEqual([]);
    expect(classifier.update({ blendshapes: { ...REST, ...FACES.smile }, pose: FRONTAL }, clock.t).label).toBe(
      "Smiling",
    );
  });

  it("keeps the last label when the face leaves the frame", () => {
    const { classifier, clock } = setup();
    run(classifier, clock, 1000, FACES.smile);
    const changes = run(classifier, clock, 3000, null);
    expect(changes).toEqual([]);
    const out = classifier.update(null, clock.t);
    expect(out).toMatchObject({ label: "Smiling", face: false, changed: false });
  });

  it("keeps a borderline smile when the face comes back after leaving", () => {
    const { classifier, clock } = setup();
    // Over the enter threshold at first, then just under it (but over the
    // exit threshold) for the rest of the time.
    run(classifier, clock, 600, both("mouthSmile", 0.45));
    run(classifier, clock, 2000, both("mouthSmile", 0.3));
    run(classifier, clock, 2500, null);
    const changes = run(classifier, clock, 1500, both("mouthSmile", 0.3));
    expect(changes).toEqual([]);
    expect(classifier.update(null, clock.t).label).toBe("Smiling");
  });

  it("skips frames with the head turned away", () => {
    const { classifier, clock } = setup();
    const changes = run(classifier, clock, 1500, FACES.surprise, { reliable: false });
    expect(changes).toEqual([]);
  });
});

describe("inspect (test and debug views)", () => {
  it("shows the scores, speech state and the label waiting to be shown", () => {
    const { classifier, clock } = setup();
    classifier.update({ blendshapes: { ...REST, ...FACES.smile }, pose: FRONTAL }, clock.t);
    const inside = classifier.inspect();
    expect(inside).toMatchObject({ face: true, reliable: true, emotion: "Smiling", candidate: "Smiling" });
    expect(inside.scores.Smiling).toBeGreaterThan(0.38);
    expect(inside.features.smile).toBeGreaterThan(0.38);
    expect(inside.pendingMs).toBe(0);
    expect(inside.speaking).toBe(false);
  });

  it("reports an empty frame and a turned head", () => {
    const { classifier, clock } = setup();
    classifier.update(null, clock.t);
    expect(classifier.inspect()).toEqual({ face: false, reliable: false });
    classifier.update({ blendshapes: REST, pose: { reliable: false, yaw: 0.05 } }, clock.t + STEP);
    expect(classifier.inspect()).toMatchObject({ face: true, reliable: false });
  });
});

describe("helpers", () => {
  it("maps MediaPipe categories", () => {
    expect(
      blendshapeMap([
        { categoryName: "jawOpen", score: 0.4 },
        { categoryName: "mouthSmileLeft", score: "0.2" },
        null,
      ]),
    ).toEqual({ jawOpen: 0.4, mouthSmileLeft: 0.2 });
    expect(blendshapeMap(undefined)).toEqual({});
  });

  it("counts jaw open/close transitions", () => {
    const samples = [0, 0.3, 0, 0.3, 0, 0.3].map((v, i) => ({ t: i * 66, v }));
    expect(jawOscillation(samples).transitions).toBe(5);
    expect(jawOscillation(samples.map((s) => ({ ...s, v: s.v * 0.1 }))).transitions).toBe(0);
  });

  it("judges head pose from landmarks", () => {
    const landmarks = Array.from({ length: 478 }, () => ({ x: 0.5, y: 0.5, z: 0 }));
    landmarks[33] = { x: 0.4, y: 0.4 };
    landmarks[263] = { x: 0.6, y: 0.4 };
    landmarks[1] = { x: 0.5, y: 0.5 };
    landmarks[13] = { x: 0.5, y: 0.58 };
    landmarks[14] = { x: 0.5, y: 0.6 };
    expect(poseFromLandmarks(landmarks).reliable).toBe(true);
    landmarks[1] = { x: 0.61, y: 0.5 }; // nose beyond the far eye: head turned
    expect(poseFromLandmarks(landmarks).reliable).toBe(false);
    expect(poseFromLandmarks([]).reliable).toBe(false);
  });
});
