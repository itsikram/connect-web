import {
  CHECK_ORDER,
  ENTER_PROBABILITY,
  EXPRESSION_LABELS,
  FACE_FEATURES,
  TRAIN_ORDER,
  blendshapeMap,
  buildFaceProfile,
  createExpressionClassifier,
  createGuidedRun,
  faceVector,
  isFaceProfile,
  jawOscillation,
  pickEmotion,
  poseFromLandmarks,
  scoreCheck,
} from "./expressionClassifier";
import { averageFace } from "./testing/averageFaces";

const FPS = 15;
const STEP = 1000 / FPS;
const MOODS = EXPRESSION_LABELS.filter((label) => label !== "Neutral");

// Feeds `frameAt` (a frame, null, or (t) => either) for `ms`; returns the label changes.
function run(classifier, clock, ms, frameAt) {
  const changes = [];
  const end = clock.t + ms;
  while (clock.t < end) {
    const frame = typeof frameAt === "function" ? frameAt(clock.t) : frameAt;
    const out = classifier.update(frame, clock.t);
    if (out.changed) changes.push({ t: clock.t, label: out.label, expression: out.expression });
    clock.t += STEP;
  }
  return changes;
}

function setup(options) {
  const classifier = createExpressionClassifier(options);
  const clock = { t: 1000 };
  // Settle on the resting face first.
  const first = run(classifier, clock, 2500, averageFace());
  return { classifier, clock, first };
}

// Syllables: the jaw opens and closes three times a second.
const talking = (label, options) => (t) =>
  averageFace(label, {
    ...options,
    shapes: { jawOpen: 0.04 + 0.26 * (0.5 + 0.5 * Math.sin((2 * Math.PI * 3 * t) / 1000)) },
  });

describe("moods", () => {
  it("starts on Neutral for a relaxed face", () => {
    expect(setup().first.map((c) => c.label)).toEqual(["Neutral"]);
  });

  it.each(MOODS)("names a clear %s face within half a second, and the relaxed one after it", (label) => {
    const { classifier, clock } = setup();
    const madeAt = clock.t;
    const seen = run(classifier, clock, 2000, averageFace(label));
    expect(seen.map((c) => c.label)).toEqual([label]);
    expect(seen[0].t - madeAt).toBeLessThanOrEqual(500);

    const relaxedAt = clock.t;
    const after = run(classifier, clock, 2000, averageFace());
    expect(after.map((c) => c.label)).toEqual(["Neutral"]);
    expect(after[0].t - relaxedAt).toBeLessThanOrEqual(800);
  });

  it("only leans towards a faint mood instead of showing it", () => {
    const { classifier, clock } = setup();
    expect(run(classifier, clock, 2000, averageFace("Fear", { strength: 0.4 }))).toEqual([]);
    expect(classifier.inspect()).toMatchObject({ emotion: "Neutral", maybe: "Fear" });
  });

  it("gives probabilities that add up to one", () => {
    const { classifier, clock } = setup();
    run(classifier, clock, 500, averageFace("Sad"));
    const { probabilities } = classifier.inspect();
    expect(Object.keys(probabilities)).toEqual(EXPRESSION_LABELS);
    expect(Object.values(probabilities).reduce((a, b) => a + b, 0)).toBeCloseTo(1, 5);
  });

  it("does not take a long-held smile for the resting face", () => {
    const { classifier, clock } = setup();
    expect(run(classifier, clock, 60000, averageFace("Smiling")).map((c) => c.label)).toEqual(["Smiling"]);
  });

  it("ignores a single odd frame", () => {
    const { classifier, clock } = setup();
    expect(run(classifier, clock, STEP, averageFace("Surprised"))).toEqual([]);
    expect(run(classifier, clock, 1000, averageFace())).toEqual([]);
  });

  it("knows a smile also when the chat opens on one", () => {
    const classifier = createExpressionClassifier();
    const changes = run(classifier, { t: 0 }, 3000, averageFace("Smiling", { strength: 1.3 }));
    expect(changes[changes.length - 1].label).toBe("Smiling");
  });
});

