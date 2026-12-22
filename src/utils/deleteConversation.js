import api, { invalidateGetCache } from "../api/api";
import { invalidateCachedResource } from "./requestCache";
import MessageCacheManager from "./messageCacheManager";

// Fired on window after this tab deletes a conversation, so the chat list
// and open chats update even if the socket's `conversationDeleted` is missed.
export const CONVERSATION_DELETED_EVENT = "connect:conversation-deleted";

// Drop every locally cached copy of a conversation and the chat list.
export const clearConversationCaches = (profileId, connectId) => {
  if (!profileId || !connectId) return;
  MessageCacheManager.clearConversationCache(String(profileId), String(connectId));
  invalidateCachedResource(`chatList:${profileId}`);
  invalidateGetCache("/message/chatList");
};

// Deletes the whole conversation with `connectId` for both participants.
// With `hide` ("Delete chat") the person also leaves my own message list until
// one of us writes again; without it ("Clear conversation") a connect stays in
// the list with an empty chat.
// Throws on failure so callers can show the error.
export const deleteConversation = async ({ profileId, connectId, hide = false }) => {
  if (!profileId || !connectId) {
    throw new Error("Missing conversation participants.");
  }
  const res = await api.post("/message/deleteConversation", {
    profileId: String(profileId),
    connectId: String(connectId),
    ...(hide ? { hide: true } : {}),
  });
  clearConversationCaches(profileId, connectId);
  // Only the server knows whether the person really left the list (an older
  // server deletes the messages and ignores `hide`).
  const hidden = Boolean(hide) && res?.data?.hidden === true;
  window.dispatchEvent(
    new CustomEvent(CONVERSATION_DELETED_EVENT, {
      detail: {
        profileId: String(profileId),
        connectId: String(connectId),
        hidden,
      },
    }),
  );
  return { ...(res?.data || {}), hidden };
};

// The message list after a conversation was deleted. `hidden`: the person was
// taken out of the list as well. Otherwise the row stays, with no last message,
// until the list is loaded again (someone who is not a connect then leaves it).
export const applyConversationDeleted = (contacts, connectId, hidden) => {
  if (!Array.isArray(contacts) || !connectId) return contacts;
  const target = String(connectId);
  const isTarget = (contact) => String(contact?.person?._id) === target;
  if (hidden) {
    return contacts.some(isTarget) ? contacts.filter((contact) => !isTarget(contact)) : contacts;
  }
  let changed = false;
  const next = contacts.map((contact) => {
    if (!isTarget(contact) || !(contact.messages || []).length) return contact;
    changed = true;
    return { ...contact, messages: [] };
  });
  return changed ? next : contacts;
};

export const getDeleteConversationError = (error) =>
  error?.response?.data?.message || "Failed to delete conversation. Please try again.";
