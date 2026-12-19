// Camera frames for expression tests, made from averageFaces.json.
import data from "./averageFaces.json";

export const ASPECT = 0.75;

const toFrame = (points, shapes) => {
  const landmarks = Array.from({ length: 478 }, () => ({ x: 0.5, y: 0.5, z: 0 }));
  // The eyes a fifth of the picture's width apart, upright, in the middle.
  data.points.forEach((index, i) => {
    const [x, y, z] = points[i];
    landmarks[index] = { x: 0.5 + x * 0.2, y: 0.45 + (y * 0.2) / ASPECT, z: z * 0.2 };
  });
  const blendshapes = {};
  data.shapes.forEach((name, i) => {
    blendshapes[name] = shapes[i];
  });
  return { blendshapes, landmarks, aspect: ASPECT, pose: { reliable: true } };
};

/**
 * One analysed picture of the average face showing `label`. `strength` 0 is
 * the relaxed face, 1 the mood, more an exaggerated one; `shapes` overrides
 * blendshapes ({ jawOpen: 0.3 }).
 */
export function averageFace(label = "Neutral", { strength = 1, shapes } = {}) {
  const rest = data.faces.Neutral;
  const face = data.faces[label];
  const mix = (a, b) => a + (b - a) * strength;
  const frame = toFrame(
    rest.landmarks.map((p, i) => p.map((v, k) => mix(v, face.landmarks[i][k]))),
    rest.blendshapes.map((v, i) => Math.max(0, mix(v, face.blendshapes[i]))),
  );
  Object.assign(frame.blendshapes, shapes);
  return frame;
}
