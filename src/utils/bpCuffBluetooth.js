// Website side of a Bluetooth blood pressure cuff, through Web Bluetooth
// (Chrome and Edge on Android, Windows, macOS, ChromeOS and Linux; not
// Firefox or Safari). The cuff's data format lives in bloodPressure.js, which
// the Connect app shares.
import {
  BP_GATT,
  encodeCurrentTime,
  encodeDateTime,
  parseBloodPressureMeasurement,
  parseCuffPressure,
} from "./bloodPressure";

export async function cuffBluetoothSupport() {
  if (typeof navigator === "undefined" || !navigator.bluetooth || !navigator.bluetooth.requestDevice)
    return "unsupported";
  try {
    if (navigator.bluetooth.getAvailability && !(await navigator.bluetooth.getAvailability())) return "off";
  } catch {
    /* not able to tell: try anyway */
  }
  return "ok";
}

export const cuffErrorMessage = (error) => {
  const name = error && error.name;
  const message = (error && error.message) || "";
  if (name === "NotFoundError" && /cancel/i.test(message)) return null; // closed the chooser
  if (name === "NotACuffError")
    return `${error.device || "That device"} isn't a blood pressure cuff this page can read (it doesn't use the standard Bluetooth blood pressure profile).`;
  if (name === "NotFoundError") return "No cuff was found. Turn the cuff's Bluetooth on (its symbol blinks) and try again.";
  if (name === "SecurityError" || name === "NotAllowedError")
    return "Bluetooth isn't allowed here. Allow Bluetooth for this site in the browser settings and try again.";
  if (name === "NetworkError")
    return "Couldn't connect to the cuff. Make sure its Bluetooth symbol is blinking, keep it close, and try again.";
  return `The cuff couldn't be read (${message || name || "unknown error"}). Turn it off and on and try again.`;
};

// Sets the cuff's clock where it allows it, so its readings carry the right
// time: the Date Time characteristic some cuffs keep in the blood pressure
// service, or the standard Current Time service.
async function setCuffClock(server, service) {
  const now = new Date();
  try {
    const dateTime = await service.getCharacteristic(BP_GATT.dateTime);
    await dateTime.writeValue(new Uint8Array(encodeDateTime(now)));
    return;
  } catch {
    /* not on this cuff */
  }
  try {
    const timeService = await server.getPrimaryService(BP_GATT.currentTimeService);
    const currentTime = await timeService.getCharacteristic(BP_GATT.currentTime);
    await currentTime.writeValue(new Uint8Array(encodeCurrentTime(now)));
  } catch {
    /* not on this cuff, or read-only */
  }
}

// Opens the browser's device chooser (call from a click), connects and
// listens. Cuffs send the finished reading, often followed by the readings in
// their memory, and usually disconnect by themselves afterwards.
// `allDevices` lists every nearby device, for cuffs that don't announce the
// blood pressure service until connected.
export async function connectCuff({ allDevices = false, onConnecting, onPressure, onReading, onDisconnect }) {
  const optionalServices = [BP_GATT.currentTimeService, BP_GATT.deviceInfoService, BP_GATT.batteryService];
  const device = await navigator.bluetooth.requestDevice(
    allDevices
      ? { acceptAllDevices: true, optionalServices: [BP_GATT.service, ...optionalServices] }
      : { filters: [{ services: [BP_GATT.service] }], optionalServices }
  );
  const name = device.name || "Blood pressure cuff";
  let closed = false;
  const handleDisconnect = () => {
    if (closed) return;
    closed = true;
    device.removeEventListener("gattserverdisconnected", handleDisconnect);
    if (onDisconnect) onDisconnect(name);
  };
  const close = () => {
    closed = true;
    device.removeEventListener("gattserverdisconnected", handleDisconnect);
    try {
      if (device.gatt && device.gatt.connected) device.gatt.disconnect();
    } catch {
      /* already gone */
    }
  };
  device.addEventListener("gattserverdisconnected", handleDisconnect);
  if (onConnecting) onConnecting(name);
  try {
    const server = await device.gatt.connect();
    let service;
    try {
      service = await server.getPrimaryService(BP_GATT.service);
    } catch {
      throw Object.assign(new Error(`${name} has no blood pressure service`), { name: "NotACuffError", device: name });
    }
    await setCuffClock(server, service);
    try {
      const cuff = await service.getCharacteristic(BP_GATT.cuffPressure);
      cuff.addEventListener("characteristicvaluechanged", (event) => {
        const pressure = parseCuffPressure(event.target.value);
        if (pressure !== null && onPressure) onPressure(pressure);
      });
      await cuff.startNotifications();
    } catch {
      /* live pressure is optional */
    }
    const measurement = await service.getCharacteristic(BP_GATT.measurement);
    measurement.addEventListener("characteristicvaluechanged", (event) => {
      const parsed = parseBloodPressureMeasurement(event.target.value, Date.now());
      if (parsed && onReading) onReading(parsed, name);
    });
    await measurement.startNotifications();
  } catch (error) {
    close();
    throw error;
  }
  return { name, disconnect: close };
}
