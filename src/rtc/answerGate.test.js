import { answerAndWaitForConfirm } from "./answerGate";

// A minimal socket.io-like emitter: `deliver` plays a server event.
const makeSocket = () => {
  const handlers = new Map();
  const sent = [];
  return {
    sent,
    on: (event, fn) => handlers.set(event, [...(handlers.get(event) || []), fn]),
    off: (event, fn) => handlers.set(event, (handlers.get(event) || []).filter((h) => h !== fn)),
    emit: (event, payload) => sent.push({ event, payload }),
    deliver: (event, payload) => (handlers.get(event) || []).forEach((fn) => fn(payload)),
    count: (event) => (handlers.get(event) || []).length,
  };
};

afterEach(() => jest.useRealTimers());

test("sends answer-call and resolves confirmed on this channel's echo", async () => {
  const socket = makeSocket();
  const result = answerAndWaitForConfirm(socket, { to: 42, channelName: "a-b-1", isAudio: false });
  expect(socket.sent).toEqual([
    // pushToken "": answered on a website, so every phone of mine stops ringing.
    { event: "answer-call", payload: { to: "42", channelName: "a-b-1", isAudio: false, pushToken: "" } },
  ]);
  socket.deliver("call-accepted", { channelName: "other-call" });
  socket.deliver("call-accepted", { channelName: "a-b-1", callerId: "42" });
  await expect(result).resolves.toBe("confirmed");
  expect(socket.count("call-accepted")).toBe(0);
  expect(socket.count("video-call-cancelled")).toBe(0);
});

test("answered on another device first: cancelled, so this device never joins", async () => {
  const socket = makeSocket();
  const result = answerAndWaitForConfirm(socket, { to: "42", channelName: "a-b-2", isAudio: true });
  socket.deliver("video-call-cancelled", { channelName: "a-b-2" }); // other call type: ignored
  socket.deliver("audio-call-cancelled", { channelName: "a-b-2", reason: "answered_elsewhere" });
  await expect(result).resolves.toBe("cancelled");
  expect(socket.count("audio-call-cancelled")).toBe(0);
});

test("the caller hung up meanwhile: cancelled", async () => {
  const socket = makeSocket();
  const result = answerAndWaitForConfirm(socket, { to: "42", channelName: "a-b-3", isAudio: false });
  socket.deliver("video-call-ended", { channelName: "a-b-3" });
  await expect(result).resolves.toBe("cancelled");
});

test("no reply: joins after the timeout instead of never", async () => {
  jest.useFakeTimers();
  const socket = makeSocket();
  const result = answerAndWaitForConfirm(socket, { to: "42", channelName: "a-b-4", isAudio: false }, { timeoutMs: 4000 });
  jest.advanceTimersByTime(3999);
  socket.deliver("call-accepted", { channelName: "x" });
  jest.advanceTimersByTime(1);
  await expect(result).resolves.toBe("timeout");
  expect(socket.count("call-accepted")).toBe(0);
});
