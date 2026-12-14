import { screenImage } from "../../utils/imageUrl";
import React, {
  useEffect,
  useState,
  useRef,
  useCallback,
  useLayoutEffect,
} from "react";
import { createPortal } from "react-dom";
import { useSelector, useDispatch } from "react-redux";
import { useNavigate } from "react-router-dom";
import moment from "moment";
import UserPP from "../UserPP";
import api from "../../api/api";
import { fetchOnlineStatusesCached, fetchProfileCached } from "../../utils/requestCache";
import socket from "../../common/socket";
import { sendBumpToConnect } from "../../utils/sendBump";
import { newMessage, seenMessage } from "../../services/actions/messageActions";
import SingleMessage from "./SingleMessage";
import { SECURE_MESSAGE_TYPE, SECURE_PLACEHOLDER } from "./SecureMessage";
import ChatHeader from "./ChatHeader";
import {
  CONVERSATION_DELETED_EVENT,
  clearConversationCaches,
  deleteConversation,
  getDeleteConversationError,
} from "../../utils/deleteConversation";
import StickyChatFooter from "./StickyChatFooter";
import SingleMsgSkleton from "../../skletons/message/SingleMsgSkleton";
import ModalContainer from "../modal/ModalContainer";
import ChatSettingsModal from "./ChatSettingsModal";
import ConnectSoundSettings from "./ConnectSoundSettings";
import useIsMobile from "../../utils/useIsMobile";
import useConnectChatSettings from "../../hooks/useConnectChatSettings";
import { isRomanticMessage } from "../../utils/chatThemes";
import LoveEmojiRain from "./LoveEmojiRain";
import "./StickyChatBox.css";
import "../../pages/Message.css";
import "./UserInfoModal.css";
import { sanitizeProfileImageUrl } from "../../utils/profileImage";
import MessageCacheManager from "../../utils/messageCacheManager";
import { getPresence, usePresence } from "../../utils/presence";
import { showErrorToast } from "../../utils/toastUtils";
import { newCallChannelName } from "../../utils/callSession";
import {
  emitChatMessage,
  idOf,
  isConversationMessage,
  applyMessageEdit,
  applySeenToMessages,
  mergeInitialHistory,
  messageKey,
  prependOlderMessages,
  sortMessages,
  upsertConfirmedMessage,
} from "../../utils/optimisticMessage";
import { applyDelivered } from "../../utils/messageStatus";
import {
  emitOutgoingMessage,
  ensureSocketConnected,
  retryPayloadFor,
} from "../../utils/outgoingMessages";

const NEAR_BOTTOM_PX = 80;

