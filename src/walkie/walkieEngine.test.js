import { createWalkieEngine } from "./walkieEngine";

const engine = () => createWalkieEngine({ send: () => {}, onState: () => {} });

test("mu-law round trip stays close to the input", () => {
  const { muLawEncode, muLawDecode } = engine()._internals;
  for (const x of [-1, -0.5, -0.01, 0, 0.003, 0.25, 0.9, 1]) {
    const back = muLawDecode(muLawEncode(x));
    expect(Math.abs(back - x)).toBeLessThan(Math.max(0.002, Math.abs(x) * 0.07));
  }
});

test("downsample 48 kHz to 16 kHz averages groups of three", () => {
  const { downsample } = engine()._internals;
  const out = downsample(new Float32Array([0, 0.3, 0.6, 1, 1, 1]), 48000, 16000);
  expect(Array.from(out).map((v) => +v.toFixed(2))).toEqual([0.3, 1]);
});

test("base64 helpers round trip bytes", () => {
  const { toBase64, fromBase64 } = engine()._internals;
  const bytes = new Uint8Array([0, 1, 127, 128, 255]);
  expect(Array.from(fromBase64(toBase64(bytes)))).toEqual(Array.from(bytes));
});

test("private and mDNS addresses count as local network", () => {
  const { isPrivate } = engine()._internals;
  expect(isPrivate("192.168.1.20")).toBe(true);
  expect(isPrivate("10.0.0.5")).toBe(true);
  expect(isPrivate("172.20.1.1")).toBe(true);
  expect(isPrivate("3f2a-uuid.local")).toBe(true);
  expect(isPrivate("8.8.8.8")).toBe(false);
  expect(isPrivate("172.40.1.1")).toBe(false);
});

test("join sends walkie:join and server errors surface", () => {
  const sent = [];
  let last;
  const e = createWalkieEngine({ send: (ev, p) => sent.push([ev, p]), onState: (s) => { last = s; } });
  e.join("abc");
  expect(sent).toEqual([["walkie:join", { peerId: "abc" }]]);
  expect(last.status).toBe("joining");
  e.handle("walkie:error", { code: "not_connected", message: "nope" });
  expect(last.status).toBe("error");
  expect(last.error).toBe("nope");
});
