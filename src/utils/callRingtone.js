// How long an incoming call rings here at most. Matches the server's ring
// timeout (CALL_RING_TIMEOUT_MS, 60 s), which ends the call for both sides;
// this is only the backstop if that event never arrives. It was 30 s, so the
// call kept ringing on the caller's side (and on the phone) for another 30 s
// while this screen sat silent.
export const CALL_RING_DURATION_MS = 60 * 1000;
