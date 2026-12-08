import {
  averageBloodPressure,
  checkBloodPressureInput,
  classifyBloodPressure,
  cuffReadingToEntry,
  encodeCurrentTime,
  encodeDateTime,
  fullBleUuid,
  mergeBloodPressureReadings,
  parseBloodPressureMeasurement,
  parseCuffPressure,
  readSfloat,
  sameBleUuid,
} from "./bloodPressure";

const le16 = (v) => [v & 0xff, (v >> 8) & 0xff];

describe("classifyBloodPressure (ACC/AHA categories)", () => {
  test.each([
    [119, 79, "normal"],
    [90, 60, "normal"],
    [120, 79, "elevated"],
    [129, 79, "elevated"],
    [125, 55, "elevated"], // the higher category wins over a low bottom number
    [130, 70, "stage1"],
    [120, 80, "stage1"],
    [139, 89, "stage1"],
    [140, 70, "stage2"],
    [135, 90, "stage2"],
    [180, 120, "stage2"],
    [181, 100, "crisis"],
    [150, 121, "crisis"],
    [89, 70, "low"],
    [110, 59, "low"],
  ])("%i/%i is %s", (sys, dia, id) => {
    expect(classifyBloodPressure(sys, dia).id).toBe(id);
  });

  test("no category without both numbers", () => {
    expect(classifyBloodPressure(0, 80)).toBeNull();
    expect(classifyBloodPressure(120, undefined)).toBeNull();
  });
});

describe("checkBloodPressureInput", () => {
  test("accepts and rounds a normal reading, pulse optional", () => {
    expect(checkBloodPressureInput({ systolic: "121.6", diastolic: " 79 ", pulse: "" })).toEqual({
      reading: { systolic: 122, diastolic: 79, pulse: null },
    });
    expect(checkBloodPressureInput({ systolic: 118, diastolic: 76, pulse: 64 }).reading.pulse).toBe(64);
  });

  test.each([
    [{ systolic: "", diastolic: "80" }, /both numbers/],
    [{ systolic: "12o", diastolic: "80" }, /numbers only/],
    [{ systolic: "300", diastolic: "80" }, /top number should be between/],
    [{ systolic: "120", diastolic: "20" }, /bottom number should be between/],
    [{ systolic: "80", diastolic: "120" }, /must be bigger/],
    [{ systolic: "120", diastolic: "80", pulse: "400" }, /Pulse should be between/],
  ])("rejects %o", (input, message) => {
    expect(checkBloodPressureInput(input).error).toMatch(message);
  });
});

describe("averageBloodPressure", () => {
  const now = Date.UTC(2026, 11, 8, 12);
  const day = 24 * 60 * 60 * 1000;
  const readings = [
    { at: now - 1000, systolic: 132, diastolic: 84, pulse: 70 },
    { at: now - day, systolic: 128, diastolic: 82, pulse: null },
    { at: now - 3 * day, systolic: 136, diastolic: 86, pulse: 74 },
    { at: now - 10 * day, systolic: 170, diastolic: 100, pulse: 90 },
  ];

  test("averages the last 7 days and classifies the average", () => {
    const avg = averageBloodPressure(readings, { now });
    expect(avg).toMatchObject({ systolic: 132, diastolic: 84, pulse: 72, count: 3, days: 7 });
    expect(avg.category.id).toBe("stage1");
  });

  test("needs at least two readings", () => {
    expect(averageBloodPressure(readings.slice(0, 1), { now })).toBeNull();
    expect(averageBloodPressure([], { now })).toBeNull();
  });
});

describe("mergeBloodPressureReadings", () => {
  const t = Date.UTC(2026, 11, 8, 8, 0);
  const cuff = (at, extra = {}) => ({ at, systolic: 128, diastolic: 82, pulse: 70, source: "cuff", cuffTime: true, ...extra });

  test("skips the cuff's stored readings it already has, newest first", () => {
    const first = mergeBloodPressureReadings([], [cuff(t), cuff(t + 60 * 60 * 1000)]);
    expect(first.added).toBe(2);
    const again = mergeBloodPressureReadings(first.readings, [cuff(t), cuff(t + 60 * 60 * 1000), cuff(t + 2 * 60 * 60 * 1000)]);
    expect(again.added).toBe(1);
    expect(again.readings.map((r) => r.at)).toEqual([t + 2 * 60 * 60 * 1000, t + 60 * 60 * 1000, t]);
  });

  test("without the cuff's clock, the same numbers within 15 minutes are one reading", () => {
    const first = mergeBloodPressureReadings([], [cuff(t, { cuffTime: false })]);
    expect(mergeBloodPressureReadings(first.readings, [cuff(t + 5 * 60 * 1000, { cuffTime: false })]).added).toBe(0);
    expect(mergeBloodPressureReadings(first.readings, [cuff(t + 20 * 60 * 1000, { cuffTime: false })]).added).toBe(1);
  });

  test("typed-in readings are always kept, and the list is capped", () => {
    const manual = { at: t, systolic: 120, diastolic: 80, pulse: null, source: "manual" };
    const once = mergeBloodPressureReadings([], [manual]);
    expect(mergeBloodPressureReadings(once.readings, [{ ...manual, at: t + 60 * 1000 }]).added).toBe(1);
    const many = Array.from({ length: 10 }, (_, i) => ({ ...manual, at: t + i }));
    expect(mergeBloodPressureReadings([], many, 4).readings).toHaveLength(4);
  });
});

