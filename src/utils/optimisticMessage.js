import { applySeen, withKnownStatus } from "./messageStatus";

export const CHAT_MESSAGE_EVENT = "connect_chat_message";

export function idOf(value) {
  if (value == null || value === "") return "";
  if (typeof value === "object") {
    if (value._id != null && value._id !== value) return idOf(value._id);
    if (typeof value.toHexString === "function") return value.toHexString();
    const asString = typeof value.toString === "function" ? value.toString() : "";
    if (asString && asString !== "[object Object]") return asString;
    return "";
  }
  return String(value);
}

const timeOf = (message) => {
  const ts = new Date(message?.timestamp || message?.createdAt || 0).getTime();
  return Number.isFinite(ts) ? ts : 0;
};

const editedTimeOf = (message) => {
  const ts = new Date(message?.editedAt || 0).getTime();
  return Number.isFinite(ts) ? ts : 0;
};

// A server copy can predate an edit this device already shows (a cached
// response, or a request that raced the `messageEdited` event): keep the
// newer edit instead of flashing the old text back.
function withNewerEdit(fresh, local) {
  if (!fresh || !local || local.isOptimistic) return fresh;
  if (editedTimeOf(local) <= editedTimeOf(fresh)) return fresh;
  return {
    ...fresh,
    message: local.message,
    isEdited: true,
    editedAt: local.editedAt,
  };
}

// Normalise a `messageEdited` socket payload (or an edited message returned
// by POST /message/edit) into the fields an edit changes.
export function toMessageEdit(edit) {
  if (!edit || typeof edit !== "object") return null;
  const id = idOf(edit.messageId || edit._id);
  if (!id || typeof edit.message !== "string") return null;
  return {
    id,
    message: edit.message,
    isEdited: edit.isEdited === undefined ? true : Boolean(edit.isEdited),
    hasEditedAt: Object.prototype.hasOwnProperty.call(edit, "editedAt"),
    editedAt: edit.editedAt ?? null,
    // An unlocked secure message comes as an edit that also says what kind of
    // message it is from now on.
    kind: edit.messageType ? { messageType: edit.messageType, attachment: edit.attachment ?? null } : null,
  };
}

// The edited message gets the new text and "edited" flag, and replies that
// quote it show the new text. Returns the same array when nothing changed.
export function applyMessageEdit(messages, editPayload) {
  const list = Array.isArray(messages) ? messages : [];
  const edit = toMessageEdit(editPayload);
  if (!edit) return list;
  let changed = false;
  const newKind = (msg) => edit.kind && msg.messageType !== edit.kind.messageType;
  const next = list.map((msg) => {
    if (!msg) return msg;
    if (idOf(msg._id) === edit.id) {
      const editedAt = edit.hasEditedAt ? edit.editedAt : msg.editedAt ?? null;
      if (
        msg.message === edit.message &&
        Boolean(msg.isEdited) === edit.isEdited &&
        String(msg.editedAt ?? "") === String(editedAt ?? "") &&
        !newKind(msg)
      ) {
        return msg;
      }
      changed = true;
      return {
        ...msg,
        ...(newKind(msg) ? { ...edit.kind, secure: undefined } : {}),
        message: edit.message,
        isEdited: edit.isEdited,
        editedAt,
      };
    }
    const parent = msg.parent;
    if (
      parent &&
      typeof parent === "object" &&
      idOf(parent._id) === edit.id &&
      (parent.message !== edit.message || newKind(parent))
    ) {
      changed = true;
      return { ...msg, parent: { ...parent, ...edit.kind, message: edit.message } };
    }
    return msg;
  });
  return changed ? next : list;
}

// Same edit applied to chat-list contacts ({ person, messages }), in place:
// an edit never moves a conversation up the list.
export function applyMessageEditToContacts(contacts, editPayload) {
  if (!Array.isArray(contacts)) return contacts;
  let changed = false;
  const next = contacts.map((contact) => {
    if (!contact || !Array.isArray(contact.messages)) return contact;
    const messages = applyMessageEdit(contact.messages, editPayload);
    if (messages === contact.messages) return contact;
    changed = true;
    return { ...contact, messages };
  });
  return changed ? next : contacts;
}

