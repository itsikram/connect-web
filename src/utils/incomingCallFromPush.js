/**
 * Bridge Web Push → in-app incoming call UI for iOS Home Screen / PWA.
 * Dispatches:
 *  - `incomingCallFromPush` (optional autoAccept)
 *  - `rejectCallFromPush`
 */

import { takeCallTicket } from "./accountWorker";
import { fetchCallState } from "./callState";

const RECENT_KEY = "__connect_recent_call_push";
const DEDUPE_MS = 8000;

// A notification can open the page: the call then arrives before the call
// components have loaded. It waits here until one of them takes it.
const PENDING_MS = 60 * 1000;
let pending = null; // { payload, at }

/** The call waiting for the "audio" or "video" call component, once. */
export function takePendingIncomingCall(kind) {
  if (!pending) return null;
  const { payload, at } = pending;
  if (Date.now() - at > PENDING_MS) {
    pending = null;
    return null;
  }
  if (payload.isAudio !== (kind === "audio")) return null;
  pending = null;
  return payload;
}

export function tryFocusCurrentTab() {
  if (typeof window === "undefined") return false;

  try {
    // Try a few focus strategies
    if (typeof window.focus === 'function') {
      try { window.focus(); } catch (_) {}
    }
    try { window.top && window.top.focus && window.top.focus(); } catch (_) {}
    try { window.parent && window.parent.focus && window.parent.focus(); } catch (_) {}

    // Some browsers require a little delay for focus to take effect
    // Do a micro-delay and then assess visibility
    // Note: this function returns quickly — callers should not depend on synchronous focus success
  } catch (_) {}

  try {
    return (
      document.visibilityState === "visible" || document.hasFocus?.() === true
    );
  } catch (_) {
    return false;
  }
}

function normalizePayload(raw = {}) {
  const isAudio =
    raw.isAudio === true ||
    raw.isAudio === "true" ||
    raw.isAudio === 1 ||
    raw.isAudio === "1";
  return {
    type: "incoming_call",
    isAudio,
    from: String(raw.callerId || raw.from || ""),
    channelName: raw.channelName || "",
    callerName: raw.callerName || "Someone",
    callerProfilePic: raw.callerProfilePic || "",
    autoAccept:
      raw.autoAccept === true ||
      raw.autoAccept === "true" ||
      raw.autoAccept === "1",
  };
}

function shouldAccept(payload) {
  if (!payload.from || !payload.channelName) return false;
  const key = `${payload.from}:${payload.channelName}:${payload.isAudio ? "a" : "v"}:${payload.autoAccept ? "accept" : "ring"}`;
  const now = Date.now();
  try {
    const prev = JSON.parse(sessionStorage.getItem(RECENT_KEY) || "{}");
    if (prev.key === key && now - (prev.at || 0) < DEDUPE_MS) return false;
    sessionStorage.setItem(RECENT_KEY, JSON.stringify({ key, at: now }));
  } catch (_) {}
  return true;
}

async function rejectViaApi(payload) {
  try {
    const { default: api } = await import("../api/api");
    await api.post("/notification/call/reject-push", {
      callerId: payload.from,
      channelName: payload.channelName,
      isAudio: payload.isAudio ? "true" : "false",
      pushToken: "", // declined on a website: every phone stops ringing
    });
  } catch (err) {
    console.warn("rejectViaApi failed:", err?.message || err);
  }
}

export function dispatchIncomingCallFromPush(raw, options = {}) {
  const action = options.action || raw.call_action || raw.callAction || "";
  const payload = normalizePayload(raw);

  if (action === "reject" || action === "reject_call") {
    pending = null;
    window.dispatchEvent(
      new CustomEvent("rejectCallFromPush", { detail: payload }),
    );
    // Ensure caller is notified even if call UI is not mounted yet
    rejectViaApi(payload);
    return true;
  }

  if (action === "accept" || action === "accept_call") {
    payload.autoAccept = true;
  }

  if (!shouldAccept(payload)) return false;
  tryFocusCurrentTab();
  // The call component of this kind marks the event as taken.
  const untaken = window.dispatchEvent(
    new CustomEvent("incomingCallFromPush", { detail: payload, cancelable: true }),
  );
  pending = untaken ? { payload, at: Date.now() } : null;
  return true;
}

const CALL_PARAMS = ["incoming_call", "channelName", "isAudio", "callerId", "callerName", "call_action"];

/**
 * The call in the address of this page (a notification opened it). Anybody can
 * send somebody such an address, and an answered call sends camera and
 * microphone: a press on Accept or Reject only counts with the ticket of the
 * service worker. Any other address can at most ring, and only for a call that
 * the server knows to be ringing here.
 */
async function takeCallFromAddress() {
  const { searchParams } = new URL(window.location.href);
  if (searchParams.get("incoming_call") !== "1") return;
  const call = {
    callerId: searchParams.get("callerId"),
    channelName: searchParams.get("channelName"),
    isAudio: searchParams.get("isAudio"),
    callerName: searchParams.get("callerName"),
  };
  const action = searchParams.get("call_action") || "";
  const ticket = takeCallTicket().catch(() => null); // takes its own number out of the address
  const url = new URL(window.location.href);
  CALL_PARAMS.forEach((name) => url.searchParams.delete(name));
  window.history.replaceState({}, "", `${url.pathname}${url.search}${url.hash}`);

  if (call.channelName && (await ticket) === call.channelName) {
    dispatchIncomingCallFromPush(call, { action });
  } else if ((await fetchCallState(call)) === "ringing") {
    dispatchIncomingCallFromPush({ ...call, callerName: "" });
  }
}

export function initIncomingCallPushBridge() {
  if (typeof window === "undefined") return () => {};

  const onSwMessage = (event) => {
    const msg = event.data || {};
    if (msg.type === "INCOMING_CALL_ACTION" || msg.type === "INCOMING_CALL_PUSH") {
      // This page takes the call: the worker needn't open its address, which
      // would load the page again and end the call that was just answered.
      event.ports?.[0]?.postMessage({ ok: true });
    }
    if (msg.type === "INCOMING_CALL_ACTION" && msg.data) {
      dispatchIncomingCallFromPush(msg.data, { action: msg.action });
      return;
    }
    if (msg.type === "INCOMING_CALL_PUSH" && msg.data) {
      dispatchIncomingCallFromPush(msg.data);
    }
  };

  if (navigator.serviceWorker) {
    navigator.serviceWorker.addEventListener("message", onSwMessage);
  }

  takeCallFromAddress().catch(() => {});

  return () => {
    if (navigator.serviceWorker) {
      navigator.serviceWorker.removeEventListener("message", onSwMessage);
    }
  };
}