describe("Bluetooth Blood Pressure Profile", () => {
  const receivedAt = new Date(2026, 11, 8, 21, 31, 0).getTime();

  test("SFLOAT values", () => {
    expect(readSfloat(0x0078)).toBe(120);
    expect(readSfloat(0xf4b0)).toBeCloseTo(120); // 1200 x 10^-1
    expect(readSfloat(0x0fff)).toBe(-1);
    expect(readSfloat(0x07ff)).toBeNull(); // NaN
    expect(readSfloat(0x0800)).toBeNull(); // not at this resolution
  });

  test("a full measurement: time, pulse, user and an irregular heartbeat", () => {
    const bytes = [
      0x1e, // mmHg, time, pulse, user, status
      ...le16(120),
      ...le16(80),
      ...le16(93),
      ...le16(2026),
      12,
      8,
      21,
      30,
      15,
      ...le16(72),
      1,
      ...le16(0x0004 | 0x0001),
    ];
    const parsed = parseBloodPressureMeasurement(new Uint8Array(bytes), receivedAt);
    expect(parsed).toMatchObject({
      systolic: 120,
      diastolic: 80,
      meanArterial: 93,
      pulse: 72,
      user: 1,
      cuffTime: true,
      irregular: true,
    });
    expect(parsed.at).toBe(new Date(2026, 11, 8, 21, 30, 15).getTime());
    expect(parsed.warnings).toEqual(["You moved during the measurement.", "Irregular heartbeat detected."]);
  });

  test("a minimal measurement in kPa, from a DataView", () => {
    // 16.0 kPa and 10.7 kPa as SFLOAT (exponent -1)
    const bytes = new Uint8Array([0x01, ...le16(0xf0a0), ...le16(0xf06b), ...le16(0x07ff)]);
    const parsed = parseBloodPressureMeasurement(new DataView(bytes.buffer), receivedAt);
    expect(parsed).toMatchObject({ systolic: 120, diastolic: 80, pulse: null, meanArterial: null, cuffTime: false });
    expect(parsed.at).toBe(receivedAt);
  });

  test("a cuff whose clock was never set gets the time it arrived", () => {
    const bytes = [0x02, ...le16(118), ...le16(76), ...le16(90), ...le16(2000), 1, 1, 0, 0, 0];
    expect(parseBloodPressureMeasurement(bytes, receivedAt)).toMatchObject({ at: receivedAt, cuffTime: false });
    const future = [0x02, ...le16(118), ...le16(76), ...le16(90), ...le16(2027), 6, 1, 8, 0, 0];
    expect(parseBloodPressureMeasurement(future, receivedAt).cuffTime).toBe(false);
  });

  test("rejects unusable data", () => {
    expect(parseBloodPressureMeasurement([0x00, 0x78, 0x00], receivedAt)).toBeNull(); // too short
    expect(parseBloodPressureMeasurement([0x00, ...le16(0x07ff), ...le16(80), ...le16(93)], receivedAt)).toBeNull();
    expect(parseBloodPressureMeasurement([0x00, ...le16(80), ...le16(120), ...le16(93)], receivedAt)).toBeNull();
    expect(parseBloodPressureMeasurement([0x02, ...le16(120), ...le16(80), ...le16(93), 0xea], receivedAt)).toBeNull();
  });

  test("live cuff pressure", () => {
    expect(parseCuffPressure([0x00, ...le16(154), ...le16(0x07ff), ...le16(0x07ff)])).toBe(154);
    expect(parseCuffPressure([0x01, ...le16(0xf0a0)])).toBe(120);
    expect(parseCuffPressure([0x00])).toBeNull();
  });

  test("time for the cuff's clock", () => {
    const date = new Date(2026, 11, 13, 9, 5, 7); // a Sunday
    expect(encodeDateTime(date)).toEqual([0xea, 0x07, 12, 13, 9, 5, 7]);
    expect(encodeCurrentTime(date)).toEqual([0xea, 0x07, 12, 13, 9, 5, 7, 7, 0, 1]);
  });

  test("UUID forms", () => {
    expect(fullBleUuid(0x2a35)).toBe("00002a35-0000-1000-8000-00805f9b34fb");
    expect(sameBleUuid("2A35", "00002a35-0000-1000-8000-00805f9b34fb")).toBe(true);
    expect(sameBleUuid(0x1810, "1810")).toBe(true);
    expect(sameBleUuid("2a35", "2a36")).toBe(false);
  });

  test("a cuff reading as it is saved", () => {
    const parsed = parseBloodPressureMeasurement([0x04, ...le16(141), ...le16(92), ...le16(108), ...le16(77)], receivedAt);
    expect(cuffReadingToEntry(parsed, "BP7150")).toMatchObject({
      at: receivedAt,
      systolic: 141,
      diastolic: 92,
      pulse: 77,
      source: "cuff",
      device: "BP7150",
      cuffTime: false,
    });
  });
});