// What happened to a secure message (`secureMessageOpened`, or on this
// device): "opened", "expired", or "sealed" again because the receiver kept it
// to see later. Only this state is stored, never the content.
export function applySecureState(messages, { messageId, state = "opened", openedAt, expiresAt } = {}) {
  const id = idOf(messageId);
  return (Array.isArray(messages) ? messages : []).map((msg) => {
    if (!id || idOf(msg?._id) !== id) return msg;
    const secure =
      state === "sealed"
        ? { state, openedAt: null, expiresAt, kept: true }
        : { ...(msg.secure || {}), state, openedAt: openedAt || msg.secure?.openedAt || null };
    return { ...msg, secure };
  });
}

// Edit/save rules shared by every chat surface (mirrors the server): my own,
// confirmed, plain text messages that have text.
export function canEditMessage(msg, myId) {
  if (!msg || msg.isOptimistic || msg.sendFailed) return false;
  if (!idOf(msg._id) || String(msg._id).startsWith("temp-")) return false;
  if (!idOf(myId) || idOf(msg.senderId) !== idOf(myId)) return false;
  if ((msg.messageType || "text") !== "text") return false;
  return typeof msg.message === "string" && msg.message.trim().length > 0;
}

// Stable React key: the tempId survives the optimistic -> confirmed swap, so
// the bubble is not re-mounted (no flicker) when the server confirms it.
export function messageKey(message) {
  return String(message?.tempId || idOf(message?._id) || "");
}

// Confirmed messages in server-time order, then still-pending (optimistic /
// failed) ones in the order they were sent. Pending messages carry the
// device clock, which can be off, so they never sort into the confirmed
// history. Duplicates (same _id or tempId) keep the last copy.
export function sortMessages(messages) {
  const list = Array.isArray(messages) ? messages.filter(Boolean) : [];
  const slots = [];
  const slotByKey = new Map();
  list.forEach((message) => {
    const keys = [];
    const id = idOf(message._id);
    if (id) keys.push(`id:${id}`);
    if (message.tempId) keys.push(`temp:${message.tempId}`);
    const slot = keys.map((key) => slotByKey.get(key)).find((s) => s != null);
    if (slot == null) {
      slots.push(message);
      keys.forEach((key) => slotByKey.set(key, slots.length - 1));
      return;
    }
    // A confirmed copy always wins over a pending one.
    if (slots[slot].isOptimistic || !message.isOptimistic) slots[slot] = message;
    keys.forEach((key) => slotByKey.set(key, slot));
  });
  const confirmed = [];
  const pending = [];
  slots.forEach((message, index) => {
    (message.isOptimistic ? pending : confirmed).push({ message, index });
  });
  confirmed.sort(
    (a, b) =>
      timeOf(a.message) - timeOf(b.message) ||
      idOf(a.message._id).localeCompare(idOf(b.message._id)) ||
      a.index - b.index,
  );
  pending.sort((a, b) => a.index - b.index);
  return [...confirmed, ...pending].map(({ message }) => message);
}

