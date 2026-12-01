import { chatUploadForm, driveChatFile } from "../../utils/privateChatFiles";
import React, {
  useState,
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
} from "react";
import { createPortal } from "react-dom";
import api from "../../api/api";
import $ from "jquery";
import { useSelector } from "react-redux";
import EmojiPicker from "emoji-picker-react";
import { useParams } from "react-router-dom";
import socket from "../../common/socket";
import ComposerContextPreview from "./ComposerContextPreview";
import ComposerMicMenu from "./ComposerMicMenu";
import useComposerLiveTranscribe from "../../hooks/useComposerLiveTranscribe";
import { mergeTranscriptChunk } from "../../hooks/transcriptText";
import useConnectChatSettings from "../../hooks/useConnectChatSettings";
import useComposerImageUploads, {
  MAX_COMPOSER_IMAGES,
} from "../../hooks/useComposerImageUploads";
import { showErrorToast, showInfoToast } from "../../utils/toastUtils";
import {
  isCallBusy,
  onCallBusyChange,
  refuseIfCallBusy,
} from "../../utils/callSession";
import useAutoGrowTextarea from "../../hooks/useAutoGrowTextarea";
import { reportMediaFailure } from "../../utils/mediaPermissions";
import "./SecureMessage.css";

const UPLOAD_PLACEHOLDER =
  "/assets/images/loading.gif";

