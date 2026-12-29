import { act, renderHook } from "@testing-library/react";
import { useCarromSound } from "../hooks/useCarromSound";
import { useChessSound } from "../../chess/hooks/useChessSound";

let mockContext;
jest.mock("../../../utils/audioUnlock", () => ({
  unlockAudio: () => Promise.resolve(),
  resumeAudioFromGesture: () => mockContext,
  getAudioContext: () => mockContext,
}));

/** An AudioContext that remembers what was started, and how loud. */
const makeContext = () => {
  const played = [];
  const destination = {};
  return {
    state: "running",
    sampleRate: 22050,
    destination,
    played,
    createBuffer: (_channels, length) => ({ length, data: new Float32Array(length), getChannelData() { return this.data; } }),
    createGain: () => ({ gain: { value: 1 }, connect(to) { this.to = to; } }),
    createBufferSource: () => ({
      playbackRate: { value: 1 },
      connect(to) { this.to = to; },
      start() {
        const direct = this.to === destination;
        if (direct || this.to.to === destination) played.push({ buffer: this.buffer, rate: this.playbackRate.value, volume: direct ? 1 : this.to.gain.value });
      },
    }),
  };
};

beforeEach(() => {
  mockContext = makeContext();
  localStorage.clear();
});

test("the same sound can overlap itself, each with its own volume and pitch", () => {
  const { result } = renderHook(() => useCarromSound());
  for (let i = 0; i < 12; i += 1) result.current.play("hit", { volume: 0.25 });
  result.current.play("wall", { volume: 3 });
  result.current.play("pocket");
  const { played } = mockContext;
  const hits = played.slice(0, 12);
  // Three recordings take turns.
  expect(new Set(hits.map((sound) => sound.buffer)).size).toBe(3);
  expect(hits[0].buffer).not.toBe(hits[1].buffer);
  expect(hits.every((sound) => sound.volume === 0.25)).toBe(true);
  expect(hits.every((sound) => Math.abs(sound.rate - 1) <= 0.05)).toBe(true);
  expect(new Set(hits.map((sound) => sound.rate)).size).toBeGreaterThan(6);
  expect(played[12].volume).toBe(1);
  expect(Math.abs(played[13].rate - 1)).toBeLessThanOrEqual(0.04);
  result.current.play("win");
  expect(played[14]).toMatchObject({ rate: 1, volume: 1 }); // tuned sounds stay in tune
});

test("a busy table goes through one limiter, and each touch is heard from its side", () => {
  const made = { limiters: 0, pans: [] };
  mockContext.createDynamicsCompressor = () => {
    made.limiters += 1;
    const value = () => ({ value: 0 });
    return { threshold: value(), knee: value(), ratio: value(), attack: value(), release: value(), connect() {} };
  };
  mockContext.createStereoPanner = () => {
    const node = { pan: { value: 0 }, connect() {} };
    made.pans.push(node.pan);
    return node;
  };
  const { result } = renderHook(() => useCarromSound());
  result.current.play("hit", { volume: 0.5, pan: -0.4 });
  result.current.play("wall", { volume: 0.5, pan: 0.4 });
  result.current.play("win");
  expect(made.limiters).toBe(1);
  expect(made.pans.map((pan) => pan.value)).toEqual([-0.4, 0.4]);
});

test("the sounds are made ready while the page is quiet, not when the first shot needs them", () => {
  jest.useFakeTimers();
  mockContext.sampleRate = 11025; // nothing is ready for this one yet
  const make = jest.spyOn(mockContext, "createBuffer");
  const { result, unmount } = renderHook(() => useCarromSound());
  expect(make).not.toHaveBeenCalled();
  act(() => jest.advanceTimersByTime(5000));
  const ready = make.mock.calls.length;
  expect(ready).toBeGreaterThan(20);
  result.current.play("strike_hard");
  result.current.play("break");
  expect(make).toHaveBeenCalledTimes(ready);
  unmount();
  jest.useRealTimers();
});

test("switched off it is silent, and stays off next time, apart from chess", () => {
  const { result, unmount } = renderHook(() => useCarromSound());
  act(() => result.current.toggle());
  expect(result.current.enabled).toBe(false);
  result.current.play("strike");
  expect(mockContext.played).toHaveLength(0);
  unmount();

  const { result: chess } = renderHook(() => useChessSound());
  expect(chess.current.enabled).toBe(true);
  chess.current.play("move");
  expect(mockContext.played).toHaveLength(1);

  const { result: again } = renderHook(() => useCarromSound());
  expect(again.current.enabled).toBe(false);
  act(() => again.current.toggle());
  expect(mockContext.played).toHaveLength(2); // it says so with a click
});

test("no sound on this device: the game goes on", () => {
  mockContext = null;
  const { result } = renderHook(() => useCarromSound());
  expect(() => result.current.play("hit", { volume: 0.5 })).not.toThrow();
});
