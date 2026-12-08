import React, { useCallback, useEffect, useRef, useState } from "react";
import {
  averageBloodPressure,
  checkBloodPressureInput,
  classifyBloodPressure,
  cuffReadingToEntry,
  mergeBloodPressureReadings,
  newReadingId,
} from "../utils/bloodPressure";
import { connectCuff, cuffBluetoothSupport, cuffErrorMessage } from "../utils/bpCuffBluetooth";
import "./BloodPressure.css";

// Menu → Blood pressure. Phones can't measure blood pressure by themselves,
// so readings come from an upper-arm cuff: read straight from a Bluetooth
// cuff (Web Bluetooth, standard Blood Pressure Profile) or typed in from any
// cuff. Each reading is sorted into the ACC/AHA categories, with the 7-day
// average doctors go by. Readings stay in this browser (localStorage).

const STORAGE_KEY = "blood_pressure_readings";

const loadReadings = () => {
  try {
    const items = JSON.parse(localStorage.getItem(STORAGE_KEY) || "[]");
    return mergeBloodPressureReadings([], Array.isArray(items) ? items : []).readings;
  } catch {
    return [];
  }
};

const saveReadings = (readings) => {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(readings));
  } catch {
    /* storage full or blocked: keep them for this visit */
  }
};

const formatWhen = (at) => {
  try {
    return new Date(at).toLocaleString([], { dateStyle: "medium", timeStyle: "short" });
  } catch {
    return new Date(at).toLocaleString();
  }
};

// "2026-12-08T21:30" in local time, for <input type="datetime-local">.
const localInputValue = (date) => {
  const pad = (n) => String(n).padStart(2, "0");
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(
    date.getMinutes()
  )}`;
};

const csvFor = (readings) => {
  const rows = [["Date", "Time", "Systolic (mmHg)", "Diastolic (mmHg)", "Pulse (BPM)", "Category", "Source", "Notes"]];
  readings.forEach((r) => {
    const d = new Date(r.at);
    const category = classifyBloodPressure(r.systolic, r.diastolic);
    rows.push([
      d.toLocaleDateString(),
      d.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }),
      r.systolic,
      r.diastolic,
      r.pulse ?? "",
      category ? category.label : "",
      r.source === "cuff" ? `Cuff${r.device ? ` (${r.device})` : ""}` : "Typed in",
      (r.warnings || []).join(" "),
    ]);
  });
  return rows.map((row) => row.map((cell) => `"${String(cell).replace(/"/g, '""')}"`).join(",")).join("\r\n");
};

const Tag = ({ category }) =>
  category ? <span className={`bp-tag bp-tone-${category.tone}`}>{category.label}</span> : null;

