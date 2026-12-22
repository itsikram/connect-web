import { imageAtWidth, screenImage } from "../utils/imageUrl";
import React, {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useState,
  useRef,
} from "react";
import { setLoading } from "../services/actions/optionAction";
import { useDispatch, useSelector } from "react-redux";
import { useParams } from "react-router-dom";
import api, { invalidateGetCache } from "../api/api";
import socket from "../common/socket";
import UserPP from "../components/UserPP";
import {
  fetchProfileCached,
  invalidateCachedResource,
} from "../utils/requestCache";
import { getProfileSuccess } from "../services/actions/profileActions";
import moment from "moment";
import { getPresence, usePresence } from "../utils/presence";
import SingleMessage from "../components/Message/SingleMessage";
import { groupInfo } from "../utils/chatGrouping";
import $ from "jquery";
import { newMessage, seenMessage } from "../services/actions/messageActions";
import ChatHeader from "../components/Message/ChatHeader";
import ChatFooter from "../components/Message/ChatFooter";
import SingleMsgSkleton from "../skletons/message/SingleMsgSkleton";
import defaultChatBackground from "../assets/images/default-chat-bg.svg";
import MessageCacheManager from "../utils/messageCacheManager";
import ContactCacheManager from "../utils/contactCacheManager";
import {
  CONVERSATION_DELETED_EVENT,
  clearConversationCaches,
} from "../utils/deleteConversation";
import useConnectChatSettings from "../hooks/useConnectChatSettings";
import { isRomanticMessage } from "../utils/chatThemes";
import LoveEmojiRain from "../components/Message/LoveEmojiRain";
import MoodRainbow from "../components/Message/MoodRainbow";
import {
  emitChatMessage,
  idOf,
  isConversationMessage,
  applyMessageEdit,
  applySeenToMessages,
  messageKey,
  prependOlderMessages,
  reconcileWithSnapshot,
  sortMessages,
  upsertConfirmedMessage,
} from "../utils/optimisticMessage";
import {
  SECURE_MESSAGE_TYPE,
  SECURE_PLACEHOLDER,
} from "../components/Message/SecureMessage";
import { applyDelivered } from "../utils/messageStatus";
import {
  emitOutgoingMessage,
  ensureSocketConnected,
  retryPayloadFor,
} from "../utils/outgoingMessages";
import { showErrorToast } from "../utils/toastUtils";

const NEAR_BOTTOM_PX = 100;
// Show the "jump to latest" button once the reader is this far up.
const FAR_FROM_BOTTOM_PX = 600;
const PAGE_SIZE = 20;

// "Today", "Yesterday", "Monday", "12 Mar 2026" — shown when the day changes.
const dayLabelFor = (msg, previous) => {
  const day = moment(msg?.timestamp);
  if (!day.isValid()) return null;
  if (previous && moment(previous.timestamp).isSame(day, "day")) return null;
  const today = moment().startOf("day");
  const diff = today.diff(day.clone().startOf("day"), "days");
  if (diff === 0) return "Today";
  if (diff === 1) return "Yesterday";
  if (diff > 1 && diff < 7) return day.format("dddd");
  return day.format(day.isSame(today, "year") ? "D MMM" : "D MMM YYYY");
};

// Function to calculate image brightness
const getImageBrightness = async (imageUrl) => {
  return new Promise((resolve) => {
    try {
      if (!imageUrl) {
        resolve(128);
        return;
      }
      const img = new Image();
      img.crossOrigin = "Anonymous";
      img.onload = () => {
        try {
          const canvas = document.createElement("canvas");
          const ctx = canvas.getContext("2d");
          const maxSize = 100;
          const width = Math.min(img.width, maxSize);
          const height = Math.min(img.height, maxSize);
          canvas.width = width;
          canvas.height = height;
          ctx.drawImage(img, 0, 0, width, height);
          const imageData = ctx.getImageData(0, 0, width, height);
          const data = imageData.data;
          let totalBrightness = 0;
          const pixelCount = data.length / 4;
          for (let i = 0; i < data.length; i += 4) {
            const r = data[i];
            const g = data[i + 1];
            const b = data[i + 2];
            const brightness = 0.299 * r + 0.587 * g + 0.114 * b;
            totalBrightness += brightness;
          }
          const averageBrightness = totalBrightness / pixelCount;
          resolve(averageBrightness);
        } catch (error) {
          resolve(128);
        }
      };
      img.onerror = () => resolve(128);
      img.src = imageUrl;
    } catch (error) {
      resolve(128);
    }
  });
};

