import React, {
  Fragment,
  useEffect,
  useState,
  useRef,
  useCallback,
  useMemo,
} from "react";
import UserPP from "../UserPP";
import { useDispatch, useSelector } from "react-redux";
import ConnectIcon from "../icons/ConnectIcon";
import { Link, useParams, useNavigate } from "react-router-dom";
import moment from "moment";
import {
  fetchChatListCached,
  fetchOnlineStatusesCached,
  invalidateCachedResource,
} from "../../utils/requestCache";
import api, { invalidateGetCache } from "../../api/api";
import { getPresence, usePresenceVersion } from "../../utils/presence";
import MsgListSkleton from "../../skletons/message/MsgListSkleton";
import ContactCacheManager from "../../utils/contactCacheManager";
import socket from "../../common/socket";
import {
  applyConversationDeleted,
  CONVERSATION_DELETED_EVENT,
  deleteConversation,
  getDeleteConversationError,
} from "../../utils/deleteConversation";
import { isBlockedByMe, setConnectBlocked } from "../../utils/blockConnect";
import ChatRowMenu from "./ChatRowMenu";
import {
  applyLastMessageToContacts,
  applyMessageEditToContacts,
  CHAT_MESSAGE_EVENT,
  idOf,
  mergeContactsPreferNewer,
} from "../../utils/optimisticMessage";
import {
  applyStatusToContacts,
  getMessageStatus,
  markContactsRead,
} from "../../utils/messageStatus";
import { seenMessage } from "../../services/actions/messageActions";
import { showErrorToast, showSuccessToast } from "../../utils/toastUtils";
import MessageStatusIcon from "./MessageStatusIcon";
import RequestActions from "./RequestActions";
import { applyRelationshipToContacts, contactTime, requestText } from "../../utils/requestContacts";
import { getUserFromStorage } from "../../utils/storageUtils";
import { gameMessagePreview, isGameMessage } from "../../utils/gameMessage";
// const isProfileActive = (id) => {
//     return true
//     socket.emit('is_active', { profileId: id, myId: profileId })
//     socket.on('is_active', (isUserActive) => {
//         return () => {
//             return isUserActive;
//         }
//     })
// }

function truncateString(str, maxLength) {
  return str.length > maxLength ? str.slice(0, maxLength) + "..." : str;
}

function isAudioAttachmentUrl(url) {
  if (!url || typeof url !== "string") return false;
  const lower = url.split("?")[0].toLowerCase();
  return [
    ".mp3",
    ".m4a",
    ".aac",
    ".ogg",
    ".oga",
    ".opus",
    ".wav",
    ".webm",
  ].some((ext) => lower.endsWith(ext));
}

function getLastMessagePreview(lastMessage) {
  if (
    !lastMessage ||
    (!lastMessage.message &&
      !lastMessage.attachment &&
      !lastMessage.messageType)
  ) {
    return "Start a conversation...";
  }

  if (lastMessage.messageType === "secure") return "🔒 Secure message";

  if (isGameMessage(lastMessage)) return gameMessagePreview(lastMessage);

  if (lastMessage.messageType === "call") {
    const isVideo = lastMessage.callType === "video";
    const isMissed = lastMessage.callEvent === "missed";
    if (isMissed) return isVideo ? "Missed video call" : "Missed audio call";
    return isVideo ? "Video call" : "Audio call";
  }

  if (
    lastMessage.messageType === "audio" ||
    isAudioAttachmentUrl(lastMessage.attachment)
  ) {
    return "Voice message";
  }

  if (lastMessage.message) {
    return truncateString(lastMessage.message, 64);
  }

  if (lastMessage.attachment) {
    return "Photo";
  }

  return "Start a conversation...";
}

function getShortTimeAgo(timestamp) {
  if (!timestamp) return "";

  const now = moment();
  const time = moment(timestamp);
  const diff = now.diff(time);

  const seconds = Math.floor(diff / 1000);
  const minutes = Math.floor(seconds / 60);
  const hours = Math.floor(minutes / 60);
  const days = Math.floor(hours / 24);
  const weeks = Math.floor(days / 7);
  const months = Math.floor(days / 30);
  const years = Math.floor(days / 365);

  if (seconds < 60) return "now";
  if (minutes < 60) return `${minutes}m`;
  if (hours < 24) return `${hours}h`;
  if (days < 7) return `${days}d`;
  if (weeks < 4) return `${weeks}w`;
  if (months < 12) return `${months}mo`;
  return `${years}y`;
}