const ChatFooter = ({
  chatFooter,
  room,
  isReplying,
  connectId,
  setIsTyping,
  chatNewAttachment,
  messageActionButtonContainer,
  setIsReplying,
  userId,
  messageInput,
  replyData,
  messages,
  setReplyData,
  isPreview,
  setIsPreview,
  msgListRef,
  connectProfile,
  sendMessage,
  scrollToLastMessage: scrollToLastMessageProp,
  isChatLoading = false,
}) => {
  // Removed unused width state
  const [inputValue, setInputValue] = useState("");
  // Composer grows with its text up to 5 lines, then scrolls.
  const isComposerMultiline = useAutoGrowTextarea(messageInput, inputValue, 5);
  const [attachmentUrl, setAttachmentUrl] = useState(false);
  const [isImojiContainer, setIsEmojiContainer] = useState(false);
  const [isImojiChangeContainer, setIsEmojiChangeContainer] = useState(false);
  const [actionEmoji, setActionEmoji] = useState("👍");
  const [isAi, setIsAi] = useState(false);
  // Secure mode: the next messages vanish after the receiver opens them.
  // Off by default and reset per conversation so it is never left on by
  // accident.
  const [secureMode, setSecureMode] = useState(false);
  const secureModeRef = useRef(false);
  const [isSendingMessage, setIsSendingMessage] = useState(false);
  const isSendingRef = useRef(false); // Ref to track sending state synchronously
  const isChatLoadingRef = useRef(false);
  const [isUploadingFile, setIsUploadingFile] = useState(false);
  const [isUploadingImage, setIsUploadingImage] = useState(false);
  const [showAttachTray, setShowAttachTray] = useState(false);
  const [showMicMenu, setShowMicMenu] = useState(false);
  const [micMenuView, setMicMenuView] = useState("main");
  const [transcribeLang, setTranscribeLang] = useState("en-US");
  const [isLiveVoiceConnecting, setIsLiveVoiceConnecting] = useState(false);
  const [isLiveVoiceActive, setIsLiveVoiceActive] = useState(false);
  // Voice message recording
  const [isRecording, setIsRecording] = useState(false);
  const [isUploadingAudio, setIsUploadingAudio] = useState(false);
  const [recordingMs, setRecordingMs] = useState(0);
  const recorderRef = useRef(null);
  const recordingChunksRef = useRef([]);
  const mediaStreamRef = useRef(null);
  const recordingTimerRef = useRef(null);
  const typingTimeoutRef = useRef(null);
  const isTypingRef = useRef(false);
  const waveformCanvasRef = useRef(null);
  const rafIdRef = useRef(null);
  const audioContextRef = useRef(null);
  const analyserRef = useRef(null);
  const audioSourceRef = useRef(null);
  const imageInput = useRef(null);
  const imageUploads = useComposerImageUploads(connectId);
  const uploadFileInput = useRef(null);
  const micMenuRef = useRef(null);
  const micButtonRef = useRef(null);
  const micMenuPanelRef = useRef(null);
  const [micMenuPosition, setMicMenuPosition] = useState({ left: 0, bottom: 0 });
  const transcribeBaseRef = useRef("");
  const inputValueRef = useRef("");
  const settings = useSelector((state) => state.setting);
  const { profile } = useParams();
  const {
    settings: chatAppearance,
    updateSettings: updateChatAppearance,
  } = useConnectChatSettings(connectId);

  useEffect(() => {
    if (profile === "ai-chat") setIsAi(true);
  }, [profile]);

  useEffect(() => {
    inputValueRef.current = inputValue;
  }, [inputValue]);

  useEffect(() => {
    secureModeRef.current = secureMode;
  }, [secureMode]);

  useEffect(() => {
    secureModeRef.current = false;
    setSecureMode(false);
  }, [connectId]);

  useEffect(() => {
    isChatLoadingRef.current = Boolean(isChatLoading);
  }, [isChatLoading]);

  useEffect(() => {
    if (!isChatLoading) return;
    setShowAttachTray(false);
    setShowMicMenu(false);
    setIsEmojiContainer(false);
    setIsEmojiChangeContainer(false);
  }, [isChatLoading]);

  useEffect(() => {
    setActionEmoji(chatAppearance?.actionEmoji || "👍");
  }, [chatAppearance?.actionEmoji]);

  const scrollToLastMessage = () => {
    if (typeof scrollToLastMessageProp === "function") {
      scrollToLastMessageProp("smooth");
      return;
    }
    const el =
      msgListRef?.current || document.getElementById("chatMessageList");
    if (!el) return;
    requestAnimationFrame(() => {
      el.scrollTo({ top: el.scrollHeight, behavior: "smooth" });
    });
  };

  const emitTyping = useCallback(
    (typing, value = "") => {
      const roomId = room || [userId, connectId].sort().join("_");
      if (!roomId || !connectId || !userId) return;
      if (!settings?.showIsTyping) return;

      socket.emit("typing", {
        room: roomId,
        isTyping: typing,
        // Never stream the draft of a secure message as a live preview.
        type: typing && !secureModeRef.current ? value : "",
        receiverId: connectId,
        senderId: userId,
      });
    },
    [room, userId, connectId, settings?.showIsTyping],
  );

  const removeTyping = useCallback(() => {
    if (typingTimeoutRef.current) {
      clearTimeout(typingTimeoutRef.current);
      typingTimeoutRef.current = null;
    }
    if (isTypingRef.current) {
      emitTyping(false);
      isTypingRef.current = false;
    }
  }, [emitTyping]);

  const lastTypingEmitRef = useRef(0);
  const addTyping = useCallback(
    (value = "") => {
      if (!settings?.showIsTyping) return;

      const now = Date.now();
      const shouldEmit =
        !isTypingRef.current || now - lastTypingEmitRef.current > 400;

      if (shouldEmit) {
        emitTyping(true, value);
        lastTypingEmitRef.current = now;
        isTypingRef.current = true;
      }

      if (typingTimeoutRef.current) {
        clearTimeout(typingTimeoutRef.current);
      }
      typingTimeoutRef.current = setTimeout(() => {
        removeTyping();
      }, 1200);
    },
    [settings?.showIsTyping, emitTyping, removeTyping],
  );

  useEffect(() => {
    if (!settings?.showIsTyping) {
      removeTyping();
    }
  }, [settings?.showIsTyping, removeTyping]);

  const handleTranscriptInterim = useCallback(
    (text) => {
      if (!text) return;
      const next = mergeTranscriptChunk(transcribeBaseRef.current, text);
      setInputValue(next);
      if (next) addTyping(next);
    },
    [addTyping],
  );

  const handleTranscriptFinal = useCallback(
    (text) => {
      if (!text) return;
      const next = mergeTranscriptChunk(transcribeBaseRef.current, text);
      transcribeBaseRef.current = next;
      setInputValue(next);
      addTyping(next);
    },
    [addTyping],
  );

  const {
    listening: isTranscribing,
    supported: isTranscribeSupported,
    start: startTranscription,
    stop: stopTranscription,
    getStartError: getTranscriptionError,
  } = useComposerLiveTranscribe({
    onFinal: handleTranscriptFinal,
    onInterim: handleTranscriptInterim,
  });

  useEffect(() => {
    const handleClickOutside = (event) => {
      const inWrap = micMenuRef.current?.contains(event.target);
      const inPanel = micMenuPanelRef.current?.contains(event.target);
      if (!inWrap && !inPanel) {
        setShowMicMenu(false);
        setMicMenuView("main");
      }
    };
    document.addEventListener("mousedown", handleClickOutside);
    document.addEventListener("touchstart", handleClickOutside, {
      passive: true,
    });
    return () => {
      document.removeEventListener("mousedown", handleClickOutside);
      document.removeEventListener("touchstart", handleClickOutside);
    };
  }, []);

  useLayoutEffect(() => {
    if (!showMicMenu) return undefined;

    const updatePosition = () => {
      const button = micButtonRef.current;
      if (!button) return;
      const rect = button.getBoundingClientRect();
      const menuWidth = Math.min(280, window.innerWidth - 16);
      const left = Math.min(
        Math.max(8, rect.right - menuWidth),
        Math.max(8, window.innerWidth - menuWidth - 8),
      );
      setMicMenuPosition({
        left,
        bottom: Math.max(8, window.innerHeight - rect.top + 10),
      });
    };

    updatePosition();
    window.addEventListener("resize", updatePosition);
    window.addEventListener("scroll", updatePosition, true);
    return () => {
      window.removeEventListener("resize", updatePosition);
      window.removeEventListener("scroll", updatePosition, true);
    };
  }, [showMicMenu, micMenuView]);

  const handleSendMessage = useCallback(
    (e) => {
      e.preventDefault();
      e.stopPropagation(); // Prevent event bubbling

      const isDisabled = $(e.target).hasClass("button-disabled") || false;

      // Use ref for synchronous check to prevent race conditions
      if (isDisabled || isSendingRef.current || isChatLoadingRef.current) {
        console.log("Message send blocked:", {
          isDisabled,
          isSending: isSendingRef.current,
        });
        return;
      }

      const typedMessage = String(
        (inputValueRef.current != null ? inputValueRef.current : inputValue) ||
          "",
      ).trim();

      if (imageUploads.isUploading) {
        showInfoToast("Photos are still uploading…");
        return;
      }
      const photoUrls = imageUploads.readyUrls;
      if (secureModeRef.current && !isAi && [attachmentUrl, ...photoUrls].some(driveChatFile)) {
        showInfoToast("Turn off secure message mode to send a personal Drive attachment.");
        return;
      }
      if (attachmentUrl === UPLOAD_PLACEHOLDER) return;

      // Check if message is empty
      if (!typedMessage && !attachmentUrl && photoUrls.length === 0) {
        return;
      }

      // Set both state and ref immediately
      isSendingRef.current = true;
      setIsSendingMessage(true);
      stopTranscription();

      const roomId = room || [userId, connectId].sort().join("_");

      if (roomId) {
        const messageContent = typedMessage;

        const baseData = {
          room: roomId,
          senderId: userId,
          receiverId: connectId,
          isAi,
          ...(secureModeRef.current && !isAi ? { secure: true } : {}),
        };
        // One message per photo; the text and reply ride on the first one.
        const attachments = [
          ...(attachmentUrl ? [attachmentUrl] : []),
          ...photoUrls,
        ];
        const outgoing = (attachments.length ? attachments : [false]).map(
          (attachment, index) => ({
            ...baseData,
            message: index === 0 ? messageContent : "",
            attachment,
            parent: index === 0 && isReplying ? replyData.messageId : false,
          }),
        );

        // Emitted in order over the socket so photos keep their order.
        Promise.all(outgoing.map((messageData) => sendMessage(messageData)))
          .then(() => {
            imageUploads.clearImages();
            removeTyping();
            scrollToLastMessage();
            setInputValue("");
            setIsReplying(false);
            setIsPreview(false);
            setAttachmentUrl("");
            setReplyData({
              messageId: null,
              body: null,
              attachment: null,
              senderId: null,
              messageType: null,
            });
          })
          .catch((error) => {
            console.error("Failed to send message:", error);
            if (typedMessage) setInputValue(typedMessage);
            showErrorToast(error?.message || "Message not sent. Please try again.");
          })
          .finally(() => {
            // Reset sending flag after a short delay
            setTimeout(() => {
              isSendingRef.current = false;
              setIsSendingMessage(false);
            }, 500);
          });
      } else {
        isSendingRef.current = false;
        setIsSendingMessage(false);
      }
    },
    [
      messages,
      inputValue,
      attachmentUrl,
      imageUploads,
      room,
      userId,
      connectId,
      isReplying,
      replyData,
      isAi,
      removeTyping,
      sendMessage,
    ],
  );

  // let updateTyping = (e) => {
  //     let value = e.target.value;
  //     if(settings.showIsTyping) {
  //         socket.emit('update_type', { room, type: value })
  //     }
  // }
  const handleKeyPress = (event) => {
    if (isChatLoadingRef.current) {
      event.preventDefault();
      return;
    }
    if (event.key === "Enter" && !event.shiftKey) {
      event.preventDefault(); // Prevent form submission
      event.stopPropagation(); // Prevent event bubbling
      // Use ref for synchronous check
      if (!isSendingRef.current) {
        handleSendMessage(event);
      }
    }
  };

  const likeButtonClick = () => {
    if (isSendingRef.current || isChatLoadingRef.current) return;
    const emoji = actionEmoji || "❤️";
    const roomId = room || [userId, connectId].sort().join("_");
    if (!roomId || !connectId || !userId) return;

    isSendingRef.current = true;
    setIsSendingMessage(true);
    setInputValue("");

    sendMessage({
      room: roomId,
      senderId: userId,
      receiverId: connectId,
      message: emoji,
      attachment: false,
      parent: false,
      isAi,
    })
      .then(() => {
        removeTyping();
        scrollToLastMessage();
      })
      .catch((error) => {
        console.error("Failed to send quick reaction:", error);
      })
      .finally(() => {
        setTimeout(() => {
          isSendingRef.current = false;
          setIsSendingMessage(false);
        }, 400);
      });
  };

  const handleInputChange = (e) => {
    if (isChatLoadingRef.current) return;
    const value = e.target.value;
    setInputValue(value);
    transcribeBaseRef.current = value.trim();

    if (value.trim().length > 0) {
      addTyping(value);
    } else {
      removeTyping();
    }
  };

  const handleReplyPreviewClose = () => {
    setIsReplying(false);
    setReplyData({
      messageId: null,
      body: null,
      attachment: null,
      senderId: null,
      messageType: null,
    });
    if (!attachmentUrl && !imageUploads.hasImages) setIsPreview(false);
  };

  const handleAttachmentPreviewClose = () => {
    setAttachmentUrl("");
    if (!(isReplying && replyData.messageId) && !imageUploads.hasImages) {
      setIsPreview(false);
    }
  };

  const handleMessageImageButtonClick = useCallback(() => {
    if (isChatLoadingRef.current) return;
    if (!imageUploads.canAddMore) {
      showInfoToast(`You can send up to ${MAX_COMPOSER_IMAGES} photos at once.`);
      return;
    }
    imageInput.current?.click();
  }, [imageUploads.canAddMore]);

  const addComposerImages = useCallback(
    (files) => {
      const list = Array.from(files || []);
      if (!list.length) return;
      const skipped = imageUploads.addFiles(list);
      const added = list.length - skipped;
      if (!added) {
        showErrorToast(
          imageUploads.canAddMore
            ? "Only image files can be sent as photos."
            : `You can send up to ${MAX_COMPOSER_IMAGES} photos at once.`,
        );
        return;
      }
      if (skipped) {
        showInfoToast(
          `Added ${added} photo${added === 1 ? "" : "s"} · max ${MAX_COMPOSER_IMAGES} per message, non-images skipped.`,
        );
      }
      setIsPreview(true);
      setShowAttachTray(false);
    },
    [imageUploads, setIsPreview],
  );

  const handleMessageImageChange = (e) => {
    const files = Array.from(e.target.files || []);
    e.target.value = "";
    addComposerImages(files);
  };

  const handleComposerPaste = (e) => {
    const files = Array.from(e.clipboardData?.files || []).filter((file) =>
      String(file.type).startsWith("image/"),
    );
    if (!files.length) return;
    e.preventDefault();
    addComposerImages(files);
  };

  const isLiveVoiceActiveRef = useRef(false);

  useEffect(() => {
    const onLiveVoiceStatus = (event) => {
      const { active, connecting, peerId } = event.detail || {};
      const isThisChat =
        !peerId || !connectId || String(peerId) === String(connectId);
      if (!isThisChat) {
        if (isLiveVoiceActiveRef.current) {
          isLiveVoiceActiveRef.current = false;
          setIsLiveVoiceActive(false);
          setIsLiveVoiceConnecting(false);
        }
        return;
      }
      isLiveVoiceActiveRef.current = !!active;
      setIsLiveVoiceActive(!!active);
      setIsLiveVoiceConnecting(!!connecting);
    };

    window.addEventListener("liveVoiceStatus", onLiveVoiceStatus);
    return () => {
      window.removeEventListener("liveVoiceStatus", onLiveVoiceStatus);
    };
  }, [connectId]);

  const handleLiveVoiceButtonClick = () => {
    if (isChatLoadingRef.current) return;
    if (isLiveVoiceActiveRef.current) {
      window.dispatchEvent(new CustomEvent("stopLiveVoice"));
      return;
    }

    const channelName = room || [userId, connectId].sort().join("_");
    if (!channelName || !connectId || !userId) return;

    setIsLiveVoiceConnecting(true);

    const connectName =
      connectProfile?.fullName ||
      connectProfile?.user?.firstName ||
      "Connect";

    window.dispatchEvent(
      new CustomEvent("startLiveVoice", {
        detail: {
          to: String(connectId),
          channelName,
          connectName,
        },
      }),
    );
  };

  // ---------------- Voice Message (MediaRecorder) -----------------
  const pickSupportedMimeType = () => {
    const candidates = [
      "audio/webm;codecs=opus",
      "audio/webm",
      "audio/ogg;codecs=opus",
      "audio/ogg",
      "audio/mp4",
    ];
    for (let i = 0; i < candidates.length; i++) {
      const type = candidates[i];
      if (
        window.MediaRecorder &&
        window.MediaRecorder.isTypeSupported &&
        window.MediaRecorder.isTypeSupported(type)
      ) {
        return type;
      }
    }
    return undefined;
  };

  const stopWaveform = () => {
    if (rafIdRef.current) {
      cancelAnimationFrame(rafIdRef.current);
      rafIdRef.current = null;
    }
    try {
      audioSourceRef.current?.disconnect();
    } catch (e) {}
    try {
      analyserRef.current?.disconnect();
    } catch (e) {}
    try {
      audioContextRef.current?.close();
    } catch (e) {}
    audioSourceRef.current = null;
    analyserRef.current = null;
    audioContextRef.current = null;
  };

  const drawWaveform = () => {
    if (!analyserRef.current || !waveformCanvasRef.current) return;
    const analyser = analyserRef.current;
    const canvas = waveformCanvasRef.current;
    const canvasCtx = canvas.getContext("2d");
    const bufferLength = analyser.frequencyBinCount;
    const dataArray = new Uint8Array(bufferLength);

    const render = () => {
      analyser.getByteTimeDomainData(dataArray);
      canvasCtx.clearRect(0, 0, canvas.width, canvas.height);
      canvasCtx.fillStyle = "#111";
      canvasCtx.fillRect(0, 0, canvas.width, canvas.height);
      canvasCtx.lineWidth = 2;
      canvasCtx.strokeStyle = "#1DB954";
      canvasCtx.beginPath();
      const sliceWidth = (canvas.width * 1.0) / bufferLength;
      let x = 0;
      for (let i = 0; i < bufferLength; i++) {
        const v = dataArray[i] / 128.0;
        const y = (v * canvas.height) / 2;
        if (i === 0) {
          canvasCtx.moveTo(x, y);
        } else {
          canvasCtx.lineTo(x, y);
        }
        x += sliceWidth;
      }
      canvasCtx.lineTo(canvas.width, canvas.height / 2);
      canvasCtx.stroke();
      rafIdRef.current = requestAnimationFrame(render);
    };
    rafIdRef.current = requestAnimationFrame(render);
  };

  const startRecording = useCallback(async () => {
    if (isRecording || isUploadingAudio) return;
    if (refuseIfCallBusy()) return;
    stopTranscription();
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      // A call started while the mic was opening: the call keeps it.
      if (isCallBusy()) {
        stream.getTracks().forEach((track) => track.stop());
        refuseIfCallBusy();
        return;
      }
      mediaStreamRef.current = stream;

      const mimeType = pickSupportedMimeType();
      const recorder = new MediaRecorder(
        stream,
        mimeType ? { mimeType } : undefined,
      );
      recorderRef.current = recorder;
      recordingChunksRef.current = [];

      recorder.addEventListener("dataavailable", (ev) => {
        if (ev.data && ev.data.size > 0)
          recordingChunksRef.current.push(ev.data);
      });

      recorder.addEventListener("stop", async () => {
        // handled in stopRecording
      });

      // Waveform setup
      try {
        const ctx = new (window.AudioContext || window.webkitAudioContext)();
        audioContextRef.current = ctx;
        const source = ctx.createMediaStreamSource(stream);
        audioSourceRef.current = source;
        const analyser = ctx.createAnalyser();
        analyser.fftSize = 2048;
        analyserRef.current = analyser;
        source.connect(analyser);
        drawWaveform();
      } catch (e) {
        // Ignore waveform errors; recording still works
      }

      recorder.start(100);
      setIsRecording(true);
      setRecordingMs(0);
      if (recordingTimerRef.current) clearInterval(recordingTimerRef.current);
      const startTs = Date.now();
      recordingTimerRef.current = setInterval(() => {
        setRecordingMs(Date.now() - startTs);
      }, 200);
    } catch (err) {
      console.error("Microphone permission or recording error:", err);
      setIsRecording(false);
      // Tapping record used to do nothing at all when the mic failed.
      reportMediaFailure(err, "microphone");
    }
  }, [isRecording, isUploadingAudio, stopTranscription]);

  const startLiveTranscribe = useCallback(
    async (langCode) => {
      if (isChatLoadingRef.current) return;
      setShowMicMenu(false);
      setMicMenuView("main");
      setShowAttachTray(false);
      if (refuseIfCallBusy()) return;
      if (!isTranscribeSupported) {
        window.alert(
          "Live transcription is not available. Use Chrome or Edge for English, or check your connection for Deepgram.",
        );
        return;
      }
      setTranscribeLang(langCode);
      transcribeBaseRef.current = String(inputValueRef.current || "").trim();
      let started = false;
      try {
        started = await startTranscription(langCode);
      } catch (error) {
        console.error("Live transcription failed:", error);
      }
      if (started) {
        requestAnimationFrame(() => {
          messageInput?.current?.focus?.({ preventScroll: true });
        });
      } else {
        // Say what is actually wrong (blocked, in use, no microphone,
        // speech service down), not always "allow microphone access".
        reportMediaFailure(getTranscriptionError(), "microphone");
      }
    },
    [isTranscribeSupported, startTranscription, getTranscriptionError, messageInput],
  );

  const startVoiceMessage = useCallback(() => {
    if (isChatLoadingRef.current) return;
    setShowMicMenu(false);
    setMicMenuView("main");
    setShowAttachTray(false);
    startRecording();
  }, [startRecording]);

  const cleanupStream = () => {
    try {
      mediaStreamRef.current?.getTracks()?.forEach((t) => t.stop());
    } catch (e) {}
    mediaStreamRef.current = null;
  };

  // stopRecording is memoised once, so it reaches the current chat's upload
  // through this ref. Calling uploadAndSendAudio directly kept the first
  // chat's copy and sent voice notes to the wrong person after a chat switch.
  const uploadAndSendAudioRef = useRef(null);

  const stopRecording = useCallback(async (shouldSend) => {
    if (!recorderRef.current) return;
    try {
      recorderRef.current.stop();
    } catch (e) {}
    stopWaveform();
    cleanupStream();
    if (recordingTimerRef.current) {
      clearInterval(recordingTimerRef.current);
      recordingTimerRef.current = null;
    }
    setIsRecording(false);
    const mimeType = pickSupportedMimeType() || "audio/webm";
    const blob = new Blob(recordingChunksRef.current, { type: mimeType });
    recordingChunksRef.current = [];
    recorderRef.current = null;
    if (shouldSend) {
      await uploadAndSendAudioRef.current?.(blob, mimeType);
    }
  }, []);

  // A call started mid-recording: release the microphone for the call. The
  // unfinished clip is not sent.
  const stopRecordingRef = useRef(stopRecording);
  stopRecordingRef.current = stopRecording;
  useEffect(
    () =>
      onCallBusyChange((busy) => {
        if (!busy || !recorderRef.current) return;
        stopRecordingRef.current(false);
        showInfoToast("Voice message stopped because a call started.", {
          toastId: "call-stopped-voice-message",
        });
      }),
    [],
  );

  // A recording belongs to the chat it was started in: discard it when the
  // user switches to another chat instead of sending it there.
  const recordingConnectRef = useRef(connectId);
  useEffect(() => {
    if (recordingConnectRef.current === connectId) return;
    recordingConnectRef.current = connectId;
    if (!recorderRef.current) return;
    stopRecordingRef.current(false);
    showInfoToast("Voice message discarded because you switched chats.", {
      toastId: "chat-switch-voice-message",
    });
  }, [connectId]);

  const cancelRecording = useCallback(async () => {
    await stopRecording(false);
  }, [stopRecording]);

  const handleMicButtonClick = (e) => {
    e?.preventDefault?.();
    e?.stopPropagation?.();
    if (isChatLoadingRef.current) return;
    if (isUploadingAudio) return;
    if (isRecording) {
      stopRecording(true);
      return;
    }
    if (isTranscribing) {
      stopTranscription();
      return;
    }
    setShowAttachTray(false);
    setMicMenuView("main");
    setShowMicMenu((prev) => !prev);
  };

  const msToClock = (ms) => {
    const totalSeconds = Math.floor(ms / 1000);
    const m = Math.floor(totalSeconds / 60)
      .toString()
      .padStart(2, "0");
    const s = (totalSeconds % 60).toString().padStart(2, "0");
    return `${m}:${s}`;
  };

  const uploadAndSendAudio = useCallback(
    async (blob, mimeType) => {
      setIsUploadingAudio(true);
      try {
        const fileName = `voice-${Date.now()}.${mimeType.includes("ogg") ? "ogg" : mimeType.includes("mp4") ? "m4a" : "webm"}`;
        const form = chatUploadForm(new File([blob], fileName, { type: mimeType }), connectId);
        // Show uploading placeholder spinner on send button via isUploadingAudio
        const res = await api.post("/upload/chat/voice", form, {
          headers: { "Content-Type": "multipart/form-data" },
        });
        if (res.status === 200 && res.data?.secure_url) {
          const voiceUrl = res.data.secure_url;
          const roomId = room || [userId, connectId].sort().join("_");
          const data = {
            room: roomId,
            senderId: userId,
            receiverId: connectId,
            message: "",
            attachment: voiceUrl,
            parent: false,
            isAi,
            messageType: "audio",
          };

          // Send voice message via HTTP
          sendMessage(data)
            .then(() => {
              scrollToLastMessage();
            })
            .catch((error) => {
              console.error("Failed to send voice message:", error);
            });
        }
      } catch (e) {
        console.error("Audio upload error:", e);
        showErrorToast(
          e?.response?.data?.message || "Voice message not sent. Please try again.",
        );
      } finally {
        setIsUploadingAudio(false);
      }
    },
    [room, userId, connectId, isAi, sendMessage],
  );
  uploadAndSendAudioRef.current = uploadAndSendAudio;

  useEffect(() => {
    return () => {
      removeTyping();
      try {
        recorderRef.current?.stop();
      } catch (e) {}
      cleanupStream();
      stopWaveform();
      if (recordingTimerRef.current) clearInterval(recordingTimerRef.current);
    };
  }, [removeTyping]);

  const handleEmojiBtnClick = useCallback((event) => {
    if (isChatLoadingRef.current) return;
    if (event?.target?.closest?.(".emoji-container")) return;
    setIsEmojiChangeContainer(false);
    setIsEmojiContainer((prev) => !prev);
  }, []);

  const emojiChangeClick = useCallback((event) => {
    if (isChatLoadingRef.current) return;
    if (event?.target?.closest?.(".emoji-container")) return;
    setIsEmojiContainer(false);
    setIsEmojiChangeContainer((prev) => !prev);
  }, []);

  const handleEmojiClick = useCallback(
    (emojiObj) => {
      setInputValue(inputValue + emojiObj.emoji);
    },
    [inputValue],
  );

  const updateActionEmojiChange = useCallback(
    (emoji) => {
      setActionEmoji(emoji);
      updateChatAppearance({ actionEmoji: emoji });
    },
    [updateChatAppearance],
  );

  const handleEmojiChangeClick = useCallback((emojiObj) => {
    setActionEmoji(emojiObj.emoji);
    setIsEmojiChangeContainer(false);
    setIsEmojiContainer(false);
    updateActionEmojiChange(emojiObj.emoji);
  }, [updateActionEmojiChange]);

  const handleAttachmentButtonClick = useCallback(() => {
    if (isChatLoadingRef.current) return;
    uploadFileInput.current.dispatchEvent(
      new MouseEvent("click", {
        bubbles: true,
      }),
    );
  }, [attachmentUrl]);

  const handleFileChange = useCallback(
    async (e) => {
      const rawFile = e.target.files[0];
      if (rawFile) {
        setIsUploadingFile(true);
        try {
          const fileForm = chatUploadForm(rawFile, connectId);
          setAttachmentUrl(UPLOAD_PLACEHOLDER);
          setIsPreview(true);

          const uploadAttachmentRes = await api.post("/upload/chat/file", fileForm, {
            headers: {
              "Content-Type": "multipart/form-data",
            },
          });

          if (uploadAttachmentRes.status === 200) {
            const attachmentUrl = uploadAttachmentRes.data.secure_url;
            if (attachmentUrl) {
              setAttachmentUrl(attachmentUrl);
            }
          }
        } catch (error) {
          console.log("Error uploading file:", error);
          setAttachmentUrl("");
          showErrorToast(
            error?.response?.data?.error || "Could not upload that file.",
          );
        } finally {
          setIsUploadingFile(false);
          if (e.target) e.target.value = "";
        }
      }
    },
    [connectId],
  );

  const emogiListContainer = useRef(null);
  const emogiChangeContainer = useRef(null);
  useEffect(() => {
    const handleClickOutside = (event) => {
      if (
        emogiListContainer.current &&
        !emogiListContainer.current.contains(event.target)
      ) {
        setIsEmojiContainer(false);
      }
    };
    document.addEventListener("mousedown", handleClickOutside);
    return () => {
      document.removeEventListener("mousedown", handleClickOutside);
    };
  }, []);

  useEffect(() => {
    const handleClickOutside = (event) => {
      if (
        emogiChangeContainer.current &&
        !emogiChangeContainer.current.contains(event.target)
      ) {
        setIsEmojiChangeContainer(false);
      }
    };
    document.addEventListener("mousedown", handleClickOutside);
    return () => {
      document.removeEventListener("mousedown", handleClickOutside);
    };
  }, []);

  const hasComposableContent = Boolean(
    inputValue.trim() || attachmentUrl || imageUploads.hasImages,
  );
  const sendBlockedByUpload =
    imageUploads.isUploading || attachmentUrl === UPLOAD_PLACEHOLDER;
  const composerLocked = Boolean(isChatLoading);
  const canUseSecure = !isAi;
  const isSecureComposer = secureMode && canUseSecure;
  const toggleSecureMode = () => {
    if (composerLocked || !canUseSecure) return;
    const next = !secureModeRef.current;
    secureModeRef.current = next;
    setSecureMode(next);
    // Drop any live-typing preview the other side already has.
    if (next) removeTyping();
    requestAnimationFrame(() => messageInput?.current?.focus?.({ preventScroll: true }));
  };
  const toggleAttachTray = () => {
    if (isChatLoadingRef.current) return;
    setShowAttachTray((prev) => !prev);
    setShowMicMenu(false);
    setMicMenuView("main");
    setIsEmojiContainer(false);
    setIsEmojiChangeContainer(false);
  };

  return (
    <>
      <div
        ref={chatFooter}
        className={`chat-footer modern-composer ${showAttachTray ? "tray-open" : ""}${composerLocked ? " is-chat-loading" : ""}`}
        data-chat-footer="true"
        aria-busy={composerLocked || undefined}
        inert={composerLocked ? "" : undefined}
      >
        <ComposerContextPreview
          replyData={isReplying ? replyData : null}
          userId={userId}
          connectProfile={connectProfile}
          attachmentUrl={attachmentUrl}
          uploadPlaceholder={UPLOAD_PLACEHOLDER}
          onCancelReply={handleReplyPreviewClose}
          onRemoveAttachment={handleAttachmentPreviewClose}
          images={imageUploads.images}
          onRemoveImage={imageUploads.removeImage}
          onRetryImage={imageUploads.retryImage}
          onAddImages={handleMessageImageButtonClick}
          canAddMoreImages={imageUploads.canAddMore}
        />

        {isTranscribing ? (
          <div className="composer-transcribe-bar" aria-live="polite">
            <span className="composer-transcribe-dot" aria-hidden="true" />
            <div className="composer-transcribe-copy">
              <span className="composer-transcribe-label">
                Listening ·{" "}
                {String(transcribeLang).startsWith("bn") ? "Bangla" : "English"}
              </span>
              <span className="composer-transcribe-interim">
                Speak now — text appears in the message box
              </span>
            </div>
            <button
              type="button"
              className="composer-transcribe-stop"
              onClick={stopTranscription}
              aria-label="Stop live transcription"
            >
              Done
            </button>
          </div>
        ) : null}

        {isRecording ? (
          <div className="composer-recording-bar" aria-live="polite">
            <span className="composer-recording-dot">
              <i className="fas fa-circle"></i>
            </span>
            <span className="composer-recording-time">
              {msToClock(recordingMs)}
            </span>
            <canvas
              ref={waveformCanvasRef}
              width={140}
              height={22}
              className="composer-recording-wave"
            />
            <div className="composer-recording-actions">
              <div
                className="composer-icon-btn send"
                onClick={() => stopRecording(true)}
                onKeyDown={(e) => {
                  if (e.key === "Enter" || e.key === " ") {
                    e.preventDefault();
                    stopRecording(true);
                  }
                }}
                role="button"
                tabIndex={0}
                aria-label="Stop and send voice message"
              >
                <i className="fas fa-paper-plane"></i>
              </div>
              <div
                className="composer-icon-btn danger"
                onClick={cancelRecording}
                onKeyDown={(e) => {
                  if (e.key === "Enter" || e.key === " ") {
                    e.preventDefault();
                    cancelRecording();
                  }
                }}
                role="button"
                tabIndex={0}
                aria-label="Cancel recording"
              >
                <i className="fas fa-trash"></i>
              </div>
            </div>
          </div>
        ) : null}

        {isSecureComposer ? (
          <div className="composer-secure-banner" role="status">
            <i className="fas fa-lock" aria-hidden="true"></i>
            <span>
              Secure mode: messages are encrypted, hidden from notifications
              and vanish after they're opened (or in 24h).
            </span>
            <button type="button" onClick={toggleSecureMode}>
              Turn off
            </button>
          </div>
        ) : null}

        <div className="new-message-container composer-main">
          <div
            className={`composer-icon-btn attach-toggle ${showAttachTray ? "active" : ""} ${composerLocked || isUploadingFile || isUploadingImage ? "disabled" : ""}`}
            onClick={
              composerLocked || isUploadingFile || isUploadingImage
                ? null
                : toggleAttachTray
            }
            onKeyDown={
              composerLocked || isUploadingFile || isUploadingImage
                ? null
                : (e) => {
                    if (e.key === "Enter" || e.key === " ") {
                      e.preventDefault();
                      toggleAttachTray();
                    }
                  }
            }
            role="button"
            tabIndex={
              composerLocked || isUploadingFile || isUploadingImage ? -1 : 0
            }
            aria-label={
              showAttachTray ? "Close attachments" : "Open attachments"
            }
            aria-expanded={showAttachTray}
            aria-disabled={composerLocked || isUploadingFile || isUploadingImage}
          >
            <i className={showAttachTray ? "fas fa-times" : "fas fa-plus"}></i>
          </div>

          <div className="new-message-form composer-field-wrap">
            <div
              className={`new-message-input-container composer-field${isSecureComposer ? " is-secure" : ""}${isComposerMultiline ? " is-multiline" : ""}`}
            >
              {canUseSecure ? (
                <button
                  type="button"
                  className={`composer-secure-toggle${isSecureComposer ? " is-on" : ""}`}
                  onClick={toggleSecureMode}
                  disabled={composerLocked}
                  aria-pressed={isSecureComposer}
                  aria-label={
                    isSecureComposer
                      ? "Turn off secure mode"
                      : "Send a secure, vanishing message"
                  }
                  title={
                    isSecureComposer
                      ? "Secure mode is on"
                      : "Secure message (vanishes after it's read)"
                  }
                >
                  <i
                    className={`fas ${isSecureComposer ? "fa-lock" : "fa-lock-open"}`}
                    aria-hidden="true"
                  ></i>
                </button>
              ) : null}
              <textarea
                ref={messageInput}
                rows={1}
                data-voice-input="false"
                onChange={handleInputChange}
                value={inputValue}
                onKeyDown={handleKeyPress}
                onPaste={handleComposerPaste}
                placeholder={
                  isTranscribing
                    ? String(transcribeLang).startsWith("bn")
                      ? "Listening in Bangla…"
                      : "Listening in English…"
                    : isSecureComposer
                      ? "Secure message"
                      : "Message"
                }
                id="newMessageInput"
                className="new-message-input"
                onTouchStart={(e) => {
                  // Focus with preventScroll before iOS does its default focus pan
                  if (document.body.classList.contains("message-page-mobile")) {
                    const el = e.currentTarget;
                    if (document.activeElement !== el) {
                      e.preventDefault();
                      el.focus({ preventScroll: true });
                    }
                    window.scrollTo(0, 0);
                  }
                }}
                onFocus={() => {
                  if (inputValue.trim().length > 0) {
                    addTyping(inputValue);
                  }
                  setShowAttachTray(false);
                  if (document.body.classList.contains("message-page-mobile")) {
                    window.scrollTo(0, 0);
                    document.documentElement.scrollTop = 0;
                    document.body.scrollTop = 0;
                  }
                }}
                onBlur={removeTyping}
                disabled={composerLocked || isRecording || isUploadingAudio}
                style={{ fontSize: "16px" }}
                enterKeyHint="send"
                autoComplete="off"
                autoCorrect="on"
              />
              <div
                ref={emogiListContainer}
                onClick={composerLocked ? null : handleEmojiBtnClick}
                onKeyDown={
                  composerLocked
                    ? null
                    : (e) => {
                        if (e.key === "Enter" || e.key === " ") {
                          e.preventDefault();
                          handleEmojiBtnClick(e);
                        }
                      }
                }
                role="button"
                tabIndex={composerLocked ? -1 : 0}
                className={`composer-emoji-btn message-action-emoji-container${composerLocked ? " disabled" : ""}`}
                aria-label="Emoji"
                aria-expanded={isImojiContainer}
                aria-haspopup="true"
                aria-disabled={composerLocked}
              >
                <i className="far fa-smile"></i>
                {isImojiContainer && (
                  <div className="emoji-container">
                    <EmojiPicker theme="dark" onEmojiClick={handleEmojiClick} />
                  </div>
                )}
              </div>
            </div>
          </div>

          <div
            ref={messageActionButtonContainer}
            className="message-action-button-container composer-end-actions"
          >
            {hasComposableContent || isSecureComposer ? (
              <div
                onClick={
                  composerLocked || isSendingMessage
                    ? null
                    : (e) => {
                        setShowAttachTray(false);
                        handleSendMessage(e);
                      }
                }
                onKeyDown={
                  composerLocked || isSendingMessage
                    ? null
                    : (e) => {
                        if (e.key === "Enter" || e.key === " ") {
                          e.preventDefault();
                          setShowAttachTray(false);
                          handleSendMessage(e);
                        }
                      }
                }
                role="button"
                tabIndex={composerLocked || isSendingMessage ? -1 : 0}
                className={`composer-icon-btn send message-action-button send-message ${sendBlockedByUpload || !hasComposableContent ? "button-disabled" : ""} ${composerLocked || isSendingMessage ? "disabled" : ""}${isSecureComposer ? " is-secure" : ""}`}
                aria-label={
                  sendBlockedByUpload
                    ? "Waiting for uploads"
                    : isSecureComposer
                      ? "Send secure message"
                      : "Send message"
                }
                aria-disabled={composerLocked || isSendingMessage || sendBlockedByUpload}
                style={{
                  opacity:
                    composerLocked || isSendingMessage || sendBlockedByUpload || !hasComposableContent
                      ? 0.6
                      : 1,
                  cursor:
                    composerLocked || isSendingMessage || sendBlockedByUpload || !hasComposableContent
                      ? "not-allowed"
                      : "pointer",
                }}
              >
                <i
                  className={
                    isSendingMessage || sendBlockedByUpload
                      ? "fas fa-spinner fa-spin"
                      : "fas fa-paper-plane"
                  }
                ></i>
              </div>
            ) : (
              <>
                <div className="composer-mic-wrap" ref={micMenuRef}>
                  <div
                    ref={micButtonRef}
                    className={`composer-icon-btn mic ${composerLocked || isUploadingAudio ? "disabled" : ""} ${isTranscribing || isRecording || showMicMenu ? "active" : ""}`}
                    onClick={
                      composerLocked || isUploadingAudio
                        ? null
                        : handleMicButtonClick
                    }
                    onKeyDown={
                      composerLocked || isUploadingAudio
                        ? null
                        : (e) => {
                            if (e.key === "Enter" || e.key === " ") {
                              e.preventDefault();
                              handleMicButtonClick();
                            }
                          }
                    }
                    role="button"
                    tabIndex={composerLocked || isUploadingAudio ? -1 : 0}
                    aria-haspopup="menu"
                    aria-expanded={showMicMenu}
                    aria-disabled={composerLocked || isUploadingAudio}
                    aria-label={
                      isUploadingAudio
                        ? "Uploading voice message"
                        : isTranscribing
                          ? "Stop live transcription"
                          : isRecording
                            ? "Stop voice message"
                            : "Voice options"
                    }
                  >
                    <i
                      className={
                        isUploadingAudio
                          ? "fas fa-spinner fa-spin"
                          : isRecording
                            ? "fas fa-stop-circle"
                            : isTranscribing
                              ? "fas fa-stop"
                              : "fas fa-microphone"
                      }
                    ></i>
                  </div>
                  {showMicMenu
                    ? createPortal(
                        <div
                          ref={micMenuPanelRef}
                          className="composer-mic-menu-portal"
                          style={{
                            left: `${micMenuPosition.left}px`,
                            bottom: `${micMenuPosition.bottom}px`,
                          }}
                        >
                          <ComposerMicMenu
                            view={micMenuView}
                            onOpenTranscribe={() =>
                              setMicMenuView("transcribe")
                            }
                            onBack={() => setMicMenuView("main")}
                            onSelectLang={startLiveTranscribe}
                            onVoiceMessage={startVoiceMessage}
                          />
                        </div>,
                        document.body,
                      )
                    : null}
                </div>
                <div
                  onClick={composerLocked ? null : likeButtonClick}
                  onKeyDown={
                    composerLocked
                      ? null
                      : (e) => {
                          if (e.key === "Enter" || e.key === " ") {
                            e.preventDefault();
                            likeButtonClick();
                          }
                        }
                  }
                  role="button"
                  tabIndex={composerLocked ? -1 : 0}
                  className={`composer-icon-btn send-like message-action-button composer-like-desktop${composerLocked ? " disabled" : ""}`}
                  aria-label="Send reaction"
                  title={`Send ${actionEmoji}`}
                  aria-disabled={composerLocked}
                >
                  <span>{actionEmoji}</span>
                </div>
              </>
            )}
          </div>
        </div>

        {showAttachTray && (
          <div
            className="composer-attach-tray"
            role="toolbar"
            aria-label="Attachments"
          >
            <div className="composer-attach-grid">
              <div
                className={`composer-attach-item ${isUploadingImage ? "disabled" : ""}`}
                onClick={
                  isUploadingImage
                    ? null
                    : () => {
                        handleMessageImageButtonClick();
                      }
                }
                onKeyDown={
                  isUploadingImage
                    ? null
                    : (e) => {
                        if (e.key === "Enter" || e.key === " ") {
                          e.preventDefault();
                          handleMessageImageButtonClick();
                        }
                      }
                }
                role="button"
                tabIndex={isUploadingImage ? -1 : 0}
                aria-label="Upload photo"
              >
                <span className="composer-attach-icon photo">
                  <i
                    className={
                      isUploadingImage
                        ? "fas fa-spinner fa-spin"
                        : "fas fa-image"
                    }
                  ></i>
                </span>
                <span className="composer-attach-label">Photo</span>
              </div>

              <div
                className={`composer-attach-item ${isUploadingFile ? "disabled" : ""}`}
                onClick={
                  isUploadingFile
                    ? null
                    : () => {
                        handleAttachmentButtonClick();
                      }
                }
                onKeyDown={
                  isUploadingFile
                    ? null
                    : (e) => {
                        if (e.key === "Enter" || e.key === " ") {
                          e.preventDefault();
                          handleAttachmentButtonClick();
                        }
                      }
                }
                role="button"
                tabIndex={isUploadingFile ? -1 : 0}
                aria-label="Upload file"
              >
                <span className="composer-attach-icon file">
                  <i
                    className={
                      isUploadingFile
                        ? "fas fa-spinner fa-spin"
                        : "fas fa-paperclip"
                    }
                  ></i>
                </span>
                <span className="composer-attach-label">File</span>
              </div>

              <div
                className={`composer-attach-item ${isLiveVoiceConnecting || isRecording || isUploadingAudio ? "disabled" : ""}`}
                onClick={
                  isLiveVoiceConnecting || isRecording || isUploadingAudio
                    ? null
                    : () => {
                        setShowAttachTray(false);
                        handleLiveVoiceButtonClick();
                      }
                }
                onKeyDown={
                  isLiveVoiceConnecting || isRecording || isUploadingAudio
                    ? null
                    : (e) => {
                        if (e.key === "Enter" || e.key === " ") {
                          e.preventDefault();
                          setShowAttachTray(false);
                          handleLiveVoiceButtonClick();
                        }
                      }
                }
                role="button"
                tabIndex={
                  isLiveVoiceConnecting || isRecording || isUploadingAudio
                    ? -1
                    : 0
                }
                aria-label={
                  isLiveVoiceActive ? "Stop live voice" : "Live voice"
                }
              >
                <span
                  className={`composer-attach-icon live ${isLiveVoiceActive ? "active" : ""}`}
                >
                  <i
                    className={
                      isLiveVoiceConnecting
                        ? "fas fa-spinner fa-spin"
                        : isLiveVoiceActive
                          ? "fas fa-phone-slash"
                          : "fas fa-headset"
                    }
                  ></i>
                </span>
                <span className="composer-attach-label">
                  {isLiveVoiceActive ? "Stop" : "Live"}
                </span>
              </div>

              <div
                className="composer-attach-item"
                onClick={likeButtonClick}
                onKeyDown={(e) => {
                  if (e.key === "Enter" || e.key === " ") {
                    e.preventDefault();
                    likeButtonClick();
                  }
                }}
                role="button"
                tabIndex={0}
                aria-label="Send quick reaction"
              >
                <span className="composer-attach-icon react">
                  <span className="composer-attach-emoji">{actionEmoji}</span>
                </span>
                <span className="composer-attach-label">React</span>
              </div>

              <div
                ref={emogiChangeContainer}
                className="composer-attach-item message-action-emoji-container"
                onClick={emojiChangeClick}
                onKeyDown={(e) => {
                  if (e.key === "Enter" || e.key === " ") {
                    e.preventDefault();
                    emojiChangeClick(e);
                  }
                }}
                role="button"
                tabIndex={0}
                aria-label="Change quick reaction"
                aria-expanded={isImojiChangeContainer}
                aria-haspopup="true"
              >
                <span className="composer-attach-icon react-edit">
                  <i className="fas fa-pen"></i>
                </span>
                <span className="composer-attach-label">Edit</span>
                {isImojiChangeContainer && (
                  <div className="emoji-container">
                    <EmojiPicker
                      theme="dark"
                      onEmojiClick={handleEmojiChangeClick}
                    />
                  </div>
                )}
              </div>
            </div>
          </div>
        )}

        <div
          ref={chatNewAttachment}
          className="chat-new-attachment composer-attach-hidden"
          aria-hidden="true"
        >
          <input
            type="file"
            name="uploaded_file"
            onChange={handleFileChange.bind(this)}
            ref={uploadFileInput}
            style={{ display: "none" }}
            disabled={composerLocked || isUploadingFile}
          />
          <input
            type="file"
            accept="image/*"
            multiple
            style={{ display: "none" }}
            ref={imageInput}
            onChange={handleMessageImageChange}
            disabled={composerLocked}
          />
        </div>
      </div>
    </>
  );
};

export default ChatFooter;
