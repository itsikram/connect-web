import { sizedImage } from "../../utils/imageUrl";
import DriveChatAttachment, { useDriveChatMedia } from "./DriveChatAttachment";
import { driveChatFile } from "../../utils/privateChatFiles";
import React, { useEffect, useState, useRef } from "react";
import { useSelector } from "react-redux";
import moment from "moment";
import UserPP from "../UserPP";
import api from "../../api/api";
import socket from "../../common/socket";
import $ from "jquery";
import checkImgLoading from "../../utils/checkImgLoading";
import isValidUrl from "../../utils/isValiUrl";
import ImageSkleton from "../../skletons/message/ImageSkleton";
import {
  isAudioUrl,
  isAudioMessage as isAudioMsg,
  hasImageAttachment,
  getMessageSnippet,
  getProfileDisplayName,
} from "../../utils/messageMedia";
import { QUICK_REACTION_PRESETS } from "../../utils/chatThemes";
import { getLiveReactIcon, getReactIcon, reactOfEmoji } from "../../utils/reactTypes";
import { ReactBurstImg } from "../post/ReactPicker";
import { SecureMessageBubble, isSecureMessage } from "./SecureMessage";
import GameInviteCard from "./GameInviteCard";
import { gameOfMessage } from "../../utils/gameMessage";
import { applyMessageEdit, applySecureState, canEditMessage } from "../../utils/optimisticMessage";
import { showErrorToast, showSuccessToast } from "../../utils/toastUtils";
import { copyText, messageCopyText, messageLinks } from "../../utils/messageCopy";
import MessageStatusIcon from "./MessageStatusIcon";
import "./ChatGlass.css";
import useMessageGestures from "./useMessageGestures";
import {
  isFileNameCaption,
  messageTime,
  shortTime,
  shouldAnimateMessage,
} from "../../utils/chatGrouping";
import { chatSaveKind, chatSaveLabel, saveChatAttachment } from "../../utils/chatAttachmentSave";
import { getMessageStatus } from "../../utils/messageStatus";

// Keep in step with the server limit in utils/messageEdit.js.
const MAX_EDIT_LENGTH = 10000;

// Grow the edit box with its text (CSS caps the height and scrolls after).
const resizeEditInput = (input) => {
  if (!input) return;
  input.style.height = "auto";
  const borders = input.offsetHeight - input.clientHeight;
  input.style.height = `${input.scrollHeight + borders}px`;
};

const messageTokenPattern = /(^|[^\p{L}\p{N}_])#([\p{L}\p{N}_]{1,50})/giu;

// One emoji as people see it: a picture, its skin tone and joined pictures, or a flag.
const emojiPattern =
  /(\p{Extended_Pictographic}(?:\uFE0F|\p{Emoji_Modifier})?(?:\u200D\p{Extended_Pictographic}(?:\uFE0F|\p{Emoji_Modifier})?)*|\p{Regional_Indicator}{2})/gu;

// In a message that just came or was just sent, each emoji pops once. The text
// stays exactly what was typed; the emoji only sit in their own <span>.
const popEmoji = (parts) => {
  let count = 0;
  return parts.flatMap((part, partIndex) => {
    if (typeof part !== "string") return [part];
    return part.split(emojiPattern).map((piece, index) => {
      if (index % 2 === 0) return piece;
      count += 1;
      return (
        <span key={`emoji-${partIndex}-${index}`} className="message-emoji" style={{ "--i": Math.min(count - 1, 7) }}>
          {piece}
        </span>
      );
    });
  });
};

const MessageText = ({ children, pop = false }) => {
  const value = String(children || "");
  const parts = [];
  let lastIndex = 0;
  let match;

  messageTokenPattern.lastIndex = 0;
  while ((match = messageTokenPattern.exec(value))) {
    const hashtag = match[2];
    if (match.index > lastIndex) parts.push(value.slice(lastIndex, match.index));
    if (match[1]) parts.push(match[1]);
    parts.push(
      <button
        key={`hashtag-${match.index}`}
        type="button"
        className="message-hashtag"
        onClick={(event) => {
          event.stopPropagation();
          window.dispatchEvent(
            new CustomEvent("open-header-search", {
              detail: { query: `#${hashtag}` },
            }),
          );
        }}
      >
        #{hashtag}
      </button>,
    );
    lastIndex = match.index + match[0].length;
  }

  if (lastIndex < value.length) parts.push(value.slice(lastIndex));
  const shown = parts.length ? parts : [value];
  return <span className="message-text">{pop ? popEmoji(shown) : parts.length ? parts : value}</span>;
};

const normalizeReactions = (reacts) =>
  (Array.isArray(reacts) ? reacts : []).reduce((result, reaction) => {
    const profile = reaction?.profile || reaction;
    const profileId = String(profile?._id || profile || "");
    if (!profileId || result.some((item) => String(item.profile?._id || item.profile) === profileId)) {
      return result;
    }
    result.push({ profile, type: reaction?.type || "👍" });
    return result;
  }, []);

