import React from "react";
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import BloodPressure from "./BloodPressure";

const le16 = (v) => [v & 0xff, (v >> 8) & 0xff];

// A cuff speaking the standard Blood Pressure Profile, through a fake
// navigator.bluetooth.
function fakeCuff(name = "BP7150") {
  const characteristic = () => {
    const listeners = [];
    return {
      addEventListener: (_type, fn) => listeners.push(fn),
      startNotifications: jest.fn(async () => {}),
      writeValue: jest.fn(async () => {}),
      emit: (bytes) =>
        listeners.forEach((fn) => fn({ target: { value: new DataView(new Uint8Array(bytes).buffer) } })),
    };
  };
  const chars = { 0x2a35: characteristic(), 0x2a36: characteristic(), 0x2a08: characteristic() };
  const service = {
    getCharacteristic: jest.fn(async (uuid) => {
      if (!chars[uuid]) throw Object.assign(new Error("No characteristic"), { name: "NotFoundError" });
      return chars[uuid];
    }),
  };
  const server = {
    getPrimaryService: jest.fn(async (uuid) => {
      if (uuid !== 0x1810) throw Object.assign(new Error("No service"), { name: "NotFoundError" });
      return service;
    }),
  };
  const deviceListeners = [];
  const device = {
    name,
    addEventListener: (_type, fn) => deviceListeners.push(fn),
    removeEventListener: (_type, fn) => deviceListeners.splice(deviceListeners.indexOf(fn), 1),
    gatt: {
      connected: false,
      connect: jest.fn(async () => {
        device.gatt.connected = true;
        return server;
      }),
      disconnect: jest.fn(() => {
        device.gatt.connected = false;
      }),
    },
    dropConnection: () => {
      device.gatt.connected = false;
      deviceListeners.slice().forEach((fn) => fn({}));
    },
  };
  return { device, chars, requestDevice: jest.fn(async () => device) };
}

const measurement = (sys, dia, pulse) => [0x04, ...le16(sys), ...le16(dia), ...le16(0x07ff), ...le16(pulse)];

beforeEach(() => {
  localStorage.clear();
  delete navigator.bluetooth;
});

afterEach(() => {
  delete navigator.bluetooth;
});

const type = (label, value) => fireEvent.change(screen.getByLabelText(label, { exact: false }), { target: { value } });