const MessageList = React.memo(({ onChatSelect, compact, menuStyle, showBackButton }) => {
  const [messageOption, setMessageOption] = useState(false);
  const [searchQuery, setSearchQuery] = useState("");
  const [focusedIndex, setFocusedIndex] = useState(-1);
  const messageMenuRef = useRef();
  const lastEffectiveProfileIdRef = useRef(null);
  const searchInputRef = useRef(null);
  const listRef = useRef(null);
  const itemRefs = useRef([]);
  const params = useParams();
  const myProfile = useSelector((state) => state.profile);
  const myId = myProfile._id;
  const navigate = useNavigate();
  const dispatch = useDispatch();
  // Read at render time: a module-level copy belonged to whoever was signed
  // in when this chunk loaded (another account after logout/login).
  const effectiveProfileId = myId || idOf(getUserFromStorage()?.profile);

  const cachedContacts = useMemo(() => {
    if (!effectiveProfileId) return [];
    try {
      const cacheKey = `contactsData_${effectiveProfileId}`;
      // Never use the legacy unscoped key: it can belong to a different user.
      const cached = localStorage.getItem(cacheKey);
      if (!cached) return [];
      const data = JSON.parse(cached);
      return Array.isArray(data) ? data : [];
    } catch (e) {
      return [];
    }
  }, [effectiveProfileId]);

  const [contacts, setContacts] = useState(() => cachedContacts);
  const [activeConnects, setActiveConnects] = useState(() => {
    return cachedContacts
      .filter((contact) => contact?.isOnline && contact.person?._id)
      .map((contact) => contact.person._id);
  });
  const [connectProfileStatusMap, setConnectProfileStatusMap] = useState({});
  // Re-render on every live presence change (statuses read via getPresence).
  usePresenceVersion();
  const [loading, setLoading] = useState(() => cachedContacts.length === 0);

  // HTTP-based contacts fetching (now includes online status). The stored copy
  // is only painted while this loads: a list from another moment may miss
  // someone who just asked to connect. `force` skips even a request that is
  // under way, because it began before whatever changed.
  const latestFetchRef = useRef(0);
  const fetchContacts = useCallback(
    async (showLoading = true, force = false) => {
      if (!effectiveProfileId) return;
      latestFetchRef.current += 1;
      const thisFetch = latestFetchRef.current;
      try {
        if (showLoading) setLoading(true);
        const contactsData = await fetchChatListCached(effectiveProfileId, {
          ttlMs: 2000,
          storageTtlMs: 2000,
          forceRefresh: force,
        });
        if (!Array.isArray(contactsData)) return;
        if (thisFetch !== latestFetchRef.current) return; // a newer one is on its way
        setContacts((prev) => {
          const merged = mergeContactsPreferNewer(contactsData, prev);
          try {
            ContactCacheManager.setCachedContacts(effectiveProfileId, merged);
            const cacheKey = `contactsData_${effectiveProfileId}`;
            localStorage.setItem(cacheKey, JSON.stringify(merged));
          } catch (_e) {
            /* ignore */
          }
          return merged;
        });

        // Extract online connects from the response (no separate API calls needed)
        const onlineConnects = contactsData
          .filter((contact) => contact.isOnline && contact.person?._id)
          .map((contact) => contact.person._id);
        setActiveConnects(onlineConnects);

        ContactCacheManager.setCachedActiveConnects(effectiveProfileId, onlineConnects);
      } catch (error) {
        console.error("Error fetching contacts:", error);
        // IMPORTANT: don't clear the existing list on transient failures.
        // If the API times out (408/5xx) we don't want the whole sidebar to disappear.
      } finally {
        setLoading(false);
      }
    },
    [effectiveProfileId],
  );

  // Load cached contacts on mount if available
  useEffect(() => {
    if (!effectiveProfileId) return;

    const cachedContacts = ContactCacheManager.getCachedContacts(effectiveProfileId);
    if (cachedContacts && cachedContacts.length > 0) {
      setContacts(cachedContacts);
      setLoading(false);
      console.log('📦 Loaded contacts from cache:', cachedContacts.length);

      // Also restore active connects from cache
      const cachedActiveConnects =
        ContactCacheManager.getCachedActiveConnects(effectiveProfileId);
      if (cachedActiveConnects && cachedActiveConnects.length > 0) {
        setActiveConnects(cachedActiveConnects);
      }
    }
  }, [effectiveProfileId]);

  useEffect(() => {
    if (!effectiveProfileId) return;
    const profileChanged =
      lastEffectiveProfileIdRef.current !== effectiveProfileId;
    lastEffectiveProfileIdRef.current = effectiveProfileId;
    if (cachedContacts.length > 0) {
      setContacts(cachedContacts);
      setActiveConnects(
        cachedContacts
          .filter((contact) => contact?.isOnline && contact.person?._id)
          .map((contact) => contact.person._id),
      );
      setLoading(false);
      return;
    }
    // Don't clear the UI if we already have contacts in state; only clear on user change.
    setContacts((prev) => (profileChanged ? [] : prev));
    setActiveConnects((prev) => (profileChanged ? [] : prev));
    setLoading(true);
  }, [effectiveProfileId, cachedContacts]);

  // Fetch contacts on component mount: use cache to skip skeleton on revisit
  useEffect(() => {
    if (!effectiveProfileId) return;
    fetchContacts(cachedContacts.length === 0); // show loading only when no cache
    const interval = setInterval(() => fetchContacts(false), 300000);
    return () => clearInterval(interval);
  }, [effectiveProfileId, cachedContacts.length, fetchContacts]);

  // Back online or back on this tab: something may have been missed.
  useEffect(() => {
    if (!effectiveProfileId) return undefined;
    const refresh = () => fetchContacts(false, true);
    const onVisible = () => {
      if (!document.hidden) refresh();
    };
    socket.on("connect", refresh);
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      socket.off("connect", refresh);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, [effectiveProfileId, fetchContacts]);

  const writeContactCache = useCallback(
    (nextContacts) => {
      if (!effectiveProfileId || !Array.isArray(nextContacts)) return;
      try {
        const cacheKey = `contactsData_${effectiveProfileId}`;
        localStorage.setItem(cacheKey, JSON.stringify(nextContacts));
        ContactCacheManager.setCachedContacts(effectiveProfileId, nextContacts);
      } catch (_e) {
        /* ignore quota / serialization errors */
      }
    },
    [effectiveProfileId],
  );

  // A connect request sent, received, answered or taken back: the row changes at
  // once, then the list is loaded again from the server.
  const applyRelationship = useCallback(
    (event) => {
      setContacts((prev) => {
        const next = applyRelationshipToContacts(prev, event, myId);
        if (next !== prev) writeContactCache(next);
        return next;
      });
      fetchContacts(false, true);
    },
    [fetchContacts, myId, writeContactCache],
  );
  useEffect(() => {
    if (!myId) return undefined;
    socket.on("connectRelationshipUpdate", applyRelationship);
    return () => socket.off("connectRelationshipUpdate", applyRelationship);
  }, [applyRelationship, myId]);

  const onRequestAnswered = useCallback(
    (personId, accepted) =>
      applyRelationship({
        actorId: myId,
        targetId: personId,
        status: accepted === null ? "unknown" : accepted ? "connects" : "none",
      }),
    [applyRelationship, myId],
  );

  useEffect(() => {
    if (!myId) return;

    const applyIncoming = (updatedMessage) => {
      if (!updatedMessage) return;
      let missingContact = false;
      setContacts((prev) => {
        const { contacts: next, found } = applyLastMessageToContacts(
          prev,
          updatedMessage,
          myId,
        );
        if (!found) {
          missingContact = true;
          return prev;
        }
        writeContactCache(next);
        return next;
      });
      if (missingContact) {
        // Someone new: the saved copy of the list (30 s) does not have them.
        invalidateCachedResource(`chatList:${myId}`);
        fetchContacts(false);
      }
    };

    const onSocketMessage = (data) => {
      if (data?.updatedMessage) applyIncoming(data.updatedMessage);
    };

    const onLocalMessage = (event) => {
      applyIncoming(event?.detail?.updatedMessage);
    };

    // Status of my last messages (eye / double check), and messages I read
    // on another device.
    const applyContactStatus = (kind, data) => {
      setContacts((prev) => {
        const next = applyStatusToContacts(prev, kind, data, myId);
        if (next !== prev) writeContactCache(next);
        return next;
      });
    };
    const onMessageSeen = (data) => applyContactStatus("seen", data);
    const onMessagesDelivered = (data) => applyContactStatus("delivered", data);

    // "Mark all as read" on this or another of my devices.
    const onAllMessagesSeen = (data) => {
      if (data?.receiverId && idOf(data.receiverId) !== idOf(myId)) return;
      setContacts((prev) => {
        const next = markContactsRead(prev, myId, data?.connectId ? [data.connectId] : null);
        if (next !== prev) writeContactCache(next);
        return next;
      });
      invalidateCachedResource(`chatList:${myId}`);
      invalidateGetCache("/message/chatList");
    };

    const onConversationDeleted = (data) => {
      const { profileId, connectId, hidden } = data?.detail || data || {};
      if (!profileId || !connectId) return;
      if (String(profileId) !== String(myId)) return;

      // "Delete chat" takes the person out of the list; a cleared
      // conversation leaves the row, without its last message.
      setContacts((prev) => {
        const next = applyConversationDeleted(prev, connectId, Boolean(hidden));
        if (next !== prev) writeContactCache(next);
        return next;
      });
      // A refetch must not bring the deleted chat back from the GET cache.
      invalidateCachedResource(`chatList:${myId}`);
      invalidateGetCache("/message/chatList");
      // The server decides who is left: someone who is not a connect leaves
      // the list with their last message.
      if (!hidden) fetchContacts(false, true);
    };

    // An edited last message updates its preview in place (no reordering).
    const onMessageEdited = (data) => {
      setContacts((prev) => {
        const next = applyMessageEditToContacts(prev, data);
        if (next !== prev) writeContactCache(next);
        return next;
      });
      // The cached chat-list response still has the old text.
      invalidateCachedResource(`chatList:${myId}`);
      invalidateGetCache("/message/chatList");
    };

    socket.on("newMessage", onSocketMessage);
    socket.on("newMessageToUser", onSocketMessage);
    socket.on("messageSent", onSocketMessage);
    socket.on("messageSeen", onMessageSeen);
    socket.on("seenMessage", onMessageSeen);
    socket.on("messagesDelivered", onMessagesDelivered);
    socket.on("allMessagesSeen", onAllMessagesSeen);
    socket.on("conversationDeleted", onConversationDeleted);
    socket.on("messageEdited", onMessageEdited);
    window.addEventListener(CHAT_MESSAGE_EVENT, onLocalMessage);
    window.addEventListener(CONVERSATION_DELETED_EVENT, onConversationDeleted);

    return () => {
      socket.off("newMessage", onSocketMessage);
      socket.off("newMessageToUser", onSocketMessage);
      socket.off("messageSent", onSocketMessage);
      socket.off("messageSeen", onMessageSeen);
      socket.off("seenMessage", onMessageSeen);
      socket.off("messagesDelivered", onMessagesDelivered);
      socket.off("allMessagesSeen", onAllMessagesSeen);
      socket.off("conversationDeleted", onConversationDeleted);
      socket.off("messageEdited", onMessageEdited);
      window.removeEventListener(CHAT_MESSAGE_EVENT, onLocalMessage);
      window.removeEventListener(
        CONVERSATION_DELETED_EVENT,
        onConversationDeleted,
      );
    };
  }, [myId, fetchContacts, writeContactCache]);

  const refreshProfileStatuses = useCallback(async () => {
    const contactPeople = (contacts || [])
      .map((contact) => contact?.person)
      .filter((person) => person?._id);

    if (contactPeople.length === 0) {
      setConnectProfileStatusMap({});
      return;
    }

    if (typeof document !== "undefined" && document.hidden) {
      return;
    }

    const results = await fetchOnlineStatusesCached(
      contactPeople.map((person) => person._id),
      { ttlMs: 30000 },
    );

    const nextStatusMap = {};
    const nextActiveConnects = [];

    contactPeople.forEach((person) => {
      const isActive = Boolean(results[person._id]?.isActive);
      nextStatusMap[person._id] = isActive;
      if (isActive) {
        nextActiveConnects.push(person._id);
      }
    });

    setConnectProfileStatusMap(nextStatusMap);
    setActiveConnects(nextActiveConnects);
  }, [contacts]);

  useEffect(() => {
    if (!effectiveProfileId || contacts.length === 0) return;

    refreshProfileStatuses();
    const interval = setInterval(refreshProfileStatuses, 90000);

    return () => clearInterval(interval);
  }, [effectiveProfileId, contacts, refreshProfileStatuses]);

  useEffect(() => {
    const handleClickOutside = (event) => {
      if (
        messageMenuRef.current &&
        !messageMenuRef.current.contains(event.target)
      ) {
        setMessageOption(false);
      }
    };
    const handleKeyDown = (event) => {
      if (event.key === "Escape") {
        setMessageOption(false);
      }
    };
    document.addEventListener("mousedown", handleClickOutside);
    document.addEventListener("keydown", handleKeyDown);
    return () => {
      document.removeEventListener("mousedown", handleClickOutside);
      document.removeEventListener("keydown", handleKeyDown);
    };
  }, []);

  // Messages I received and have not read, in the loaded conversations.
  const unreadTotal = useMemo(
    () =>
      (contacts || []).reduce(
        (total, contact) =>
          total +
          (contact?.messages || []).filter(
            (m) => m && idOf(m.receiverId) === idOf(myId) && !m.isSeen,
          ).length,
        0,
      ),
    [contacts, myId],
  );

  // Marks every unseen message as read on the server: senders see the eye
  // icon, my other tabs and devices clear their badges (allMessagesSeen).
  const [markingAllRead, setMarkingAllRead] = useState(false);
  const markingAllReadRef = useRef(false);
  const contactsRef = useRef(contacts);
  contactsRef.current = contacts;
  const markAllMsgAsRead = useCallback(async () => {
    setMessageOption(false);
    if (!myId || markingAllReadRef.current) return;
    markingAllReadRef.current = true;
    setMarkingAllRead(true);
    try {
      const response = await api.post("/message/seen-all", {});
      const senderIds = Array.isArray(response?.data?.senderIds)
        ? response.data.senderIds.map((id) => idOf(id))
        : [];
      setContacts((prev) => {
        const next = markContactsRead(prev, myId);
        if (next !== prev) writeContactCache(next);
        return next;
      });
      // Header / tab badges read the Redux copy of the chat list.
      const contactIds = new Set(senderIds);
      (contactsRef.current || []).forEach((contact) => {
        const hasUnread = (contact?.messages || []).some(
          (m) => m && idOf(m.receiverId) === idOf(myId) && !m.isSeen,
        );
        if (hasUnread) contactIds.add(idOf(contact?.person?._id));
      });
      contactIds.forEach((id) => id && dispatch(seenMessage(id)));
      invalidateCachedResource(`chatList:${myId}`);
      invalidateGetCache("/message/chatList");
      const count = Number(response?.data?.updatedCount) || 0;
      showSuccessToast(
        count > 0
          ? `Marked ${count} message${count === 1 ? "" : "s"} as read`
          : "No unread messages",
        { toastId: "mark-all-read" },
      );
    } catch (error) {
      console.error("Mark all as read failed:", error);
      showErrorToast("Could not mark messages as read. Please try again.", {
        toastId: "mark-all-read-failed",
      });
    } finally {
      markingAllReadRef.current = false;
      setMarkingAllRead(false);
    }
  }, [myId, dispatch, writeContactCache]);

  const markAllButton = (variant) =>
    unreadTotal > 0 ? (
      <button
        type="button"
        className={`mark-all-read-btn ${variant}`}
        onClick={(e) => {
          e.stopPropagation();
          markAllMsgAsRead();
        }}
        disabled={markingAllRead}
        aria-busy={markingAllRead}
        title="Mark all messages as read"
        aria-label={`Mark all ${unreadTotal} unread messages as read`}
      >
        <ConnectIcon name="check-double" />
        <span className="mark-all-read-label">
          {markingAllRead ? "Marking…" : "Mark all as read"}
        </span>
      </button>
    ) : null;

  const handleMsgOptionClick = useCallback(async () => {
    setMessageOption((prev) => !prev);
  }, []);

  // Menu of one row: clear the conversation, delete the chat, block.
  // Opened by a right click, the row's "more" button, or holding the row.
  const [rowMenu, setRowMenu] = useState(null);
  const [rowMenuBusy, setRowMenuBusy] = useState(false);
  const pressRef = useRef(null);
  const suppressClickRef = useRef(false);

  const openRowMenu = useCallback((row, point, touch = false) => {
    const id = row?.dataset?.id;
    if (!id) return;
    const contact = (contactsRef.current || []).find(
      (item) => idOf(item?.person?._id) === idOf(id),
    );
    if (!contact) return;
    const person = contact.person || {};
    const name =
      person.fullName ||
      `${person.user?.firstName || ""} ${person.user?.surname || ""}`.trim() ||
      "this person";
    setMessageOption(false);
    setRowMenu({
      id: idOf(id),
      name,
      hasMessages: (contact.messages || []).length > 0,
      x: point.x,
      y: point.y,
      touch,
    });
  }, []);

  const closeRowMenu = useCallback(() => setRowMenu(null), []);

  const rowMenuHandlers = useMemo(() => {
    const rowOf = (target) => target?.closest?.("li.modern-chat-item[data-id]");
    const clearPress = () => {
      if (pressRef.current?.timer) clearTimeout(pressRef.current.timer);
      pressRef.current = null;
    };
    return {
      onContextMenu: (e) => {
        const row = rowOf(e.target);
        if (!row) return;
        e.preventDefault();
        clearPress();
        // Opened from the keyboard (menu key): there is no pointer position.
        const rect = !e.clientX && !e.clientY ? row.getBoundingClientRect() : null;
        openRowMenu(
          row,
          rect ? { x: rect.left + 56, y: rect.top + rect.height / 2 } : { x: e.clientX, y: e.clientY },
          e.nativeEvent?.pointerType === "touch",
        );
      },
      onTouchStart: (e) => {
        suppressClickRef.current = false;
        clearPress();
        const row = rowOf(e.target);
        if (!row || e.touches.length !== 1) return;
        // Buttons inside a row (accept / decline a request) keep their own tap.
        if (e.target.closest?.("button, a")) return;
        const { clientX: x, clientY: y } = e.touches[0];
        pressRef.current = {
          x,
          y,
          timer: setTimeout(() => {
            pressRef.current = null;
            // The finger is still down: its release must not open the chat.
            suppressClickRef.current = true;
            try {
              navigator.vibrate?.(12);
            } catch (_e) {
              /* not supported */
            }
            openRowMenu(row, { x, y }, true);
          }, 500),
        };
      },
      onTouchMove: (e) => {
        const press = pressRef.current;
        if (!press) return;
        const touch = e.touches[0];
        if (!touch || Math.abs(touch.clientX - press.x) > 10 || Math.abs(touch.clientY - press.y) > 10) {
          clearPress();
        }
      },
      onTouchEnd: () => {
        clearPress();
        // Some browsers send no click after a long press: do not swallow the next tap.
        if (suppressClickRef.current) {
          setTimeout(() => {
            suppressClickRef.current = false;
          }, 400);
        }
      },
      onTouchCancel: clearPress,
      onClickCapture: (e) => {
        if (!suppressClickRef.current) return;
        suppressClickRef.current = false;
        e.preventDefault();
        e.stopPropagation();
      },
    };
  }, [openRowMenu]);

  useEffect(
    () => () => {
      if (pressRef.current?.timer) clearTimeout(pressRef.current.timer);
    },
    [],
  );

  const openRowMenuFromButton = useCallback(
    (e) => {
      e.preventDefault();
      e.stopPropagation();
      const rect = e.currentTarget.getBoundingClientRect();
      openRowMenu(e.currentTarget.closest("li.modern-chat-item[data-id]"), {
        x: rect.right - 236,
        y: rect.bottom + 6,
      });
    },
    [openRowMenu],
  );

  const runRowAction = useCallback(
    async (kind) => {
      const target = rowMenu;
      if (!target || !myId || rowMenuBusy) return;
      setRowMenuBusy(true);
      try {
        if (kind === "clear" || kind === "delete") {
          const result = await deleteConversation({
            profileId: myId,
            connectId: target.id,
            hide: kind === "delete",
          });
          // The open chat belongs to someone who just left the list.
          if (result?.hidden && idOf(params.profile) === target.id) {
            navigate("/message", { replace: true });
          }
          showSuccessToast(
            kind === "delete"
              ? `Chat with ${target.name} deleted`
              : `Conversation with ${target.name} cleared`,
            { toastId: `chat-row-${kind}-${target.id}` },
          );
        } else if (kind === "block" || kind === "unblock") {
          await setConnectBlocked({
            connectId: target.id,
            blocked: kind === "block",
            profile: myProfile,
            dispatch,
          });
          showSuccessToast(
            kind === "block" ? `${target.name} is blocked` : `${target.name} is unblocked`,
            { toastId: `chat-row-${kind}-${target.id}` },
          );
        }
        setRowMenu(null);
      } catch (error) {
        console.error(`Chat list ${kind} failed:`, error);
        showErrorToast(
          kind === "block"
            ? "Could not block this person. Please try again."
            : kind === "unblock"
              ? "Could not unblock this person. Please try again."
              : getDeleteConversationError(error),
          { toastId: `chat-row-${kind}-failed` },
        );
      } finally {
        setRowMenuBusy(false);
      }
    },
    [rowMenu, myId, rowMenuBusy, params.profile, navigate, myProfile, dispatch],
  );

  const rowMenuElement = (
    <ChatRowMenu
      menu={rowMenu}
      blocked={rowMenu ? isBlockedByMe(myProfile, rowMenu.id) : false}
      busy={rowMenuBusy}
      onAction={runRowAction}
      onClose={closeRowMenu}
    />
  );

  const rowMoreButton = (name) => (
    <button
      type="button"
      className="chat-row-more"
      onClick={openRowMenuFromButton}
      onKeyDown={(e) => e.stopPropagation()}
      aria-label={`More options for ${name}`}
      aria-haspopup="menu"
      title="More"
    >
      <i className="fas fa-ellipsis-h" aria-hidden="true"></i>
    </button>
  );

  const goToLink = useCallback(
    (e) => {
      // fromInbox lets the mobile chat back button pop back to this list.
      navigate(`/message/${e.currentTarget.dataset.id}`, {
        state: { fromInbox: true },
      });
      onChatSelect && onChatSelect();
    },
    [navigate, onChatSelect],
  );

  // Mobile inbox back button: return to the previous in-app page, or home
  // when the inbox was opened directly (e.g. from a link or notification).
  const handleBack = useCallback(() => {
    if ((window.history.state?.idx ?? 0) > 0) navigate(-1);
    else navigate("/", { replace: true });
  }, [navigate]);

  const filteredContacts = useMemo(() => {
    const query = (searchQuery || "").toLowerCase();
    const filtered = (contacts || [])
      .filter(
        (contactItem) =>
          contactItem && contactItem.person && contactItem.person._id,
      )
      .filter((contactItem) => {
        if (!query) return true;
        const person = contactItem.person || {};
        const nameFromFull = (person.fullName || "").toLowerCase();
        const nameFromUser = (
          (person.user?.firstName || "") +
          " " +
          (person.user?.surname || "")
        )
          .trim()
          .toLowerCase();
        const lastMessage = (
          contactItem.messages?.[0]?.message || ""
        ).toLowerCase();
        return (
          nameFromFull.includes(query) ||
          nameFromUser.includes(query) ||
          lastMessage.includes(query)
        );
      })
      // Most recent first, by the last message or the connect request
      .sort((a, b) => contactTime(b) - contactTime(a));

    return filtered;
  }, [contacts, searchQuery]);

  useEffect(() => {
    if (focusedIndex < 0) return;
    const el = itemRefs.current[focusedIndex];
    if (el && typeof el.focus === "function") {
      el.focus();
    }
  }, [focusedIndex]);

  const MessageOptionMenu = () => {
    return (
      <div
        className="header-message-option-menu"
        style={{ position: "relative", display: "inline-block" }}
      >
        {messageOption && (
          <div
            style={{
              position: "absolute",
              top: "15px",
              right: "0",
              boxShadow: "0 2px 8px rgba(0,0,0,0.15)",
              zIndex: 1002,
              width: "200px",
            }}
          >
            <ul
              className="message-option-menu"
              style={{ listStyle: "none", margin: 0, padding: "8px 0" }}
            >
              <li
                onClick={markAllMsgAsRead}
                onKeyDown={(e) => {
                  if (e.key === "Enter" || e.key === " ") {
                    e.preventDefault();
                    markAllMsgAsRead();
                  }
                }}
                tabIndex={0}
                style={{ padding: "8px 16px", cursor: "pointer" }}
              >
                Mark All As Read
              </li>
              {/* <li onClick={handleNotiDelete} style={{ padding: '8px 16px', cursor: 'pointer' }}>Delete All</li> */}
              <li style={{ padding: "8px 16px", cursor: "pointer" }}>
                <Link to={"/settings/message"}>Message Settings</Link>
              </li>
            </ul>
          </div>
        )}
      </div>
    );
  };

  // Compact dropdown mode - message page contact list style
  if (compact) {
    const compactGoToLink = (e) => {
      navigate(`/message/${e.currentTarget.dataset.id}`);
      onChatSelect && onChatSelect();
    };
    return (
      <div
        className="modern-message-list-container"
        style={{ padding: "0 10px 10px", minHeight: 0 }}
      >
        {/* Search */}
        <div className="search-section" style={{ padding: "8px 0" }}>
          <div className="search-container">
            <i className="fas fa-search search-icon"></i>
            <input
              ref={searchInputRef}
              type="text"
              placeholder="Search conversations..."
              className="search-input"
              value={searchQuery}
              onChange={(e) => {
                setSearchQuery(e.target.value);
                setFocusedIndex(-1);
              }}
              aria-label="Search conversations"
              role="searchbox"
            />
            {searchQuery && (
              <button
                type="button"
                className="clear-search-btn"
                aria-label="Clear search"
                onClick={() => {
                  setSearchQuery("");
                  searchInputRef.current?.focus();
                }}
              >
                <i className="fas fa-times"></i>
              </button>
            )}
          </div>
        </div>
        {/* Contact list - same as message page */}
        <div
          className="modern-chat-list-container"
          style={{ flex: 1, minHeight: 0, overflow: "hidden" }}
        >
          <div className="chat-list-header">
            <span className="list-title">All Contacts</span>
            <span className="chat-list-header-actions">
              {markAllButton("compact")}
              <span className="chat-count">
                {searchQuery
                  ? `${filteredContacts.length}/${contacts?.length || 0}`
                  : contacts?.length || 0}
              </span>
            </span>
          </div>
          <ul
            className="modern-chat-list"
            role="listbox"
            aria-label="Conversation list"
            style={{
              ...(menuStyle || {}),
              overflowY: "auto",
              overflowX: "hidden",
            }}
            {...rowMenuHandlers}
          >
            {loading ? (
              <MsgListSkleton count={8} />
            ) : filteredContacts.length > 0 ? (
              filteredContacts.map((contactItem, index) => {
                const contactPerson = contactItem.person;
                const contactMessages = contactItem.messages || [];
                const authorFullName =
                  contactPerson?.fullName ||
                  (contactPerson?.user
                    ? `${contactPerson?.user?.firstName || ""} ${contactPerson?.user?.surname || ""}`.trim()
                    : "");
                if (!authorFullName) return null;
                // Only a message I received can be unread; my own unseen
                // message shows its status icon instead.
                const isMsgSeen = contactMessages[0]
                  ? idOf(contactMessages[0].receiverId) !== idOf(myId) ||
                    Boolean(contactMessages[0].isSeen)
                  : true;
                const isActive = idOf(contactPerson._id) === idOf(params.profile);
                const profileIsActive =
                  getPresence(contactPerson._id)?.isActive ??
                  connectProfileStatusMap[contactPerson._id];
                const isOnline =
                  profileIsActive !== undefined
                    ? profileIsActive
                    : contactItem.isOnline ||
                      activeConnects.includes(contactPerson._id);
                const unreadCount = (contactMessages || []).reduce(
                  (count, m) => {
                    return (
                      count +
                      (m && idOf(m.receiverId) === idOf(myId) && !m.isSeen
                        ? 1
                        : 0)
                    );
                  },
                  0,
                );
                const lastMessage = contactMessages[0] || {};
                const isOutgoing =
                  lastMessage && idOf(lastMessage.senderId) === idOf(myId);
                return (
                  <li
                    key={contactPerson._id || index}
                    className={`modern-chat-item ${isActive ? "active" : ""} ${!isMsgSeen ? "unread" : ""} ${rowMenu?.id === idOf(contactPerson._id) ? "menu-open" : ""}`}
                    data-id={contactPerson._id}
                    onClick={compactGoToLink}
                    style={{ "--animation-delay": `${index * 0.05}s` }}
                  >
                    <div className="chat-item-content chat-card">
                      <div className="avatar-section">
                        <div className="avatar-container">
                          <UserPP
                            profilePic={contactPerson.profilePic}
                            profile={contactPerson._id} username={contactPerson?.username}
                            active={isOnline}
                          />
                        </div>
                      </div>
                      <div className="chat-info">
                        <div className="chat-header">
                          <h3 className="contact-name">{authorFullName}</h3>
                          <div className="message-meta">
                            {unreadCount > 0 && (
                              <span
                                className="unread-count"
                                aria-label={`${unreadCount} unread messages`}
                              >
                                {unreadCount}
                              </span>
                            )}
                            {contactMessages.length === 0 && contactItem.request?.at && (
                              <span className="message-time" title={moment(contactItem.request.at).format("LT, ll")}>
                                {getShortTimeAgo(contactItem.request.at)}
                              </span>
                            )}
                            {contactMessages.length > 0 && (
                              <span
                                className="message-time"
                                title={moment(lastMessage.timestamp).format(
                                  "LT, ll",
                                )}
                              >
                                {getShortTimeAgo(lastMessage.timestamp)}
                              </span>
                            )}
                          </div>
                        </div>
                        <div className="last-message-preview">
                          {isOutgoing && contactMessages.length > 0 && (
                            <MessageStatusIcon
                              status={getMessageStatus(lastMessage)}
                            />
                          )}
                          <span className="message-text">
                            {isOutgoing && contactMessages.length > 0 && (
                              <span className="you-prefix">You: </span>
                            )}
                            {requestText(contactItem) || getLastMessagePreview(lastMessage)}
                          </span>
                          {contactItem.request?.kind === "received" && (
                            <RequestActions personId={contactPerson._id} name={authorFullName} onAnswered={onRequestAnswered} />
                          )}
                        </div>
                      </div>
                    </div>
                    {rowMoreButton(authorFullName)}
                  </li>
                );
              })
            ) : (
              <li className="empty-state no-results" role="note">
                <div>
                  <i className="fas fa-inbox"></i>
                  <p>
                    {searchQuery
                      ? `No conversations match "${searchQuery}"`
                      : "No Messages Found"}
                  </p>
                  {searchQuery && (
                    <button
                      type="button"
                      className="clear-search-secondary"
                      onClick={() => {
                        setSearchQuery("");
                        searchInputRef.current?.focus();
                      }}
                    >
                      Clear search
                    </button>
                  )}
                </div>
              </li>
            )}
          </ul>
        </div>
        {rowMenuElement}
        {/* Footer */}
        <div className="chat-list-footer">
          <button
            className="footer-action-btn"
            onClick={() => {
              navigate("/connects/suggestions");
              onChatSelect && onChatSelect();
            }}
          >
            <i className="fas fa-plus"></i>
            <span>New Chat</span>
          </button>
        </div>
      </div>
    );
  }

  return (
    <Fragment>
      <div className="modern-message-list-container">
        {/* Header Section */}
        <div className="modern-message-header">
          <div className="header-content">
            <div className="header-title-section">
              {showBackButton && (
                <button
                  type="button"
                  className="message-back-btn"
                  onClick={handleBack}
                  aria-label="Back"
                >
                  <i className="fas fa-chevron-left" aria-hidden="true"></i>
                </button>
              )}
              <h1 className="modern-title">Messages</h1>
              <div className="online-indicator" aria-live="polite">
                <span className="indicator-dot"></span>
                <span className="indicator-text">
                  Online •{" "}
                  {
                    (contacts || []).filter((contact) => {
                      const id = contact?.person?._id;
                      if (!id) return false;
                      return (
                        getPresence(id)?.isActive ??
                        connectProfileStatusMap[id] ??
                        activeConnects.includes(id)
                      );
                    }).length
                  }
                </span>
              </div>
            </div>
            <div className="header-actions" ref={messageMenuRef}>
              <div className="header-actions-row">
                {markAllButton("header")}
                <button
                  type="button"
                  onClick={handleMsgOptionClick}
                  onKeyDown={(e) => {
                    if (e.key === "Enter" || e.key === " ") {
                      e.preventDefault();
                      handleMsgOptionClick();
                    }
                  }}
                  className="action-button"
                  aria-label="Message options"
                  aria-expanded={messageOption}
                  aria-haspopup="true"
                >
                  <i className="fas fa-ellipsis-h"></i>
                </button>
              </div>
              {messageOption && <MessageOptionMenu />}
            </div>
          </div>
        </div>

        {/* Search Section */}
        <div className="search-section">
          <div className="search-container">
            <i className="fas fa-search search-icon"></i>
            <input
              ref={searchInputRef}
              type="text"
              placeholder="Search conversations..."
              className="search-input"
              value={searchQuery}
              onChange={(e) => {
                setSearchQuery(e.target.value);
                setFocusedIndex(-1);
              }}
              onKeyDown={(e) => {
                if (e.key === "ArrowDown" && filteredContacts.length > 0) {
                  e.preventDefault();
                  setFocusedIndex(0);
                }
                if (e.key === "Escape" && searchQuery) {
                  setSearchQuery("");
                }
              }}
              aria-label="Search conversations"
              role="searchbox"
            />
            {searchQuery && (
              <button
                type="button"
                className="clear-search-btn"
                aria-label="Clear search"
                onClick={() => {
                  setSearchQuery("");
                  searchInputRef.current && searchInputRef.current.focus();
                }}
              >
                <i className="fas fa-times"></i>
              </button>
            )}
          </div>
        </div>

        {/* Chat List Section */}
        <div className="modern-chat-list-container">
          <div className="chat-list-header">
            <span className="list-title">All Contacts</span>
            <span className="chat-list-header-actions">
              <span className="chat-count">
                {searchQuery
                  ? `${filteredContacts.length}/${contacts?.length || 0}`
                  : contacts?.length || 0}
              </span>
            </span>
          </div>

          <ul
            className="modern-chat-list"
            role="listbox"
            aria-label="Conversation list"
            data-hides-bottom-nav=""
            ref={listRef}
            {...rowMenuHandlers}
            onKeyDown={(e) => {
              if (filteredContacts.length === 0) return;
              if (
                ["ArrowDown", "ArrowUp", "Home", "End", "Enter"].includes(e.key)
              ) {
                e.preventDefault();
              }
              if (e.key === "ArrowDown") {
                setFocusedIndex((prev) =>
                  Math.min(
                    (prev < 0 ? -1 : prev) + 1,
                    filteredContacts.length - 1,
                  ),
                );
              } else if (e.key === "ArrowUp") {
                setFocusedIndex((prev) =>
                  Math.max((prev < 0 ? 0 : prev) - 1, 0),
                );
              } else if (e.key === "Home") {
                setFocusedIndex(0);
              } else if (e.key === "End") {
                setFocusedIndex(filteredContacts.length - 1);
              } else if (e.key === "Enter") {
                const el = itemRefs.current[focusedIndex];
                if (el) {
                  el.click();
                }
              }
            }}
          >
            {contacts.length > 0 ? (
              filteredContacts.length > 0 ? (
                filteredContacts.map((contactItem, index) => {
                  const contactPerson = contactItem.person;
                  const contactMessages = contactItem.messages || [];
                  const authorFullName =
                    contactPerson?.fullName ||
                    (contactPerson?.user
                      ? `${contactPerson?.user?.firstName || ""} ${contactPerson?.user?.surname || ""}`.trim()
                      : "");
                  if (!authorFullName) return null;
                  // Only a message I received can be unread.
                  const isMsgSeen = contactMessages[0]
                    ? idOf(contactMessages[0].receiverId) !== idOf(myId) ||
                      Boolean(contactMessages[0].isSeen)
                    : true;
                  const isActive =
                    idOf(contactPerson._id) === idOf(params.profile);
                  const profileIsActive =
                    getPresence(contactPerson._id)?.isActive ??
                    connectProfileStatusMap[contactPerson._id];
                  const isOnline =
                    profileIsActive !== undefined
                      ? profileIsActive
                      : contactItem.isOnline ||
                        activeConnects.includes(contactPerson._id);
                  const unreadCount = (contactMessages || []).reduce(
                    (count, m) => {
                      return (
                        count +
                        (m && idOf(m.receiverId) === idOf(myId) && !m.isSeen
                          ? 1
                          : 0)
                      );
                    },
                    0,
                  );
                  const lastMessage = contactMessages[0] || {};
                  const isOutgoing =
                    lastMessage && idOf(lastMessage.senderId) === idOf(myId);

                  return (
                    <li
                      key={contactPerson._id || index}
                      className={`modern-chat-item ${isActive ? "active" : ""} ${!isMsgSeen ? "unread" : ""} ${focusedIndex === index ? "focused" : ""} ${rowMenu?.id === idOf(contactPerson._id) ? "menu-open" : ""}`}
                      data-id={contactPerson._id}
                      onClick={goToLink}
                      onKeyDown={(e) => {
                        if (e.key === "Enter" || e.key === " ") {
                          e.preventDefault();
                          goToLink(e);
                        }
                      }}
                      role="option"
                      aria-selected={focusedIndex === index}
                      tabIndex={focusedIndex === index ? 0 : -1}
                      ref={(el) => {
                        itemRefs.current[index] = el;
                      }}
                      style={{ "--animation-delay": `${index * 0.05}s` }}
                    >
                      <div className="chat-item-content chat-card">
                        <div className="avatar-section">
                          <div className="avatar-container">
                            <UserPP
                              profilePic={contactPerson.profilePic}
                              profile={contactPerson._id} username={contactPerson?.username}
                              active={isOnline}
                            />
                          </div>
                        </div>
                        <div className="chat-info">
                          <div className="chat-header">
                            <h3 className="contact-name">{authorFullName}</h3>
                            <div className="message-meta">
                              {unreadCount > 0 && (
                                <span
                                  className="unread-count"
                                  aria-label={`${unreadCount} unread messages`}
                                >
                                  {unreadCount}
                                </span>
                              )}
                              {contactMessages.length === 0 && contactItem.request?.at && (
                                <span className="message-time" title={moment(contactItem.request.at).format("LT, ll")}>
                                  {getShortTimeAgo(contactItem.request.at)}
                                </span>
                              )}
                              {contactMessages.length > 0 && (
                                <span
                                  className="message-time"
                                  title={moment(lastMessage.timestamp).format(
                                    "LT, ll",
                                  )}
                                >
                                  {getShortTimeAgo(lastMessage.timestamp)}
                                </span>
                              )}
                            </div>
                          </div>
                          <div
                            className="last-message-preview"
                            style={{ display: "block" }}
                          >
                            {isOutgoing && contactMessages.length > 0 && (
                              <MessageStatusIcon
                                status={getMessageStatus(lastMessage)}
                              />
                            )}
                            <span className="message-text">
                              {isOutgoing && contactMessages.length > 0 && (
                                <span className="you-prefix">You: </span>
                              )}
                              {requestText(contactItem) || getLastMessagePreview(lastMessage)}
                            </span>
                            {contactItem.request?.kind === "received" && (
                              <RequestActions personId={contactPerson._id} name={authorFullName} onAnswered={onRequestAnswered} />
                            )}
                          </div>
                        </div>
                      </div>

                      {rowMoreButton(authorFullName)}
                    </li>
                  );
                })
              ) : (
                <li className="empty-state no-results" role="note">
                  <div>
                    <i className="fas fa-inbox"></i>
                    <p>No conversations match "{searchQuery}"</p>
                    <button
                      type="button"
                      className="clear-search-secondary"
                      onClick={() => {
                        setSearchQuery("");
                        searchInputRef.current &&
                          searchInputRef.current.focus();
                      }}
                    >
                      Clear search
                    </button>
                  </div>
                </li>
              )
            ) : loading ? (
              <MsgListSkleton count={9} />
            ) : (
              <li className="empty-state no-results" role="note">
                <div>
                  <i className="fas fa-inbox"></i>
                  <p>No Messages Found</p>
                </div>
              </li>
            )}
          </ul>
        </div>
        {rowMenuElement}

        {/* Footer Actions */}
        <div className="chat-list-footer">
          <button
            className="footer-action-btn"
            onClick={() => navigate("/connects/suggestions")}
          >
            <i className="fas fa-plus"></i>
            <span>New Chat</span>
          </button>
        </div>
      </div>
    </Fragment>
  );
});

MessageList.displayName = "MessageList";

export default MessageList;
