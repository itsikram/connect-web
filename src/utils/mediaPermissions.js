// Browser permissions Connect uses (microphone, camera, notifications,
// location): their current state, asking for them, and saying in plain words
// why a microphone or camera did not start. Calls and voice typing used to
// answer every failure with "allow microphone access", even when access was
// allowed and the real problem was another app holding the microphone, the
// computer's privacy settings, a missing device or the speech service.

export const PERMISSIONS_PAGE = "/settings/permissions";

const isBrowser = typeof window !== "undefined";

const KIND_LABEL = {
  microphone: "microphone",
  camera: "camera",
  both: "camera and microphone",
};

/** 'granted' | 'denied' | 'prompt' | 'unknown' (can't tell) | 'unsupported' */
export async function queryPermission(name) {
  if (!isBrowser) return "unsupported";
  if (name === "notifications") {
    if (!("Notification" in window)) return "unsupported";
    const value = window.Notification.permission;
    return value === "default" ? "prompt" : value;
  }
  if (name === "geolocation" && !navigator.geolocation) return "unsupported";
  if ((name === "microphone" || name === "camera") && !navigator.mediaDevices?.getUserMedia) {
    return "unsupported";
  }
  try {
    const status = await navigator.permissions.query({ name });
    return status.state;
  } catch {
    // Firefox and older Safari cannot report microphone/camera permission.
    return "unknown";
  }
}

/** Calls onChange(state) when the browser's permission changes; returns unsubscribe. */
export function watchPermission(name, onChange) {
  let status = null;
  let cancelled = false;
  const handler = () => onChange(status?.state);
  if (isBrowser && navigator.permissions?.query && name !== "notifications") {
    navigator.permissions
      .query({ name })
      .then((result) => {
        if (cancelled) return;
        status = result;
        result.addEventListener?.("change", handler);
      })
      .catch(() => {});
  }
  return () => {
    cancelled = true;
    status?.removeEventListener?.("change", handler);
  };
}

const errorText = (error) =>
  `${error?.name || ""} ${error?.code || ""} ${error?.message || (typeof error === "string" ? error : "")}`;

/**
 * Why a microphone / camera (or voice typing) did not start.
 * kind: 'microphone' | 'camera' | 'both'.
 * Returns { reason, title, message }; reason is one of blocked,
 * system-blocked, busy, not-found, insecure, speech-service, unknown.
 */
export function describeMediaError(error, kind = "microphone") {
  const label = KIND_LABEL[kind] || KIND_LABEL.microphone;
  const Label = label.charAt(0).toUpperCase() + label.slice(1);
  const text = errorText(error);

  if (isBrowser && (!window.isSecureContext || !navigator.mediaDevices?.getUserMedia)) {
    return {
      reason: "insecure",
      title: `${Label} not available here`,
      message: `This browser does not allow the ${label} on this page. Open Connect at its https:// address in an up-to-date Chrome, Edge, Safari or Firefox.`,
    };
  }
  if (/denied by system|system denied|NotAllowedError: Permission denied by system/i.test(text)) {
    return {
      reason: "system-blocked",
      title: `Your computer is blocking the ${label}`,
      message: `Your device's privacy settings stop the browser from using the ${label}. Windows: Settings → Privacy & security → ${Label === "Camera" ? "Camera" : "Microphone"} → allow access for your browser. Mac: System Settings → Privacy & Security → ${Label === "Camera" ? "Camera" : "Microphone"} → turn your browser on. Then reload Connect.`,
    };
  }
  if (/NotAllowed|PERMISSION_DENIED|not-allowed|service-not-allowed|SecurityError/i.test(text)) {
    return {
      reason: "blocked",
      title: `${Label} is blocked for Connect`,
      message: `Connect is not allowed to use your ${label}. Click the lock or settings icon left of the address bar → Site settings → ${Label === "Camera" ? "Camera" : "Microphone"} → Allow, then try again. On iPhone: Settings → Safari (or Apps → Safari) → ${Label === "Camera" ? "Camera" : "Microphone"} → Allow.`,
    };
  }
  if (/NotFound|DEVICE_NOT_FOUND|Requested device not found|OverconstrainedError|audio-capture/i.test(text)) {
    return {
      reason: "not-found",
      title: `No ${label} found`,
      message: `No working ${label} was found, or it could not be opened. Plug one in (or turn it on), check it is selected in your computer's sound or camera settings and that no other app is using it, then try again.`,
    };
  }
  if (/NotReadable|NOT_READABLE|TrackStartError|Could not start (audio|video) source|AbortError/i.test(text)) {
    return {
      reason: "busy",
      title: `${Label} is in use`,
      message: `Your ${label} is allowed, but it is being used by another app or browser tab (Zoom, Teams, another call…) or stopped responding. Close the other app or tab and try again.`,
    };
  }
  if (/network|speech-start-timeout|speech server|WebSocket|Unauthorized/i.test(text)) {
    return {
      reason: "speech-service",
      title: "Voice typing could not connect",
      message: "Your microphone is fine, but the speech service could not be reached. Check your internet connection and try again.",
    };
  }
  return {
    reason: "unknown",
    title: `Could not start the ${label}`,
    message: `The ${label} did not start${error?.message ? ` (${error.message})` : ""}. Check it in Settings → Permissions and try again.`,
  };
}

/**
 * describeMediaError, double-checked with the browser's permission state: an
 * unexplained failure while the permission is denied is a block.
 */
export async function explainMediaFailure(error, kind = "microphone") {
  const problem = describeMediaError(error, kind);
  if (problem.reason !== "unknown" && problem.reason !== "speech-service") return problem;
  const names = kind === "both" ? ["camera", "microphone"] : [kind];
  const states = await Promise.all(names.map(queryPermission));
  if (states.includes("denied")) return describeMediaError({ name: "NotAllowedError" }, kind);
  return problem;
}

/** Opens the Permissions page without reloading (React Router follows popstate). */
export function openPermissionsPage() {
  if (!isBrowser) return;
  if (window.location.pathname === PERMISSIONS_PAGE) return;
  window.history.pushState({}, "", PERMISSIONS_PAGE);
  window.dispatchEvent(new PopStateEvent("popstate", { state: {} }));
}

/** Tells the user what went wrong and offers the Permissions page. */
export async function reportMediaFailure(error, kind = "microphone") {
  const problem = await explainMediaFailure(error, kind);
  if (!isBrowser) return problem;
  const offerPage = problem.reason !== "speech-service";
  const text = `${problem.title}\n\n${problem.message}`;
  if (offerPage) {
    if (window.confirm(`${text}\n\nOpen Settings → Permissions to check?`)) openPermissionsPage();
  } else {
    window.alert(text);
  }
  return problem;
}

/** Asks for the microphone / camera; the devices are released straight away. */
export async function requestMediaAccess(kind = "microphone") {
  if (!isBrowser || !navigator.mediaDevices?.getUserMedia) {
    return { ok: false, problem: describeMediaError(null, kind) };
  }
  try {
    const stream = await navigator.mediaDevices.getUserMedia({
      audio: kind !== "camera",
      video: kind !== "microphone",
    });
    stream.getTracks().forEach((track) => track.stop());
    return { ok: true };
  } catch (error) {
    return { ok: false, error, problem: await explainMediaFailure(error, kind) };
  }
}

/** True when the error means the device can't be used at all (not a passing glitch). */
export const isMediaAccessProblem = (error) =>
  ["blocked", "system-blocked", "busy", "not-found", "insecure"].includes(
    describeMediaError(error).reason,
  );