const StickyChatBox = ({
  connectProfile,
  onClose,
  onMinimize,
  isMinimized,
  zIndex,
  isLoading = false,
}) => {
  const navigate = useNavigate();
  const dispatch = useDispatch();
  const myProfile = useSelector((state) => state.profile);
  const userId = myProfile._id;
  const connectId = connectProfile?._id;
  const { theme, wallpaper, settings: chatAppearance } = useConnectChatSettings(
    connectId,
  );
  const [loveRainBurst, setLoveRainBurst] = useState(0);

  const [room, setRoom] = useState("");
  const [isActive, setIsActive] = useState(false);
  const [isReplying, setIsReplying] = useState(false);
  const [isPreview, setIsPreview] = useState(false);
  const [messages, setMessages] = useState([]);
  const [isTyping, setIsTyping] = useState(false);
  const [isMsgLoading, setIsMsgLoading] = useState(false);
  const [typeMessage, setTypeMessage] = useState("");
  const [hasMoreMessages, setHasMoreMessages] = useState(true);
  const [lastSeen, setLastSeen] = useState(false);
  const [isBlockedMe, setIsBlockedMe] = useState(false);
  const [scrollPercent, setScrollPercent] = useState(100);
  const [replyData, setReplyData] = useState({ messageId: null, body: null });
  const [showOptionsMenu, setShowOptionsMenu] = useState(false);
  const [menuPosition, setMenuPosition] = useState({ top: 0, right: 0 });
  const [isUserInfoModalOpen, setIsUserInfoModalOpen] = useState(false);
  const [isChatSettingsOpen, setIsChatSettingsOpen] = useState(false);
  const [userInfoData, setUserInfoData] = useState(null);
  const [loadingUserInfo, setLoadingUserInfo] = useState(false);
  const [connectLocation, setConnectLocation] = useState(null);
  const [isLiveVoiceActive, setIsLiveVoiceActive] = useState(false);
  const [emotion, setEmotion] = useState(false);
  const [showScrollToBottom, setShowScrollToBottom] = useState(false);
  const [unreadWhileScrolled, setUnreadWhileScrolled] = useState(0);
  const [isInitialMsgLoading, setIsInitialMsgLoading] = useState(true);
  const [isWindowFocused, setIsWindowFocused] = useState(() => {
    if (typeof document === "undefined") return true;
    return document.visibilityState === "visible" && document.hasFocus();
  });
  const [isChatFocused, setIsChatFocused] = useState(false);

  const isMobile = useIsMobile();
  const msgListRef = useRef(null);
  const messageInput = useRef(null);
  const chatHeader = useRef(null);
  const chatFooter = useRef(null);
  const optionsMenuRef = useRef(null);
  const optionsButtonRef = useRef(null);
  const hasScrolledOnLoadRef = useRef(false);
  const previousMinimizedStateRef = useRef(isMinimized);
  const isMinimizedRef = useRef(isMinimized);
  const isNearBottomRef = useRef(true);
  const pendingScrollRestoreRef = useRef(null);
  const pendingFollowLatestRef = useRef(false);
  const messagesRef = useRef(messages);
  const loadingOlderRef = useRef(false);
  const themeRef = useRef(theme);
  const lastLoveRainRef = useRef(0);
  const typingTimeoutRef = useRef(null);
  const markedSeenIdsRef = useRef(new Set());
  const cachedMessageIdsRef = useRef(new Set());
  const hasLoadedFreshMessagesRef = useRef(false);
  const mapRef = useRef(null);
  const mapInstanceRef = useRef(null);
  const stickyRootRef = useRef(null);
  const [map, setMap] = useState(null);
  const [mapLoading, setMapLoading] = useState(false);

  const canMarkAsSeen = !isMinimized && isChatFocused && isWindowFocused;
  const hasUnseenMessages = unreadWhileScrolled > 0;

  useEffect(() => {
    themeRef.current = theme;
  }, [theme]);

  const triggerLoveRain = useCallback((text) => {
    if (!themeRef.current?.loveRain) return;
    if (!isRomanticMessage(text)) return;
    const now = Date.now();
    if (now - lastLoveRainRef.current < 400) return;
    lastLoveRainRef.current = now;
    setLoveRainBurst((count) => count + 1);
  }, []);

  // Track browser window/tab focus so read receipts only fire when the user can
  // actually view the conversation.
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

  // Sticky chat becomes "focused" only after an explicit click/tap on the box.
  useEffect(() => {
    if (isMinimized) {
      setIsChatFocused(false);
      return undefined;
    }

    const handlePointerDown = (event) => {
      const root = stickyRootRef.current;
      if (!root) return;
      const clickedInsideRoot = root.contains(event.target);
      const clickedInsideMenu = !!optionsMenuRef.current?.contains(
        event.target,
      );
      setIsChatFocused(clickedInsideRoot || clickedInsideMenu);
    };

    document.addEventListener("mousedown", handlePointerDown);
    document.addEventListener("touchstart", handlePointerDown, {
      passive: true,
    });

    return () => {
      document.removeEventListener("mousedown", handlePointerDown);
      document.removeEventListener("touchstart", handlePointerDown);
    };
  }, [isMinimized]);

  // HTTP-based helper functions
  const fetchMessages = async () => {
    try {
      const response = await api.get("/message/getChatHistory", {
        params: { profileId: userId, connectId },
      });
      return response.data.messages || [];
    } catch (error) {
      console.error("Error fetching messages:", error);
      return [];
    }
  };

  const fetchOldMessages = async (beforeTimestamp) => {
    if (!beforeTimestamp) {
      return { messages: [], hasMore: false };
    }
    try {
      const response = await api.get("/message/getOldMessages", {
        params: {
          profileId: userId,
          connectId: connectId,
          beforeTimestamp,
          limit: 20,
        },
      });
      return response.data;
    } catch (error) {
      console.error("StickyChatBox: Error fetching old messages:", error);
      return { messages: [], hasMore: false };
    }
  };

  // WebSocket-based message sending with optimistic UI
  const sendMessage = async (messageData) => {
    const tempId = `temp-${Date.now()}-${Math.random()}`;
    const isSecure = messageData?.secure === true;
    // A secure message's text only travels in the socket payload; the list,
    // Redux, the chat list and the message cache only ever see the placeholder.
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

    setMessages((prevMessages) => {
      const existingIds = new Set(
        prevMessages.map((m) => m?._id?.toString()).filter(Boolean),
      );
      if (!existingIds.has(optimisticMessage._id?.toString())) {
        return [...prevMessages.filter(Boolean), optimisticMessage];
      }
      return prevMessages;
    });

    emitChatMessage(optimisticMessage);
    dispatch(newMessage(optimisticMessage, userId));

    isNearBottomRef.current = true;
    setShowScrollToBottom(false);
    setUnreadWhileScrolled(0);
    scrollToLastMessage("smooth");
    if (!isSecure) triggerLoveRain(messageData.message);

    return new Promise((resolve, reject) => {
      deliverOutgoing(payload, tempId, { resolve, reject });
    });
  };

  // Send (or re-send) one of my messages: "not sent" until the server
  // answers, confirmed when it does (even after the timeout, e.g. once the
  // socket reconnects), removed when refused.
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
        console.warn("StickyChatBox message not confirmed by server within timeout");
        settle(resolve, null);
      },
      onRejected: (err) => {
        setMessages((prev) =>
          prev.filter(
            (msg) => msg && msg._id !== tempId && msg.tempId !== tempId,
          ),
        );
        // One toast per conversation, even when several photos fail at once.
        showErrorToast(err?.message || "Message not sent. Please try again.", {
          toastId: `sticky-send-failed-${connectId}`,
        });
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
        toastId: `sticky-retry-failed-${tempId}`,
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

  // Mark unseen messages from the connect as seen in one batched request
  const markMessageAsSeen = async (messageIds) => {
    const ids = (Array.isArray(messageIds) ? messageIds : [messageIds])
      .map((id) => String(id || ""))
      .filter((id) => id && !markedSeenIdsRef.current.has(id));
    if (ids.length === 0) return;

    try {
      ids.forEach((id) => markedSeenIdsRef.current.add(id));
      await api.post("/message/seen", { messageIds: ids });
      const idSet = new Set(ids);
      setMessages((prev) =>
        prev.map((msg) =>
          idSet.has(String(msg?._id)) ? { ...msg, isSeen: true } : msg,
        ),
      );
    } catch (error) {
      ids.forEach((id) => markedSeenIdsRef.current.delete(id));
      console.error(
        "Error marking message as seen:",
        error?.response?.data || error?.message || error,
      );
    }
  };

  // Helper function to deduplicate messages by _id
  const deduplicateMessages = (messagesArray) => {
    if (!Array.isArray(messagesArray)) return [];
    const seen = new Map();
    const unique = [];

    for (const msg of messagesArray) {
      if (msg && msg._id) {
        const id = msg._id.toString();
        if (!seen.has(id)) {
          seen.set(id, true);
          unique.push(msg);
        }
      }
    }

    return unique;
  };

  // Online status: live socket presence, HTTP only until that is known.
  const livePresence = usePresence(connectId);
  const applyPresence = useCallback((status) => {
    if (!status) return;
    setIsActive(Boolean(status.isActive));
    setLastSeen(
      !status.isActive && status.lastSeen
        ? moment(status.lastSeen).format("hh:mm A")
        : false,
    );
  }, []);

  useEffect(() => {
    if (livePresence) applyPresence(livePresence);
  }, [livePresence, applyPresence]);

  useEffect(() => {
    if (!connectId || !userId || isLoading || getPresence(connectId)) return;
    let cancelled = false;
    if (connectProfile?.isActive) setIsActive(true);
    fetchOnlineStatusesCached([connectId], { ttlMs: 30000 })
      .then((statuses) => {
        if (!cancelled && !getPresence(connectId)) applyPresence(statuses[connectId]);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [connectId, userId, isLoading]);

  // Check if blocked
  useEffect(() => {
    if (connectProfile && !isLoading) {
      setIsBlockedMe(
        connectProfile.blockedUsers
          ? connectProfile.blockedUsers.includes(userId)
          : false,
      );
    }
  }, [connectProfile, userId, isLoading]);

  // Calculate menu position and handle click outside
  useEffect(() => {
    if (showOptionsMenu && optionsButtonRef.current) {
      // Use requestAnimationFrame to ensure DOM is updated before calculating position
      requestAnimationFrame(() => {
        if (optionsButtonRef.current) {
          const buttonRect = optionsButtonRef.current.getBoundingClientRect();
          setMenuPosition({
            top: buttonRect.bottom + 8,
            right: window.innerWidth - buttonRect.right,
          });
        }
      });
    }

    const handleClickOutside = (event) => {
      if (
        optionsMenuRef.current &&
        !optionsMenuRef.current.contains(event.target) &&
        optionsButtonRef.current &&
        !optionsButtonRef.current.contains(event.target)
      ) {
        setShowOptionsMenu(false);
      }
    };

    if (showOptionsMenu) {
      // Use setTimeout to ensure the menu is rendered before adding listener
      setTimeout(() => {
        document.addEventListener("mousedown", handleClickOutside);
      }, 0);
    }

    return () => {
      document.removeEventListener("mousedown", handleClickOutside);
    };
  }, [showOptionsMenu]);

  // Handle chat info click
  const handleChatInfoClick = async () => {
    if (!connectId) return;
    setShowOptionsMenu(false);
    if (isUserInfoModalOpen) {
      setIsUserInfoModalOpen(false);
      return;
    }
    setIsUserInfoModalOpen(true);
    setLoadingUserInfo(true);
    try {
      const profileData = await fetchProfileCached(connectId, {
        ttlMs: 60000,
        storageTtlMs: 300000,
      });
      if (profileData) {
        setUserInfoData(profileData);
        if (
          profileData?.lastLocation?.latitude &&
          profileData?.lastLocation?.longitude
        ) {
          setConnectLocation({
            latitude: profileData.lastLocation.latitude,
            longitude: profileData.lastLocation.longitude,
            timestamp: profileData.lastLocation.timestamp || Date.now(),
          });
        }
      }
    } catch (error) {
      console.error("Error fetching user info:", error);
      setUserInfoData(connectProfile);
      if (
        connectProfile?.lastLocation?.latitude &&
        connectProfile?.lastLocation?.longitude
      ) {
        setConnectLocation({
          latitude: connectProfile.lastLocation.latitude,
          longitude: connectProfile.lastLocation.longitude,
          timestamp: connectProfile.lastLocation.timestamp || Date.now(),
        });
      }
    } finally {
      setLoadingUserInfo(false);
    }
  };

  useEffect(() => {
    const onLiveVoiceStatus = (event) => {
      const { active, peerId } = event.detail || {};
      const isThisChat =
        !peerId || !connectId || String(peerId) === String(connectId);
      if (!isThisChat) {
        setIsLiveVoiceActive(false);
        return;
      }
      setIsLiveVoiceActive(!!active);
    };

    window.addEventListener("liveVoiceStatus", onLiveVoiceStatus);
    return () => {
      window.removeEventListener("liveVoiceStatus", onLiveVoiceStatus);
    };
  }, [connectId]);

  const handleLiveVoiceButtonClick = () => {
    if (!connectId || !room) return;

    if (isLiveVoiceActive) {
      window.dispatchEvent(new CustomEvent("stopLiveVoice"));
      return;
    }

    const connectName =
      connectProfile?.fullName || connectProfile?.user?.firstName || "Connect";

    window.dispatchEvent(
      new CustomEvent("startLiveVoice", {
        detail: {
          to: String(connectId),
          channelName: room,
          connectName,
        },
      }),
    );
  };

  // Helper functions for user info modal
  const getUserName = () => {
    const data = userInfoData || connectProfile;
    return (
      data?.fullName ||
      (data?.user?.firstName && data?.user?.surname
        ? `${data.user.firstName} ${data.user.surname}`
        : "Unknown User")
    );
  };

  const getUserProfilePic = () => {
    const data = userInfoData || connectProfile;
    return sanitizeProfileImageUrl(data?.profilePic || "", 200);
  };

  const formatLastActive = (lastSeenValue) => {
    if (!lastSeenValue) return "Never";
    if (typeof lastSeenValue === "string") {
      if (lastSeenValue.includes("Last Seen:")) {
        return lastSeenValue.replace("Last Seen:", "").trim();
      }
      return lastSeenValue;
    }
    const now = new Date();
    const lastSeenDate = new Date(lastSeenValue);
    const diffMs = now - lastSeenDate;
    const diffMins = Math.floor(diffMs / 60000);
    const diffHours = Math.floor(diffMs / 3600000);
    const diffDays = Math.floor(diffMs / 86400000);

    if (diffMins < 1) return "Just now";
    if (diffMins < 60)
      return `${diffMins} ${diffMins === 1 ? "minute" : "minutes"} ago`;
    if (diffHours < 24)
      return `${diffHours} ${diffHours === 1 ? "hour" : "hours"} ago`;
    if (diffDays < 7)
      return `${diffDays} ${diffDays === 1 ? "day" : "days"} ago`;
    return lastSeenDate.toLocaleDateString();
  };

  const getUserLocation = () => {
    if (connectLocation) {
      return `${connectLocation.latitude.toFixed(6)}, ${connectLocation.longitude.toFixed(6)}`;
    }
    const data = userInfoData || connectProfile;
    if (data?.lastLocation?.latitude && data?.lastLocation?.longitude) {
      return `${data.lastLocation.latitude.toFixed(6)}, ${data.lastLocation.longitude.toFixed(6)}`;
    }
    if (data?.presentAddress) return data.presentAddress;
    if (data?.permanentAddress) return data.permanentAddress;
    return "Not available";
  };

  const getUserEmotion = () => {
    if (emotion) return emotion;
    const data = userInfoData || connectProfile;
    if (data?.lastEmotion) return data.lastEmotion;
    if (data?.lastEmotionText && data?.lastEmotionEmoji) {
      return `${data.lastEmotionEmoji} ${data.lastEmotionText}`;
    }
    return "No emotion detected";
  };

  const getLastAction = () => {
    const data = userInfoData || connectProfile;
    if (emotion) return "Sharing emotion";
    if (data?.isActive || isActive) return "Currently active";
    if (lastSeen) {
      const lastSeenLower = String(lastSeen).toLowerCase();
      if (
        lastSeenLower.includes("minute") ||
        lastSeenLower.includes("just now")
      ) {
        return "Recently active";
      }
      return "Last seen recently";
    }
    return "Unknown";
  };

  // Fetch initial messages once the profile is ready. Kept separate from the
  // socket effect so isLoading flipping false does not leave/rejoin the room.
  useEffect(() => {
    if (!connectId || !userId || isLoading || !connectProfile?._id) return;

    const onSameChatPage =
      typeof window !== "undefined" &&
      window.location.pathname === `/message/${connectId}`;
    if (onSameChatPage) return;

    let cancelled = false;
    markedSeenIdsRef.current = new Set();
    hasLoadedFreshMessagesRef.current = false;
    hasScrolledOnLoadRef.current = false;
    const cachedMessages = MessageCacheManager.getCachedMessages(
      userId,
      connectId,
    );
    cachedMessageIdsRef.current = new Set(
      (cachedMessages || [])
        .map((message) => idOf(message?._id))
        .filter(Boolean),
    );
    setMessages(cachedMessages || []);
    setIsInitialMsgLoading(!cachedMessages?.length);
    setHasMoreMessages(true);
    setScrollPercent(100);

    const fetchInitialMessages = async () => {
      setIsInitialMsgLoading(true);
      try {
        const response = await api.get("/message/getChatHistory", {
          params: {
            profileId: userId,
            connectId: connectId,
            limit: 20,
          },
        });
        if (cancelled) return;
        if (response.data && Array.isArray(response.data.messages)) {
          const deduplicated = deduplicateMessages(response.data.messages);
          MessageCacheManager.setCachedMessages(userId, connectId, deduplicated);
          const historyIds = new Set(
            deduplicated.map((message) => idOf(message?._id)).filter(Boolean),
          );
          const cachedIds = cachedMessageIdsRef.current;
          setMessages((prev) =>
            mergeInitialHistory(deduplicated, prev, cachedIds),
          );
          cachedMessageIdsRef.current = historyIds;
          hasLoadedFreshMessagesRef.current = true;
          setHasMoreMessages(response.data.hasMore ?? deduplicated.length >= 20);
          isNearBottomRef.current = true;
        } else {
          setHasMoreMessages(false);
        }
      } catch (error) {
        if (cancelled) return;
        console.error("StickyChatBox: Error fetching initial messages:", error);
      } finally {
        if (!cancelled) setIsInitialMsgLoading(false);
      }
    };

    fetchInitialMessages();
    return () => {
      cancelled = true;
    };
  }, [connectId, userId, isLoading, connectProfile?._id]);

  // Keep cache in sync with optimistic, realtime, read, reaction, and delete
  // updates after the first successful server snapshot.
  useEffect(() => {
    if (!hasLoadedFreshMessagesRef.current || !userId || !connectId) return;
    MessageCacheManager.setCachedMessages(
      userId,
      connectId,
      messages.filter(
        (message) =>
          message &&
          message._id &&
          !message.isOptimistic &&
          isConversationMessage(message, userId, connectId),
      ),
    );
  }, [messages, userId, connectId]);

  // Real-time socket listeners for this conversation
  useEffect(() => {
    if (!connectId || !userId) return;

    const newRoom = [userId, connectId].sort().join("_");
    setRoom(newRoom);

    const roomId = newRoom;
    socket.emit("joinRoom", roomId);

    const appendIncomingMessage = (updatedMessage) => {
      if (!updatedMessage?._id) return;

      pendingFollowLatestRef.current = true;
      isNearBottomRef.current = true;

      setMessages((prevMessages) =>
        upsertConfirmedMessage(
          prevMessages,
          updatedMessage,
          updatedMessage.tempId,
        ),
      );
      emitChatMessage(updatedMessage);
      dispatch(newMessage(updatedMessage, userId));

      if (idOf(updatedMessage.senderId) === idOf(connectId)) {
        setIsActive(true);
        triggerLoveRain(updatedMessage.message);
      }
    };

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

    const handleMessageSeen = (data) => {
      setMessages((prev) =>
        applySeenToMessages(prev, data, userId, connectId),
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

    const handleDeleteMessage = (deletedMessageId) => {
      setMessages((prev) =>
        prev.filter((msg) => String(msg?._id) !== String(deletedMessageId)),
      );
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
    // Either participant deleted the whole conversation (socket for the other
    // side and other tabs, window event for this tab).
    const handleConversationDeleted = (data) => {
      const payload = data?.detail || data || {};
      if (idOf(payload.profileId) !== idOf(userId)) return;
      if (idOf(payload.connectId) !== idOf(connectId)) return;
      clearConversationCaches(userId, connectId);
      cachedMessageIdsRef.current = new Set();
      setMessages([]);
    };
    socket.on("deleteMessage", handleDeleteMessage);
    socket.on("messageEdited", handleMessageEdited);
    socket.on("secureMessageOpened", handleSecureOpened);
    socket.on("conversationDeleted", handleConversationDeleted);
    window.addEventListener(CONVERSATION_DELETED_EVENT, handleConversationDeleted);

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
      socket.off("secureMessageOpened", handleSecureOpened);
      socket.off("conversationDeleted", handleConversationDeleted);
      window.removeEventListener(
        CONVERSATION_DELETED_EVENT,
        handleConversationDeleted,
      );
      socket.off("connect", rejoinRoom);
      if (typingTimeoutRef.current) {
        clearTimeout(typingTimeoutRef.current);
        typingTimeoutRef.current = null;
      }
      socket.emit("leaveRoom", roomId);
    };
  }, [connectId, userId, triggerLoveRain]);

  // Load Google Maps script
  useEffect(() => {
    const apiKey = process.env.REACT_APP_GOOGLE_MAPS_API_KEY;

    if (!apiKey) {
      console.warn("Google Maps API key is not configured.");
      return;
    }

    // Check if script is already loaded
    if (window.google && window.google.maps) {
      return;
    }

    // Check if script tag already exists
    const existingScript = document.querySelector(
      'script[src*="maps.googleapis.com"]',
    );
    if (existingScript) {
      return;
    }

    // Create and load script
    const script = document.createElement("script");
    script.src = `https://maps.googleapis.com/maps/api/js?key=${apiKey}&libraries=places,marker`;
    script.async = true;
    script.defer = true;
    script.onerror = () => {
      console.error("Failed to load Google Maps.");
    };
    document.head.appendChild(script);
  }, []);

  // Initialize Google Map when modal opens and location is available
  useEffect(() => {
    if (!isUserInfoModalOpen || !mapRef.current) return;

    const location =
      connectLocation ||
      userInfoData?.lastLocation ||
      connectProfile?.lastLocation;
    if (!location || !location.latitude || !location.longitude) return;

    let checkInterval = null;

    // Wait for Google Maps to be loaded
    checkInterval = setInterval(() => {
      if (window.google && window.google.maps && mapRef.current) {
        clearInterval(checkInterval);
        initializeMap(location);
      }
    }, 100);

    // Timeout after 5 seconds
    const timeoutId = setTimeout(() => {
      if (checkInterval) {
        clearInterval(checkInterval);
      }
    }, 5000);

    return () => {
      if (checkInterval) {
        clearInterval(checkInterval);
      }
      clearTimeout(timeoutId);
      // Clean up map when modal closes
      mapInstanceRef.current = null;
      setMap(null);
    };
  }, [
    isUserInfoModalOpen,
    connectLocation,
    userInfoData?.lastLocation,
    connectProfile?.lastLocation,
  ]);

  const initializeMap = (location) => {
    if (!window.google || !window.google.maps || !mapRef.current || !location) {
      return;
    }

    // If map already exists, just update it
    if (mapInstanceRef.current) {
      const mapLocation = { lat: location.latitude, lng: location.longitude };
      mapInstanceRef.current.setCenter(mapLocation);
      return;
    }

    try {
      setMapLoading(true);
      const mapLocation = { lat: location.latitude, lng: location.longitude };

      const mapOptions = {
        center: mapLocation,
        zoom: 15,
        mapTypeId: window.google.maps.MapTypeId.ROADMAP,
        mapTypeControl: true,
        mapTypeControlOptions: {
          style: window.google.maps.MapTypeControlStyle.HORIZONTAL_BAR,
          position: window.google.maps.ControlPosition.TOP_RIGHT,
          mapTypeIds: [
            window.google.maps.MapTypeId.ROADMAP,
            window.google.maps.MapTypeId.SATELLITE,
            window.google.maps.MapTypeId.HYBRID,
            window.google.maps.MapTypeId.TERRAIN,
          ],
        },
        streetViewControl: true,
        fullscreenControl: true,
        zoomControl: true,
      };

      const mapId = process.env.REACT_APP_GOOGLE_MAPS_MAP_ID;
      if (mapId) {
        mapOptions.mapId = mapId;
      }

      const mapInstance = new window.google.maps.Map(
        mapRef.current,
        mapOptions,
      );
      mapInstanceRef.current = mapInstance;
      setMap(mapInstance);

      // Add marker for connect's location
      const useAdvancedMarker =
        window.google.maps.marker &&
        window.google.maps.marker.AdvancedMarkerElement &&
        mapId;
      const userName = getUserName();

      if (useAdvancedMarker) {
        try {
          new window.google.maps.marker.AdvancedMarkerElement({
            map: mapInstance,
            position: mapLocation,
            title: userName,
          });
        } catch (markerError) {
          console.warn(
            "AdvancedMarkerElement failed, using legacy Marker:",
            markerError,
          );
          new window.google.maps.Marker({
            position: mapLocation,
            map: mapInstance,
            title: userName,
            icon: {
              url: "http://maps.google.com/mapfiles/ms/icons/red-dot.png",
            },
          });
        }
      } else {
        new window.google.maps.Marker({
          position: mapLocation,
          map: mapInstance,
          title: userName,
          icon: {
            url: "http://maps.google.com/mapfiles/ms/icons/red-dot.png",
          },
        });
      }

      setMapLoading(false);
    } catch (error) {
      console.error("Error initializing map:", error);
      setMapLoading(false);
    }
  };

  // Mark the conversation as read the moment it's actually visible (open and
  // not minimized), so the header unread badge updates in real time — mirrors
  // the behavior of the main chat page.
  useEffect(() => {
    if (!canMarkAsSeen || isLoading || !connectId) return;
    dispatch(seenMessage(connectId));
  }, [connectId, canMarkAsSeen, isLoading, dispatch]);

  // Mark messages as seen - HTTP-based. Only runs while the chat is actually
  // visible (not minimized), so we never mark a message as read before the
  // user has had a chance to see it.
  useEffect(() => {
    if (!canMarkAsSeen) return;
    if (messages.length > 0 && connectId && connectProfile?._id) {
      const timeoutId = setTimeout(() => {
        const unseenIds = messages
          .filter(
            (msg) =>
              msg &&
              String(msg.senderId) === String(connectId) &&
              !msg.isSeen &&
              !msg.isOptimistic,
          )
          .map((msg) => msg?._id)
          .filter(Boolean);
        if (unseenIds.length === 0) return;
        markMessageAsSeen(unseenIds);
        dispatch(seenMessage(connectId));
      }, 300);
      return () => clearTimeout(timeoutId);
    }
  }, [messages, connectId, connectProfile, userId, canMarkAsSeen, dispatch]);

  // Keep a live ref of messages so scroll/pagination logic never closes over stale state.
  useEffect(() => {
    messagesRef.current = messages;
  }, [messages]);

  const getDistanceFromBottom = (el) => {
    if (!el) return 0;
    return el.scrollHeight - el.scrollTop - el.clientHeight;
  };

  const checkIsNearBottom = (el, threshold = NEAR_BOTTOM_PX) => {
    if (!el) return true;
    return getDistanceFromBottom(el) <= threshold;
  };

  // Scroll handling - tracks pagination percentage and whether the user is
  // currently near the bottom of the thread (so we know when it's safe to
  // auto-follow new messages vs. leaving the user's reading position alone).
  useEffect(() => {
    const handleScroll = () => {
      const el = msgListRef.current;
      if (!el) return;
      const scrollTop = el.scrollTop;
      const maxScroll = el.scrollHeight - el.clientHeight;
      const percent = maxScroll > 0 ? (scrollTop / maxScroll) * 100 : 100;
      setScrollPercent(percent);

      const nearBottom = checkIsNearBottom(el);
      isNearBottomRef.current = nearBottom;
      if (nearBottom) {
        setShowScrollToBottom(false);
        setUnreadWhileScrolled(0);
      } else {
        setShowScrollToBottom(true);
      }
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
  }, []);

  // Load more messages on scroll - HTTP-based, anchoring the viewport so the
  // list doesn't jump when older messages are prepended.
  useEffect(() => {
    if (!hasMoreMessages || scrollPercent >= 30 || isMsgLoading) return;
    if (!hasScrolledOnLoadRef.current) return;
    if (loadingOlderRef.current) return;

    const oldestMessage = messagesRef.current[0];
    const beforeTimestamp =
      oldestMessage?.timestamp || oldestMessage?.createdAt;
    if (!beforeTimestamp) return;

    loadingOlderRef.current = true;
    const loadMoreMessages = async () => {
      try {
        setIsMsgLoading(true);
        const response = await fetchOldMessages(beforeTimestamp);
        if (response && response.messages && response.messages.length > 0) {
          const el = msgListRef.current;
          if (el) {
            pendingScrollRestoreRef.current = {
              prevHeight: el.scrollHeight,
              prevTop: el.scrollTop,
            };
          }
          setMessages((prev) =>
            prependOlderMessages(
              response.messages.filter((m) =>
                isConversationMessage(m, userId, connectId),
              ),
              prev,
            ),
          );
          setHasMoreMessages(response.hasMore);
        } else {
          setHasMoreMessages(false);
        }
      } catch (error) {
        pendingScrollRestoreRef.current = null;
        console.error("Error loading more messages:", error);
      } finally {
        setIsMsgLoading(false);
        loadingOlderRef.current = false;
      }
    };

    loadMoreMessages();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [scrollPercent, hasMoreMessages, isMsgLoading, userId, connectId]);

  // Restore the scroll anchor right after older messages are prepended, before paint.
  useLayoutEffect(() => {
    const restore = pendingScrollRestoreRef.current;
    const el = msgListRef.current;
    if (!restore || !el) return;
    el.scrollTop = restore.prevTop + (el.scrollHeight - restore.prevHeight);
    pendingScrollRestoreRef.current = null;
    isNearBottomRef.current = checkIsNearBottom(el);
  }, [messages]);

  // Keep a ref in sync so scrollToLastMessage always sees the latest
  // minimized state, even when called from closures created on an earlier render.
  useEffect(() => {
    isMinimizedRef.current = isMinimized;
  }, [isMinimized]);

  // Smoothly (or instantly) scroll the thread to the latest message. Mirrors
  // the behavior used on the full Message page for a consistent feel.
  // Intentionally stable (no deps) so effects that call it don't need to
  // resubscribe whenever isMinimized changes.
  const scrollToLastMessage = useCallback((behavior = "smooth") => {
    if (isMinimizedRef.current) return;

    const doScroll = () => {
      const list = msgListRef.current;
      if (!list) return;
      list.scrollTo({ top: list.scrollHeight, behavior });
      isNearBottomRef.current = true;
      setScrollPercent(100);
      setShowScrollToBottom(false);
      setUnreadWhileScrolled(0);
    };

    requestAnimationFrame(() => {
      doScroll();
      requestAnimationFrame(doScroll);
    });
  }, []);

  useLayoutEffect(() => {
    if (pendingScrollRestoreRef.current) return;
    if (!pendingFollowLatestRef.current) return;
    pendingFollowLatestRef.current = false;
    scrollToLastMessage("smooth");
  }, [messages, scrollToLastMessage]);

  // Scroll to bottom when chat is restored from minimized state
  useEffect(() => {
    const wasMinimized = previousMinimizedStateRef.current;
    previousMinimizedStateRef.current = isMinimized;

    if (
      !isMinimized &&
      wasMinimized &&
      messages.length > 0 &&
      msgListRef.current
    ) {
      scrollToLastMessage("auto");
    }
  }, [isMinimized, messages.length, scrollToLastMessage]);

  // Scroll to bottom once, right after the first batch of messages renders.
  useLayoutEffect(() => {
    if (hasScrolledOnLoadRef.current) return;
    if (
      isMinimized ||
      isLoading ||
      !connectProfile?._id ||
      messages.length === 0
    )
      return;
    hasScrolledOnLoadRef.current = true;
    setScrollPercent(100);
    scrollToLastMessage("auto");
  }, [
    isMinimized,
    isLoading,
    connectProfile?._id,
    messages.length,
    scrollToLastMessage,
  ]);

  // Keep typing indicator visible while connect is typing.
  useEffect(() => {
    if (isMinimized || isLoading || !isTyping) return;
    scrollToLastMessage("smooth");
  }, [isTyping, typeMessage, isMinimized, isLoading, scrollToLastMessage]);

  const footerProps = {
    room,
    connectId,
    setIsTyping,
    userId,
    replyData,
    setReplyData,
    setIsReplying,
    messages,
    connectProfile,
    msgListRef,
    isAi: false,
    sendMessage,
  };

  if (isMinimized) {
    return (
      <div
        className="sticky-chat-box minimized"
        style={{
          zIndex,
          border: hasUnseenMessages ? "1px solid #12C8EA" : undefined,
          boxShadow: hasUnseenMessages
            ? "0 0 0 1px rgba(18, 200, 234, 0.35), 0 10px 24px rgba(18, 200, 234, 0.25)"
            : undefined,
        }}
      >
        <div
          className="sticky-chat-minimized-header"
          onClick={() => {
            setIsChatFocused(true);
            onMinimize();
          }}
        >
          <div className="sticky-chat-minimized-avatar">
            {isLoading ? (
              <div className="sticky-chat-skeleton-avatar"></div>
            ) : (
              <UserPP
                profilePic={connectProfile?.profilePic}
                profile={connectId}
                active={isActive}
              />
            )}
          </div>
          <div className="sticky-chat-minimized-info">
            <div className="sticky-chat-minimized-name">
              {isLoading ? (
                <div
                  className="sticky-chat-skeleton-text"
                  style={{ width: "100px", height: "14px" }}
                ></div>
              ) : (
                connectProfile?.fullName ||
                `${connectProfile?.user?.firstName || ""} ${connectProfile?.user?.surname || ""}`.trim() ||
                "Loading..."
              )}
            </div>
            <div className="sticky-chat-minimized-status">
              {isLoading ? (
                <div
                  className="sticky-chat-skeleton-text"
                  style={{ width: "80px", height: "11px", marginTop: "4px" }}
                ></div>
              ) : isActive ? (
                "Active now"
              ) : lastSeen ? (
                `Last seen ${lastSeen}`
              ) : (
                "Offline"
              )}
            </div>
          </div>
          <div className="sticky-chat-minimized-actions">
            <button
              className="sticky-chat-action-btn"
              onClick={(e) => {
                e.stopPropagation();
                setIsChatFocused(true);
                onMinimize();
              }}
            >
              <i className="fas fa-window-maximize"></i>
            </button>
            <button
              className="sticky-chat-action-btn"
              onClick={(e) => {
                e.stopPropagation();
                onClose();
              }}
            >
              <i className="fas fa-times"></i>
            </button>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div
      ref={stickyRootRef}
      className="sticky-chat-box"
      data-chat-theme={theme?.id || "classic"}
      style={{
        zIndex,
        border: hasUnseenMessages ? "1px solid #12C8EA" : undefined,
        boxShadow: hasUnseenMessages
          ? "0 0 0 1px rgba(18, 200, 234, 0.35), 0 10px 24px rgba(18, 200, 234, 0.25)"
          : undefined,
      }}
    >
      <div className="sticky-chat-header" ref={chatHeader}>
        <div className="sticky-chat-header-info">
          <div className="sticky-chat-header-avatar">
            {isLoading ? (
              <div className="sticky-chat-skeleton-avatar"></div>
            ) : (
              <UserPP
                profilePic={connectProfile?.profilePic}
                profile={connectId}
                active={isActive}
              />
            )}
          </div>
          <div className="sticky-chat-header-details">
            <div className="sticky-chat-header-name">
              {isLoading ? (
                <div
                  className="sticky-chat-skeleton-text"
                  style={{ width: "120px", height: "15px" }}
                ></div>
              ) : (
                connectProfile?.fullName ||
                `${connectProfile?.user?.firstName || ""} ${connectProfile?.user?.surname || ""}`.trim() ||
                "Loading..."
              )}
            </div>
            <div className="sticky-chat-header-status">
              {isLoading ? (
                <div
                  className="sticky-chat-skeleton-text"
                  style={{ width: "100px", height: "12px", marginTop: "4px" }}
                ></div>
              ) : isActive ? (
                "Active now"
              ) : lastSeen ? (
                `Last seen ${lastSeen}`
              ) : (
                "Offline"
              )}
            </div>
          </div>
        </div>
        <div className="sticky-chat-header-actions">
          <div className="sticky-chat-options-wrapper">
            <button
              ref={optionsButtonRef}
              type="button"
              className="sticky-chat-action-btn"
              onClick={() => setShowOptionsMenu((prev) => !prev)}
              title="More options"
              aria-label="More options"
              aria-expanded={showOptionsMenu}
              aria-haspopup="true"
            >
              <i className="fas fa-ellipsis-v"></i>
            </button>
          </div>
          <button
            className="sticky-chat-action-btn"
            onClick={onMinimize}
            title="Minimize"
          >
            <i className="fas fa-minus"></i>
          </button>
          <button
            className="sticky-chat-action-btn"
            onClick={onClose}
            title="Close"
          >
            <i className="fas fa-times"></i>
          </button>
        </div>
      </div>

      <div
        className="sticky-chat-body"
        data-bg-overlay={
          chatAppearance?.showBackgroundOverlay === false ? "off" : "on"
        }
        style={
          wallpaper?.type === "image"
            ? {
                backgroundImage: `url('${screenImage(wallpaper.value, 480)}')`,
                backgroundSize: "cover",
                backgroundPosition: "center",
              }
            : {
                backgroundImage: wallpaper?.value,
                backgroundSize: "cover",
                backgroundPosition: "center",
              }
        }
      >
        {theme?.loveRain ? <LoveEmojiRain burstId={loveRainBurst} /> : null}
        <div
          className="sticky-chat-message-list"
          id="chatMessageList"
          ref={msgListRef}
        >
          {isLoading || (isInitialMsgLoading && messages.length === 0) ? (
            <SingleMsgSkleton count={8} />
          ) : messages.length > 0 ? (
            sortMessages(
              messages.filter((m) => isConversationMessage(m, userId, connectId)),
            ).map((msg, index) => (
              <SingleMessage
                key={messageKey(msg) || `msg-${index}`}
                msg={msg}
                connectProfile={connectProfile}
                messages={messages}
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
            ))
          ) : (
            <div className="sticky-chat-empty-conversation">
              <div className="sticky-chat-empty-avatar">
                <UserPP
                  profilePic={connectProfile.profilePic}
                  profile={connectId}
                  active={isActive}
                  size="full"
                />
              </div>
              <h4 className="sticky-chat-empty-name">
                {connectProfile?.fullName ||
                  `${connectProfile?.user?.firstName || ""} ${connectProfile?.user?.surname || ""}`.trim() ||
                  "This user"}
              </h4>
              <p className="sticky-chat-empty-subtitle">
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
                  profilePic={connectProfile.profilePic}
                  profile={connectId}
                  active={isActive}
                />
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

        {showScrollToBottom && (
          <button
            type="button"
            className="sticky-chat-scroll-to-bottom"
            onClick={() => scrollToLastMessage("smooth")}
            title={
              unreadWhileScrolled > 0
                ? "Jump to latest message"
                : "Scroll to bottom"
            }
          >
            <i className="fas fa-arrow-down"></i>
            {unreadWhileScrolled > 0 && (
              <span className="sticky-chat-scroll-to-bottom-badge">
                {unreadWhileScrolled > 9 ? "9+" : unreadWhileScrolled}
              </span>
            )}
          </button>
        )}
      </div>

      {isLoading ? (
        <div ref={chatFooter} className="sticky-chat-footer">
          <div className="sticky-chat-footer-skeleton">
            <div
              className="sticky-chat-skeleton-text"
              style={{ width: "100%", height: "40px", borderRadius: "20px" }}
            ></div>
          </div>
        </div>
      ) : !isBlockedMe ? (
        <div ref={chatFooter} className="sticky-chat-footer">
          <StickyChatFooter {...footerProps} />
        </div>
      ) : (
        <div ref={chatFooter} className="sticky-chat-footer">
          <div className="sticky-chat-blocked-message">
            <i className="fas fa-ban"></i>
            <span>
              {connectProfile?.fullName ||
                `${connectProfile?.user?.firstName || ""} ${connectProfile?.user?.surname || ""}`}{" "}
              Blocked You
            </span>
          </div>
        </div>
      )}

      {showOptionsMenu &&
        createPortal(
          <div
            ref={optionsMenuRef}
            className="sticky-chat-options-menu"
            style={{
              top: `${menuPosition.top}px`,
              right: `${menuPosition.right}px`,
            }}
          >
            <button
              className="sticky-chat-option-item"
              onClick={() => {
                // Audio Call - dispatch custom event and notify other user
                const channelName = newCallChannelName(userId, connectId);
                const callData = {
                  to: connectId,
                  channelName,
                  callerName:
                    connectProfile?.fullName ||
                    `${connectProfile?.user?.firstName} ${connectProfile?.user?.surname}` ||
                    "Connect",
                  callerProfilePic: connectProfile?.profilePic,
                };

                // Dispatch custom event for AudioCall component
                window.dispatchEvent(
                  new CustomEvent("startAudioCall", {
                    detail: callData,
                  }),
                );

                setShowOptionsMenu(false);
              }}
            >
              <i className="fas fa-phone-alt"></i>
              <span>Audio Call</span>
            </button>
            <button
              className="sticky-chat-option-item"
              onClick={() => {
                // Video Call - dispatch custom event and notify other user
                const channelName = newCallChannelName(userId, connectId);
                const callData = {
                  to: connectId,
                  channelName,
                  callerName:
                    connectProfile?.fullName ||
                    `${connectProfile?.user?.firstName} ${connectProfile?.user?.surname}` ||
                    "Connect",
                  callerProfilePic: connectProfile?.profilePic,
                  isAudio: false,
                };

                // Dispatch custom event for VideoCall component
                window.dispatchEvent(
                  new CustomEvent("startVideoCall", {
                    detail: callData,
                  }),
                );

                setShowOptionsMenu(false);
              }}
            >
              <i className="fas fa-video"></i>
              <span>Video Call</span>
            </button>
            <button
              className="sticky-chat-option-item"
              type="button"
              onClick={async () => {
                try {
                  await sendBumpToConnect(connectId, userId);
                } catch (error) {
                  console.error("Error sending bump:", error);
                }
                setShowOptionsMenu(false);
              }}
            >
              <i className="fas fa-record-vinyl"></i>
              <span>Bump</span>
            </button>
            <button
              className="sticky-chat-option-item"
              onClick={() => {
                handleLiveVoiceButtonClick();
                setShowOptionsMenu(false);
              }}
            >
              <i className="fas fa-microphone-alt"></i>
              <span>
                {isLiveVoiceActive ? "Stop Live Voice" : "Start Live Voice"}
              </span>
            </button>
            <div className="sticky-chat-options-divider"></div>
            <button
              className="sticky-chat-option-item"
              onClick={() => {
                setIsChatSettingsOpen(true);
                setShowOptionsMenu(false);
              }}
            >
              <i className="fas fa-palette"></i>
              <span>Chat appearance</span>
            </button>
            <button
              className="sticky-chat-option-item"
              onClick={() => {
                handleChatInfoClick();
                setShowOptionsMenu(false);
              }}
            >
              <i className="fas fa-info-circle"></i>
              <span>User Info</span>
            </button>
            <div className="sticky-chat-options-divider"></div>
            <button
              className="sticky-chat-option-item"
              onClick={() => {
                window.location.href = `/profile/${connectId}`;
                setShowOptionsMenu(false);
              }}
            >
              <i className="fas fa-user"></i>
              <span>View Profile</span>
            </button>
            <button
              className="sticky-chat-option-item"
              onClick={() => {
                navigate(`/message/${connectId}`);
                setShowOptionsMenu(false);
              }}
            >
              <i className="fas fa-expand"></i>
              <span>Open in Full Chat</span>
            </button>
            <button
              className="sticky-chat-option-item"
              onClick={() => {
                // TODO: Implement mute functionality
                setShowOptionsMenu(false);
              }}
            >
              <i className="fas fa-bell-slash"></i>
              <span>Mute Notifications</span>
            </button>
            <div className="sticky-chat-options-divider"></div>
            <button
              className="sticky-chat-option-item danger"
              onClick={() => {
                if (
                  window.confirm("Are you sure you want to block this user?")
                ) {
                  // TODO: Implement block functionality
                  setShowOptionsMenu(false);
                }
              }}
            >
              <i className="fas fa-ban"></i>
              <span>Block User</span>
            </button>
            <button
              className="sticky-chat-option-item danger"
              onClick={async () => {
                if (
                  window.confirm(
                    "Are you sure you want to delete this conversation?",
                  )
                ) {
                  try {
                    await deleteConversation({
                      profileId: userId,
                      connectId,
                    });

                    setMessages([]);
                    setShowOptionsMenu(false);
                    if (typeof onClose === "function") {
                      onClose();
                    }
                  } catch (error) {
                    console.error("Error deleting conversation:", error);
                    window.alert(getDeleteConversationError(error));
                  }
                }
              }}
            >
              <i className="fas fa-trash"></i>
              <span>Delete Conversation</span>
            </button>
          </div>,
          document.body,
        )}

      {/* User Info Modal */}
      {isUserInfoModalOpen && (
      <ModalContainer
        title="User Information"
        isOpen
        onRequestClose={() => setIsUserInfoModalOpen(false)}
        id="stickyUserInfoModal"
        className="is-flush"
      >
        <div className="modal-header">
          <h3 className="modal-title">User Information</h3>
          <button
            type="button"
            className="modal-close-btn"
            onClick={() => setIsUserInfoModalOpen(false)}
            aria-label="Close"
          >
            <i className="far fa-times" aria-hidden="true" />
          </button>
        </div>
        <div className="modal-body">
        <div className="user-info-modal-content">
          {loadingUserInfo ? (
            <div className="user-info-loading">
              <div className="loading-spinner"></div>
              <p>Loading user information...</p>
            </div>
          ) : (
            <>
              <div className="user-info-header">
                <div className="user-info-avatar-container">
                  <img
                    src={getUserProfilePic()}
                    alt={getUserName()}
                    className="user-info-avatar"
                    referrerPolicy="no-referrer"
                    onError={(e) => {
                      e.target.src =
                        "https://via.placeholder.com/120?text=User";
                    }}
                  />
                  {isActive && (
                    <span className="user-info-status-badge active"></span>
                  )}
                </div>
                <h2 className="user-info-name">{getUserName()}</h2>
                {isActive ? (
                  <span className="user-info-status-text active">Online</span>
                ) : (
                  <span className="user-info-status-text">Offline</span>
                )}
              </div>

              <div className="user-info-cards">
                {(connectLocation ||
                  userInfoData?.lastLocation ||
                  connectProfile?.lastLocation) && (
                  <div className="user-info-card user-info-card--map">
                    <div
                      ref={mapRef}
                      className="user-info-map"
                    />
                  </div>
                )}

                <div className="user-info-card">
                  <div className="user-info-card-icon active">
                    <svg
                      xmlns="http://www.w3.org/2000/svg"
                      width="24"
                      height="24"
                      viewBox="0 0 24 24"
                      fill="none"
                      stroke="currentColor"
                      strokeWidth="2"
                      strokeLinecap="round"
                      strokeLinejoin="round"
                    >
                      <circle cx="12" cy="12" r="10"></circle>
                      <polyline points="12 6 12 12 16 14"></polyline>
                    </svg>
                  </div>
                  <div className="user-info-card-content">
                    <h3 className="user-info-card-label">Last Active</h3>
                    <p className="user-info-card-value">
                      {formatLastActive(lastSeen)}
                    </p>
                  </div>
                </div>

                <div className="user-info-card">
                  <div className="user-info-card-icon emotion">
                    <svg
                      xmlns="http://www.w3.org/2000/svg"
                      width="24"
                      height="24"
                      viewBox="0 0 24 24"
                      fill="none"
                      stroke="currentColor"
                      strokeWidth="2"
                      strokeLinecap="round"
                      strokeLinejoin="round"
                    >
                      <circle cx="12" cy="12" r="10"></circle>
                      <path d="M8 14s1.5 2 4 2 4-2 4-2"></path>
                      <line x1="9" y1="9" x2="9.01" y2="9"></line>
                      <line x1="15" y1="9" x2="15.01" y2="9"></line>
                    </svg>
                  </div>
                  <div className="user-info-card-content">
                    <h3 className="user-info-card-label">Current Emotion</h3>
                    <p className="user-info-card-value emotion-value">
                      {getUserEmotion()}
                    </p>
                  </div>
                </div>

                <div className="user-info-card">
                  <div className="user-info-card-icon action">
                    <svg
                      xmlns="http://www.w3.org/2000/svg"
                      width="24"
                      height="24"
                      viewBox="0 0 24 24"
                      fill="none"
                      stroke="currentColor"
                      strokeWidth="2"
                      strokeLinecap="round"
                      strokeLinejoin="round"
                    >
                      <path d="M22 12h-4l-3 9L9 3l-3 9H2"></path>
                    </svg>
                  </div>
                  <div className="user-info-card-content">
                    <h3 className="user-info-card-label">Last Action</h3>
                    <p className="user-info-card-value">{getLastAction()}</p>
                  </div>
                </div>

                {/* Ringtone + message sound for this connection only */}
                <ConnectSoundSettings
                  connectId={connectId}
                  connectName={getUserName()}
                />
              </div>
            </>
          )}
        </div>
        </div>
        {!loadingUserInfo && (
          <div className="user-info-footer">
            <button
              type="button"
              className="user-info-action-btn primary"
              onClick={() => {
                setIsUserInfoModalOpen(false);
                window.location.href = `/profile/${connectId}`;
              }}
            >
              View Full Profile
            </button>
            <button
              type="button"
              className="user-info-action-btn secondary"
              onClick={() => setIsUserInfoModalOpen(false)}
            >
              Close
            </button>
          </div>
        )}
      </ModalContainer>
      )}

      <ChatSettingsModal
        isOpen={isChatSettingsOpen}
        onRequestClose={() => setIsChatSettingsOpen(false)}
        connectId={connectId}
        connectProfile={connectProfile}
      />

    </div>
  );
};

export default StickyChatBox;