export default function BloodPressure() {
  const [readings, setReadings] = useState(loadReadings);
  const [form, setForm] = useState({ systolic: "", diastolic: "", pulse: "", when: "" });
  const [formError, setFormError] = useState("");
  const [savedNote, setSavedNote] = useState("");
  const [support, setSupport] = useState(() =>
    typeof navigator !== "undefined" && navigator.bluetooth ? "checking" : "unsupported"
  );
  const [cuff, setCuff] = useState({ state: "idle", name: "", pressure: null, added: 0, problem: "" });
  const connectionRef = useRef(null);
  const addedRef = useRef(0);

  const readingsRef = useRef(readings);

  const update = useCallback((next) => {
    const value = typeof next === "function" ? next(readingsRef.current) : next;
    readingsRef.current = value;
    saveReadings(value);
    setReadings(value);
  }, []);

  useEffect(() => {
    let alive = true;
    cuffBluetoothSupport().then((s) => alive && setSupport(s));
    // Another tab saved a reading.
    const onStorage = (event) => {
      if (event.key !== STORAGE_KEY) return;
      readingsRef.current = loadReadings();
      setReadings(readingsRef.current);
    };
    window.addEventListener("storage", onStorage);
    return () => {
      alive = false;
      window.removeEventListener("storage", onStorage);
      if (connectionRef.current) connectionRef.current.disconnect();
    };
  }, []);

  const connect = async (allDevices = false) => {
    if (connectionRef.current) connectionRef.current.disconnect();
    connectionRef.current = null;
    addedRef.current = 0;
    setCuff({ state: "choosing", name: "", pressure: null, added: 0, problem: "" });
    try {
      connectionRef.current = await connectCuff({
        allDevices,
        onConnecting: (name) => setCuff((c) => ({ ...c, state: "connecting", name })),
        onPressure: (pressure) => setCuff((c) => ({ ...c, state: "measuring", pressure })),
        onReading: (parsed, name) => {
          const merged = mergeBloodPressureReadings(readingsRef.current, [cuffReadingToEntry(parsed, name)]);
          addedRef.current += merged.added;
          update(merged.readings);
          setCuff((c) => ({ ...c, state: "received", pressure: null, added: addedRef.current }));
        },
        onDisconnect: (name) => {
          connectionRef.current = null;
          setCuff((c) => ({ ...c, state: "disconnected", name, pressure: null }));
        },
      });
      setCuff((c) => (c.state === "received" ? c : { ...c, state: "waiting", name: connectionRef.current.name }));
    } catch (error) {
      connectionRef.current = null;
      const problem = cuffErrorMessage(error);
      setCuff({ state: problem ? "failed" : "idle", name: "", pressure: null, added: 0, problem: problem || "" });
    }
  };

  const disconnect = () => {
    if (connectionRef.current) connectionRef.current.disconnect();
    connectionRef.current = null;
    setCuff((c) => ({ ...c, state: "idle", pressure: null }));
  };

  const saveTyped = (event) => {
    event.preventDefault();
    const checked = checkBloodPressureInput(form);
    if (checked.error) {
      setFormError(checked.error);
      return;
    }
    let at = Date.now();
    if (form.when) {
      const picked = new Date(form.when).getTime();
      if (!Number.isFinite(picked)) {
        setFormError("Pick a valid date and time, or leave it empty for now.");
        return;
      }
      if (picked > at + 5 * 60 * 1000) {
        setFormError("That time is in the future.");
        return;
      }
      at = picked;
    }
    update((current) =>
      mergeBloodPressureReadings(current, [{ id: newReadingId(at), at, ...checked.reading, source: "manual" }]).readings
    );
    setForm({ systolic: "", diastolic: "", pulse: "", when: "" });
    setFormError("");
    setSavedNote("Saved. For a more accurate result, take a second reading in a minute: the average of two counts.");
  };

  const remove = (id) => update((current) => current.filter((r) => r.id !== id));

  const clearAll = () => {
    if (window.confirm("Delete all saved blood pressure readings from this browser?")) update([]);
  };

  const download = () => {
    const blob = new Blob([`﻿${csvFor(readings)}`], { type: "text/csv;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = `blood-pressure-${new Date().toISOString().slice(0, 10)}.csv`;
    document.body.appendChild(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  };

  const latest = readings[0] || null;
  const latestCategory = latest ? classifyBloodPressure(latest.systolic, latest.diastolic) : null;
  const average = averageBloodPressure(readings);
  const connected = ["connecting", "waiting", "measuring", "received"].includes(cuff.state);

  let cuffStatus = "Turn the cuff on (or finish a measurement), then press Connect cuff while its Bluetooth symbol blinks.";
  if (cuff.state === "choosing") cuffStatus = "Choose your cuff in the list the browser shows.";
  else if (cuff.state === "connecting") cuffStatus = `Connecting to ${cuff.name}…`;
  else if (cuff.state === "waiting")
    cuffStatus = `Connected to ${cuff.name}. Start a measurement on the cuff; the reading appears here when it's done.`;
  else if (cuff.state === "measuring") cuffStatus = `Measuring… cuff pressure ${cuff.pressure} mmHg`;
  else if (cuff.state === "received")
    cuffStatus = cuff.added
      ? `Got ${cuff.added === 1 ? "a new reading" : `${cuff.added} new readings`} from ${cuff.name}.`
      : `${cuff.name} sent readings that are already saved.`;
  else if (cuff.state === "disconnected")
    cuffStatus = addedRef.current
      ? `Done: ${addedRef.current === 1 ? "1 new reading" : `${addedRef.current} new readings`} from ${cuff.name}.`
      : `${cuff.name} disconnected without a new reading. Connect again right after a measurement.`;

  return (
    <div className="bp-page">
      <div className="bp-inner">
        <h1 className="bp-title">
          <i className="fas fa-stethoscope" aria-hidden="true" /> Blood pressure
        </h1>
        <p className="bp-intro">
          Phones can't measure blood pressure by themselves, so this works with an upper-arm cuff: connect a Bluetooth
          cuff to read it straight in, or type the numbers from any cuff. Readings stay in this browser.
        </p>

        <div className="bp-card bp-main" aria-live="polite">
          <div className="bp-readout">
            <span className="bp-value">{latest ? `${latest.systolic}/${latest.diastolic}` : "--/--"}</span>
            <span className="bp-unit">mmHg</span>
          </div>
          {latest ? (
            <>
              <div className="bp-tags">
                <Tag category={latestCategory} />
                {latest.pulse ? (
                  <span className="bp-pulse">
                    <i className="fas fa-heart" aria-hidden="true" /> {latest.pulse} BPM
                  </span>
                ) : null}
              </div>
              <p className="bp-when">
                {formatWhen(latest.at)} ·{" "}
                {latest.source === "cuff" ? `from ${latest.device || "the cuff"}` : "typed in"}
              </p>
              {latestCategory ? (
                <p className={`bp-advice${latestCategory.id === "crisis" ? " is-danger" : ""}`}>{latestCategory.advice}</p>
              ) : null}
              {latest.irregular ? (
                <p className="bp-note bp-warn">
                  The cuff noticed an irregular heartbeat. If it keeps happening, tell a doctor: it can be a sign of
                  atrial fibrillation.
                </p>
              ) : null}
              {latest.warnings && latest.warnings.some((w) => !/Irregular/.test(w)) ? (
                <p className="bp-note">
                  {latest.warnings.filter((w) => !/Irregular/.test(w)).join(" ")} Measure again for a reliable reading.
                </p>
              ) : null}
            </>
          ) : (
            <p className="bp-when">No readings yet. Connect a cuff or type in a reading below.</p>
          )}
        </div>

        <div className="bp-card">
          <h2 className="bp-subtitle">
            <i className="fab fa-bluetooth-b" aria-hidden="true" /> Bluetooth cuff
          </h2>
          {support === "unsupported" ? (
            <p className="bp-note">
              This browser can't connect to Bluetooth cuffs. Use Chrome or Edge (Android, Windows, Mac or ChromeOS) or
              the Connect app on Android, or type the reading below.
            </p>
          ) : (
            <>
              {support === "off" ? (
                <p className="bp-note bp-warn">Bluetooth looks turned off on this device. Turn it on, then connect.</p>
              ) : null}
              <p className="bp-status">{cuffStatus}</p>
              {cuff.state === "measuring" && cuff.pressure !== null ? (
                <div className="bp-pressure" aria-hidden="true">
                  <div className="bp-pressure-fill" style={{ width: `${Math.min(100, (cuff.pressure / 220) * 100)}%` }} />
                </div>
              ) : null}
              {cuff.problem ? <p className="bp-problem">{cuff.problem}</p> : null}
              <div className="bp-actions">
                {connected ? (
                  <button type="button" className="bp-btn" onClick={disconnect}>
                    <i className="fas fa-times" aria-hidden="true" /> Disconnect
                  </button>
                ) : (
                  <button
                    type="button"
                    className="bp-btn bp-btn-primary"
                    onClick={() => connect(false)}
                    disabled={support === "checking" || cuff.state === "choosing"}
                  >
                    <i className="fab fa-bluetooth-b" aria-hidden="true" /> Connect cuff
                  </button>
                )}
              </div>
              {!connected && support !== "checking" ? (
                <p className="bp-note bp-center">
                  Cuff not in the list?{" "}
                  <button
                    type="button"
                    className="bp-link"
                    onClick={() => connect(true)}
                    disabled={cuff.state === "choosing"}
                  >
                    Show all Bluetooth devices
                  </button>
                </p>
              ) : null}
              <p className="bp-note">
                Works with cuffs that use the standard Bluetooth blood pressure profile, as many home cuffs do. The
                first time, pair the cuff if its manual asks you to (often: hold its Bluetooth button until it blinks).
              </p>
            </>
          )}
        </div>

        <form className="bp-card" onSubmit={saveTyped} noValidate>
          <h2 className="bp-subtitle">
            <i className="fas fa-keyboard" aria-hidden="true" /> Type in a reading
          </h2>
          <div className="bp-fields">
            <label className="bp-field">
              <span>Top number</span>
              <input
                type="number"
                inputMode="numeric"
                placeholder="120"
                value={form.systolic}
                onChange={(e) => setForm((f) => ({ ...f, systolic: e.target.value }))}
                aria-describedby="bp-sys-hint"
              />
              <small id="bp-sys-hint">Systolic, SYS</small>
            </label>
            <label className="bp-field">
              <span>Bottom number</span>
              <input
                type="number"
                inputMode="numeric"
                placeholder="80"
                value={form.diastolic}
                onChange={(e) => setForm((f) => ({ ...f, diastolic: e.target.value }))}
                aria-describedby="bp-dia-hint"
              />
              <small id="bp-dia-hint">Diastolic, DIA</small>
            </label>
            <label className="bp-field">
              <span>Pulse</span>
              <input
                type="number"
                inputMode="numeric"
                placeholder="70"
                value={form.pulse}
                onChange={(e) => setForm((f) => ({ ...f, pulse: e.target.value }))}
                aria-describedby="bp-pulse-hint"
              />
              <small id="bp-pulse-hint">Optional</small>
            </label>
          </div>
          <label className="bp-field bp-field-wide">
            <span>When</span>
            <input
              type="datetime-local"
              value={form.when}
              max={localInputValue(new Date())}
              onChange={(e) => setForm((f) => ({ ...f, when: e.target.value }))}
            />
            <small>Leave empty for now</small>
          </label>
          {formError ? <p className="bp-problem">{formError}</p> : null}
          {savedNote && !formError ? <p className="bp-note">{savedNote}</p> : null}
          <div className="bp-actions">
            <button type="submit" className="bp-btn bp-btn-primary">
              <i className="fas fa-check" aria-hidden="true" /> Save reading
            </button>
          </div>
        </form>

        <div className="bp-card">
          <h2 className="bp-subtitle">Last 7 days</h2>
          {average ? (
            <>
              <div className="bp-average">
                <span className="bp-average-value">
                  {average.systolic}/{average.diastolic}
                </span>
                <span className="bp-unit">mmHg</span>
                <Tag category={average.category} />
              </div>
              <p className="bp-note">
                Average of {average.count} readings{average.pulse ? `, pulse ${average.pulse} BPM` : ""}. Doctors go by
                the average of several readings, not a single one.
              </p>
            </>
          ) : (
            <p className="bp-note">Take at least two readings to see your average.</p>
          )}
        </div>

        <div className="bp-card">
          <h2 className="bp-subtitle">How to measure accurately</h2>
          <ol className="bp-steps">
            <li>For 30 minutes before: no coffee, exercise or smoking. Use the toilet first.</li>
            <li>Sit with your back supported, feet flat on the floor and legs uncrossed. Rest for 5 minutes.</li>
            <li>Put the cuff on your bare upper arm, just above the elbow. Use the right cuff size for your arm.</li>
            <li>Rest your arm on a table so the cuff is at heart level. Don't talk or move while it measures.</li>
            <li>Take two readings a minute apart, in the morning and the evening, at the same times each day.</li>
          </ol>
          <p className="bp-note">
            Readings are only as good as the cuff: use an upper-arm cuff that has been clinically validated (for example,
            listed on validatebp.org). Wrist cuffs and finger devices are less reliable.
          </p>
        </div>

        {readings.length ? (
          <div className="bp-card">
            <div className="bp-history-head">
              <h2 className="bp-subtitle">Readings</h2>
              <div className="bp-history-actions">
                <button type="button" className="bp-link" onClick={download}>
                  Download CSV
                </button>
                <button type="button" className="bp-link" onClick={clearAll}>
                  Clear
                </button>
              </div>
            </div>
            <ul className="bp-history">
              {readings.slice(0, 60).map((item) => {
                const category = classifyBloodPressure(item.systolic, item.diastolic);
                return (
                  <li key={item.id || item.at}>
                    <span className={`bp-dot bp-tone-${category ? category.tone : "ok"}`} aria-hidden="true" />
                    <span className="bp-history-value">
                      {item.systolic}/{item.diastolic}
                      {item.pulse ? <small> · {item.pulse} BPM</small> : null}
                      {item.irregular ? <small className="bp-history-flag"> · irregular</small> : null}
                    </span>
                    <span className="bp-history-time">
                      <i
                        className={item.source === "cuff" ? "fab fa-bluetooth-b" : "fas fa-keyboard"}
                        aria-label={item.source === "cuff" ? "From the cuff" : "Typed in"}
                      />{" "}
                      {formatWhen(item.at)}
                    </span>
                    <button
                      type="button"
                      className="bp-remove"
                      onClick={() => remove(item.id)}
                      aria-label={`Delete ${item.systolic}/${item.diastolic} from ${formatWhen(item.at)}`}
                    >
                      <i className="fas fa-times" aria-hidden="true" />
                    </button>
                  </li>
                );
              })}
            </ul>
          </div>
        ) : null}

        <p className="bp-disclaimer">
          For tracking only. This page doesn't diagnose or treat any condition; talk to a doctor about your readings.
        </p>
      </div>
    </div>
  );
}
