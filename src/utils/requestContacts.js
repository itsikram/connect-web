/**
 * People in the message list because of a pending connect request, sent or
 * received. The server marks their row with
 *   request: { kind: "received" | "sent", at }
 * and tells both sides the moment something changes (connectRelationshipUpdate),
 * with the other one's row, so the list shows it before it has loaded again.
 * Kept in step with the app's src/lib/requestContacts.ts.
 */
const idOf = (value) => String(value?._id || value || "");
const personId = (contact) => idOf(contact?.person?._id);

/** The list after a relationship event; the same list when it changes nothing. */
export function applyRelationshipToContacts(contacts, event, myId) {
  const list = Array.isArray(contacts) ? contacts : [];
  const actor = idOf(event?.actorId);
  const target = idOf(event?.targetId);
  const me = idOf(myId);
  if (!me || (actor !== me && target !== me)) return contacts;
  const other = actor === me ? target : actor;
  const current = list.find((contact) => personId(contact) === other);
  const others = () => list.filter((contact) => contact !== current);

  if (event.status === "incoming") {
    const contact = event.contact;
    if (personId(contact) !== other || (current && !current.request)) return contacts;
    return [{ ...contact, messages: current?.messages?.length ? current.messages : contact.messages || [] }, ...others()];
  }
  if (event.status === "connects") {
    if (!current?.request) return contacts;
    const { request, ...connected } = current;
    // Just accepted: stays where it is, although it has no message yet.
    return list.map((contact) => (contact === current ? { ...connected, connectedAt: new Date().toISOString() } : contact));
  }
  // Declined, taken back or disconnected.
  if (event.status === "none") return current ? others() : contacts;
  return contacts;
}

/** Where a row stands in the list: its last message or, without one, the request. */
export const contactTime = (contact) =>
  new Date(contact?.messages?.[0]?.timestamp || contact?.request?.at || contact?.connectedAt || 0).getTime() || 0;

export const requestText = (contact) => {
  if (!contact?.request || contact.messages?.length) return "";
  return contact.request.kind === "received" ? "Wants to connect" : "Connect request sent";
};