const Chat = () => {
  const dispatch = useDispatch();
  const profile = useSelector((state) => state.profile);
  const settings = useSelector((state) => state.setting);
  const userId = profile._id;
  const profileRef = useRef(profile);
  const blockStatusRef = useRef({
    loaded: false,
    iBlocked: false,
    blockedMe: false,
  });
  const blockLiveEpochRef = useRef(0);
  const [connectProfile, setConnectProfile] = useState({});
  const [isBlockedMe, setIsBlockedMe] = useState(false);
  const [isBlocked, setIsBlocked] = useState(false);
  const [lastSeen, setLastSeen] = useState(false);
  const [isDarkBackground, setIsDarkBackground] = useState(false);

  const [room, setRoom] = useState("");
  const [isActive, setIsActive] = useState(false);
  const [isReplying, setIsReplying] = useState(false);
  const [isPreview, setIsPreview] = useState(false);
  const [messages, setMessages] = useState([]);
  const [isTyping, setIsTyping] = useState(false);
  const [isMsgLoading, setIsMsgLoading] = useState(false);
  // The conversation whose first page has come back (or failed). Until then
  // the chat shows its skeleton, never the "no messages yet" screen.
  const [loadedConversationId, setLoadedConversationId] = useState(null);
  const [isLoadingOlderMessages, setIsLoadingOlderMessages] = useState(false);
  const [typeMessage, setTypeMessage] = useState("");
  const [hasMoreMessages, setHasMoreMessages] = useState(true);
  const [isWindowFocused, setIsWindowFocused] = useState(() => {
    if (typeof document === "undefined") return true;
    return document.visibilityState === "visible" && document.hasFocus();
  });
  // Default as "at bottom" so load-older logic does not run until the user scrolls (real % from handler).
  const [scrollPercent, setScrollPercent] = useState(100);
  const [replyData, setReplyData] = useState({ messageId: null, body: null });
  const msgListRef = useRef(null);
  const messageInput = useRef(null);
  const chatHeader = useRef(null);
  const chatFooter = useRef(null);
  const isNearBottomRef = useRef(true);
  const pendingScrollRestoreRef = useRef(null);
  const pendingFollowLatestRef = useRef(false);
  const hasInitialScrolledRef = useRef(false);
  // Which conversation the messages on screen were last loaded fresh for.
  // The cache is only written for that conversation: a plain boolean let
  // the previous chat's messages be saved into the next chat's cache on a
  // switch, and they then showed up inside the wrong conversation.
  const freshLoadedForRef = useRef(null);
  const cachedMessageIdsRef = useRef(new Set());
  const isMsgLoadingRef = useRef(false);
  const typingTimeoutRef = useRef(null);
  const markedSeenIdsRef = useRef(new Set());

  const chatNewAttachment = useRef(null);
  const messageActionButtonContainer = useRef(null);

  const getDistanceFromBottom = useCallback((el) => {
    if (!el) return 0;
    return el.scrollHeight - el.scrollTop - el.clientHeight;
  }, []);

  const checkIsNearBottom = useCallback(
    (el, threshold = NEAR_BOTTOM_PX) => {
      if (!el) return true;
      return getDistanceFromBottom(el) <= threshold;
    },
    [getDistanceFromBottom],
  );

  const params = useParams();
  const connectId = params.profile;
  // The conversation on screen right now, for async work that must not land
  // in a different chat after the user switched.
  const activeConnectRef = useRef(connectId);
  activeConnectRef.current = connectId;
  const [newBelowCount, setNewBelowCount] = useState(0);
  const newBelowIdsRef = useRef(new Set());
  const [isFarFromBottom, setIsFarFromBottom] = useState(false);
  const { theme, wallpaper, settings: chatAppearance } = useConnectChatSettings(
    connectId,
  );
  const [loveRainBurst, setLoveRainBurst] = useState(0);
  const themeRef = useRef(theme);
  const lastLoveRainRef = useRef(0);
  const canMarkAsSeen =
    isWindowFocused &&
    (typeof document === "undefined" || document.visibilityState === "visible");

  useEffect(() => {
    themeRef.current = theme;
  }, [theme]);

  useEffect(() => {
    profileRef.current = profile;
  }, [profile]);

  const triggerLoveRain = useCallback((text) => {
    if (!themeRef.current?.loveRain) return;
    if (!isRomanticMessage(text)) return;
    const now = Date.now();
    if (now - lastLoveRainRef.current < 400) return;
    lastLoveRainRef.current = now;
    setLoveRainBurst((count) => count + 1);
  }, []);

  const scrollToLastMessage = useCallback((behavior = "smooth") => {
    const el = msgListRef.current;
    if (!el) return;

    const doScroll = () => {
      const list = msgListRef.current;
      if (!list) return;
      list.scrollTo({
        top: list.scrollHeight,
        behavior,
      });
      isNearBottomRef.current = true;
      setScrollPercent(100);
    };

    // Wait until the new bubble is laid out before scrolling.
    requestAnimationFrame(() => {
      doScroll();
      requestAnimationFrame(doScroll);
    });
  }, []);

  useEffect(() => {
    isMsgLoadingRef.current = isMsgLoading;
  }, [isMsgLoading]);

  // Keep chat read receipts tied to actual window focus/visibility.
  useEffect(() => {
    if (typeof document === "undefined") return undefined;

    const syncWindowFocus = () => {
      setIsWindowFocused(
        document.visibilityState === "visible" && document.hasFocus(),
      );
    };

    syncWindowFocus();
    window.addEventListener("focus", syncWindowFocus);
    window.addEventListener("blur", syncWindowFocus);
    document.addEventListener("visibilitychange", syncWindowFocus);

    return () => {
      window.removeEventListener("focus", syncWindowFocus);
      window.removeEventListener("blur", syncWindowFocus);
      document.removeEventListener("visibilitychange", syncWindowFocus);
    };
  }, []);

  // Persist conversation changes after fresh data has been loaded once.
  useEffect(() => {
    if (!userId || !connectId || freshLoadedForRef.current !== connectId) return;
    MessageCacheManager.setCachedMessages(
      userId,
      connectId,
      messages.filter(
        (m) =>
          m &&
          m._id &&
          !m.isOptimistic &&
          isConversationMessage(m, userId, connectId),
      ),
    );
  }, [messages, userId, connectId]);

  const fetchChatHistory = useCallback(
    async (profileId, connectIdArg, limit = 20) => {
      try {
        const response = await api.get("/message/getChatHistory", {
          params: {
            profileId,
            connectId: connectIdArg,
            limit,
          },
        });

        const messages = (
          Array.isArray(response?.data?.messages) ? response.data.messages : []
        ).filter((m) => isConversationMessage(m, profileId, connectIdArg));
        const hasMore =
          typeof response?.data?.hasMore === "boolean"
            ? response.data.hasMore
            : messages.length >= limit;

        return { messages, hasMore, ok: true };
      } catch (error) {
        console.error("Error fetching messages:", error);
        return { messages: [], hasMore: false, ok: false };
      }
    },
    [],
  );

  const fetchOldMessages = useCallback(
    async (profileId, connectIdArg, beforeTimestamp, limit = 20) => {
      if (!beforeTimestamp) {
        return { messages: [], hasMore: false };
      }
      try {
        const response = await api.get("/message/getOldMessages", {
          params: {
            profileId,
            connectId: connectIdArg,
            beforeTimestamp,
            limit,
          },
        });

        const messages = Array.isArray(response?.data?.messages)
          ? response.data.messages
          : [];
        const hasMore =
          typeof response?.data?.hasMore === "boolean"
            ? response.data.hasMore
            : messages.length >= limit;

        return { messages, hasMore };
      } catch (error) {
        console.error("Error fetching old messages:", error);
        return { messages: [], hasMore: false };
      }
    },
    [],
  );

  useEffect(() => {
    if (!connectId || !canMarkAsSeen) return;
    dispatch(seenMessage(connectId));
  }, [connectId, canMarkAsSeen, dispatch]);

  useEffect(() => {
    const handleScroll = () => {
      const el = msgListRef.current;
      if (!el) return;
      const scrollTop = el.scrollTop;
      const maxScroll = el.scrollHeight - el.clientHeight;
      isNearBottomRef.current = checkIsNearBottom(el);
      // Not before the first jump to the bottom, or it flashes on open.
      const far =
        hasInitialScrolledRef.current &&
        getDistanceFromBottom(el) > FAR_FROM_BOTTOM_PX;
      setIsFarFromBottom((prev) => (prev === far ? prev : far));
      if (isNearBottomRef.current && newBelowIdsRef.current.size > 0) {
        newBelowIdsRef.current = new Set();
        setNewBelowCount(0);
      }
      // Ignore layout/programmatic scroll until the first jump-to-bottom finishes.
      // Otherwise chat-open fires getOldMessages while the list is still at 0%.
      if (!hasInitialScrolledRef.current) {
        if (maxScroll <= 0 || checkIsNearBottom(el)) {
          setScrollPercent(100);
        }
        return;
      }
      if (maxScroll <= 0) {
        setScrollPercent(100);
        return;
      }
      setScrollPercent((scrollTop / maxScroll) * 100);
    };

    const el = msgListRef.current;
    if (el) {
      el.addEventListener("scroll", handleScroll, { passive: true });
      handleScroll();
    }

    return () => {
      if (el) {
        el.removeEventListener("scroll", handleScroll);
      }
    };
  }, [connectId, checkIsNearBottom, getDistanceFromBottom]);

  const messagesRef = useRef(messages);
  useEffect(() => {
    messagesRef.current = messages;
  }, [messages]);

  const loadingOlderRef = useRef(false);

  // Keep viewport anchored when older messages are prepended.
  useLayoutEffect(() => {
    const restore = pendingScrollRestoreRef.current;
    const el = msgListRef.current;
    if (!restore || !el) return;
    el.scrollTop = restore.prevTop + (el.scrollHeight - restore.prevHeight);
    pendingScrollRestoreRef.current = null;
    isNearBottomRef.current = checkIsNearBottom(el);
  }, [messages, checkIsNearBottom]);

  // After a realtime message is painted, jump to it.
  useLayoutEffect(() => {
    if (pendingScrollRestoreRef.current) return;
    if (!pendingFollowLatestRef.current) return;
    pendingFollowLatestRef.current = false;
    scrollToLastMessage("smooth");
  }, [messages, scrollToLastMessage]);

  useEffect(() => {
    if (!connectId || !userId || !hasMoreMessages) return;
    if (!hasInitialScrolledRef.current) return;
    if (scrollPercent >= 30 || !Number.isFinite(scrollPercent)) return;
    const skip = messagesRef.current.length;
    if (skip === 0) return;
    if (loadingOlderRef.current || isMsgLoadingRef.current) return;

    const oldestMessage = messagesRef.current[0];
    const beforeTimestamp =
      oldestMessage?.timestamp || oldestMessage?.createdAt;
    if (!beforeTimestamp) return;

    const requestConnect = connectId;
    const isStale = () => activeConnectRef.current !== requestConnect;
    loadingOlderRef.current = true;
    setIsLoadingOlderMessages(true);
    (async () => {
      setIsMsgLoading(true);
      try {
        const response = await fetchOldMessages(
          userId,
          requestConnect,
          beforeTimestamp,
          PAGE_SIZE,
        );
        // The user opened another chat meanwhile: these belong to the old one.
        if (isStale()) return;
        const older = (response.messages || []).filter((m) =>
          isConversationMessage(m, userId, requestConnect),
        );
        if (older.length === 0) {
          setHasMoreMessages(false);
          return;
        }
        // Capture just before prepend so socket updates during fetch cannot corrupt restore.
        const el = msgListRef.current;
        if (el) {
          pendingScrollRestoreRef.current = {
            prevHeight: el.scrollHeight,
            prevTop: el.scrollTop,
          };
        }
        setMessages((prev) => prependOlderMessages(older, prev));
        setHasMoreMessages(response.hasMore);
      } catch (error) {
        pendingScrollRestoreRef.current = null;
        console.error("Error loading older messages:", error);
      } finally {
        if (!isStale()) {
          loadingOlderRef.current = false;
          setIsLoadingOlderMessages(false);
          setIsMsgLoading(false);
        }
      }
    })();
    // Intentionally omit isMsgLoading: when it flips false, deps would match again and load every page in one burst.
  }, [scrollPercent, hasMoreMessages, userId, connectId, fetchOldMessages]);

  // WebSocket-based message sending with optimistic UI
  const sendMessage = async (messageData) => {
    const tempId = `temp-${Date.now()}-${Math.random().toString(36).slice(2)}`;
    const isSecure = messageData?.secure === true;
    // A secure message's text only travels in the socket payload; the list,
    // Redux, the chat list and every cache only ever see the placeholder.
    const optimisticMessage = {
      _id: tempId,
      tempId,
      senderId: userId,
      receiverId: connectId,
      message: isSecure ? SECURE_PLACEHOLDER : messageData.message,
      attachment: isSecure ? null : messageData.attachment,
      parent: messageData.parent,
      messageType: isSecure
        ? SECURE_MESSAGE_TYPE
        : messageData.messageType || "text",
      ...(isSecure ? { secure: { state: "sealed" } } : {}),
      timestamp: new Date(),
      isOptimistic: true,
    };

    const payload = { ...messageData, tempId };

    pendingFollowLatestRef.current = true;
    setMessages((prev) => [...prev.filter(Boolean), optimisticMessage]);
    emitChatMessage(optimisticMessage);
    dispatch(newMessage(optimisticMessage, userId));
    scrollToLastMessage("smooth");
    if (!isSecure) triggerLoveRain(messageData.message);

    return new Promise((resolve, reject) => {
      deliverOutgoing(payload, tempId, { resolve, reject });
    });
  };

  // Send (or re-send) one of my messages and keep its bubble in step:
  // "not sent" until the server answers, confirmed when it does (even after
  // the timeout, e.g. once the socket reconnects), removed when refused.
  const deliverOutgoing = (payload, tempId, { resolve, reject } = {}) => {
    let settled = false;
    const settle = (fn, value) => {
      if (settled) return;
      settled = true;
      if (fn) fn(value);
    };
    emitOutgoingMessage(payload, {
      onTimeout: () => {
        setMessages((prev) =>
          prev.map((msg) =>
            msg && (msg._id === tempId || msg.tempId === tempId) && msg.isOptimistic
              ? { ...msg, sendFailed: true }
              : msg,
          ),
        );
        console.warn("Message not confirmed by server within timeout");
        settle(resolve, null);
      },
      onRejected: (err) => {
        setMessages((prev) =>
          prev.filter(
            (msg) => msg && msg._id !== tempId && msg.tempId !== tempId,
          ),
        );
        // The caller shows the error; nobody is waiting after a timeout or
        // for a retry.
        if (settled || !reject) {
          showErrorToast(err?.message || "Message not sent.", {
            toastId: `send-failed-${connectId}`,
          });
        }
        settle(reject, err);
      },
      onConfirmed: (updatedMessage) => {
        if (updatedMessage?._id) {
          setMessages((prev) =>
            upsertConfirmedMessage(prev, updatedMessage, tempId),
          );
          emitChatMessage(updatedMessage);
          dispatch(newMessage(updatedMessage, userId));
        }
        settle(resolve, updatedMessage);
      },
    });
    // Offline: the message waits in the socket buffer (shown as "not sent")
    // and goes out on reconnect, so the composer is free for the next one.
    if (!socket.connected) settle(resolve, null);
  };

  // "Retry" on a message that was not sent: same payload, same tempId.
  const retryMessage = (msg) => {
    const tempId = String(msg?.tempId || msg?._id || "");
    const payload = retryPayloadFor(msg, { userId, connectId });
    if (!tempId || !payload) {
      showErrorToast("This message can no longer be sent. Please write it again.", {
        toastId: `retry-failed-${tempId}`,
      });
      return;
    }
    ensureSocketConnected();
    setMessages((prev) =>
      prev.map((m) =>
        m && (m._id === msg._id || (msg.tempId && m.tempId === msg.tempId))
          ? { ...m, sendFailed: false, isOptimistic: true }
          : m,
      ),
    );
    deliverOutgoing(payload, tempId);
  };

  // Mark all unseen messages from connect as seen (one batched POST)
  const markMessageAsSeen = useCallback(async () => {
    try {
      if (!canMarkAsSeen) return;

      const unseenMessageIds = messagesRef.current
        .filter(
          (msg) =>
            msg &&
            String(msg.senderId) === String(connectId) &&
            !msg.isSeen &&
            !msg.isOptimistic,
        )
        .map((msg) => String(msg?._id || ""))
        .filter((id) => id && !markedSeenIdsRef.current.has(id));

      if (unseenMessageIds.length === 0) return;

      unseenMessageIds.forEach((id) => markedSeenIdsRef.current.add(id));
      try {
        await api.post("/message/seen", { messageIds: unseenMessageIds });
      } catch (error) {
        unseenMessageIds.forEach((id) => markedSeenIdsRef.current.delete(id));
        throw error;
      }

      // Messages that arrive while the chat is open land in the Redux store as
      // unseen too; clear them so the header / bottom-bar badges drop.
      dispatch(seenMessage(connectId));

      const unseenIdSet = new Set(unseenMessageIds);
      setMessages((prevMessages) =>
        prevMessages.map((msg) =>
          unseenIdSet.has(String(msg?._id)) ? { ...msg, isSeen: true } : msg,
        ),
      );
    } catch (error) {
      console.error("Error marking messages as seen:", error);
    }
  }, [connectId, canMarkAsSeen, dispatch]);

  // Opening a conversation clears its OS notifications (Web Push and page
  // notifications both use the `chat-<senderId>` tag).
  useEffect(() => {
    if (!connectId || typeof navigator === "undefined") return;
    navigator.serviceWorker?.ready
      ?.then((registration) =>
        registration.getNotifications({ tag: `chat-${connectId}` }),
      )
      .then((notifications) => {
        (notifications || []).forEach((notification) => notification.close());
      })
      .catch(() => {});
  }, [connectId]);

  // Real-time socket listeners for new messages
  useEffect(() => {
    if (!connectId || !userId) return;

    // Join the chat room
    const roomId = [userId, connectId].sort().join("_");
    socket.emit("joinRoom", roomId);

    const appendIncomingMessage = (updatedMessage) => {
      if (!updatedMessage?._id) return;

      // Follow new messages only when the reader is at the bottom (or sent
      // it); someone reading older messages is not yanked down. They get a
      // "new messages" button instead.
      const isMine = idOf(updatedMessage.senderId) === idOf(userId);
      const alreadyShown = messagesRef.current.some(
        (m) => idOf(m?._id) === idOf(updatedMessage._id),
      );
      if (isMine || isNearBottomRef.current) {
        pendingFollowLatestRef.current = true;
      } else if (!alreadyShown) {
        newBelowIdsRef.current.add(idOf(updatedMessage._id));
        setNewBelowCount(newBelowIdsRef.current.size);
      }

      setMessages((prev) =>
        upsertConfirmedMessage(prev, updatedMessage, updatedMessage.tempId),
      );
      emitChatMessage(updatedMessage);
      dispatch(newMessage(updatedMessage, userId));

      if (idOf(updatedMessage.senderId) !== idOf(userId)) {
        triggerLoveRain(updatedMessage.message);
      }
    };

    // Listen for new messages in this room
    const handleNewMessage = (data) => {
      if (
        data?.updatedMessage &&
        isConversationMessage(data.updatedMessage, userId, connectId)
      ) {
        appendIncomingMessage(data.updatedMessage);
      }
    };

    const handleNewMessageToUser = (data) => {
      if (
        data?.updatedMessage &&
        isConversationMessage(data.updatedMessage, userId, connectId)
      ) {
        appendIncomingMessage(data.updatedMessage);
      }
    };

    const handleMessageSent = (data) => {
      if (
        data?.updatedMessage &&
        isConversationMessage(data.updatedMessage, userId, connectId)
      ) {
        appendIncomingMessage(data.updatedMessage);
      }
    };

    const handleTyping = (data = {}) => {
      if (String(data?.receiverId) !== String(userId)) return;
      if (data?.senderId && String(data.senderId) !== String(connectId)) return;

      if (data?.isTyping) {
        setIsTyping(true);
        setTypeMessage(typeof data?.type === "string" ? data.type : "");

        if (typingTimeoutRef.current) {
          clearTimeout(typingTimeoutRef.current);
        }
        typingTimeoutRef.current = setTimeout(() => {
          setIsTyping(false);
          setTypeMessage("");
        }, 1800);
      } else {
        setIsTyping(false);
        setTypeMessage("");
        if (typingTimeoutRef.current) {
          clearTimeout(typingTimeoutRef.current);
          typingTimeoutRef.current = null;
        }
      }
    };

    const handleMessageSeen = (data) => {
      setMessages((prev) =>
        applySeenToMessages(prev, data, userId, connectId),
      );
    };

    // My messages reached the receiver's open app: double check.
    const handleMessagesDelivered = (data) => {
      if (
        data?.senderId &&
        data?.receiverId &&
        !isConversationMessage(data, userId, connectId)
      ) {
        return;
      }
      setMessages((prev) => applyDelivered(prev, data));
    };

    const handleDeleteMessage = (deletedMessageId) => {
      setMessages((prev) =>
        prev.filter((msg) => String(msg._id) !== String(deletedMessageId)),
      );
    };

    // Either participant deleted the whole conversation (socket for the other
    // side and other tabs, window event for this tab).
    const handleConversationDeleted = (data) => {
      const payload = data?.detail || data || {};
      if (String(payload.profileId) !== String(userId)) return;
      if (String(payload.connectId) !== String(connectId)) return;
      clearConversationCaches(userId, connectId);
      cachedMessageIdsRef.current = new Set();
      setMessages([]);
    };

    const handleMessageEdited = (payload) => {
      if (!isConversationMessage(payload, userId, connectId)) return;
      setMessages((prev) => applyMessageEdit(prev, payload));
    };

    const handleSecureOpened = (data = {}) => {
      if (!isConversationMessage(data, userId, connectId)) return;
      const openedId = idOf(data.messageId || data._id);
      setMessages((prev) =>
        prev.map((msg) =>
          idOf(msg?._id) === openedId
            ? {
                ...msg,
                secure: {
                  ...(msg.secure || {}),
                  state: "opened",
                  openedAt: data.openedAt || new Date().toISOString(),
                },
              }
            : msg,
        ),
      );
    };

    const handleReactionUpdate = (payload) => {
      const updatedMessage = payload?.message || payload;
      if (
        !updatedMessage?._id ||
        !isConversationMessage(updatedMessage, userId, connectId)
      ) {
        return;
      }
      const reacts = Array.isArray(payload?.reactions)
        ? payload.reactions
        : updatedMessage.reacts;
      setMessages((prevMessages) =>
        prevMessages.map((message) =>
          idOf(message?._id) === idOf(updatedMessage._id)
            ? { ...message, reacts: reacts || [] }
            : message,
        ),
      );
    };

    socket.on("newMessage", handleNewMessage);
    socket.on("newMessageToUser", handleNewMessageToUser);
    socket.on("messageSent", handleMessageSent);
    socket.on("typing", handleTyping);
    socket.on("messageSeen", handleMessageSeen);
    socket.on("seenMessage", handleMessageSeen);
    socket.on("messagesDelivered", handleMessagesDelivered);
    socket.on("messageReactionUpdated", handleReactionUpdate);
    socket.on("deleteMessage", handleDeleteMessage);
    socket.on("messageEdited", handleMessageEdited);
    socket.on("conversationDeleted", handleConversationDeleted);
    window.addEventListener(CONVERSATION_DELETED_EVENT, handleConversationDeleted);
    socket.on("secureMessageOpened", handleSecureOpened);

    const rejoinRoom = () => {
      socket.emit("joinRoom", roomId);
    };
    socket.on("connect", rejoinRoom);

    return () => {
      socket.off("newMessage", handleNewMessage);
      socket.off("newMessageToUser", handleNewMessageToUser);
      socket.off("messageSent", handleMessageSent);
      socket.off("typing", handleTyping);
      socket.off("messageSeen", handleMessageSeen);
      socket.off("seenMessage", handleMessageSeen);
      socket.off("messagesDelivered", handleMessagesDelivered);
      socket.off("messageReactionUpdated", handleReactionUpdate);
      socket.off("deleteMessage", handleDeleteMessage);
      socket.off("messageEdited", handleMessageEdited);
      socket.off("conversationDeleted", handleConversationDeleted);
      window.removeEventListener(
        CONVERSATION_DELETED_EVENT,
        handleConversationDeleted,
      );
      socket.off("secureMessageOpened", handleSecureOpened);
      socket.off("connect", rejoinRoom);
      if (typingTimeoutRef.current) {
        clearTimeout(typingTimeoutRef.current);
        typingTimeoutRef.current = null;
      }
      socket.emit("leaveRoom", roomId);
    };
  }, [connectId, userId, scrollToLastMessage, dispatch, triggerLoveRain]);

  // Get online status from contacts data (no separate API calls)
  const getOnlineStatusFromContacts = useCallback(
    function () {
      // Try to get online status from localStorage or Redux store if available
      try {
        const scopedContactsKey = userId ? `contactsData_${userId}` : null;
        const contactsData = scopedContactsKey
          ? localStorage.getItem(scopedContactsKey)
          : null;

        if (contactsData) {
          const contacts = JSON.parse(contactsData);
          const connectContact = contacts.find(
            (c) => c.person?._id === connectId,
          );
          if (connectContact) {
            return {
              isActive: connectContact.isOnline || false,
              lastSeen: connectContact.lastSeen || null,
            };
          }
        }
      } catch (error) {
        console.error("Error getting online status from contacts:", error);
      }
      return { isActive: false, lastSeen: null };
    },
    [connectId, userId],
  );

  useEffect(
    function () {
      if (!connectId || !userId) return;

      const setOnlineStatus = function () {
        const statusData = getOnlineStatusFromContacts();
        setIsActive(statusData.isActive);

        if (statusData.lastSeen) {
          const lastSeenTimeStamp = moment(statusData.lastSeen);
          const currentTimeStamp = moment(Date.now());
          const diffDays = currentTimeStamp.diff(lastSeenTimeStamp, "days");

          let formattedTime;
          if (diffDays === 0) {
            formattedTime = lastSeenTimeStamp.format("hh:mm A");
          } else if (diffDays > 365) {
            formattedTime = lastSeenTimeStamp.format("MM/YY hh:mm A");
          } else {
            formattedTime = lastSeenTimeStamp.format("DD/MM hh:mm A");
          }

          setLastSeen(formattedTime);
        }
      };

      // Live socket presence (below) takes over once it is known.
      if (!getPresence(connectId)) setOnlineStatus();
    },
    [connectId, userId, getOnlineStatusFromContacts],
  );

  // Realtime online/offline + last seen for this chat's connect.
  const livePresence = usePresence(connectId);
  useEffect(() => {
    if (!livePresence) return;
    setIsActive(livePresence.isActive);
    if (livePresence.isActive || !livePresence.lastSeen) {
      setLastSeen(false);
      return;
    }
    const lastSeenTimeStamp = moment(livePresence.lastSeen);
    const diffDays = moment(Date.now()).diff(lastSeenTimeStamp, "days");
    setLastSeen(
      lastSeenTimeStamp.format(
        diffDays === 0
          ? "hh:mm A"
          : diffDays > 365
            ? "MM/YY hh:mm A"
            : "DD/MM hh:mm A",
      ),
    );
  }, [livePresence]);

  useEffect(
    function () {
      if (!connectId) return;

      let isCancelled = false;
      // Prevent stale header avatar while profile is loading for a new route.
      const cachedConnectProfile = ContactCacheManager.getCachedContact(
        userId,
        connectId,
      );
      setConnectProfile(
        cachedConnectProfile || { _id: connectId, profilePic: "" },
      );
      if (cachedConnectProfile && !getPresence(connectId)) {
        setIsActive(Boolean(cachedConnectProfile.isActive));
        setLastSeen(cachedConnectProfile.lastSeen || false);
      }

      const loadProfile = async () => {
        try {
          let profileData = await fetchProfileCached(connectId, {
            ttlMs: 60000,
            storageTtlMs: 300000,
            lite: true,
          });

          // If cached data is partial/missing, force a fresh profile fetch.
          if (!profileData || !profileData._id) {
            profileData = await fetchProfileCached(connectId, {
              ttlMs: 60000,
              storageTtlMs: 300000,
              lite: true,
              forceRefresh: true,
            });
          }

          if (isCancelled) return;

          if (profileData && profileData._id) {
            setConnectProfile(profileData);
          } else {
            setConnectProfile((prev) => ({
              ...(prev || {}),
              _id: connectId,
              profilePic: prev?.profilePic || "",
            }));
          }
          dispatch(setLoading(false));
        } catch (e) {
          if (isCancelled) return;
          setConnectProfile((prev) => ({
            ...(prev || {}),
            _id: connectId,
            profilePic: prev?.profilePic || "",
          }));
          console.log(e);
        }
      };

      loadProfile();

      return function () {
        isCancelled = true;
      };
    },
    [connectId, dispatch],
  );

  useEffect(() => {
    blockStatusRef.current = {
      loaded: false,
      iBlocked: false,
      blockedMe: false,
    };
    blockLiveEpochRef.current += 1;
    setIsBlockedMe(false);
    if (!connectId) {
      setIsBlocked(false);
      return;
    }
    setIsBlocked(
      Array.isArray(profileRef.current?.blockedUsers)
        ? profileRef.current.blockedUsers.some(
            (id) => String(id) === String(connectId),
          )
        : false,
    );
  }, [connectId]);

  const patchMyBlockedUsersInStore = useCallback(
    (shouldBlock, id) => {
      if (!id) return;
      const currentProfile = profileRef.current || {};
      const current = Array.isArray(currentProfile.blockedUsers)
        ? currentProfile.blockedUsers
        : [];
      const alreadyBlocked = current.some((item) => String(item) === String(id));
      if (shouldBlock === alreadyBlocked) return;
      const next = shouldBlock
        ? [...current, id]
        : current.filter((item) => String(item) !== String(id));
      dispatch(getProfileSuccess({ ...currentProfile, blockedUsers: next }));
    },
    [dispatch],
  );

  const applyLiveBlockUpdate = useCallback(
    ({ iBlocked, blockedMe, by, target } = {}) => {
      const myId = idOf(userId);
      const currentConnect = idOf(connectId);
      if (!myId || !currentConnect) return;

      const byId = by != null ? idOf(by) : "";
      const targetId = target != null ? idOf(target) : "";

      let nextIBlocked = iBlocked;
      let nextBlockedMe = blockedMe;

      if (typeof nextIBlocked !== "boolean") {
        if (byId === myId && targetId === currentConnect) nextIBlocked = true;
      }
      if (typeof nextBlockedMe !== "boolean") {
        if (byId === currentConnect && targetId === myId) nextBlockedMe = true;
      }

      if (typeof nextIBlocked === "boolean") {
        blockStatusRef.current.iBlocked = nextIBlocked;
        blockStatusRef.current.loaded = true;
        blockLiveEpochRef.current += 1;
        setIsBlocked(nextIBlocked);
        patchMyBlockedUsersInStore(nextIBlocked, connectId);
      }
      if (typeof nextBlockedMe === "boolean") {
        blockStatusRef.current.blockedMe = nextBlockedMe;
        blockStatusRef.current.loaded = true;
        blockLiveEpochRef.current += 1;
        setIsBlockedMe(nextBlockedMe);
        setConnectProfile((prev) => {
          if (!prev || idOf(prev._id) !== currentConnect) return prev;
          const current = Array.isArray(prev.blockedUsers)
            ? prev.blockedUsers
            : [];
          const hasMe = current.some((id) => idOf(id) === myId);
          if (nextBlockedMe === hasMe) return prev;
          return {
            ...prev,
            blockedUsers: nextBlockedMe
              ? [...current, userId]
              : current.filter((id) => idOf(id) !== myId),
          };
        });
      }
    },
    [connectId, userId, patchMyBlockedUsersInStore],
  );

  const refreshBlockStatus = useCallback(async () => {
    if (!connectId || !userId) return;
    const epoch = blockLiveEpochRef.current;
    try {
      const res = await api.get("connects/block-status", {
        params: { connectId },
      });
      if (!res?.data) return;
      if (epoch !== blockLiveEpochRef.current) return;
      applyLiveBlockUpdate({
        iBlocked: Boolean(res.data.iBlocked),
        blockedMe: Boolean(res.data.blockedMe),
      });
    } catch (error) {
      console.error("Error fetching block status:", error);
    }
  }, [connectId, userId, applyLiveBlockUpdate]);

  // Header block/unblock writes Redux; mirror that into the footer immediately.
  useEffect(() => {
    if (!connectId) return;
    const fromProfile = Array.isArray(profile?.blockedUsers)
      ? profile.blockedUsers.some((id) => idOf(id) === idOf(connectId))
      : false;
    if (fromProfile) {
      blockStatusRef.current.iBlocked = true;
      setIsBlocked(true);
      return;
    }
    if (blockStatusRef.current.loaded) {
      setIsBlocked(Boolean(blockStatusRef.current.iBlocked));
    }
  }, [connectId, profile?.blockedUsers]);

  useEffect(() => {
    if (!connectId || !userId) return undefined;
    let cancelled = false;
    const epoch = blockLiveEpochRef.current;

    (async () => {
      try {
        const res = await api.get("connects/block-status", {
          params: { connectId },
        });
        if (cancelled || !res?.data) return;
        if (epoch !== blockLiveEpochRef.current) return;
        applyLiveBlockUpdate({
          iBlocked: Boolean(res.data.iBlocked),
          blockedMe: Boolean(res.data.blockedMe),
        });
      } catch (error) {
        if (!cancelled) console.error("Error fetching block status:", error);
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [connectId, userId, applyLiveBlockUpdate]);

  useEffect(() => {
    if (!connectId || !userId) return undefined;

    const invalidateBlockCaches = () => {
      invalidateCachedResource(`profile:${connectId}`);
      invalidateCachedResource(`profileLite:${connectId}`);
      invalidateCachedResource(`profile:${userId}`);
      invalidateCachedResource(`profileLite:${userId}`);
      invalidateGetCache("/profile");
    };

    const handleUserBlocked = (payload = {}) => {
      const { by, target } = payload;
      if (idOf(by) === idOf(userId) && idOf(target) === idOf(connectId)) {
        applyLiveBlockUpdate({ iBlocked: true, by, target });
        invalidateBlockCaches();
      }
    };
    const handleBlockedByUser = (payload = {}) => {
      const { by, target } = payload;
      if (idOf(by) === idOf(connectId) && idOf(target) === idOf(userId)) {
        applyLiveBlockUpdate({ blockedMe: true, by, target });
        invalidateBlockCaches();
      }
    };
    const handleUserUnblocked = (payload = {}) => {
      const { by, target } = payload;
      if (idOf(by) === idOf(userId) && idOf(target) === idOf(connectId)) {
        applyLiveBlockUpdate({ iBlocked: false, by, target });
        invalidateBlockCaches();
      }
    };
    const handleUnblockedByUser = (payload = {}) => {
      const { by, target } = payload;
      if (idOf(by) === idOf(connectId) && idOf(target) === idOf(userId)) {
        applyLiveBlockUpdate({ blockedMe: false, by, target });
        invalidateBlockCaches();
      }
    };
    const handleMessageBlocked = (payload = {}) => {
      if (payload.receiverId && idOf(payload.receiverId) !== idOf(connectId)) {
        return;
      }
      refreshBlockStatus();
    };
    const handleWindowBlockStatus = (event) => {
      const detail = event?.detail || {};
      const detailConnect =
        detail.connectId ||
        (idOf(detail.by) === idOf(userId) ? detail.target : detail.by);
      if (detailConnect && idOf(detailConnect) !== idOf(connectId)) return;
      applyLiveBlockUpdate(detail);
    };

    socket.on("userBlocked", handleUserBlocked);
    socket.on("blockedByUser", handleBlockedByUser);
    socket.on("userUnblocked", handleUserUnblocked);
    socket.on("unblockedByUser", handleUnblockedByUser);
    socket.on("message_blocked", handleMessageBlocked);
    window.addEventListener("connect:block-status", handleWindowBlockStatus);

    return () => {
      socket.off("userBlocked", handleUserBlocked);
      socket.off("blockedByUser", handleBlockedByUser);
      socket.off("userUnblocked", handleUserUnblocked);
      socket.off("unblockedByUser", handleUnblockedByUser);
      socket.off("message_blocked", handleMessageBlocked);
      window.removeEventListener(
        "connect:block-status",
        handleWindowBlockStatus,
      );
    };
  }, [connectId, userId, applyLiveBlockUpdate, refreshBlockStatus]);

  useEffect(
    function () {
      if (!connectId || !userId) return;
      let cancelled = false;
      setRoom([userId, connectId].sort().join("_"));
      freshLoadedForRef.current = null;
      markedSeenIdsRef.current = new Set();
      newBelowIdsRef.current = new Set();
      setNewBelowCount(0);
      setIsFarFromBottom(false);
      setIsLoadingOlderMessages(false);
      const cachedMessages = sortMessages(
        (
          MessageCacheManager.getCachedMessages(userId, connectId) || []
        ).filter((message) => isConversationMessage(message, userId, connectId)),
      );
      cachedMessageIdsRef.current = new Set(
        (cachedMessages || [])
          .map((message) => idOf(message?._id))
          .filter(Boolean),
      );
      setMessages(cachedMessages || []);
      setHasMoreMessages(true);
      setScrollPercent(100);
      loadingOlderRef.current = false;
      hasInitialScrolledRef.current = false;
      pendingScrollRestoreRef.current = null;
      isNearBottomRef.current = true;

      const fetchInitialMessages = async function () {
        setIsMsgLoading(true);
        try {
          const response = await fetchChatHistory(userId, connectId, PAGE_SIZE);
          if (cancelled) return;

          if (response.ok) {
            const cachedIds = cachedMessageIdsRef.current;
            freshLoadedForRef.current = connectId;
            setMessages((prev) =>
              reconcileWithSnapshot(response.messages, prev, {
                knownIds: cachedIds,
              }),
            );
            cachedMessageIdsRef.current = new Set(
              response.messages
                .map((message) => idOf(message?._id))
                .filter(Boolean),
            );
            setHasMoreMessages(response.hasMore ?? false);
          } else {
            // Keep cached/live messages visible when the refresh fails.
            console.warn("Keeping cached messages because refresh failed");
          }
        } catch (error) {
          if (cancelled) return;
          console.error("Error fetching initial messages:", error);
        } finally {
          if (!cancelled) {
            setIsMsgLoading(false);
            setLoadedConversationId(connectId);
          }
        }
      };

      fetchInitialMessages();
      // Catch up after the tab was in the background (missed socket events,
      // deletes, seen receipts). Older pages the reader loaded stay in place.
      let lastRefreshAt = Date.now();
      const refreshOnFocus = () => {
        if (document.visibilityState !== "visible") return;
        const now = Date.now();
        if (now - lastRefreshAt < 3000) return;
        lastRefreshAt = now;
        const knownIds = new Set(
          messagesRef.current.map((m) => idOf(m?._id)).filter(Boolean),
        );
        const loadedOlderPages = knownIds.size > PAGE_SIZE;
        fetchChatHistory(userId, connectId, PAGE_SIZE).then((response) => {
          if (cancelled || !response.ok) return;
          freshLoadedForRef.current = connectId;
          setMessages((prev) =>
            reconcileWithSnapshot(response.messages, prev, {
              knownIds,
              keepOlder: true,
              hasMore: response.hasMore,
            }),
          );
          if (!loadedOlderPages) setHasMoreMessages(response.hasMore ?? false);
        });
      };
      window.addEventListener("focus", refreshOnFocus);
      document.addEventListener("visibilitychange", refreshOnFocus);
      return function () {
        cancelled = true;
         window.removeEventListener("focus", refreshOnFocus);
         document.removeEventListener("visibilitychange", refreshOnFocus);
      };
    },
    [connectId, userId, fetchChatHistory],
  );

  // Scroll once after the first batch of messages for a chat is rendered.
  useLayoutEffect(() => {
    if (hasInitialScrolledRef.current) return;
    if (!connectId || messages.length === 0 || isMsgLoading) return;
    hasInitialScrolledRef.current = true;
    setScrollPercent(100);
    scrollToLastMessage("auto");
  }, [connectId, messages.length, isMsgLoading, scrollToLastMessage]);

  // Keep typing indicator visible while the other person is typing (only
  // when the reader is already at the bottom).
  useEffect(() => {
    if (!isTyping || !isNearBottomRef.current) return;
    scrollToLastMessage("smooth");
  }, [isTyping, typeMessage, scrollToLastMessage]);

  // Only this conversation's messages, in order, without duplicates — no
  // matter what a cache, socket event or late response put in the state.
  const visibleMessages = useMemo(
    () =>
      sortMessages(
        messages.filter((m) => isConversationMessage(m, userId, connectId)),
      ),
    [messages, userId, connectId],
  );

  const jumpToLatest = useCallback(() => {
    newBelowIdsRef.current = new Set();
    setNewBelowCount(0);
    scrollToLastMessage("smooth");
  }, [scrollToLastMessage]);

  useEffect(() => {
    if (!canMarkAsSeen) return;
    if (messages.length > 0 && connectId && connectProfile?._id) {
      const t = setTimeout(() => {
        // Check if there are any unseen messages from the connect
        const hasUnseenFromConnect = messages.some(
          (msg) => String(msg.senderId) === String(connectId) && !msg.isSeen,
        );

        if (hasUnseenFromConnect) {
          markMessageAsSeen();
          dispatch(seenMessage(connectId));

          // Hide all seen status indicators for sent messages
          $(
            "#chatMessageList .message-sent.chat-message-container .chat-message-seen-status",
          ).css("visibility", "hidden");

          // Show seen status for the last sent message
          const lastSentMessage = [...messages]
            .reverse()
            .find((msg) => String(msg.senderId) === String(userId));
          if (lastSentMessage) {
            $(
              "#chatMessageList .message-sent.chat-message-container.message-id-" +
                lastSentMessage._id +
                ":last-child .chat-message-seen-status",
            ).css("visibility", "visible");
          }
        }
      }, 300);
      return () => clearTimeout(t);
    }
  }, [
    messages,
    connectId,
    connectProfile?._id,
    userId,
    dispatch,
    markMessageAsSeen,
    canMarkAsSeen,
  ]);

  const isChatLoading = isMsgLoading && messages.length === 0;

  const footerProps = {
    chatFooter,
    room,
    connectId,
    setIsTyping,
    setIsReplying,
    isReplying,
    chatNewAttachment,
    messageActionButtonContainer,
    userId,
    messageInput,
    replyData,
    isPreview,
    setIsPreview,
    setReplyData,
    messages,
    connectProfile,
    sendMessage,
    msgListRef,
    scrollToLastMessage,
    isChatLoading,
  };
  const footerSlotRef = useRef(null);

  // The glass header floats over the messages: pad the list by its height.
  useLayoutEffect(() => {
    const header = chatHeader.current;
    const box = header?.closest("#chatBox");
    if (!header || !box) return undefined;
    const sync = () => {
      const height = Math.ceil(header.getBoundingClientRect().height) || 64;
      box.style.setProperty("--chat-header-height", `${height}px`);
    };
    sync();
    const ro = typeof ResizeObserver !== "undefined" ? new ResizeObserver(sync) : null;
    if (ro) ro.observe(header);
    window.addEventListener("resize", sync);
    return () => {
      window.removeEventListener("resize", sync);
      if (ro) ro.disconnect();
    };
  }, [connectId]);

  // Keep message list padded so the last bubble never sits under the pinned composer.
  useLayoutEffect(() => {
    const slot = footerSlotRef.current;
    const box = slot?.closest("#chatBox") || document.getElementById("chatBox");
    if (!slot || !box) return undefined;

    const syncFooterHeight = () => {
      const footerEl = slot.querySelector('[data-chat-footer="true"]') || slot;
      const height = Math.max(
        56,
        Math.ceil(footerEl.getBoundingClientRect().height) || 72,
      );
      box.style.setProperty("--chat-footer-height", `${height}px`);
    };

    syncFooterHeight();
    // Re-measure after fonts/layout settle.
    const raf = requestAnimationFrame(syncFooterHeight);
    const ro =
      typeof ResizeObserver !== "undefined"
        ? new ResizeObserver(syncFooterHeight)
        : null;
    if (ro) ro.observe(slot);
    window.addEventListener("resize", syncFooterHeight);

    return () => {
      cancelAnimationFrame(raf);
      window.removeEventListener("resize", syncFooterHeight);
      if (ro) ro.disconnect();
    };
  }, [isBlockedMe, isBlocked, connectId]);

  // Photos finish loading after the list has scrolled to the newest message and
  // push it out of view: stay at the newest message while the reader is there.
  useEffect(() => {
    const list = msgListRef.current;
    if (!list) return undefined;
    const onMediaLoad = (e) => {
      if (e.target?.tagName !== "IMG" || !isNearBottomRef.current) return;
      // A photo shows only after its load event has been handled: wait for
      // that render, then go to the bottom again.
      const stick = () => {
        if (isNearBottomRef.current) list.scrollTop = list.scrollHeight;
      };
      requestAnimationFrame(() => requestAnimationFrame(stick));
      setTimeout(stick, 150);
    };
    list.addEventListener("load", onMediaLoad, true);
    return () => list.removeEventListener("load", onMediaLoad, true);
  }, [connectId]);

  // Keep the thread anchored at the bottom when the iOS keyboard resizes the chat pane.
  useEffect(() => {
    const vv = window.visualViewport;
    if (!vv) return undefined;

    const anchorIfNearBottom = () => {
      if (!document.body.classList.contains("message-page-mobile")) return;
      const el = msgListRef.current;
      if (!el || !isNearBottomRef.current) return;
      requestAnimationFrame(() => {
        el.scrollTop = el.scrollHeight;
      });
    };

    vv.addEventListener("resize", anchorIfNearBottom);
    return () => vv.removeEventListener("resize", anchorIfNearBottom);
  }, [connectId]);

  // Detect if background is dark and apply light text
  useEffect(() => {
    const detectBackgroundBrightness = async () => {
      if (wallpaper?.isDark === true) {
        setIsDarkBackground(true);
        return;
      }
      if (wallpaper?.isDark === false) {
        setIsDarkBackground(false);
        return;
      }
      const backgroundUrl =
        wallpaper?.type === "image"
          ? wallpaper.value
          : settings?.chatBackground || defaultChatBackground;
      if (!backgroundUrl) {
        setIsDarkBackground(false);
        return;
      }
      try {
        const brightness = await getImageBrightness(imageAtWidth(backgroundUrl, 96));
        setIsDarkBackground(brightness < 140);
      } catch (error) {
        setIsDarkBackground(false);
      }
    };
    detectBackgroundBrightness();
  }, [wallpaper, settings?.chatBackground]);

  const wallpaperStyle =
    wallpaper?.type === "image"
      ? {
          backgroundImage: `url('${screenImage(wallpaper.value || defaultChatBackground)}')`,
        }
      : {
          backgroundImage: wallpaper?.value,
        };

  return (
    <div className="message-chat-root">
      <div
        id="chatBox"
        className="message-chat-box chat-glass"
        data-chat-theme={theme?.id || "classic"}
      >
        <div ref={chatHeader} className="chat-header">
          <ChatHeader
            connectProfile={connectProfile}
            connectProfilePic={connectProfile.profilePic}
            connectId={connectId}
            isActive={isActive}
            lastSeen={lastSeen}
            room={room}
            isChatLoading={isChatLoading}
          />
        </div>
        <div
          className={`chat-body ${isDarkBackground ? "dark-background" : ""}`}
          data-bg-overlay={
            chatAppearance?.showBackgroundOverlay === false ? "off" : "on"
          }
          style={{
            ...wallpaperStyle,
            backgroundColor: "#080b0d",
            backgroundSize: "cover",
            backgroundPosition: "center",
            backgroundRepeat: "no-repeat",
          }}
        >
          {theme?.loveRain ? <LoveEmojiRain burstId={loveRainBurst} /> : null}
          <MoodRainbow friendId={connectId} />
          <div
            className="chat-message-list"
            id="chatMessageList"
            ref={msgListRef}
          >
            {visibleMessages.length > 0 && isLoadingOlderMessages && (
              <div
                className="chat-load-older-indicator"
                aria-live="polite"
                aria-label="Loading previous messages"
              >
                <div
                  className="spinner-border spinner-border-sm"
                  role="status"
                  aria-hidden="true"
                ></div>
              </div>
            )}

            {visibleMessages.length > 0 ? (
              visibleMessages.map((msg, index) => {
                const dayLabel = dayLabelFor(msg, visibleMessages[index - 1]);
                const group = groupInfo(visibleMessages, index);
                return (
                  <React.Fragment key={messageKey(msg) || `msg-${index}`}>
                    {dayLabel ? (
                      <div className="chat-date-separator" role="separator">
                        <span>{dayLabel}</span>
                      </div>
                    ) : null}
                    <SingleMessage
                      msg={msg}
                      connectProfile={connectProfile}
                      groupFirst={group.first || Boolean(dayLabel)}
                      groupLast={group.last}
                      messages={visibleMessages}
                      setMessages={setMessages}
                      isActive={isActive}
                      setIsReplying={setIsReplying}
                      setReplyData={setReplyData}
                      isPreview={isPreview}
                      setIsPreview={setIsPreview}
                      msgListRef={msgListRef}
                      isMsgLoading={isMsgLoading}
                      onRetry={retryMessage}
                    />
                  </React.Fragment>
                );
              })
            ) : isMsgLoading || loadedConversationId !== connectId ? (
              <SingleMsgSkleton count={14} />
            ) : (
              <div className="chat-empty-conversation">
                <div className="chat-empty-avatar">
                  <UserPP
                    profilePic={connectProfile.profilePic}
                    profile={connectProfile._id} username={connectProfile?.username}
                    active={isActive}
                    size="full"
                  />
                </div>
                <h3 className="chat-empty-name">
                  {connectProfile?.fullName ||
                    `${connectProfile?.user?.firstName || ""} ${connectProfile?.user?.surname || ""}`.trim() ||
                    "This user"}
                </h3>
                <p className="chat-empty-subtitle">
                  No messages yet. Say hello to start the conversation!
                </p>
              </div>
            )}

            {isTyping && (
              <div
                className={`chat-message-container message-receive message-typing`}
              >
                <div className="chat-message-profilePic">
                  <UserPP
                    profilePic={`${connectProfile.profilePic}`}
                    profile={connectProfile._id} username={connectProfile?.username}
                    active={isActive}
                  ></UserPP>
                </div>
                <div className="chat-message">
                  <p className="message-container mb-0">
                    {typeMessage || (
                      <div className="typing-indicator">
                        <span className="typing-dots"></span>
                        <span className="typing-dots"></span>
                        <span className="typing-dots"></span>
                      </div>
                    )}
                  </p>
                </div>
              </div>
            )}
          </div>
        </div>

        {(newBelowCount > 0 || isFarFromBottom) && visibleMessages.length > 0 ? (
          <button
            type="button"
            className="chat-jump-latest"
            onClick={jumpToLatest}
            aria-label={
              newBelowCount > 0
                ? `${newBelowCount} new messages, jump to latest`
                : "Jump to latest message"
            }
          >
            <i className="fas fa-arrow-down" aria-hidden="true"></i>
            {newBelowCount > 0 ? (
              <>
                <span>New messages</span>
                <span className="count">{newBelowCount}</span>
              </>
            ) : (
              <span>Latest</span>
            )}
          </button>
        ) : null}

        <div
          className="chat-footer-slot"
          ref={footerSlotRef}
          data-chat-footer-slot="true"
        >
          {!isBlockedMe && !isBlocked ? (
            <ChatFooter {...footerProps} />
          ) : (
            <div
              ref={chatFooter}
              className="chat-footer modern-composer"
              data-chat-footer="true"
            >
              <p className="text-center text-danger fs-6 mb-0 py-2">
                {isBlockedMe
                  ? `${connectProfile.fullName || "This user"} blocked you`
                  : `You blocked ${connectProfile.fullName || "this user"}`}
              </p>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};

export default Chat;