// Reconcile the list on screen with a fresh "latest page" from the server.
//   knownIds  ids that were on screen (or in cache) before the request; a
//             known message missing from the snapshot was deleted, unless it
//             is older than the snapshot window and `keepOlder` is set
//             (an older page the user scrolled up to load).
//   Anything not known arrived live while the request was in flight: keep it.
export function reconcileWithSnapshot(
  snapshot,
  current,
  { knownIds, keepOlder = false, hasMore = true } = {},
) {
  const localById = new Map();
  (Array.isArray(current) ? current : []).forEach((msg) => {
    const id = msg && !msg.isOptimistic ? idOf(msg._id) : "";
    if (id) localById.set(id, msg);
  });
  const hist = sortMessages(snapshot).map((msg) => {
    const local = localById.get(idOf(msg._id));
    // Keep a newer edit and a newer delivered / seen status from this tab.
    return withKnownStatus(withNewerEdit(msg, local), local || null);
  });
  const known = knownIds instanceof Set ? knownIds : new Set();
  const histIds = new Set(hist.map((m) => idOf(m._id)).filter(Boolean));
  const confirmedHist = hist.filter((m) => !m.isOptimistic);
  const oldestTs = confirmedHist.length ? timeOf(confirmedHist[0]) : 0;
  const newestTs = confirmedHist.length
    ? timeOf(confirmedHist[confirmedHist.length - 1])
    : 0;

  const extras = (Array.isArray(current) ? current : []).filter((msg) => {
    if (!msg) return false;
    if (msg.isOptimistic) {
      // Already confirmed in the snapshot (same tempId) -> drop the pending copy.
      return !hist.some((h) => msg.tempId && h.tempId === msg.tempId);
    }
    const id = idOf(msg._id);
    if (!id || histIds.has(id)) return false;
    if (!known.has(id)) return true;
    const ts = timeOf(msg);
    if (hist.length === 0) return false;
    if (ts > newestTs) return true;
    return keepOlder && hasMore && ts < oldestTs;
  });

  return sortMessages([...hist, ...extras]);
}

// Older page loaded by scrolling up: prepend without duplicating anything.
export function prependOlderMessages(older, current) {
  return sortMessages([
    ...(Array.isArray(older) ? older : []),
    ...(Array.isArray(current) ? current : []),
  ]);
}

export function emitChatMessage(updatedMessage, meta = {}) {
  if (typeof window === "undefined" || !updatedMessage) return;
  window.dispatchEvent(
    new CustomEvent(CHAT_MESSAGE_EVENT, {
      detail: { updatedMessage, ...meta },
    }),
  );
}

export function otherContactId(message, myId) {
  if (!message) return "";
  const me = idOf(myId);
  const sender = idOf(message.senderId);
  const receiver = idOf(message.receiverId);
  if (sender && sender === me) return receiver;
  if (receiver && receiver === me) return sender;
  return sender || receiver;
}

export function upsertConfirmedMessage(prev, confirmed, tempId) {
  const list = Array.isArray(prev) ? prev.filter(Boolean) : [];
  if (!confirmed || !confirmed._id) return list;

  const confirmedId = idOf(confirmed._id);
  const matchTemp = tempId || confirmed.tempId || null;
  // The same message may already be here with a newer status (delivered /
  // seen arrived first); status never goes backwards.
  const previous = list.find((msg) => idOf(msg._id) === confirmedId) || null;

  const withoutDupes = list.filter((msg) => {
    if (matchTemp && (msg.tempId === matchTemp || msg._id === matchTemp)) {
      return false;
    }
    if (idOf(msg._id) === confirmedId) {
      return false;
    }
    if (
      msg.isOptimistic &&
      idOf(msg.senderId) === idOf(confirmed.senderId) &&
      msg.message === confirmed.message
    ) {
      const dt = Math.abs(
        new Date(msg.timestamp) - new Date(confirmed.timestamp),
      );
      if (Number.isFinite(dt) && dt < 15000) return false;
    }
    return true;
  });

  return sortMessages([
    ...withoutDupes,
    withKnownStatus(
      { ...confirmed, isOptimistic: false, sendFailed: false },
      previous,
    ),
  ]);
}

export function isConversationMessage(msg, userId, connectId) {
  if (!msg) return false;
  const sender = idOf(msg.senderId);
  const receiver = idOf(msg.receiverId);
  const connect = idOf(connectId);
  const me = idOf(userId);
  if (!connect) return false;
  if (!me) return sender === connect || receiver === connect;
  return (
    (sender === me && receiver === connect) ||
    (sender === connect && receiver === me)
  );
}

// Apply a `seenMessage` / `messageSeen` socket payload to a conversation's
// message list. Seen events for other conversations are ignored, and only
// messages up to (and including) the seen one are marked — previously any
// seen event anywhere marked every message I had sent as seen.
export function applySeenToMessages(prev, data, userId, connectId) {
  const list = Array.isArray(prev) ? prev : [];
  if (!idOf(data?.messageId || data?._id) && !data?.messageIds?.length) return list;
  if (
    data?.senderId &&
    data?.receiverId &&
    !isConversationMessage(data, userId, connectId)
  ) {
    return list;
  }
  return applySeen(list, data);
}