describe("speaking and laughing", () => {
  it("shows speech quickly and ends it soon after the mouth stops", () => {
    const { classifier, clock } = setup();
    const talkAt = clock.t;
    const talk = run(classifier, clock, 2000, talking("Neutral"));
    expect(talk.map((c) => c.label)).toEqual(["Speaking"]);
    expect(talk[0].t - talkAt).toBeLessThanOrEqual(1100);
    const stopAt = clock.t;
    const quiet = run(classifier, clock, 2500, averageFace());
    expect(quiet.map((c) => c.label)).toEqual(["Neutral"]);
    expect(quiet[0].t - stopAt).toBeLessThanOrEqual(1500);
  });

  it("tells the mood next to the speech", () => {
    const { classifier, clock } = setup();
    const changes = run(classifier, clock, 3000, talking("Angry"));
    expect(changes[changes.length - 1]).toMatchObject({ label: "Speaking", expression: "angry" });
  });

  it("calls a happy open mouth laughing, an angry shout never", () => {
    const laugh = setup();
    const happy = run(laugh.classifier, laugh.clock, 1500, averageFace("Smiling", { shapes: { jawOpen: 0.5 } }));
    expect(happy.map((c) => c.label)).toContain("Laughing");

    // Teeth bared: the mouth is as wide as in a smile.
    const shout = setup();
    const wide = { jawOpen: 0.5, mouthSmileLeft: 0.7, mouthSmileRight: 0.7 };
    const angry = run(shout.classifier, shout.clock, 1500, averageFace("Angry", { strength: 1.2, shapes: wide }));
    expect(angry.map((c) => c.label)).not.toContain("Laughing");
  });

  it("counts jaw movements", () => {
    const samples = [0, 0.3, 0, 0.3, 0, 0.3, 0].map((v, i) => ({ t: i * 100, v }));
    expect(jawOscillation(samples)).toMatchObject({ transitions: 6, lastAt: 600 });
    expect(jawOscillation(samples.map((s) => ({ ...s, v: s.v / 10 }))).transitions).toBe(0);
  });
});

describe("frames that cannot be read", () => {
  it("keeps the last label without a face or with the head turned away", () => {
    const { classifier, clock } = setup();
    run(classifier, clock, 1000, averageFace("Smiling"));
    expect(run(classifier, clock, 3000, null)).toEqual([]);
    expect(classifier.update(null, clock.t)).toMatchObject({ label: "Smiling", face: false });
    const turned = { ...averageFace("Angry"), pose: { reliable: false } };
    expect(run(classifier, clock, 1000, turned)).toEqual([]);
    expect(classifier.inspect()).toMatchObject({ face: true, reliable: false });
  });

  it("still works from blendshapes alone", () => {
    const { classifier, clock } = setup();
    const { blendshapes } = averageFace("Smiling");
    expect(() => run(classifier, clock, 500, { blendshapes, pose: { reliable: true } })).not.toThrow();
    const total = Object.values(classifier.inspect().probabilities).reduce((a, b) => a + b, 0);
    expect(total).toBeCloseTo(1, 5);
  });

  it("reports the label again after a reset", () => {
    const { classifier, clock } = setup();
    classifier.reset();
    expect(run(classifier, clock, 1000, averageFace()).map((c) => c.label)).toEqual(["Neutral"]);
  });
});

describe("measurements", () => {
  it("do not change with the size, place or tilt of the face", () => {
    const { blendshapes, landmarks, aspect } = averageFace("Disgust");
    const straight = faceVector(blendshapes, landmarks, aspect);
    const angle = 0.3;
    const moved = landmarks.map(({ x, y, z }) => {
      // Turned and shrunk in real proportions, then back to shares of the picture.
      const [a, b] = [(x - 0.5) * 0.6, (y - 0.5) * aspect * 0.6];
      return {
        x: 0.4 + a * Math.cos(angle) - b * Math.sin(angle),
        y: 0.55 + (a * Math.sin(angle) + b * Math.cos(angle)) / aspect,
        z: z * 0.6,
      };
    });
    const other = faceVector(blendshapes, moved, aspect);
    expect(straight).toHaveLength(FACE_FEATURES.length);
    straight.forEach((value, i) => expect(other[i]).toBeCloseTo(value, 4));
  });

  it("reads MediaPipe's categories and rejects a missing face", () => {
    expect(blendshapeMap([{ categoryName: "jawOpen", score: 0.4 }])).toEqual({ jawOpen: 0.4 });
    expect(blendshapeMap(null)).toEqual({});
    expect(poseFromLandmarks(null).reliable).toBe(false);
    expect(poseFromLandmarks(averageFace().landmarks).reliable).toBe(true);
  });
});