// live: the face moves while shown (the picker). fresh: a reaction that just
// came bounces and moves for one round.
const reactionPicture = (emoji, { live = false, fresh = false } = {}) => {
  const type = reactOfEmoji(emoji);
  if (!type) return emoji;
  if (fresh) return <ReactBurstImg className="message-react-icon" type={type} fresh alt={emoji} />;
  return <img className="message-react-icon" src={live ? getLiveReactIcon(type) : getReactIcon(type)} alt={emoji} draggable={false} />;
};

const reactionProfileId = (reaction) =>
  String(typeof reaction?.profile === "object" ? reaction.profile?._id || "" : reaction?.profile || "");

const getMessageTime = (timestamp) => {
  const inputDate = moment(timestamp);
  return inputDate.format("DD/MM/YY hh:mm A");
};

const MessageAttachment = ({ src, alt = "Photo" }) => {
  // The bubble shows a small copy; tapping it opens the original
  const previewSrc = sizedImage(src, 320);
  const [loaded, setLoaded] = useState(false);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    setLoaded(false);
    setFailed(false);
    if (!isValidUrl(src) || isAudioUrl(src)) return;
    checkImgLoading(previewSrc, (ok) => {
      setLoaded(!!ok);
      setFailed(!ok);
    });
  }, [src]);

  if (!isValidUrl(src) || isAudioUrl(src)) return null;

  if (failed) {
    return (
      <div className="message-attachment-frame is-failed">
        <i className="fa fa-image" aria-hidden="true"></i>
        <span>Photo unavailable</span>
      </div>
    );
  }

  return (
    <a
      href={src}
      target="_blank"
      rel="noreferrer"
      className={`message-attachment-frame${loaded ? " is-loaded" : ""}`}
      aria-label="Open photo"
    >
      {!loaded && <ImageSkleton />}
      <img
        src={previewSrc}
        alt={alt}
        className="message-attachment"
        decoding="async"
        onLoad={() => setLoaded(true)}
        onError={() => setFailed(true)}
        style={{ display: loaded ? "block" : "none" }}
      />
      {loaded && (
        <span className="message-attachment-zoom" aria-hidden="true">
          <i className="fa fa-expand"></i>
        </span>
      )}
    </a>
  );
};

const ReplyQuote = ({
  parent,
  myId,
  connectProfile,
  onActivate,
}) => {
  if (!parent?._id) return null;

  const isMine = String(parent.senderId) === String(myId);
  const name = isMine ? "You" : getProfileDisplayName(connectProfile, "Reply");
  const snippet = getMessageSnippet(parent);
  const showPhotoThumb = hasImageAttachment(parent);
  const showVoice = isAudioMsg(parent);
  const showCall = parent.messageType === "call";

  return (
    <button
      type="button"
      data-parent={parent._id}
      className={`msg-reply-quote${showPhotoThumb ? " has-thumb" : ""}`}
      onClick={onActivate}
      aria-label={`Jump to ${name}'s message`}
    >
      <span className="msg-reply-quote-accent" />
      <div className="msg-reply-quote-copy">
        <span className="msg-reply-quote-name">{name}</span>
        <span className="msg-reply-quote-text">
          {showVoice && <i className="fa fa-microphone" aria-hidden="true"></i>}
          {showCall && (
            <i
              className={`fa ${parent.callType === "video" ? "fa-video-camera" : "fa-phone"}`}
              aria-hidden="true"
            ></i>
          )}
          {showPhotoThumb && !parent.message && (
            <i className="fa fa-image" aria-hidden="true"></i>
          )}
          {snippet}
        </span>
      </div>
      {showPhotoThumb && (
        <span className="msg-reply-quote-thumb">
          <img src={sizedImage(parent.attachment, 64)} alt="" />
        </span>
      )}
    </button>
  );
};

