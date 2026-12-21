import { applyRelationshipToContacts, contactTime, requestText } from "./requestContacts";
import { mergeContactsPreferNewer } from "./optimisticMessage";

const row = (id, extra = {}) => ({ person: { _id: id, fullName: id }, messages: [], ...extra });
const asks = (id, kind = "received") => row(id, { request: { kind, at: "2026-12-21T12:00:00Z" } });
const ids = (list) => list.map((contact) => contact.person._id + (contact.request ? `:${contact.request.kind}` : ""));

test("a request puts the other one on top, for both sides", () => {
  const list = [row("cleo")];
  const event = { actorId: "ana", targetId: "ben", status: "incoming" };
  expect(ids(applyRelationshipToContacts(list, { ...event, contact: asks("ana") }, "ben"))).toEqual(["ana:received", "cleo"]);
  expect(ids(applyRelationshipToContacts(list, { ...event, contact: asks("ben", "sent") }, "ana"))).toEqual(["ben:sent", "cleo"]);
  // Twice is still one row.
  const once = applyRelationshipToContacts(list, { ...event, contact: asks("ana") }, "ben");
  expect(ids(applyRelationshipToContacts(once, { ...event, contact: asks("ana") }, "ben"))).toEqual(["ana:received", "cleo"]);
});

test("accepted keeps the row as a contact, declined or taken back removes it", () => {
  const list = [asks("ana"), row("cleo")];
  const accepted = applyRelationshipToContacts(list, { actorId: "ben", targetId: "ana", status: "connects" }, "ben");
  expect(ids(accepted)).toEqual(["ana", "cleo"]);
  expect(contactTime(accepted[0])).toBeGreaterThan(0);
  // The list from the server does not move them down again.
  expect(contactTime(mergeContactsPreferNewer([row("ana")], accepted)[0])).toBeGreaterThan(0);
  expect(ids(applyRelationshipToContacts(list, { actorId: "ana", targetId: "ben", status: "none" }, "ben"))).toEqual(["cleo"]);
});

test("nothing changes for events that are not about this list", () => {
  const list = [row("ana")];
  const same = (event, me = "ben") => expect(applyRelationshipToContacts(list, event, me)).toBe(list);
  same({ actorId: "x", targetId: "y", status: "none" });
  same({ actorId: "ana", targetId: "ben", status: "incoming", contact: asks("ana") }); // connected already
  same({ actorId: "zoe", targetId: "ben", status: "incoming" }); // an older server: no row to show
  same({ actorId: "zoe", targetId: "ben", status: "incoming", contact: asks("cleo") });
  same({ actorId: "ana", targetId: "ben", status: "updated" });
  same({ actorId: "ana", targetId: "ben", status: "none" }, "");
});

test("what the row says, until there is a message", () => {
  expect(requestText(asks("ana"))).toBe("Wants to connect");
  expect(requestText(asks("ana", "sent"))).toBe("Connect request sent");
  expect(requestText({ ...asks("ana"), messages: [{ message: "hi" }] })).toBe("");
  expect(requestText(row("ana"))).toBe("");
});