export function mergeHistoryWithLive(history, live) {
  const liveList = Array.isArray(live) ? live.filter(Boolean) : [];
  const liveById = new Map(liveList.map((m) => [idOf(m._id), m]));
  // A fresher delivered / seen status from live events is kept.
  const hist = (Array.isArray(history) ? history.filter(Boolean) : []).map(
    (m) => withKnownStatus(m, liveById.get(idOf(m._id)) || null),
  );
  const histIds = new Set(hist.map((m) => idOf(m._id)).filter(Boolean));

  const extras = liveList.filter((msg) => {
    if (msg.isOptimistic) {
      const alreadyInHistory = hist.some(
        (h) =>
          idOf(h.senderId) === idOf(msg.senderId) &&
          h.message === msg.message &&
          Math.abs(new Date(h.timestamp) - new Date(msg.timestamp)) < 15000,
      );
      return !alreadyInHistory;
    }
    const id = idOf(msg._id);
    return id && !histIds.has(id);
  });

  return sortMessages([...hist, ...extras]);
}

// Replace locally cached history with a fresh server snapshot while keeping
// optimistic/socket messages that arrived during the request. A cached
// message missing from the snapshot is only dropped when it falls inside the
// time range the snapshot covers (i.e. it was deleted); anything newer than
// the snapshot's latest message means the snapshot is behind, so keep it.
export function mergeInitialHistory(history, prev, cachedIds) {
  return reconcileWithSnapshot(history, prev, { knownIds: cachedIds });
}

export function applyLastMessageToContacts(contacts, message, myId) {
  if (!message || !Array.isArray(contacts)) return { contacts, found: false };
  const contactId = otherContactId(message, myId);
  if (!contactId) return { contacts, found: false };

  const idx = contacts.findIndex((c) => idOf(c?.person?._id) === contactId);
  if (idx === -1) return { contacts, found: false };

  const current = contacts[idx];
  const existing = current.messages || [];
  const msgId = idOf(message._id);
  const tempId = message.tempId;
  const previous = msgId ? existing.find((m) => m && idOf(m._id) === msgId) : null;
  const incoming = withKnownStatus(message, previous || null);
  const filtered = existing.filter((m) => {
    if (!m) return false;
    if (msgId && idOf(m._id) === msgId) return false;
    if (tempId && (m.tempId === tempId || m._id === tempId)) return false;
    return true;
  });

  const updated = {
    ...current,
    messages: [incoming, ...filtered],
  };
  const next = contacts.slice();
  next.splice(idx, 1);
  return { contacts: [updated, ...next], found: true };
}

export function mergeContactsPreferNewer(serverContacts, localContacts) {
  if (!Array.isArray(serverContacts)) return localContacts || [];
  const localMap = new Map(
    (localContacts || []).map((c) => [idOf(c?.person?._id), c]),
  );

  return serverContacts.map((fromServer) => {
    const id = idOf(fromServer?.person?._id);
    const local = localMap.get(id);
    // Someone just accepted keeps their place (utils/requestContacts.js).
    const server =
      local?.connectedAt && !fromServer.request ? { ...fromServer, connectedAt: local.connectedAt } : fromServer;
    const localTs = new Date(local?.messages?.[0]?.timestamp || 0).getTime();
    const serverTs = new Date(server?.messages?.[0]?.timestamp || 0).getTime();
    if (local?.messages?.[0] && localTs > serverTs) {
      return { ...server, messages: local.messages };
    }
    // Same last message, but this device already has a newer edit of it.
    const serverLast = server?.messages?.[0];
    const localLast = local?.messages?.[0];
    if (serverLast && localLast && idOf(serverLast._id) === idOf(localLast._id)) {
      const merged = withKnownStatus(withNewerEdit(serverLast, localLast), localLast);
      if (merged !== serverLast) {
        return { ...server, messages: [merged, ...server.messages.slice(1)] };
      }
    }
    return server;
  });
}