test("typed-in readings: category, advice, the 7-day average and saving", async () => {
  render(<BloodPressure />);
  expect(screen.getByText("--/--")).toBeInTheDocument();
  expect(screen.getByText(/can't connect to Bluetooth cuffs/)).toBeInTheDocument();

  type("Top number", "80");
  type("Bottom number", "120");
  fireEvent.click(screen.getByRole("button", { name: /Save reading/ }));
  expect(screen.getByText(/must be bigger than the bottom one/)).toBeInTheDocument();

  type("Top number", "128");
  type("Bottom number", "82");
  type("Pulse", "70");
  fireEvent.click(screen.getByRole("button", { name: /Save reading/ }));
  expect(screen.getAllByText("128/82").length).toBeGreaterThan(0);
  expect(screen.getAllByText("High, stage 1").length).toBeGreaterThan(0);
  expect(screen.getByText(/take a second reading in a minute/)).toBeInTheDocument();
  expect(screen.getByText(/at least two readings/)).toBeInTheDocument();

  type("Top number", "124");
  type("Bottom number", "76");
  fireEvent.click(screen.getByRole("button", { name: /Save reading/ }));
  expect(screen.getAllByText("Elevated").length).toBeGreaterThan(0);
  expect(screen.getByText("126/79")).toBeInTheDocument();
  expect(screen.getByText(/Average of 2 readings/)).toBeInTheDocument();

  const saved = JSON.parse(localStorage.getItem("blood_pressure_readings"));
  expect(saved.map((r) => [r.systolic, r.diastolic, r.source])).toEqual([
    [124, 76, "manual"],
    [128, 82, "manual"],
  ]);

  fireEvent.click(screen.getByRole("button", { name: /Delete 124\/76/ }));
  expect(JSON.parse(localStorage.getItem("blood_pressure_readings"))).toHaveLength(1);
});

test("a Bluetooth cuff: live pressure, the reading, repeats skipped, then it disconnects", async () => {
  const cuff = fakeCuff();
  navigator.bluetooth = { requestDevice: cuff.requestDevice, getAvailability: async () => true };
  render(<BloodPressure />);
  const connect = await screen.findByRole("button", { name: /Connect cuff/ });
  await waitFor(() => expect(connect).toBeEnabled());
  await act(async () => {
    fireEvent.click(connect);
  });
  expect(cuff.requestDevice).toHaveBeenCalledWith(
    expect.objectContaining({ filters: [{ services: [0x1810] }] })
  );
  expect(screen.getByText(/Connected to BP7150/)).toBeInTheDocument();
  // The cuff's clock was set to now.
  expect(cuff.chars[0x2a08].writeValue).toHaveBeenCalledWith(expect.any(Uint8Array));
  expect(cuff.chars[0x2a35].startNotifications).toHaveBeenCalled();

  act(() => cuff.chars[0x2a36].emit([0x00, ...le16(154), ...le16(0x07ff), ...le16(0x07ff)]));
  expect(screen.getByText(/cuff pressure 154 mmHg/)).toBeInTheDocument();

  act(() => cuff.chars[0x2a35].emit(measurement(141, 92, 77)));
  expect(screen.getAllByText("141/92").length).toBeGreaterThan(0);
  expect(screen.getAllByText("High, stage 2").length).toBeGreaterThan(0);
  expect(screen.getByText(/Got a new reading from BP7150/)).toBeInTheDocument();
  expect(document.querySelector(".bp-when").textContent).toMatch(/· from BP7150$/);

  act(() => cuff.chars[0x2a35].emit(measurement(141, 92, 77)));
  expect(JSON.parse(localStorage.getItem("blood_pressure_readings"))).toHaveLength(1);

  act(() => cuff.device.dropConnection());
  expect(screen.getByText(/Done: 1 new reading from BP7150/)).toBeInTheDocument();
  expect(screen.getByRole("button", { name: /Connect cuff/ })).toBeInTheDocument();
});

test("closing the device chooser is not an error; a failed connection explains itself", async () => {
  const cancelled = Object.assign(new Error("User cancelled the requestDevice() chooser."), { name: "NotFoundError" });
  navigator.bluetooth = { requestDevice: jest.fn().mockRejectedValueOnce(cancelled), getAvailability: async () => true };
  render(<BloodPressure />);
  const connect = await screen.findByRole("button", { name: /Connect cuff/ });
  await waitFor(() => expect(connect).toBeEnabled());
  await act(async () => {
    fireEvent.click(connect);
  });
  expect(screen.queryByText(/couldn't/i)).not.toBeInTheDocument();

  const cuff = fakeCuff();
  cuff.device.gatt.connect = jest.fn(async () => {
    throw Object.assign(new Error("Connection failed"), { name: "NetworkError" });
  });
  navigator.bluetooth.requestDevice = jest.fn(async () => cuff.device);
  await act(async () => {
    fireEvent.click(screen.getByRole("button", { name: /Connect cuff/ }));
  });
  expect(screen.getByText(/Couldn't connect to the cuff/)).toBeInTheDocument();
});

test("show all devices: a device without the blood pressure service is explained", async () => {
  const other = fakeCuff("Chest strap");
  other.device.gatt.connect = jest.fn(async () => ({
    getPrimaryService: jest.fn(async () => {
      throw Object.assign(new Error("No service"), { name: "NotFoundError" });
    }),
  }));
  navigator.bluetooth = { requestDevice: jest.fn(async () => other.device), getAvailability: async () => true };
  render(<BloodPressure />);
  const showAll = await screen.findByRole("button", { name: /Show all Bluetooth devices/ });
  await act(async () => {
    fireEvent.click(showAll);
  });
  expect(navigator.bluetooth.requestDevice).toHaveBeenCalledWith(
    expect.objectContaining({ acceptAllDevices: true, optionalServices: expect.arrayContaining([0x1810]) })
  );
  expect(screen.getByText(/Chest strap isn't a blood pressure cuff this page can read/)).toBeInTheDocument();
});