const SingleMessage = ({
  index,
  msg,
  connectProfile,
  setMessages,
  setReplyData,
  setIsReplying,
  msgListRef,
  setIsPreview,
  isMsgLoading,
  onRetry,
  // Place in a run of messages from one person (the chat page passes these;
  // alone, a message is a group of one).
  groupFirst = true,
  groupLast = true,
}) => {
  const myProfile = useSelector((state) => state.profile);
  const myId = myProfile._id;
  const connectId = connectProfile._id;
  const [isReactedByMe, setIsReactedByMe] = useState(
    (msg.reacts || []).includes(myId),
  );
  const [isReactedByConnect, setIsReactedByConnect] = useState(
    (msg.reacts || []).includes(connectId),
  );
  const [isPlaying, setIsPlaying] = useState(false);
  const [audioDuration, setAudioDuration] = useState(0);
  const [audioCurrent, setAudioCurrent] = useState(0);
  const [showOptions, setShowOptions] = useState(true);
  const [showReactionPicker, setShowReactionPicker] = useState(false);
  // Reactions and emoji that come while the message is on screen move once;
  // the ones it already had when it showed stay still.
  const firstReactions = useRef(null);
  if (firstReactions.current === null) {
    firstReactions.current = new Set(
      normalizeReactions(msg.reacts).map((reaction) => `${reactionProfileId(reaction)}-${reaction.type}`),
    );
  }
  const isNewMessage = useRef(
    Boolean(msg.isOptimistic) || Date.now() - new Date(msg.timestamp || 0).getTime() < 15000,
  ).current;
  const [showLinkPicker, setShowLinkPicker] = useState(false);
  const [isEditing, setIsEditing] = useState(false);
  const [editText, setEditText] = useState("");
  const [isSavingEdit, setIsSavingEdit] = useState(false);
  // Long press on a phone pins the message toolbar open.
  const [menuOpen, setMenuOpen] = useState(false);
  const [appear] = useState(() =>
    shouldAnimateMessage([msg._id, msg.clientId, msg.tempId], messageTime(msg)),
  );
  const audioRef = useRef(null);
  const parentPollRef = useRef(null);
  const editInputRef = useRef(null);
  const isEditable = canEditMessage(msg, myId);
  const showEditor = isEditing && isEditable;

  // Focus the editor with the caret at the end of the text.
  useEffect(() => {
    if (!showEditor) return;
    const input = editInputRef.current;
    if (!input) return;
    input.focus({ preventScroll: true });
    const end = input.value.length;
    try {
      input.setSelectionRange(end, end);
    } catch (_e) {}
    resizeEditInput(input);
  }, [showEditor]);

  useEffect(() => {
    const reactions = normalizeReactions(msg.reacts);
    setIsReactedByConnect(
      reactions.some((reaction) => reactionProfileId(reaction) === String(connectId)),
    );
    setIsReactedByMe(
      reactions.some((reaction) => reactionProfileId(reaction) === String(myId)),
    );
  }, [msg.reacts, connectId, myId]);

  useEffect(() => {
    return () => {
      if (parentPollRef.current) clearInterval(parentPollRef.current);
    };
  }, []);

  useEffect(() => {
    if (!menuOpen) return undefined;
    const close = (e) => {
      if (e.target.closest?.(`.message-id-${msg._id} .chat-message-options`)) return;
      setMenuOpen(false);
      setShowReactionPicker(false);
      setShowLinkPicker(false);
    };
    const onKey = (e) => {
      if (e.key === "Escape") setMenuOpen(false);
    };
    // Next tick: the touch that opened the menu must not close it.
    const id = setTimeout(() => {
      document.addEventListener("pointerdown", close, true);
      document.addEventListener("keydown", onKey);
    }, 0);
    return () => {
      clearTimeout(id);
      document.removeEventListener("pointerdown", close, true);
      document.removeEventListener("keydown", onKey);
    };
  }, [menuOpen, msg._id]);

  const hideOptions = () => {
    setMenuOpen(false);
    setShowOptions(false);
    setTimeout(() => {
      setShowOptions(true);
    }, 100);
  };

  const handleDeleteMessage = async (e) => {
    const messageId = $(e.currentTarget).data("id");
    hideOptions();

    try {
      await api.post("/message/delete", { messageId });
      if (setMessages) {
        setMessages((prevMessages) =>
          prevMessages.filter((message) => message._id !== messageId),
        );
      }
    } catch (error) {
      console.error("Error deleting message:", error);
    }
  };

  const startEditMessage = (e) => {
    e?.stopPropagation?.();
    if (!isEditable || isSavingEdit) return;
    hideOptions();
    setShowReactionPicker(false);
    setEditText(String(msg.message || ""));
    setIsEditing(true);
  };

  const cancelEditMessage = () => {
    setIsEditing(false);
    setEditText("");
  };

  const saveEditedMessage = async () => {
    const messageId = msg?._id;
    const nextText = editText.trim();
    if (!messageId || !nextText || isSavingEdit) return;
    if (nextText === String(msg.message || "").trim()) {
      cancelEditMessage();
      return;
    }

    const previous = {
      messageId,
      message: msg.message,
      isEdited: Boolean(msg.isEdited),
      editedAt: msg.editedAt ?? null,
    };
    setIsSavingEdit(true);
    setIsEditing(false);
    // Show the new text right away; the server copy (and the `messageEdited`
    // event every other device gets) follows.
    setMessages?.((prevMessages) =>
      applyMessageEdit(prevMessages, {
        messageId,
        message: nextText,
        isEdited: true,
        editedAt: new Date().toISOString(),
      }),
    );

    try {
      const response = await api.post("/message/edit", {
        messageId,
        message: nextText,
      });
      const saved = response?.data?.data;
      if (saved?._id) {
        setMessages?.((prevMessages) =>
          applyMessageEdit(prevMessages, {
            messageId: saved._id,
            message: saved.message,
            isEdited: Boolean(saved.isEdited),
            editedAt: saved.editedAt ?? null,
          }),
        );
      }
    } catch (error) {
      setMessages?.((prevMessages) => applyMessageEdit(prevMessages, previous));
      const status = error?.response?.status;
      if (!status || status >= 500) {
        // Network or server trouble: hand the text back instead of losing it.
        setEditText(nextText);
        setIsEditing(true);
      }
      showErrorToast(
        error?.response?.data?.message ||
          "Couldn't edit the message. Please try again.",
      );
    } finally {
      setIsSavingEdit(false);
    }
  };

  const handleEditKeyDown = (e) => {
    // Keep page-level key handlers (Escape closes open menus) out of the editor.
    e.stopPropagation();
    if (e.key === "Escape") {
      e.preventDefault();
      cancelEditMessage();
      return;
    }
    const isComposing = e.nativeEvent?.isComposing || e.keyCode === 229;
    if (e.key === "Enter" && !e.shiftKey && !isComposing) {
      e.preventDefault();
      saveEditedMessage();
    }
  };

  const handleReaction = (reactionType = "👍") => {
    const messageId = msg?._id;
    if (!messageId || !myId) return;

    const previousReacts = normalizeReactions(msg.reacts);
    const currentReaction = previousReacts.find(
      (reaction) => reactionProfileId(reaction) === String(myId),
    );
    const shouldRemove =
      Boolean(currentReaction) && currentReaction.type === reactionType;
    const nextReacts = shouldRemove
      ? previousReacts.filter(
          (reaction) => reactionProfileId(reaction) !== String(myId),
        )
      : [
          ...previousReacts.filter(
            (reaction) => reactionProfileId(reaction) !== String(myId),
          ),
          { profile: myId, type: reactionType },
        ];

    setMessages?.((prevMessages) =>
      prevMessages.map((message) =>
        message._id === messageId ? { ...message, reacts: nextReacts } : message,
      ),
    );
    setIsReactedByMe(!shouldRemove);
    setShowReactionPicker(false);
    hideOptions();

    socket.emit(
      shouldRemove ? "removeReactMessage" : "reactMessage",
      shouldRemove
        ? { messageId, profileId: myId }
        : { messageId, profileId: myId, reactType: reactionType },
      (result) => {
        if (result?.ok) return;
        setMessages?.((prevMessages) =>
          prevMessages.map((message) =>
            message._id === messageId
              ? { ...message, reacts: previousReacts }
              : message,
          ),
        );
        setIsReactedByMe(Boolean(currentReaction));
        console.error("Message reaction failed:", result?.error || "unknown error");
      },
    );
  };

  const handleLikeMessage = (e) => {
    e?.stopPropagation?.();
    const currentReaction = normalizeReactions(msg.reacts).find(
      (reaction) => reactionProfileId(reaction) === String(myId),
    );
    if (currentReaction) {
      handleReaction(currentReaction.type);
    } else {
      setShowReactionPicker((visible) => !visible);
    }
  };

  const handleReplyMessage = async (e) => {
    const messageId = e?.currentTarget ? $(e.currentTarget).data("id") || msg._id : msg._id;
    hideOptions();
    setIsReplying(true);
    setIsPreview(true);
    setReplyData({
      messageId,
      body: msg.message,
      attachment: msg.attachment || null,
      senderId: msg.senderId,
      messageType: msg.messageType,
    });
    requestAnimationFrame(() => {
      const input =
        document.getElementById("newMessageInput") ||
        document.querySelector(".sticky-chat-input");
      input?.focus?.({ preventScroll: true });
    });
  };

  const copyWithToast = async (value, what) => {
    const ok = await copyText(value);
    if (ok) showSuccessToast(`${what} copied`, { autoClose: 1500 });
    else showErrorToast(`Could not copy the ${what.toLowerCase()}`);
  };

  const handleCopyMessage = (e) => {
    e?.preventDefault?.();
    e?.stopPropagation?.();
    setShowLinkPicker(false);
    hideOptions();
    const text = messageCopyText(msg);
    if (text) copyWithToast(text, "Message");
  };

  const handleCopyLink = (e) => {
    e?.preventDefault?.();
    e?.stopPropagation?.();
    const links = messageLinks(msg);
    if (links.length === 0) return;
    if (links.length > 1) {
      // Several links: let the user pick one, or copy them all.
      setShowLinkPicker((open) => !open);
      return;
    }
    hideOptions();
    copyWithToast(links[0], "Link");
  };

  const pickLink = (value, what) => {
    setShowLinkPicker(false);
    hideOptions();
    copyWithToast(value, what);
  };

  const handleSpeakMessage = async (e) => {
    e?.preventDefault?.();
    e?.stopPropagation?.();
    hideOptions();

    try {
      const message = msg?.message || "";
      const attachment = msg?.attachment || "";
      const messageType = msg?.messageType || "text";
      const hasSpeakableContent =
        message.trim() ||
        (messageType === "audio" && attachment);

      if (!hasSpeakableContent || !connectId) {
        console.warn("Speak failed: the message has no speakable content or recipient");
        return;
      }

      // TTS is device-local, so ask the recipient's connected client to speak it.
      socket.emit("speak_message", {
        msgId: msg?._id,
        connectId,
        message,
        attachment,
        messageType,
      });
    } catch (err) {
      console.error("Speak failed:", err);
    }
  };

  const flashQuotedMessage = (el) => {
    if (!el) return;
    document
      .querySelectorAll(".chat-message.quoted-flash")
      .forEach((node) => node.classList.remove("quoted-flash"));
    el.classList.add("quoted-flash");
    el.scrollIntoView({ behavior: "smooth", block: "center" });
    window.setTimeout(() => el.classList.remove("quoted-flash"), 1800);
  };

  const handleParentMsgClick = (e) => {
    const parentId = e.currentTarget.dataset.parent;
    if (!parentId) return;

    const findTarget = () =>
      document.querySelector(
        `.chat-message-container.message-id-${parentId} .chat-message`,
      );

    const selectedMessage = findTarget();
    if (selectedMessage) {
      flashQuotedMessage(selectedMessage);
      return;
    }

    if (parentPollRef.current) clearInterval(parentPollRef.current);
    let attempts = 0;
    parentPollRef.current = setInterval(() => {
      attempts += 1;
      const next = findTarget();
      if (next) {
        flashQuotedMessage(next);
        clearInterval(parentPollRef.current);
        parentPollRef.current = null;
        return;
      }
      if (!isMsgLoading && msgListRef?.current) {
        msgListRef.current.scrollTop = 10;
      }
      if (attempts > 8) {
        clearInterval(parentPollRef.current);
        parentPollRef.current = null;
      }
    }, 1200);
  };

  const isSecure = isSecureMessage(msg);
  const copyableText = isSecure ? "" : messageCopyText(msg);
  const links = isSecure ? [] : messageLinks(msg);
  const isCallMessage = msg.messageType === "call";
  const gameInvite = gameOfMessage(msg);
  const isAudioMessage = () => !isSecure && isAudioMsg(msg);
  const privateFile = driveChatFile(msg.attachment);
  const voice = useDriveChatMedia(isAudioMessage() && privateFile ? msg.attachment : null);
  const hasMedia = !isSecure && (hasImageAttachment(msg) || Boolean(privateFile));
  // Text that is only the attachment's file name is not shown.
  const captionText =
    !isSecure && !isFileNameCaption(msg.message, msg.attachment) ? String(msg.message || "") : "";
  const hasCaption = Boolean(captionText.trim());
  const saveKind = isSecure || isCallMessage ? null : chatSaveKind(msg);
  const [isSaving, setIsSaving] = useState(false);

  const handleSaveAttachment = async (e) => {
    e?.preventDefault?.();
    e?.stopPropagation?.();
    hideOptions();
    if (!saveKind || isSaving) return;
    setIsSaving(true);
    try {
      const how = await saveChatAttachment(msg);
      showSuccessToast(
        how === "opened"
          ? "Opened in a new tab. Save it from there."
          : saveKind === "file"
            ? "Download started"
            : `${chatSaveLabel(saveKind).replace("Save ", "")} saved`.replace(/^./, (c) => c.toUpperCase()),
        { autoClose: 1800 },
      );
    } catch (error) {
      showErrorToast("Could not save this attachment.");
    } finally {
      setIsSaving(false);
    }
  };

  const { rowRef, handlers: gestureHandlers } = useMessageGestures({
    disabled: showEditor || isCallMessage || Boolean(msg.isOptimistic && !msg._id),
    onReply: () => handleReplyMessage(),
    onLongPress: () => {
      setShowOptions(true);
      setMenuOpen(true);
    },
  });

  // Only the state (sealed / opened / expired) is stored; the content of a
  // secure message never enters the message list.
  const handleSecureStateChange = (messageId, state, openedAt, expiresAt) => {
    setMessages?.((prevMessages) => applySecureState(prevMessages, { messageId, state, openedAt, expiresAt }));
  };
  // Unlocked: from now on it is an ordinary message.
  const handleSecureUnlocked = (unlocked) => {
    setMessages?.((prevMessages) => applyMessageEdit(prevMessages, unlocked));
  };
  // A photo alone: the card is the picture itself, exactly as wide as it.
  const isPhoto = !isSecure && (hasImageAttachment(msg) || privateFile?.[2] === "image");
  const isMediaOnly =
    isPhoto && !hasCaption && !isCallMessage && !isAudioMessage() && !msg.parent?._id;

  const formatTime = (secs) => {
    if (!isFinite(secs) || secs < 0) return "0:00";
    const total = Math.floor(secs);
    const s = (total % 60).toString().padStart(2, "0");
    const m = Math.floor(total / 60);
    return `${m}:${s}`;
  };

  const onAudioLoaded = () => {
    if (audioRef.current) {
      setAudioDuration(audioRef.current.duration || 0);
    }
  };
  const onAudioTimeUpdate = () => {
    if (audioRef.current) {
      setAudioCurrent(audioRef.current.currentTime || 0);
    }
  };
  const togglePlay = () => {
    if (!audioRef.current || (privateFile && !voice.media)) return;
    if (audioRef.current.paused) {
      audioRef.current.play().then(() => setIsPlaying(true)).catch(() => showErrorToast("Could not play this voice message."));
    } else {
      audioRef.current.pause();
      setIsPlaying(false);
    }
  };
  const onSeek = (e) => {
    if (!audioRef.current) return;
    const value = Number(e.target.value);
    audioRef.current.currentTime = value;
    setAudioCurrent(value);
  };
  const onAudioEnded = () => {
    setIsPlaying(false);
    setAudioCurrent(audioDuration);
  };

  const renderCallContent = () => {
    const isVideo = msg.callType === "video";
    const event = msg.callEvent || "ended";
    const iconClass = isVideo ? "fa-video-camera" : "fa-phone";
    const color = event === "missed" ? "#e11d48" : "#64748b";
    const text =
      msg.message ||
      (event === "missed"
        ? isVideo
          ? "Missed video call"
          : "Missed audio call"
        : isVideo
          ? "Video call"
          : "Audio call");
    return (
      <div className="message-container mb-0">
        <div
          style={{ display: "flex", alignItems: "center", gap: "8px", color }}
        >
          <i className={`fa ${iconClass}`}></i>
          <span className="message-text" style={{ color }}>
            {text}
          </span>
        </div>
      </div>
    );
  };

  const renderAudioContent = () => {
    const src = privateFile ? voice.media?.url : msg.attachment;
    if (voice.failed) return <span>Drive voice message unavailable</span>;
    const duration = audioDuration > 0 ? audioDuration : 0;
    const current = audioCurrent > 0 ? audioCurrent : 0;
    const progressPct =
      duration > 0 ? Math.min(100, (current / duration) * 100) : 0;
    const shownTime =
      isPlaying || current > 0.25
        ? Math.max(0, duration - current)
        : duration;

    return (
      <div className="message-container mb-0 voice-message-container">
        <div className={`voice-message${isPlaying ? " is-playing" : ""}`}>
          <button
            type="button"
            disabled={Boolean(privateFile && !src)}
            onClick={togglePlay}
            onKeyDown={(e) => {
              if (e.key === "Enter" || e.key === " ") {
                e.preventDefault();
                togglePlay();
              }
            }}
            aria-label={
              isPlaying ? "Pause voice message" : "Play voice message"
            }
            className="voice-play-btn"
          >
            <i className={`fa ${isPlaying ? "fa-pause" : "fa-play"}`}></i>
          </button>
          <div
            className="voice-message-track"
            style={{ "--voice-progress": `${progressPct}%` }}
          >
            <div className="voice-waveform" aria-hidden="true">
              {Array.from({ length: 16 }, (_, i) => (
                <span key={i} />
              ))}
            </div>
            <input
              type="range"
              className="voice-slider"
              min={0}
              max={Math.max(1, Math.floor(duration))}
              value={Math.floor(current)}
              onChange={onSeek}
              aria-label="Seek voice message"
            />
          </div>
          <span className="voice-time">{formatTime(shownTime)}</span>
          <audio
            ref={audioRef}
            src={src}
            preload="auto"
            playsInline
            onLoadedMetadata={onAudioLoaded}
            onTimeUpdate={onAudioTimeUpdate}
            onEnded={onAudioEnded}
          />
        </div>
      </div>
    );
  };

  const renderEditor = () => (
    <form
      className="message-edit-form"
      onSubmit={(e) => {
        e.preventDefault();
        saveEditedMessage();
      }}
    >
      <textarea
        ref={editInputRef}
        className="message-edit-input"
        value={editText}
        onChange={(e) => {
          setEditText(e.target.value);
          resizeEditInput(e.target);
        }}
        onKeyDown={handleEditKeyDown}
        rows={1}
        maxLength={MAX_EDIT_LENGTH}
        aria-label="Edit message"
        enterKeyHint="done"
        autoComplete="off"
      />
      <div className="message-edit-actions">
        <span className="message-edit-hint">Enter to save · Esc to cancel</span>
        <button
          type="button"
          className="message-edit-btn cancel"
          onClick={cancelEditMessage}
        >
          Cancel
        </button>
        <button
          type="submit"
          className="message-edit-btn save"
          disabled={!editText.trim() || isSavingEdit}
        >
          Save
        </button>
      </div>
    </form>
  );

  const renderBubbleBody = (isSent) => (
    <>
      {!isCallMessage && !showEditor && (
        <div
          className={`chat-message-options ${!showOptions ? "options-hidden" : ""} ${menuOpen ? "is-open" : ""}`}
        >
          <button
            type="button"
            data-id={msg._id}
            className={`chat-message-option like ${isReactedByMe == true ? "reacted" : ""}`}
            onClick={handleLikeMessage.bind(this)}
            aria-label={isReactedByMe ? "Remove reaction" : "React to message"}
          >
            <i className="fa fa-thumbs-up"></i>
          </button>
          {showReactionPicker && (
            <div className="message-reaction-picker" role="menu" aria-label="Message reactions">
              {QUICK_REACTION_PRESETS.slice(0, 8).map((emoji, index) => (
                <button
                  key={emoji}
                  type="button"
                  style={{ "--i": index }}
                  className={`message-reaction-choice ${
                    normalizeReactions(msg.reacts).some(
                      (reaction) =>
                        reactionProfileId(reaction) === String(myId) &&
                        reaction.type === emoji,
                    )
                      ? "selected"
                      : ""
                  }`}
                  onClick={() => handleReaction(emoji)}
                  aria-label={`React with ${emoji}`}
                >
                  {reactionPicture(emoji, { live: true })}
                </button>
              ))}
            </div>
          )}
          <button
            type="button"
            data-id={msg._id}
            className="chat-message-option reply"
            onClick={handleReplyMessage.bind(this)}
          >
            <i className="fa fa-reply"></i>
          </button>
          {!isSecure && (
            <button
              type="button"
              data-id={msg._id}
              className="chat-message-option share speaker"
              onClick={handleSpeakMessage.bind(this)}
              aria-label="Speak message"
              title="Speak message"
            >
              <i className="fa fa-volume-up"></i>
            </button>
          )}
          {!isSecure && copyableText && (
            <button
              type="button"
              data-id={msg._id}
              className="chat-message-option copy"
              onClick={handleCopyMessage}
              aria-label="Copy message"
              title="Copy message"
            >
              <i className="fa fa-copy"></i>
            </button>
          )}
          {!isSecure && links.length > 0 && (
            <button
              type="button"
              data-id={msg._id}
              className="chat-message-option copy-link"
              onClick={handleCopyLink}
              aria-label={links.length > 1 ? "Copy links" : "Copy link"}
              aria-expanded={links.length > 1 ? showLinkPicker : undefined}
              title={links.length > 1 ? "Copy links" : "Copy link"}
            >
              <i className="fa fa-link"></i>
            </button>
          )}
          {showLinkPicker && links.length > 1 && (
            <div className="message-link-picker" role="menu" aria-label="Copy a link">
              {links.slice(0, 6).map((link) => (
                <button
                  key={link}
                  type="button"
                  role="menuitem"
                  className="message-link-choice"
                  onClick={() => pickLink(link, "Link")}
                  title={link}
                >
                  <i className="fa fa-link"></i>
                  <span>{link}</span>
                </button>
              ))}
              <button
                type="button"
                role="menuitem"
                className="message-link-choice all"
                onClick={() => pickLink(links.join("\n"), "Links")}
              >
                <i className="fa fa-copy"></i>
                <span>Copy all {links.length} links</span>
              </button>
            </div>
          )}
          {saveKind && (
            <button
              type="button"
              data-id={msg._id}
              className="chat-message-option save"
              onClick={handleSaveAttachment}
              disabled={isSaving}
              aria-label={chatSaveLabel(saveKind)}
              title={chatSaveLabel(saveKind)}
            >
              <i className="fa fa-download"></i>
            </button>
          )}
          {isSent && (
            <>
              {isEditable && (
                <button
                  type="button"
                  data-id={msg._id}
                  className="chat-message-option edit"
                  onClick={startEditMessage}
                  disabled={isSavingEdit}
                  aria-label="Edit message"
                  title="Edit message"
                >
                  <i className="fa fa-pen"></i>
                </button>
              )}
              <button
                type="button"
                data-id={msg._id}
                className="chat-message-option delete"
                onClick={handleDeleteMessage.bind(this)}
              >
                <i className="fa fa-trash"></i>
              </button>
            </>
          )}
        </div>
      )}

      <ReplyQuote
        parent={msg.parent}
        myId={myId}
        connectProfile={connectProfile}
        onActivate={handleParentMsgClick}
      />

      {isSecure ? (
        <SecureMessageBubble
          msg={msg}
          isMine={isSent}
          senderName={getProfileDisplayName(connectProfile, "")}
          senderPic={connectProfile?.profilePic}
          onStateChange={handleSecureStateChange}
          onUnlocked={handleSecureUnlocked}
        />
      ) : gameInvite ? (
        <GameInviteCard invite={gameInvite} isMine={isSent} />
      ) : isCallMessage ? (
        renderCallContent()
      ) : isAudioMessage() ? (
        renderAudioContent()
      ) : showEditor ? (
        renderEditor()
      ) : hasCaption ? (
        <div className="message-container mb-0">
          <MessageText pop={isNewMessage}>{captionText}</MessageText>
        </div>
      ) : null}

      {!isSecure && !isCallMessage && !isAudioMessage() && (
        privateFile ? <DriveChatAttachment key={msg.attachment} reference={msg.attachment} /> : <MessageAttachment src={msg.attachment} />
      )}

      <span className="cg-swipe-icon" aria-hidden="true">
        <i className="fa fa-reply"></i>
      </span>
      <div className="message-meta">
        <span className="message-time" title={getMessageTime(msg.timestamp)}>
          {shortTime(msg.timestamp) || getMessageTime(msg.timestamp)}
          {msg.isEdited ? (
            <span
              className="message-edited-label"
              title={
                msg.editedAt ? `Edited ${getMessageTime(msg.editedAt)}` : "Edited"
              }
            >
              {" · edited"}
            </span>
          ) : null}
        </span>
        <span className="message-react" aria-label="Message reactions">
          {normalizeReactions(msg.reacts).map((reaction) => {
            const key = `${reactionProfileId(reaction)}-${reaction.type}`;
            const fresh = !firstReactions.current.has(key);
            return (
              <span
                key={key}
                className={`message-react-item${fresh ? " is-new" : ""}`}
                title={reactionProfileId(reaction) === String(myId) ? "Your reaction" : "Reaction"}
              >
                {reactionPicture(reaction.type, { fresh })}
              </span>
            );
          })}
        </span>
        {isSent &&
          (msg.sendFailed ? (
            <button
              type="button"
              className="message-seen-check failed message-retry-btn"
              title="Not sent. Click to try again"
              aria-label="Not sent. Click to try again"
              onClick={(e) => {
                e.stopPropagation();
                if (onRetry) onRetry(msg);
              }}
              disabled={!onRetry}
            >
              <MessageStatusIcon status="pending" title="Not sent" />
              {onRetry ? <span className="message-retry-label">Retry</span> : null}
            </button>
          ) : (
            <span className={`message-seen-check ${getMessageStatus(msg)}`}>
              <MessageStatusIcon status={getMessageStatus(msg)} />
            </span>
          ))}
      </div>
    </>
  );

  const isMine = String(msg.senderId) === String(myId);
  const hasReacts = normalizeReactions(msg.reacts).length > 0;
  const bubbleClass = [
    "chat-message",
    showEditor ? "is-editing" : "",
    isSecure ? "is-secure" : "",
    hasMedia ? "has-attachment" : "",
    isPhoto ? "has-photo" : "",
    isMediaOnly ? "media-only" : "",
    isAudioMessage() ? "is-voice" : "",
  ]
    .filter(Boolean)
    .join(" ");
  const rowClass = [
    "chat-message-container",
    isMine ? "message-sent" : "message-receive",
    `message-id-${msg._id}`,
    isReactedByMe === true || isReactedByConnect == true ? "message-reacted" : "",
    msg.isOptimistic ? "message-optimistic" : "",
    "cg-row",
    groupFirst ? "cg-first" : "",
    groupLast ? "cg-last" : "",
    hasReacts ? "cg-has-reacts" : "",
    // Time and ticks show once per group, and always when there is news.
    groupLast || isMediaOnly || msg.isEdited || msg.sendFailed ? "cg-show-meta" : "",
    appear ? "cg-appear" : "",
    menuOpen ? "cg-menu-open" : "",
  ]
    .filter(Boolean)
    .join(" ");

  // Calls are a small note in the middle of the chat, not a bubble.
  if (isCallMessage) {
    const isVideo = msg.callType === "video";
    const missed = (msg.callEvent || "ended") === "missed";
    const label =
      msg.message ||
      (missed
        ? isVideo
          ? "Missed video call"
          : "Missed audio call"
        : isVideo
          ? "Video call"
          : "Audio call");
    return (
      <div
        className={`chat-message-container cg-call-row message-id-${msg._id}${appear ? " cg-appear" : ""}`}
        title={getMessageTime(msg.timestamp)}
      >
        <div className={`cg-call-pill${missed ? " is-missed" : ""}`}>
          <span className="cg-call-icon" aria-hidden="true">
            <i className={`fa ${isVideo ? "fa-video-camera" : "fa-phone"}`}></i>
          </span>
          <span className="cg-call-label">{label}</span>
          <span className="cg-call-time">{shortTime(msg.timestamp)}</span>
        </div>
      </div>
    );
  }

  return (
    <div
      key={index}
      ref={rowRef}
      className={rowClass}
      title={getMessageTime(msg.timestamp)}
      style={isMine ? { position: "relative" } : undefined}
      {...gestureHandlers}
    >
      {!isMine ? (
        <div className={`chat-message-profilePic${groupLast ? "" : " cg-avatar-gap"}`}>
          {groupLast ? (
            <UserPP
              profilePic={`${connectProfile.profilePic}`}
              profile={connectProfile._id} username={connectProfile?.username}
              active={connectProfile.isActive}
            ></UserPP>
          ) : null}
        </div>
      ) : null}
      <div className={bubbleClass}>{renderBubbleBody(isMine)}</div>
    </div>
  );
};

export default SingleMessage;