describe("pickEmotion", () => {
  const withMood = (index, p) => EXPRESSION_LABELS.map((_, k) => (k === index ? p : (1 - p) / 6));
  it("needs a sure reading to show a mood, less to keep it", () => {
    expect(pickEmotion(withMood(2, ENTER_PROBABILITY + 0.01), "Neutral").label).toBe("Angry");
    expect(pickEmotion(withMood(2, 0.7), "Neutral")).toMatchObject({ label: "Neutral", maybe: "Angry" });
    expect(pickEmotion(withMood(2, 0.7), "Angry")).toMatchObject({ label: "Angry", maybe: null });
    expect(pickEmotion(withMood(2, 0.4), "Angry")).toMatchObject({ label: "Neutral", maybe: null });
  });
});

describe("teaching it your face", () => {
  // Runs a guided run on someone whose faces are `faceOf(label)`.
  const guided = (labels, faceOf, profile = null) => {
    const classifier = createExpressionClassifier({ profile });
    const runner = createGuidedRun(labels);
    for (let t = 0; t < 120000 && runner.state(t).phase !== "done"; t += STEP) {
      classifier.update(faceOf(runner.state(t).label), t);
      runner.add(classifier.inspect(), t);
    }
    return runner;
  };

  it("asks for every face, then makes a profile", () => {
    const { profile, weak } = buildFaceProfile(guided(TRAIN_ORDER, (l) => averageFace(l)).steps(), 123);
    expect(weak).toEqual([]);
    expect(profile.at).toBe(123);
    expect(Object.keys(profile.faces).sort()).toEqual([...EXPRESSION_LABELS].sort());
    expect(isFaceProfile(profile)).toBe(true);
    expect(isFaceProfile(JSON.parse(JSON.stringify(profile)))).toBe(true);
    expect(isFaceProfile({ ...profile, version: 0 })).toBe(false);
  });

  it("reads a person's small expressions once it was taught them", () => {
    // Someone whose moods hardly show: without teaching, not sure enough.
    const small = (label) => averageFace(label, { strength: 0.68 });
    const order = CHECK_ORDER(() => 0.3);
    const before = scoreCheck(guided(order, small).steps());
    const { profile } = buildFaceProfile(guided(TRAIN_ORDER, small).steps(), 1);
    const after = scoreCheck(guided(order, small, profile).steps());
    expect(before.right).toBeLessThan(before.total);
    expect(before.steps.some((step) => step.leaned)).toBe(true);
    // Not sure is not a mistake, and is counted apart.
    expect(before).toMatchObject({ wrong: 0, unsure: before.total - before.right });
    expect(after).toMatchObject({ right: after.total, wrong: 0, unsure: 0 });
  });

  it("leaves out faces that look like the relaxed one", () => {
    const steps = guided(TRAIN_ORDER, (l) => averageFace(l === "Sad" ? "Neutral" : l)).steps();
    const { profile, weak } = buildFaceProfile(steps, 1);
    expect(weak).toEqual(["Sad"]);
    expect(profile.faces.Sad).toBeUndefined();
    const all = guided(TRAIN_ORDER, () => averageFace()).steps();
    expect(buildFaceProfile(all, 1).profile).toBeNull();
  });

  it("asks again when the face was not in view", () => {
    const runner = createGuidedRun(["Smiling"], { readyMs: 100, holdMs: 400 });
    for (let t = 0; t <= 600; t += 50) runner.add({ face: false }, t);
    expect(runner.state(600)).toMatchObject({ index: 0, lost: true });
  });

  it("checks every face twice in a mixed order", () => {
    const order = CHECK_ORDER();
    expect(order).toHaveLength(14);
    EXPRESSION_LABELS.forEach((label) => expect(order.filter((l) => l === label)).toHaveLength(2));
    order.slice(1).forEach((label, i) => expect(label).not.toBe(order[i]));
  });
});
