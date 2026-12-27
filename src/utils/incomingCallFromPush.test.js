// A call in the address of the page: only a notification that was really
// tapped may answer or reject it. Anybody can send somebody a link.
import { fetchCallState } from "./callState";

jest.mock("./callState", () => ({ fetchCallState: jest.fn() }));
const mockPost = jest.fn();
jest.mock("../api/api", () => ({ __esModule: true, default: { post: (...args) => mockPost(...args) } }));

const TICKET = "/__call-ticket";
const store = new Map();
const events = [];
const listen = (name) => window.addEventListener(name, (event) => events.push([name, event.detail]));
listen("incomingCallFromPush");
listen("rejectCallFromPush");

const leaveTicket = (about) =>
  store.set(TICKET, { json: async () => ({ ticket: "t1", at: Date.now(), channelName: "room", ...about }) });

const openPage = async (query) => {
  window.history.replaceState({}, "", `/message/cat?incoming_call=1&callerId=cat&channelName=room&isAudio=true&callerName=Boss&${query}`);
  let bridge;
  jest.isolateModules(() => { bridge = require("./incomingCallFromPush"); });
  const stop = bridge.initIncomingCallPushBridge();
  await new Promise((resolve) => setTimeout(resolve, 20));
  stop();
  return bridge;
};

beforeEach(() => {
  store.clear();
  events.length = 0;
  sessionStorage.clear();
  fetchCallState.mockResolvedValue("unknown");
  mockPost.mockResolvedValue({ data: {} });
  global.caches = { open: async () => ({ match: async (key) => store.get(key), delete: async (key) => store.delete(key) }) };
});
afterAll(() => { delete global.caches; });

it("answers when Accept was pressed on the notification, once", async () => {
  leaveTicket();
  await openPage("call_action=accept&call_ticket=t1&tab=2");
  expect(events).toEqual([["incomingCallFromPush", expect.objectContaining({ from: "cat", channelName: "room", autoAccept: true, callerName: "Boss" })]]);
  expect(window.location.search).toBe("?tab=2");
  expect(store.size).toBe(0);

  sessionStorage.clear();
  await openPage("call_action=accept&call_ticket=t1"); // the same address again, from the history
  expect(events).toHaveLength(1);
});

it("rejects when Reject was pressed on the notification", async () => {
  leaveTicket();
  await openPage("call_action=reject&call_ticket=t1");
  expect(events[0][0]).toBe("rejectCallFromPush");
  expect(mockPost).toHaveBeenCalledWith("/notification/call/reject-push", expect.objectContaining({ channelName: "room" }));
});

it.each([
  ["no ticket", "call_action=accept", null],
  ["an invented ticket", "call_action=accept&call_ticket=x", {}],
  ["the ticket of another call", "call_action=accept&call_ticket=t1", { channelName: "another room" }],
  ["an old ticket", "call_action=accept&call_ticket=t1", { at: Date.now() - 6 * 60 * 1000 }],
])("a link with %s can only ring, and only for a call that is ringing", async (_, query, ticket) => {
  if (ticket) leaveTicket(ticket);
  await openPage(query);
  await openPage(query.replace("accept", "reject"));
  expect(events).toEqual([]);
  expect(mockPost).not.toHaveBeenCalled();

  fetchCallState.mockResolvedValue("ringing");
  await openPage(query);
  // It rings under no name: the one in the link can be anything.
  expect(events).toEqual([["incomingCallFromPush", expect.objectContaining({ autoAccept: false, callerName: "Someone" })]]);
});
