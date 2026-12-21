import { inviteAction } from "./walkieAutoJoin";

const free = { from: "x", autoJoin: true, sessionPeerId: null, callBusy: false, micBusy: false, canPlaySound: true, locked: false };

test("joins by itself only for someone joined with before, when nothing else is in the way", () => {
  expect(inviteAction(free)).toBe("join");
  expect(inviteAction({ ...free, autoJoin: false })).toBe("ask");
  expect(inviteAction({ ...free, autoJoin: undefined })).toBe("ask"); // an older server
});

test("a call always wins", () => {
  expect(inviteAction({ ...free, callBusy: true })).toBe("decline");
  expect(inviteAction({ ...free, autoJoin: false, callBusy: true })).toBe("decline");
});

test("never into a recording, a locked app, a page that may not play sound, or another session", () => {
  expect(inviteAction({ ...free, micBusy: true })).toBe("ask");
  expect(inviteAction({ ...free, locked: true })).toBe("ask");
  expect(inviteAction({ ...free, canPlaySound: false })).toBe("ask");
  expect(inviteAction({ ...free, sessionPeerId: "someone-else" })).toBe("ask");
});

test("an invite from the person already in the session is ignored", () => {
  expect(inviteAction({ ...free, sessionPeerId: "x" })).toBe("ignore");
  expect(inviteAction({ ...free, sessionPeerId: "x", callBusy: true })).toBe("ignore");
});
