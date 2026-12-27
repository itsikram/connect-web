import React, {
  useState,
  useEffect,
  useCallback,
  useRef,
  useMemo,
} from "react";
import socket from "../../common/socket";
import { io } from "socket.io-client";
import UserPP from "../UserPP";
import { useDispatch, useSelector } from "react-redux";
import { useLocation, useNavigate } from "react-router-dom";
import { getProfileSuccess } from "../../services/actions/profileActions";
import AgoraRTC from "agora-rtc-sdk-ng";
import ModalContainer from "../modal/ModalContainer";
import useIsMobile from "../../utils/useIsMobile";
import api, { invalidateGetCache } from "../../api/api";
import { fetchProfileCached, invalidateCachedResource } from "../../utils/requestCache";
import checkImgLoading from "../../utils/checkImgLoading";
import isValidUrl from "../../utils/isValiUrl";
import { useCallMinimize } from "../../contexts/CallMinimizeContext";
import { emotionEmojiMap } from "../../utils/emotionDetection";
import { createExpressionSharer } from "../../utils/expressionSharing";
import {
  preloadFaceLandmarker,
  startOnDeviceExpressionDetection,
} from "../../utils/onDeviceExpressions";
import config from "../../config/config.json";
import ringtones from "../../config/ringtones.json";
import { normalizeRingtoneId } from "../../utils/normalizeRingtoneId";
import { sanitizeProfileImageUrl } from "../../utils/profileImage";
import {
  unlockAudio,
  playAudioWithWebAudio,
  initializeAudioUnlock,
} from "../../utils/audioUnlock";
import { sendBumpToConnect } from "../../utils/sendBump";
import {
  showCallNotification,
  closeCallNotification,
} from "../../utils/callNotification";
import LocationMap from "../modal/LocationMap";
import ReportModal from "../modal/ReportModal";
import ChatSettingsModal from "./ChatSettingsModal";
import SharedMediaPhone from "./SharedMediaPhone";
import ConnectSoundSettings from "./ConnectSoundSettings";
import "./UserInfoModal.css";
import { getProfilePath } from "../../utils/profilePath";
import { canShareScreen, requestScreenShare } from "../../rtc/screenShare";
import { openWalkieTalkie } from "../../walkie/walkieOpen";
import { shareScreenWith } from "../../rtc/shareScreenWith";
import { FROM_WEBSITE } from "../../rtc/answerGate";
import {
  deleteConversation,
  getDeleteConversationError,
} from "../../utils/deleteConversation";
import {
  isCallBusy,
  newCallChannelName,
  onCallBusyChange,
} from "../../utils/callSession";
// Using Agora RTC SDK instead of simple-peer

const ChatHeader = ({
  connectProfile,
  room,
  lastSeen,
  isActive: isConnectActive,
  connectProfilePic,
  connectId: routeConnectId,
  isChatLoading = false,
}) => {
  const [emotion, setEmotion] = useState(false);
  const [expression, setExpression] = useState(null); // Store connect's expression
  const [connectId, setConnectId] = useState(null);
  const [isLoaded, setIsLoaded] = useState(false);
  const [connectPP, setConnectPP] = useState(connectProfilePic);
  const [isMicrophone, setIsMicrophone] = useState(true);
  // const [isBackCamera, setIsBackCamera] = useState(false); // Commented out as it's unused
  const [isCameraOn, setIsCameraOn] = useState(true);
  const [callAccepted, setCallAccepted] = useState(false);
  const [isChatOptionMenu, setIsChatOptionMenu] = useState(false);
  const [isVideoCalling, setIsVideoCalling] = useState(false);
  const [incomingCall, setIncomingCall] = useState(null);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [currentChannel, setCurrentChannel] = useState(null);
  const [filterConnectVideo, setFilterConnectVideo] = useState(false);
  const [filterMyVideo, setFilterMyVideo] = useState(false);
  const [isMinimized, setIsMinimized] = useState(false);
  const [callDuration, setCallDuration] = useState(0);
  const [outgoingCallStatus, setOutgoingCallStatus] = useState("");
  const [isUserInfoModalOpen, setIsUserInfoModalOpen] = useState(false);
  const [userInfoData, setUserInfoData] = useState(null);
  const [loadingUserInfo, setLoadingUserInfo] = useState(false);
  const [connectLocation, setConnectLocation] = useState(null);
  const [isCallDropdownOpen, setIsCallDropdownOpen] = useState(false);
  const [isReportModal, setIsReportModal] = useState(false);
  const [isChatSettingsOpen, setIsChatSettingsOpen] = useState(false);
  const [mapLoading, setMapLoading] = useState(false);
  const callStartTime = useRef(null);

  const cameraVideoRef = useRef(null);
  const location = useLocation();
  const myVideo = useRef();
  const userVideo = useRef();
  const callEndBtn = useRef();
  const callingBeepAudio = useRef();

  // Agora RTC refs (create a fresh client per call)
  const clientRef = useRef(null);
  const localTracks = useRef([]);
  const isJoiningOrJoined = useRef(false);
  const hasBoundClientEvents = useRef(false);
  const remoteUserCheckInterval = useRef(null);
  const emotionIntervalRef = useRef(null);
  const actionLockRef = useRef({ label: null, until: 0 });
  const bumpInFlightRef = useRef(false);
  const isChatLoadingRef = useRef(false);
  // Keep minimized bar duration in sync while minimized
  const minimizedDurationInterval = useRef(null);
  // Majority emotion tracking (rolling window)
  const labelHistoryRef = useRef([]);
  const lastMajorityLabelRef = useRef(null);
  const lastExpressionRef = useRef("none");
  const expressionDataRef = useRef({}); // Store latest expression data for emission
  const MAJORITY_WINDOW_MS = 1500;
  // Server-side detection request tracking
  const serverRequestInFlightRef = useRef(false);
  const serverRequestSentAtRef = useRef(0);
  // A frame reply that never arrives must not stop detection for good.
  const EXPRESSION_REPLY_TIMEOUT_MS = 10000;
  const serverRequestSeqRef = useRef(0);
  // Python emotion detection server socket connection
  const emotionServerSocketRef = useRef(null);
  const expressionCanvasRef = useRef(null);
  const captureInFlightRef = useRef(false);
  const emotionStreamRef = useRef(null);
  const cameraStartIdRef = useRef(0);
  // Ref to store latest handler to avoid stale closures
  const handleEmotionServerResponseRef = useRef(null);
  // Track if camera is currently running to prevent unnecessary restarts
  const isCameraRunningRef = useRef(false);
  // Track connection state to prevent race conditions
  const isConnectingRef = useRef(false);
  const lastChatPathRef = useRef(null);
  // On-device expression detection (MediaPipe in this browser). The server
  // pipeline above is only the fallback when the model cannot load here.
  const onDeviceDetectorRef = useRef(null);
  const onDeviceStartingRef = useRef(false);
  const startDetectorRef = useRef(null);
  const onDeviceFailedRef = useRef(false);
  const sharerRef = useRef(null);
  if (!sharerRef.current) sharerRef.current = createExpressionSharer(socket);
  const sendDeviceExpressionRef = useRef(null);

  const isMobile = useIsMobile();
  const navigate = useNavigate();
  const dispatch = useDispatch();
  const settings = useSelector((state) => state.setting);
  const profile = useSelector((state) => state.profile);
  const profileId = profile._id;
  const [isBlocked, setIsBlocked] = useState(false);
  const [isBlocking, setIsBlocking] = useState(false);
  const profileRef = useRef(profile);

  useEffect(() => {
    profileRef.current = profile;
  }, [profile]);

  useEffect(() => {
    isChatLoadingRef.current = Boolean(isChatLoading);
  }, [isChatLoading]);

  useEffect(() => {
    if (!isChatLoading) return;
    setIsCallDropdownOpen(false);
    setIsChatOptionMenu(false);
  }, [isChatLoading]);

  // Stable numeric UID for Agora (avoids string-UID warnings)
  const numericUid = useMemo(() => {
    if (!profileId) return 0;
    let hash = 0;
    for (let i = 0; i < profileId.length; i++) {
      hash = (hash << 5) - hash + profileId.charCodeAt(i);
      hash |= 0;
    }
    return Math.abs(hash);
  }, [profileId]);

  const { minimizeCall, endMinimizedCall, updateMinimizedCall } =
    useCallMinimize();

  const currentConnectId = connectId || routeConnectId || connectProfile?._id || null;

  const listHasId = useCallback((list, id) => {
    if (!id || !Array.isArray(list)) return false;
    const target = String(id?._id || id);
    return list.some((item) => String(item?._id || item) === target);
  }, []);

  const patchMyBlockedUsers = useCallback(
    (shouldBlock, id) => {
      if (!id) return;
      const currentProfile = profileRef.current || {};
      const current = Array.isArray(currentProfile.blockedUsers)
        ? currentProfile.blockedUsers
        : [];
      const alreadyBlocked = listHasId(current, id);
      const isCurrentConnect = String(id) === String(currentConnectId);
      if (shouldBlock === alreadyBlocked) {
        if (isCurrentConnect) setIsBlocked(shouldBlock);
        return;
      }
      const next = shouldBlock
        ? [...current, id]
        : current.filter((item) => String(item) !== String(id));
      if (isCurrentConnect) setIsBlocked(shouldBlock);
      dispatch(getProfileSuccess({ ...currentProfile, blockedUsers: next }));
      window.dispatchEvent(
        new CustomEvent("connect:block-status", {
          detail: {
            connectId: id,
            by: currentProfile?._id,
            target: id,
            iBlocked: shouldBlock,
          },
        }),
      );
      const myId = currentProfile?._id;
      if (myId) {
        invalidateCachedResource(`profile:${myId}`);
        invalidateCachedResource(`profileLite:${myId}`);
      }
      if (id) {
        invalidateCachedResource(`profile:${id}`);
        invalidateCachedResource(`profileLite:${id}`);
      }
      invalidateGetCache("/profile");
    },
    [currentConnectId, dispatch, listHasId],
  );

  useEffect(() => {
    if (!currentConnectId) {
      setIsBlocked(false);
      return;
    }
    setIsBlocked(listHasId(profile?.blockedUsers, currentConnectId));
  }, [currentConnectId, listHasId, profile?.blockedUsers]);

  useEffect(() => {
    if (!profileId) return undefined;

    const handleUserBlocked = ({ by, target } = {}) => {
      if (String(by) !== String(profileId) || !target) return;
      patchMyBlockedUsers(true, target);
    };
    const handleUserUnblocked = ({ by, target } = {}) => {
      if (String(by) !== String(profileId) || !target) return;
      patchMyBlockedUsers(false, target);
    };
    const handleBlockedByUser = ({ by, target } = {}) => {
      if (String(target) !== String(profileId)) return;
      window.dispatchEvent(
        new CustomEvent("connect:block-status", {
          detail: { by, target, connectId: by, blockedMe: true },
        }),
      );
    };
    const handleUnblockedByUser = ({ by, target } = {}) => {
      if (String(target) !== String(profileId)) return;
      window.dispatchEvent(
        new CustomEvent("connect:block-status", {
          detail: { by, target, connectId: by, blockedMe: false },
        }),
      );
    };

    socket.on("userBlocked", handleUserBlocked);
    socket.on("userUnblocked", handleUserUnblocked);
    socket.on("blockedByUser", handleBlockedByUser);
    socket.on("unblockedByUser", handleUnblockedByUser);
    return () => {
      socket.off("userBlocked", handleUserBlocked);
      socket.off("userUnblocked", handleUserUnblocked);
      socket.off("blockedByUser", handleBlockedByUser);
      socket.off("unblockedByUser", handleUnblockedByUser);
    };
  }, [patchMyBlockedUsers, profileId]);

  // Consistent mobile button styling (perfect circles)
  const mobileActionButtonStyle = isMobile
    ? {
        width: 56,
        height: 56,
        borderRadius: "50%",
        padding: 0,
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        boxShadow: "0 6px 16px rgba(0,0,0,0.35)",
        border: "1px solid rgba(255,255,255,0.08)",
        boxSizing: "border-box",
        overflow: "hidden",
        flexShrink: 0,
        flexBasis: 56,
      }
    : {};

  // Get Agora token
  const getToken = async (channelName) => {
    const { data } = await api.post("/agora/token", {
      channelName,
      uid: numericUid,
    });
    return data; // { appId, token }
  };

  const handleMicrophoneClick = useCallback(async () => {
    // Find the audio track specifically using 'kind' property
    const audioTrack = localTracks.current.find(
      (track) => track.kind === "audio",
    );
    if (audioTrack) {
      console.log(
        "Toggling microphone. Current state:",
        isMicrophone,
        "New state:",
        !isMicrophone,
      );
      console.log("Audio track found:", audioTrack);
      console.log("Audio track kind:", audioTrack.kind);
      await audioTrack.setEnabled(!isMicrophone);
      console.log(
        "Audio track enabled state after toggle:",
        audioTrack.enabled,
      );
    } else {
      console.log("No audio track found in tracks:", localTracks.current);
      // Fallback to index 0 (should be audio according to Agora docs)
      if (localTracks.current[0]) {
        console.log("Using fallback - index 0 track:", localTracks.current[0]);
        await localTracks.current[0].setEnabled(!isMicrophone);
      }
    }
    setIsMicrophone((prev) => !prev);
  }, [isMicrophone]);

  const handleCameraToggle = useCallback(async () => {
    // Find the video track specifically using 'kind' property
    const videoTrack = localTracks.current.find(
      (track) => track.kind === "video",
    );
    if (videoTrack) {
      console.log(
        "Toggling camera. Current state:",
        isCameraOn,
        "New state:",
        !isCameraOn,
      );
      console.log("Video track found:", videoTrack);
      console.log("Video track kind:", videoTrack.kind);
      await videoTrack.setEnabled(!isCameraOn);
      console.log(
        "Video track enabled state after toggle:",
        videoTrack.enabled,
      );
    } else {
      console.log("No video track found in tracks:", localTracks.current);
      // Fallback to index 1 (should be video according to Agora docs)
      if (localTracks.current[1]) {
        console.log("Using fallback - index 1 track:", localTracks.current[1]);
        await localTracks.current[1].setEnabled(!isCameraOn);
      }
    }
    setIsCameraOn((prev) => !prev);
  }, [isCameraOn]);

  const closeVideoCall = () => {};

  const playCallingBeep = async () => {
    // First, try to unlock audio if not already unlocked
    await unlockAudio();

    if (callingBeepAudio?.current) {
      const audio = callingBeepAudio.current;

      // Check if audio has a valid source
      if (!audio.src || audio.src === window.location.href) {
        console.warn("Ringtone audio has no valid source");
        return;
      }

      // Ensure audio is not muted and volume is set
      audio.muted = false;
      audio.volume = 1.0;
      audio.loop = true; // Loop the calling beep
      audio.currentTime = 0; // Reset to beginning for immediate playback

      // Wait for audio to be ready if not already loaded
      if (audio.readyState < 2) {
        const handleCanPlay = async () => {
          try {
            // Try Web Audio API first for better background playback
            await playAudioWithWebAudio(audio);
            console.log("Calling beep playing successfully");
          } catch (error) {
            console.warn("Failed to play calling beep:", error);
            // Fallback: try regular play
            try {
              await audio.play();
              console.log("Calling beep playing with fallback method");
            } catch (fallbackError) {
              console.warn("Fallback play also failed:", fallbackError);
            }
          }
          audio.removeEventListener("canplaythrough", handleCanPlay);
        };
        audio.addEventListener("canplaythrough", handleCanPlay);
      } else {
        try {
          // Try Web Audio API first for better background playback
          await playAudioWithWebAudio(audio);
          console.log("Calling beep playing successfully");
        } catch (error) {
          console.warn("Failed to play calling beep:", error);
          // Fallback: try regular play
          try {
            await audio.play();
            console.log("Calling beep playing with fallback method");
          } catch (fallbackError) {
            console.warn("Fallback play also failed:", fallbackError);
          }
        }
      }
    }
  };

  const stopCallingBeep = () => {
    if (callingBeepAudio?.current) {
      const audio = callingBeepAudio.current;
      audio.pause();
      audio.currentTime = 0; // Reset to beginning
      audio.loop = false; // Disable looping when stopped
      audio.muted = false; // Reset mute state for next playback
    }
    closeCallNotification(); // Close notification when beep stops
  };

  // Any call (from this chat or anywhere else) owns the camera and mic.
  const [callBusy, setCallBusy] = useState(isCallBusy);
  useEffect(() => onCallBusyChange((busy) => setCallBusy(busy)), []);

  // Stop hidden emotion camera when a call starts or is accepted
  // (Agora call uses its own camera, so we need to stop emotion detection camera)
  useEffect(() => {
    if (isVideoCalling || callAccepted || callBusy) {
      try {
        stopCamera(true); // Force stop during calls
      } catch (e) {
        /* Ignore camera stop errors */
      }
    }
  }, [isVideoCalling, callAccepted, callBusy]);

  // Call duration tracking
  useEffect(() => {
    let interval = null;
    if (callAccepted && !isMinimized) {
      if (!callStartTime.current) {
        callStartTime.current = Date.now();
      }
      interval = setInterval(() => {
        const elapsed = Math.floor((Date.now() - callStartTime.current) / 1000);
        setCallDuration(elapsed);
      }, 1000);
    }
    return () => {
      if (interval) clearInterval(interval);
    };
  }, [callAccepted, isMinimized]);

  // While minimized, push duration into minimized call bar
  useEffect(() => {
    if (
      callAccepted &&
      isMinimized &&
      currentChannel &&
      callStartTime.current
    ) {
      const callId = `chatheader-video-${currentChannel}`;
      minimizedDurationInterval.current = setInterval(() => {
        const elapsed = Math.floor((Date.now() - callStartTime.current) / 1000);
        try {
          updateMinimizedCall(callId, { duration: elapsed });
        } catch (e) {
          /* Ignore update errors */
        }
      }, 1000);
    }
    return () => {
      if (minimizedDurationInterval.current) {
        clearInterval(minimizedDurationInterval.current);
        minimizedDurationInterval.current = null;
      }
    };
  }, [callAccepted, isMinimized, currentChannel]);

  // Listen for global event to stop hidden camera (from other components)
  // Only stop if camera is actually running and the event is from a legitimate source
  useEffect(() => {
    const handler = () => {
      // Only stop if camera is running (prevent unnecessary stops)
      if (isCameraRunningRef.current) {
        try {
          stopCamera(true); // Force stop when explicitly requested
        } catch (e) {
          /* Ignore camera stop errors */
        }
      }
    };
    window.addEventListener("stopEmotionCamera", handler);
    return () => window.removeEventListener("stopEmotionCamera", handler);
  }, []);

  // Start a call (join & publish)
  const startCall = useCallback(
    async (channelName) => {
      try {
        console.log("Starting Agora call with channel:", channelName);
        setCallAccepted(true);
        setCurrentChannel(channelName);

        // Set call start time for duration tracking
        if (!callStartTime.current) {
          callStartTime.current = Date.now();
        }

        // Prevent double join attempts (race-safe)
        if (isJoiningOrJoined.current) {
          console.warn("Join skipped: client already joining/joined");
          return;
        }
        isJoiningOrJoined.current = true;

        // Ensure any previous client is fully cleaned up before creating a new one
        if (clientRef.current) {
          try {
            await clientRef.current.leave();
          } catch (e) {
            // Ignore errors
          }
          try {
            clientRef.current.removeAllListeners();
          } catch (e) {
            // Ignore errors
          }
          clientRef.current = null;
        }

        // Create a fresh client instance for this call
        clientRef.current = AgoraRTC.createClient({
          mode: "rtc",
          codec: "vp8",
        });
        const client = clientRef.current;

        const { appId, token } = await getToken(channelName);
        console.log("Got Agora token for channel:", channelName);

        // Join the channel with numeric UID
        await client.join(appId, channelName, token, numericUid);
        console.log("Joined Agora channel successfully");

        // Immediately check for existing users after joining
        setTimeout(() => {
          const remoteUsers = client.remoteUsers;
          console.log(
            "ChatHeader - Immediate check - Remote users in channel:",
            remoteUsers.length,
          );
          remoteUsers.forEach((user) => {
            console.log("ChatHeader - Remote user details:", {
              uid: user.uid,
              hasVideo: user.hasVideo,
              hasAudio: user.hasAudio,
            });
          });
        }, 500);

        // Ensure hidden camera is stopped before acquiring camera for Agora
        try {
          stopCamera(true);
        } catch (e) {
          /* Ignore camera stop errors */
        }

        // Create local audio/video tracks if they don't exist
        if (!localTracks.current || localTracks.current.length === 0) {
          try {
            localTracks.current =
              await AgoraRTC.createMicrophoneAndCameraTracks();
          } catch (trackErr) {
            console.error(
              "createMicrophoneAndCameraTracks failed, falling back to mic only:",
              trackErr,
            );
            // Fallback to microphone-only to keep the call going
            localTracks.current = [await AgoraRTC.createMicrophoneAudioTrack()];
          }

          // Play local video in myVideo ref
          if (myVideo.current) {
            localTracks.current[1].play(myVideo.current);
            console.log("Playing local video");
          }
        } else {
          console.log("Using existing local tracks");
        }

        await client.publish(localTracks.current);
        console.log("Published local tracks");

        // Bind client events only once per component lifecycle
        if (!hasBoundClientEvents.current) {
          hasBoundClientEvents.current = true;
          client.on("user-published", async (user, mediaType) => {
            console.log(
              "ChatHeader - Remote user published:",
              user.uid,
              mediaType,
            );
            try {
              await client.subscribe(user, mediaType);
              console.log(
                "ChatHeader - Successfully subscribed to",
                user.uid,
                mediaType,
              );

              if (mediaType === "video") {
                if (userVideo.current && user.videoTrack) {
                  // Clear any existing content first
                  userVideo.current.innerHTML = "";
                  user.videoTrack.play(userVideo.current);
                  console.log(
                    "ChatHeader - Playing remote video from user:",
                    user.uid,
                  );
                } else {
                  console.warn(
                    "ChatHeader - Cannot play remote video - missing userVideo ref or videoTrack",
                  );
                }
              }

              if (mediaType === "audio") {
                if (user.audioTrack) {
                  user.audioTrack.play();
                  console.log(
                    "ChatHeader - Playing remote audio from user:",
                    user.uid,
                  );
                } else {
                  console.warn(
                    "ChatHeader - Cannot play remote audio - missing audioTrack",
                  );
                }
              }
            } catch (error) {
              console.error(
                "ChatHeader - Error subscribing to user:",
                user.uid,
                mediaType,
                error,
              );
            }
          });

          client.on("user-unpublished", (user, mediaType) => {
            console.log("ChatHeader - Remote user unpublished:", user.uid, mediaType);
            // A microphone mute/restart must not blank the remote video.
            if (mediaType === "video" && userVideo.current) {
              userVideo.current.innerHTML = "";
            }
          });

          // End locally when remote user leaves the channel
          client.on("user-left", async (user) => {
            console.log(
              "ChatHeader - Remote user left the channel:",
              user?.uid,
            );
            try {
              await cleanupVideoCall();
            } catch (e) {
              console.warn(
                "ChatHeader - Cleanup after remote user-left failed:",
                e,
              );
            }
          });
        }

        // Check for existing remote users who may have already published before we joined
        setTimeout(async () => {
          try {
            const remoteUsers = client.remoteUsers;
            console.log(
              "ChatHeader - Checking for existing remote users:",
              remoteUsers.length,
            );

            for (const user of remoteUsers) {
              console.log(
                "ChatHeader - Found existing remote user:",
                user.uid,
                "hasVideo:",
                user.hasVideo,
                "hasAudio:",
                user.hasAudio,
              );

              // Subscribe to video if available
              if (user.hasVideo && !user.videoTrack) {
                console.log(
                  "ChatHeader - Subscribing to existing user video:",
                  user.uid,
                );
                await client.subscribe(user, "video");
                if (userVideo.current && user.videoTrack) {
                  user.videoTrack.play(userVideo.current);
                  console.log(
                    "ChatHeader - Playing existing remote user video",
                  );
                }
              } else if (
                user.hasVideo &&
                user.videoTrack &&
                userVideo.current
              ) {
                // Video track already exists, just play it
                user.videoTrack.play(userVideo.current);
                console.log(
                  "ChatHeader - Playing already subscribed remote video",
                );
              }

              // Subscribe to audio if available
              if (user.hasAudio && !user.audioTrack) {
                console.log(
                  "ChatHeader - Subscribing to existing user audio:",
                  user.uid,
                );
                await client.subscribe(user, "audio");
                if (user.audioTrack) {
                  user.audioTrack.play();
                  console.log(
                    "ChatHeader - Playing existing remote user audio",
                  );
                }
              } else if (user.hasAudio && user.audioTrack) {
                // Audio track already exists, just play it
                user.audioTrack.play();
                console.log(
                  "ChatHeader - Playing already subscribed remote audio",
                );
              }
            }
          } catch (error) {
            console.error(
              "ChatHeader - Error checking for existing remote users:",
              error,
            );
          }
        }, 1000); // Small delay to ensure everything is properly initialized

        // Additional periodic check for the first few seconds to catch any missed remote users
        let checkCount = 0;
        const maxChecks = 5;
        remoteUserCheckInterval.current = setInterval(async () => {
          checkCount++;
          try {
            const remoteUsers = client.remoteUsers;
            if (remoteUsers.length > 0) {
              console.log(
                `ChatHeader - Periodic check ${checkCount}: Found ${remoteUsers.length} remote users`,
              );

              for (const user of remoteUsers) {
                // Check if we have video but it's not playing
                if (user.hasVideo && user.videoTrack && userVideo.current) {
                  const videoElement = userVideo.current.querySelector("video");
                  if (
                    !videoElement ||
                    videoElement.paused ||
                    videoElement.readyState === 0
                  ) {
                    console.log(
                      `ChatHeader - Periodic check ${checkCount}: Re-attempting to play remote video for user ${user.uid}`,
                    );
                    userVideo.current.innerHTML = "";
                    user.videoTrack.play(userVideo.current);
                  }
                }
              }
            }

            if (checkCount >= maxChecks) {
              clearInterval(remoteUserCheckInterval.current);
              remoteUserCheckInterval.current = null;
              console.log("ChatHeader - Stopped periodic remote user checks");
            }
          } catch (error) {
            console.error(
              `ChatHeader - Error in periodic check ${checkCount}:`,
              error,
            );
          }
        }, 2000); // Check every 2 seconds
      } catch (error) {
        console.error("Failed to start call:", error);
        alert("Failed to start call. Please try again.");
        setIsVideoCalling(false);
        setCallAccepted(false);
        isJoiningOrJoined.current = false;
      }
    },
    [profileId, getToken],
  );

  const answerCall = useCallback(
    async (data) => {
      stopCallingBeep();
      closeCallNotification(); // Close notification when call is answered

      // Start local video immediately when accepting call
      try {
        console.log("Starting local video for call answer");
        localTracks.current = await AgoraRTC.createMicrophoneAndCameraTracks();

        // Show local video immediately
        if (myVideo.current && localTracks.current[1]) {
          localTracks.current[1].play(myVideo.current);
          console.log("Local video started immediately");
        }
      } catch (error) {
        console.error("Failed to start local video immediately:", error);
      }

      socket.emit("answer-call", {
        to: data.from,
        channelName: data.channelName,
        ...FROM_WEBSITE,
      });
      await startCall(data.channelName);
    },
    [startCall],
  );

  // Local cleanup without emitting to server
  const cleanupVideoCall = useCallback(async () => {
    console.log("ChatHeader: cleanupVideoCall - doing local cleanup only");
    stopCallingBeep();

    // Clear any running intervals
    if (remoteUserCheckInterval.current) {
      clearInterval(remoteUserCheckInterval.current);
      remoteUserCheckInterval.current = null;
    }

    // End minimized call if exists
    if (currentChannel) {
      const callId = `chatheader-video-${currentChannel}`;
      endMinimizedCall(callId);
    }

    // Unpublish and close local tracks
    try {
      if (clientRef.current && localTracks.current.length > 0) {
        await clientRef.current.unpublish(localTracks.current);
      }
    } catch (e) {
      // Ignore errors
    }
    localTracks.current.forEach((track) => track.close());
    localTracks.current = [];

    // Leave Agora channel and dispose client
    try {
      await clientRef.current?.leave();
      clientRef.current?.removeAllListeners();
    } catch (e) {
      console.log("Leave skipped or already left");
    }
    clientRef.current = null;

    isJoiningOrJoined.current = false;
    hasBoundClientEvents.current = false;
    callStartTime.current = null;

    // Clear video elements
    if (myVideo.current) myVideo.current.innerHTML = "";
    if (userVideo.current) userVideo.current.innerHTML = "";

    setCallAccepted(false);
    setIsVideoCalling(false);
    setCurrentChannel(null);
    setIsMinimized(false);
    setCallDuration(0);
    setFilterMyVideo("");
    setFilterConnectVideo("");
    setIsMicrophone(true);
    setIsCameraOn(true);
    if (minimizedDurationInterval.current) {
      clearInterval(minimizedDurationInterval.current);
      minimizedDurationInterval.current = null;
    }
    // Stop hidden camera used for emotion detection (call ended, can resume emotion detection)
    // Note: Camera will restart automatically via the emotion detection useEffect if conditions are met
    try {
      stopCamera(true);
    } catch (e) {
      /* Ignore camera stop errors */
    }
  }, [currentChannel, endMinimizedCall]);

  // Handle leave call - called when user clicks end button
  const handleLeaveCall = useCallback(async () => {
    console.log(
      "ChatHeader: handleLeaveCall - emitting to server and cleaning up",
    );

    // Explicitly stop ringtone first
    stopCallingBeep();

    if (!callAccepted) {
      socket.emit("video-call-cancel", {
        to: String(connectId),
        channelName: currentChannel,
      });
      await cleanupVideoCall();
      return;
    }
    // Emit to server (server will broadcast to both users)
    socket.emit("video-call-end", {
      to: String(connectId),
      channelName: currentChannel,
    });
    // Do local cleanup
    await cleanupVideoCall();
  }, [connectId, cleanupVideoCall, callAccepted, currentChannel]);

  useEffect(() => {
    const handleUpdatedCallStatus = ({ from, status }) => {
      if (!callAccepted && isVideoCalling && from === connectId) {
        setOutgoingCallStatus(status || "");
      }
    };
    socket.on("updated-call-status", handleUpdatedCallStatus);

    const onApplyVideoFilter = ({ filter }) => {
      if (filter !== "") {
        setFilterConnectVideo(filter);
      } else {
        setFilterConnectVideo("");
      }
    };

    socket.on("apply-video-filter", onApplyVideoFilter);

    return () => {
      socket.off("apply-video-filter", onApplyVideoFilter);
      socket.off("updated-call-status", handleUpdatedCallStatus);
    };
  }, [isVideoCalling, callAccepted, connectId]);

  // Notify caller when user focuses the tab during an incoming ringing call
  const notifyFocusDuringIncomingCall = useCallback(() => {
    if (incomingCall && !callAccepted) {
      const to = incomingCall.from || connectId;
      if (to) {
        try {
          socket.emit("update-call-status", { to, status: "Call Seen" });
        } catch (_) {}
      }
    }
  }, [incomingCall, callAccepted, connectId]);

  // Resume ringtone playback when tab becomes visible
  useEffect(() => {
    const handleVisibilityChange = async () => {
      if (
        document.visibilityState === "visible" &&
        incomingCall &&
        !callAccepted &&
        callingBeepAudio?.current
      ) {
        const audio = callingBeepAudio.current;
        // Resume playback if it was paused due to tab being hidden
        if (audio.paused && audio.src && audio.src !== window.location.href) {
          await unlockAudio();
          audio.muted = false;
          audio.volume = 1.0;
          try {
            await playAudioWithWebAudio(audio);
          } catch (error) {
            audio.play().catch((e) => {
              console.warn(
                "Failed to resume ringtone on visibility change:",
                e,
              );
            });
          }
        }
      }
    };

    document.addEventListener("visibilitychange", handleVisibilityChange);
    return () => {
      document.removeEventListener("visibilitychange", handleVisibilityChange);
    };
  }, [incomingCall, callAccepted]);

  useEffect(() => {
    const onWindowFocus = async () => {
      notifyFocusDuringIncomingCall();
      // Also try to resume ringtone on window focus
      if (incomingCall && !callAccepted && callingBeepAudio?.current) {
        const audio = callingBeepAudio.current;
        if (audio.paused && audio.src && audio.src !== window.location.href) {
          await unlockAudio();
          audio.muted = false;
          audio.volume = 1.0;
          try {
            await playAudioWithWebAudio(audio);
          } catch (error) {
            audio.play().catch((e) => {
              console.warn("Failed to resume ringtone on window focus:", e);
            });
          }
        }
      }
    };
    const onVisibilityChange = () => {
      if (document.visibilityState === "visible")
        notifyFocusDuringIncomingCall();
    };
    window.addEventListener("focus", onWindowFocus);
    document.addEventListener("visibilitychange", onVisibilityChange);
    return () => {
      window.removeEventListener("focus", onWindowFocus);
      document.removeEventListener("visibilitychange", onVisibilityChange);
    };
  }, [notifyFocusDuringIncomingCall, incomingCall, callAccepted]);

  // Initialize audio unlock on component mount
  useEffect(() => {
    initializeAudioUnlock();
  }, []);

  // Setup ringtone based on user settings (only when audio element exists)
  useEffect(() => {
    if (callingBeepAudio?.current) {
      // Use user's ringtone preference or fallback to default
      const ringtoneId = normalizeRingtoneId(settings.ringtone);
      const ringtone = ringtones.find((r) => r.id === ringtoneId);
      const toneSrc = ringtone?.src || config?.callingBeep || "";

      if (toneSrc) {
        const audio = callingBeepAudio.current;

        // Only load if source hasn't been set yet
        if (!audio.src || audio.src !== toneSrc) {
          audio.setAttribute("src", toneSrc);
          audio.load(); // Ensure the audio is loaded

          // Handle loading errors
          const handleError = () => {
            console.error("Failed to load ringtone:", toneSrc);
          };

          // Handle successful load
          const handleLoadStart = () => {
            console.log("Loading ringtone:", toneSrc);
          };

          const handleCanPlay = () => {
            console.log("Ringtone loaded successfully");
            audio.removeEventListener("canplaythrough", handleCanPlay);
            audio.removeEventListener("error", handleError);
            audio.removeEventListener("loadstart", handleLoadStart);
          };

          audio.addEventListener("error", handleError);
          audio.addEventListener("loadstart", handleLoadStart);
          audio.addEventListener("canplaythrough", handleCanPlay);
        }
      }
    }
  }, [settings, incomingCall]);

  // Call a connect using Agora
  const callConnect = useCallback(
    async (connectId) => {
      if (!connectId) return;
      const channelName = `${profileId}-${connectId}`;
      setCurrentChannel(channelName);
      console.log(
        "Initiating Agora call to:",
        connectId,
        "with channel:",
        channelName,
      );
      setOutgoingCallStatus("Calling...");

      // Start local video immediately when initiating call
      try {
        console.log("Starting local video for outgoing call");
        localTracks.current = await AgoraRTC.createMicrophoneAndCameraTracks();

        // Show local video immediately
        if (myVideo.current && localTracks.current[1]) {
          localTracks.current[1].play(myVideo.current);
          console.log("Local video started for outgoing call");
        }
      } catch (error) {
        console.error("Failed to start local video for outgoing call:", error);
      }

      socket.emit("video-call", { to: String(connectId), channelName });
      playCallingBeep();
    },
    [profileId],
  );

  const handleVideoCallBtn = useCallback(
    (e) => {
      if (isChatLoadingRef.current) return;
      const id = connectId || e.currentTarget.dataset.id;
      if (!id) {
        console.error("Video call: No connect ID available");
        return;
      }
      setIncomingCall(null);
      // Use the global VideoCall component (same path as StickyChatBox) to avoid
      // dual Agora joins / conflicting socket handlers in ChatHeader.
      setIsVideoCalling(false);

      const channelName = newCallChannelName(profileId, id);
      window.dispatchEvent(
        new CustomEvent("startVideoCall", {
          detail: {
            to: id,
            channelName,
            callerName:
              connectProfile.fullName ||
              `${connectProfile.user?.firstName || ""} ${connectProfile.user?.surname || ""}`.trim() ||
              "Connect",
            callerProfilePic: connectProfile.profilePic,
          },
        }),
      );

      // VideoCall places the call (emits "video-call") once it accepts it.
    },
    [profileId, connectProfile, connectId],
  );

  const handleAudioCallBtn = useCallback(
    (e) => {
      if (isChatLoadingRef.current) return;
      const id = connectId || e.currentTarget.dataset.id;
      if (!id) {
        console.error("Audio call: No connect ID available");
        return;
      }
      setIncomingCall(null);
      setIsVideoCalling(false);

      // Dispatch custom event to AudioCall component
      const channelName = newCallChannelName(profileId, id);
      window.dispatchEvent(
        new CustomEvent("startAudioCall", {
          detail: {
            to: id,
            channelName,
            callerName:
              connectProfile.fullName ||
              `${connectProfile.user?.firstName || ""} ${connectProfile.user?.surname || ""}`.trim() ||
              "Connect",
            callerProfilePic: connectProfile.profilePic,
          },
        }),
      );

      // AudioCall places the call (emits "audio-call") once it accepts it.
    },
    [profileId, connectProfile, connectId],
  );

  const minimizeVideoCall = useCallback(() => {
    if (!callAccepted || !currentChannel) return;

    const callId = `chatheader-video-${currentChannel}`;
    const callData = {
      id: callId,
      type: "video",
      callerName:
        connectProfile?.fullName ||
        `${connectProfile?.user?.firstName} ${connectProfile?.user?.surname}` ||
        "Unknown Caller",
      callerProfilePic: connectProfile?.profilePic,
      callerId: connectId,
      status: "connected",
      duration: callDuration,
      isMuted: !isMicrophone,
      isCameraOn: isCameraOn,
      onRestore: () => {
        setIsMinimized(false);
        setIsVideoCalling(true);
      },
      onEnd: () => {
        handleLeaveCall();
      },
      onToggleMute: () => {
        handleMicrophoneClick();
      },
      onToggleCamera: () => {
        handleCameraToggle();
      },
    };

    minimizeCall(callData);
    setIsMinimized(true);
    setIsVideoCalling(false);
  }, [
    callAccepted,
    currentChannel,
    connectProfile,
    connectId,
    callDuration,
    isMicrophone,
    isCameraOn,
    minimizeCall,
    handleMicrophoneClick,
    handleCameraToggle,
  ]);

  const startVideo = useCallback(async () => {
    if (!cameraVideoRef.current) return;
    // The camera belongs to the call while one rings or runs.
    if (isCallBusy()) return;
    const startId = ++cameraStartIdRef.current;

    // Check if camera is already running to prevent unnecessary restarts
    if (isCameraRunningRef.current) {
      const stream = cameraVideoRef.current?.srcObject;
      if (stream && stream.active) {
        console.log("[ChatHeader] Camera already running, skipping restart");
        return;
      }
    }

    try {
      console.log("[ChatHeader] Starting emotion detection camera...");
      const emotionStream = await navigator.mediaDevices.getUserMedia({
        video: {
          facingMode: "user",
          width: { ideal: 640, min: 320 },
          height: { ideal: 480, min: 240 },
        },
        audio: false,
      });
      // Navigation can happen while getUserMedia is pending. Do not attach a
      // newly granted stream after the message page has started cleaning up.
      if (
        startId !== cameraStartIdRef.current ||
        !cameraVideoRef.current ||
        isCallBusy()
      ) {
        emotionStream.getTracks().forEach((track) => track.stop());
        return;
      }
      const videoEl = cameraVideoRef.current;
      videoEl.srcObject = emotionStream;
      emotionStreamRef.current = emotionStream;
      isCameraRunningRef.current = true; // Mark camera as running

      await new Promise((resolve) => {
        const onLoaded = () => {
          try {
            videoEl.play?.();
          } catch (_) {
            // Ignore play errors
          }
          videoEl.removeEventListener("loadedmetadata", onLoaded);
          resolve();
        };
        if (videoEl.readyState >= 2) {
          try {
            videoEl.play?.();
          } catch (_) {
            // Ignore play errors
          }
          resolve();
        } else {
          videoEl.addEventListener("loadedmetadata", onLoaded);
        }
      });
      console.log("[ChatHeader] ✅ Camera started successfully");
    } catch (err) {
      console.error(
        "[ChatHeader] Failed to start hidden camera for emotion",
        err,
      );
      isCameraRunningRef.current = false;
    }
  }, []);

  const stopCamera = (forceStop = false) => {
    // Only stop if camera is actually running (unless forced)
    if (
      !isCameraRunningRef.current &&
      !forceStop &&
      !emotionStreamRef.current &&
      !cameraVideoRef.current?.srcObject
    ) {
      return;
    }

    // Invalidate any pending getUserMedia call so it cannot restart the camera.
    cameraStartIdRef.current += 1;
    console.log("[ChatHeader] Stopping emotion detection camera...");
    try {
      const stream =
        emotionStreamRef.current || cameraVideoRef.current?.srcObject;
      if (stream) {
        stream.getTracks().forEach((track) => track.stop());
      }
      emotionStreamRef.current = null;
      if (cameraVideoRef.current) {
        cameraVideoRef.current.srcObject = null;
      }
      isCameraRunningRef.current = false; // Mark camera as stopped
    } catch (e) {
      // Ignore errors when stopping camera
      isCameraRunningRef.current = false;
    }

    if (emotionIntervalRef.current) {
      clearInterval(emotionIntervalRef.current);
      emotionIntervalRef.current = null;
    }
    if (onDeviceDetectorRef.current) {
      onDeviceDetectorRef.current.stop();
      onDeviceDetectorRef.current = null;
    }
    sharerRef.current.stop();
    // Reset rolling majority buffers
    labelHistoryRef.current = [];
    lastMajorityLabelRef.current = null;
    // Reset server request tracking
    serverRequestInFlightRef.current = false;
    console.log("[ChatHeader] ✅ Camera stopped");
  };

  // Enhanced emotion detection state management
  const lastEmotionTimestampRef = useRef(Date.now());

  /**
   * Capture video frame and convert to base64 for server-side detection
   * Optimized to balance image quality and payload size
   */
  const captureFrameAsBase64 = useCallback(async () => {
    if (!cameraVideoRef.current || cameraVideoRef.current.readyState < 2) {
      return null;
    }

    if (captureInFlightRef.current) {
      return null;
    }

    captureInFlightRef.current = true;
    try {
      const video = cameraVideoRef.current;
      const canvas =
        expressionCanvasRef.current ||
        (expressionCanvasRef.current = document.createElement("canvas"));

      // The face service analyzes at 320px and only zooms into the full frame
      // for small, distant faces (needs > 400px). 480x360 keeps that zoom while
      // a 27 KB frame reaches a result ~200 ms sooner than 640x480 at q0.85
      // (63 KB): measured 516 ms vs 723 ms through the live servers.
      const maxWidth = 480;
      const maxHeight = 360;

      let targetWidth = video.videoWidth || 320;
      let targetHeight = video.videoHeight || 240;

      // Scale down if too large to reduce payload size
      if (targetWidth > maxWidth || targetHeight > maxHeight) {
        const scale = Math.min(
          maxWidth / targetWidth,
          maxHeight / targetHeight,
        );
        targetWidth = Math.round(targetWidth * scale);
        targetHeight = Math.round(targetHeight * scale);
      }

      // Ensure minimum size for face detection
      targetWidth = Math.max(targetWidth, 320);
      targetHeight = Math.max(targetHeight, 240);

      canvas.width = targetWidth;
      canvas.height = targetHeight;
      const ctx = canvas.getContext("2d");
      ctx.drawImage(video, 0, 0, canvas.width, canvas.height);

      // Quality 0.7 gives the same detections as 0.85 at about half the size.
      const blob = await new Promise((resolve) => {
        canvas.toBlob(resolve, "image/jpeg", 0.7);
      });
      if (!blob) return null;
      return await new Promise((resolve) => {
        const reader = new FileReader();
        reader.onloadend = () => resolve(reader.result || null);
        reader.onerror = () => resolve(null);
        reader.readAsDataURL(blob);
      });
    } catch (error) {
      console.error("Error capturing frame:", error);
      return null;
    } finally {
      captureInFlightRef.current = false;
    }
  }, []);

  /**
   * Initialize Python emotion detection server socket connection
   */
  const initializeEmotionServerSocket = useCallback(async () => {
    if (emotionServerSocketRef.current?.connected) {
      return; // Already connected
    }

    if (isConnectingRef.current) {
      // Share the in-progress connection attempt with frame senders instead
      // of making them poll a socket that has not been created yet.
      return new Promise((resolve) => {
        const startedAt = Date.now();
        const waitForConnection = () => {
          if (
            emotionServerSocketRef.current?.connected ||
            !isConnectingRef.current ||
            Date.now() - startedAt >= 15000
          ) {
            resolve();
            return;
          }
          window.setTimeout(waitForConnection, 100);
        };
        waitForConnection();
      });
    }

    isConnectingRef.current = true;
    try {
      let pythonServerUrl = "";
      let faceServiceSocketToken = "";
      try {
        const faceServiceResponse = await api.get("face-service-config", {
          timeout: 10000,
        });
        pythonServerUrl = String(faceServiceResponse.data?.url || "").trim();
        faceServiceSocketToken = String(
          faceServiceResponse.data?.socketToken || "",
        ).trim();
        console.log("[ChatHeader] ✅ Using face-login server configuration:", {
          faceServiceUrl: pythonServerUrl,
          source: faceServiceResponse.data?.source,
          updatedAt: faceServiceResponse.data?.updatedAt,
          hasSocketToken: Boolean(faceServiceSocketToken),
        });
      } catch (error) {
        console.warn(
          "[ChatHeader] ⚠️ Could not resolve face-login server configuration:",
          error?.message || error,
        );
      }
      pythonServerUrl = pythonServerUrl.replace(/\/+$/, "");
      if (!pythonServerUrl) {
        console.error("[ChatHeader] ❌ Face service URL is unavailable");
        isConnectingRef.current = false;
        return;
      }
      console.log(
        "[ChatHeader] Connecting to Python emotion detection server:",
        pythonServerUrl,
      );

      emotionServerSocketRef.current = io(`${pythonServerUrl}/expressions`, {
        // Establish the connection over HTTP polling first. This avoids
        // browser/WebView websocket handshake failures while still allowing
        // Socket.IO to upgrade to websocket when the network supports it.
        transports: ["polling", "websocket"],
        upgrade: true,
        auth: { token: faceServiceSocketToken },
        reconnection: true,
        reconnectionDelay: 1000,
        reconnectionAttempts: 5,
        timeout: 10000,
      });

      emotionServerSocketRef.current.on("connect", () => {
        console.log(
          "[ChatHeader] ✅ Connected to Python emotion detection server",
        );
        isConnectingRef.current = false;
      });

      emotionServerSocketRef.current.on("disconnect", () => {
        console.warn(
          "[ChatHeader] ⚠️ Disconnected from Python emotion detection server",
        );
        // The reply to a frame in flight is lost with the connection.
        serverRequestInFlightRef.current = false;
        isConnectingRef.current = false;
      });

      emotionServerSocketRef.current.on("connect_error", (error) => {
        console.warn(
          "[ChatHeader] ❌ Failed to connect to Python emotion detection server:",
          error.message,
          {
            description: error.description,
            context: error.context,
          },
        );
        isConnectingRef.current = false;
      });

      // Remove any existing listeners to prevent duplicates
      emotionServerSocketRef.current.off("face_emotion");

      // Listen for emotion detection results
      // Use ref to get latest handler version without re-creating socket
      emotionServerSocketRef.current.off("expression_update");
      emotionServerSocketRef.current.on("expression_update", (data) => {
        console.log("[ChatHeader] 📥 Received expression_update response:", data);
        if (handleEmotionServerResponseRef.current) {
          handleEmotionServerResponseRef.current(data);
        }
      });
      // Without these the next frame is never sent: the server dropped the
      // frame (still busy with the previous one) or could not process it.
      emotionServerSocketRef.current.off("expression_skipped");
      emotionServerSocketRef.current.on("expression_skipped", () => {
        serverRequestInFlightRef.current = false;
      });
      emotionServerSocketRef.current.off("expression_error");
      emotionServerSocketRef.current.on("expression_error", (data) => {
        console.warn("[ChatHeader] ❌ Python expression_error:", data);
        serverRequestInFlightRef.current = false;
      });
    } catch (error) {
      console.error(
        "[ChatHeader] Error initializing emotion server socket:",
        error,
      );
      isConnectingRef.current = false;
    }
  }, []);

  /**
   * Handle response from Python emotion detection server
   */
  const handleEmotionServerResponse = useCallback(
    (data) => {
      serverRequestInFlightRef.current = false;

      console.log("[ChatHeader] 🔄 Processing emotion response:", {
        hasData: !!data,
        success: data?.success,
        hasEmotions: !!data?.emotions,
        dominantEmotion: data?.dominant_emotion,
        expressionLabel: data?.label,
        error: data?.error,
      });

      // Use connectProfile._id directly if connectId state is not yet set
      const currentConnectId = connectId || connectProfile?._id;
      if (!currentConnectId) {
        console.warn(
          "[ChatHeader] ⚠️ No connectId available, skipping emotion response",
        );
        return;
      }

      // Accept responses even if success is false, as long as we have emotion data
      // The server might send success:false for poor quality but still include emotion data
      if (!data) {
        console.warn("[ChatHeader] ⚠️ Received null/undefined data");
        return;
      }

      // The current expression service returns label/base_emotion directly.
      const hasEmotionData =
        data.emotions || data.dominant_emotion || data.base_emotion || data.label;
      if (!hasEmotionData) {
        // No face detected or error - this is normal, just skip
        if (data?.error || data?.message) {
          console.log(
            `[ChatHeader] No face detected: ${data.error || data.message}`,
          );
        }
        return;
      }

      // Nobody in view is not a "Neutral" face: keep the last real emotion
      // and send the friend nothing.
      if (String(data.label || "").toLowerCase() === "no_face") return;

      // Safely extract emotion data with fallbacks
      const emotions = data.emotions || {};
      const rawDominant =
        emotions.dominant ||
        data.dominant_emotion ||
        data.base_emotion ||
        data.label ||
        "neutral";
      const dominant = String(rawDominant).trim().toLowerCase();
      const confidence = Number.isFinite(Number(emotions.confidence))
        ? Number(emotions.confidence)
        : Number.isFinite(Number(data.confidence))
          ? Number(data.confidence)
          : 0;
      const allEmotions = emotions.all || {};

      // Map Python server emotion format to ChatHeader format
      // Python server returns: 'happy', 'sad', 'angry', 'surprise', 'fear', 'disgust', 'neutral'
      // ChatHeader expects: 'Smiling', 'Sad', 'Angry', 'Surprised', 'Neutral', etc.
      const emotionLabelMap = {
        happy: "Smiling",
        neutral: "Neutral",
        sad: "Sad",
        surprise: "Surprised",
        surprised: "Surprised",
        angry: "Angry",
        fear: "Surprised", // Map fear to surprised for now
        fearful: "Surprised",
        disgust: "Neutral", // Map disgust to neutral for now
        disgusted: "Neutral",
      };

      // Extract expression data
      const dominantExpression = data.dominant_expression || "none";
      const dominantExpressionData = data.dominant_expression_data || {};
      const expressions = data.expressions || {};
      const features = data.features || {};
      // The Python service reports temporal actions (speaking, laughing, etc.)
      // as `label` while `base_emotion` contains the underlying emotion.
      // Preserve that action for the recipient instead of forwarding "none".
      const normalizedAction = String(data.label || "").trim().toLowerCase();
      const normalizedBaseEmotion = String(data.base_emotion || dominant).trim().toLowerCase();
      const detectedExpression =
        dominantExpression !== "none"
          ? dominantExpression
          : normalizedAction && normalizedAction !== normalizedBaseEmotion
            ? normalizedAction
            : "none";

      // Check if there's a dominant expression that might override emotion
      let finalEmotion = dominant;
      if (dominantExpression && dominantExpression !== "none") {
        // Map expressions to emotions
        const expressionToEmotionMap = {
          Laughing: "happy",
          Crying: "sad",
          "Silent Crying": "sad",
          Yawning: "neutral",
          Sleepy: "neutral",
        };
        const mappedEmotion = expressionToEmotionMap[dominantExpression];
        if (mappedEmotion) {
          finalEmotion = mappedEmotion;
        }
      }

      // Map emotion to label
      let label = emotionLabelMap[finalEmotion] || "Neutral";

      // Ensure label matches emotionEmojiMap keys
      if (label && !emotionEmojiMap[label]) {
        const capitalized = label.charAt(0).toUpperCase() + label.slice(1);
        if (emotionEmojiMap[capitalized]) {
          label = capitalized;
        } else {
          label = "Neutral";
        }
      }

      // Log detected emotion and expression
      const emoji = emotionEmojiMap[label] || "😐";
      console.log(
        `[ChatHeader] 🎭 Emotion Detected: ${emoji} ${label} | Category: ${finalEmotion} | Confidence: ${(confidence * 100).toFixed(1)}% | Expression: ${dominantExpression || "none"}`,
      );

      // Store expression data in ref for later emission
      expressionDataRef.current = {
        dominantExpression: detectedExpression,
        expressionIntensity: dominantExpressionData.intensity || 0,
        expressionScore: dominantExpressionData.score || 0,
        allExpressions: expressions,
        detectedExpressions: data.detected_expressions || [],
        allEmotions: allEmotions,
        features: features,
      };

      // Update expression state for display (set my expression, not connect's)
      // Note: This is MY expression from my own camera detection
      // Connect's expression comes via socket.on('emotion_change')
      if (dominantExpression && dominantExpression !== "none") {
        // We could store my own expression here if needed, but for now
        // we only display connect's expression from socket events
      }

      // Face-login already relays this result to Connect. Avoid sending a
      // duplicate Connect event from the web client.
      const connectRelayed = data.connect_relayed === true;

      // FAST EMISSION: Emit immediately if emotion changed (before majority window)
      // This ensures super fast response when emotions change
      if (
        label !== lastMajorityLabelRef.current ||
        detectedExpression !== lastExpressionRef.current
      ) {
        // New emotion detected - emit immediately for fast response
        const emoji = emotionEmojiMap[label] || "😐";
        const previousLabel = lastMajorityLabelRef.current;
        lastMajorityLabelRef.current = label;
        lastExpressionRef.current = detectedExpression;

        // Use connectProfile._id directly if connectId state is not yet set
        const currentConnectId = connectId || connectProfile?._id;
        if (profileId && currentConnectId && !connectRelayed) {
          try {
            // Get the latest expression data from the most recent response
            const latestExpressionData = expressionDataRef.current || {};

            console.log(
              `[ChatHeader] ⚡ FAST Emotion Change Detected: ${previousLabel || "none"} → ${emoji} ${label} | Emitting immediately`,
            );

            sharerRef.current.sentElsewhere(currentConnectId);
            socket.emit("emotion_change", {
              profileId,
              emotion: `${emoji} ${label}`,
              emotionText: label,
              emoji,
              connectId: currentConnectId,
              confidence: Math.round(confidence * 100) / 100, // Use current frame confidence for immediate emission
              quality: Math.round(confidence * 100) / 100,
              // Include expression data
              expression: latestExpressionData.dominantExpression || "none",
              expressionData: {
                dominant: latestExpressionData.dominantExpression || "none",
                intensity: latestExpressionData.expressionIntensity || 0,
                score: latestExpressionData.expressionScore || 0,
                allExpressions: latestExpressionData.allExpressions || {},
              },
              // Include all detected expressions
              detectedExpressions:
                latestExpressionData.detectedExpressions || [],
              // Include all emotion scores
              emotionScores: latestExpressionData.allEmotions || {},
            }, (ack) => {
              if (!ack?.ok) {
                console.warn(
                  "[ChatHeader] ⚠️ Emotion delivery was not acknowledged:",
                  ack,
                );
              } else {
                console.log(
                  `[ChatHeader] ✅ Emotion delivered to ${
                    ack.connectedRecipients || 0
                  }/${ack.recipients || 0} connected recipient(s)`,
                );
              }
            });
            console.log(
              `[ChatHeader] 📤 ⚡ FAST Emotion & Expression emitted immediately to connectId: ${currentConnectId}`,
              {
                emotion: `${emoji} ${label}`,
                expression: latestExpressionData.dominantExpression || "none",
                detectedExpressions:
                  latestExpressionData.detectedExpressions || [],
                previousEmotion: previousLabel || "none",
              },
            );
          } catch (err) {
            console.error(
              "[ChatHeader] ❌ Error emitting emotion_change:",
              err,
            );
          }
        } else if (connectRelayed) {
          console.log(
            "[ChatHeader] ⏭️ Face-login already relayed expression to Connect",
          );
        }

        lastEmotionTimestampRef.current = Date.now();
      }

      // Update rolling window for stability tracking (but don't wait for it)
      const now = Date.now();
      labelHistoryRef.current.push({ t: now, label });
      const cutoff = now - MAJORITY_WINDOW_MS;
      while (
        labelHistoryRef.current.length &&
        labelHistoryRef.current[0].t < cutoff
      ) {
        labelHistoryRef.current.shift();
      }

      // Compute majority in window for logging/stability (but emission already happened above)
      const counts = {};
      for (const item of labelHistoryRef.current) {
        counts[item.label] = (counts[item.label] || 0) + 1;
      }
      let majorityLabel = null;
      let majorityCount = 0;
      for (const k in counts) {
        const c = counts[k];
        if (c > majorityCount) {
          majorityCount = c;
          majorityLabel = k;
        }
      }

      // Log majority for debugging (but emission already happened if changed)
      if (majorityLabel && majorityLabel === label) {
        const windowSize = labelHistoryRef.current.length || 1;
        const confidenceApprox = Math.max(
          0,
          Math.min(1, majorityCount / windowSize),
        );
        // Only log if this confirms the immediate emission (not a separate emission)
        if (majorityLabel === lastMajorityLabelRef.current) {
          const majorityEmoji = emotionEmojiMap[majorityLabel] || "😐";
          console.log(
            `[ChatHeader] ✅ Majority confirmed: ${majorityEmoji} ${majorityLabel} | Window Confidence: ${(confidenceApprox * 100).toFixed(1)}% | Window Size: ${windowSize}`,
          );
        }
      }
    },
    [profileId, connectId, connectProfile?._id],
  );

  // Update ref whenever handler changes
  useEffect(() => {
    handleEmotionServerResponseRef.current = handleEmotionServerResponse;
  }, [handleEmotionServerResponse]);

  /**
   * Send frame to Python server for emotion detection
   */
  const detectEmotionFromServer = useCallback(
    async (base64Image) => {
      if (
        typeof base64Image !== "string" ||
        !base64Image.startsWith("data:image/")
      ) {
        console.warn(
          "[ChatHeader] Skipping invalid captured frame; expected an image data URL",
        );
        return;
      }

      if (
        serverRequestInFlightRef.current &&
        Date.now() - serverRequestSentAtRef.current < EXPRESSION_REPLY_TIMEOUT_MS
      ) {
        return; // Skip if request already in flight
      }

      // Use connectProfile._id directly if connectId state is not yet set
      const currentConnectId = connectId || connectProfile?._id;
      if (!currentConnectId) {
        console.warn(
          "[ChatHeader] Cannot detect emotion - connectId not available",
        );
        return;
      }

      // Check if socket is connected, if not try to connect
      if (!emotionServerSocketRef.current?.connected) {
        // Only try to connect if we're not already connecting
        await initializeEmotionServerSocket();

        // Wait for connection with a timeout
        let waitCount = 0;
        const maxWait = 50; // Wait up to 5 seconds (50 * 100ms)

        while (
          !emotionServerSocketRef.current?.connected &&
          waitCount < maxWait
        ) {
          await new Promise((resolve) => setTimeout(resolve, 100));
          waitCount++;
        }

        if (!emotionServerSocketRef.current?.connected) {
          console.warn(
            "[ChatHeader] Emotion server not connected after waiting; frame will be retried",
          );
          return;
        }
      }

      const reqId = ++serverRequestSeqRef.current;
      serverRequestInFlightRef.current = true;
      serverRequestSentAtRef.current = Date.now();
      const t0 = Date.now();

      try {
        // Send frame to the authenticated /expressions namespace.
        emotionServerSocketRef.current.emit("frame", {
          image: base64Image,
          profileId: String(profileId || ""),
          connectId: String(currentConnectId || ""),
        });
        console.log(
          `[ChatHeader] 📤 Sent frame to Python server (req ${reqId})`,
        );
      } catch (error) {
        const elapsed = Date.now() - t0;
        console.warn(
          `[ChatHeader] Error sending frame to Python server (req ${reqId}, ${elapsed}ms):`,
          error.message,
        );
        serverRequestInFlightRef.current = false;
      }
      // Note: Response will be handled by handleEmotionServerResponse via socket listener
    },
    [profileId, connectId, connectProfile?._id, initializeEmotionServerSocket],
  );

  const detectEmotions = useCallback(() => {
    // Clear any existing interval before starting a new one
    if (emotionIntervalRef.current) {
      clearInterval(emotionIntervalRef.current);
      emotionIntervalRef.current = null;
    }

    // Optimized adaptive detection frequency - faster for quick emotion changes
    // Keep polling responsive; in-flight guards prevent stale frame queues.
    const detectionInterval = 250;

    emotionIntervalRef.current = setInterval(async () => {
      if (document.hidden || captureInFlightRef.current) {
        return;
      }
      // Use connectProfile._id directly if connectId state is not yet set
      const currentConnectId = connectId || connectProfile?._id;

      // Guard check: stop detection if profileId or connectId become unavailable
      if (
        !profileId ||
        typeof profileId !== "string" ||
        profileId.length === 0 ||
        !currentConnectId ||
        typeof currentConnectId !== "string" ||
        currentConnectId.length === 0
      ) {
        console.warn("⚠️ Stopping emotion detection - invalid IDs:", {
          profileId: profileId || "missing",
          profileIdType: typeof profileId,
          connectId: currentConnectId || "missing",
          connectIdType: typeof currentConnectId,
          connectProfileId: connectProfile?._id || "missing",
        });
        if (emotionIntervalRef.current) {
          clearInterval(emotionIntervalRef.current);
          emotionIntervalRef.current = null;
        }
        return;
      }

      // Do not add idle-time skips here: a change can happen at any time and
      // the in-flight guards already provide the required backpressure.
      /*
      const timeSinceLastChange = Date.now() - lastEmotionTimestampRef.current;

      // Only skip frames if no emotion change for a while (keep active detection when changing)
      if (timeSinceLastChange > 10000) {
        // No change for 10 seconds
        frameSkipCounter++;
        if (frameSkipCounter % 2 !== 0) return; // Skip every other frame
      } else if (timeSinceLastChange > 5000) {
        // No change for 5 seconds
        frameSkipCounter++;
        if (frameSkipCounter % 3 === 0) return; // Skip every third frame
      } else {
        // Recent change detected - don't skip frames for fast response
        frameSkipCounter = 0; // Reset when active
      }
      */

      if (cameraVideoRef?.current && cameraVideoRef.current.readyState >= 2) {
        try {
          const base64Image = await captureFrameAsBase64();
          if (base64Image) {
            await detectEmotionFromServer(base64Image);
          }
        } catch (error) {
          console.error("Error in ChatHeader emotion detection:", error);
        }
      }
    }, detectionInterval);
  }, [
    profileId,
    connectId,
    connectProfile?._id,
    captureFrameAsBase64,
    detectEmotionFromServer,
  ]);

  /**
   * Share an on-device expression change with the friend whose chat is open
   * (see utils/expressionSharing.js).
   */
  const sendDeviceExpression = useCallback(
    (out) => {
      const emoji = out.emoji || emotionEmojiMap[out.label] || "😐";
      sharerRef.current.share(
        { ...out, emoji },
        { profileId, connectId: connectId || connectProfile?._id },
      );
    },
    [profileId, connectId, connectProfile?._id],
  );

  useEffect(() => {
    sendDeviceExpressionRef.current = sendDeviceExpression;
  }, [sendDeviceExpression]);

  useEffect(() => {
    const sharer = sharerRef.current;
    const onConnect = () => sharer.reconnected();
    // A hidden tab reads no camera frames, so what was sent is not live.
    const onVisibility = () => (document.hidden ? sharer.pause() : sharer.resume());
    socket.on("connect", onConnect);
    document.addEventListener("visibilitychange", onVisibility);
    return () => {
      socket.off("connect", onConnect);
      document.removeEventListener("visibilitychange", onVisibility);
    };
  }, []);

  /**
   * Detect on this device; fall back to the face service only when the
   * model cannot run here (no WebAssembly/WebGL, CDN blocked, ...).
   */
  const startDetector = useCallback(() => {
    const startServerDetection = () => {
      if (emotionIntervalRef.current) return;
      initializeEmotionServerSocket();
      detectEmotions();
    };
    const video = cameraVideoRef.current;
    if (onDeviceFailedRef.current || !video) {
      startServerDetection();
      return;
    }
    if (onDeviceDetectorRef.current || onDeviceStartingRef.current) return;
    onDeviceStartingRef.current = true;
    const startId = cameraStartIdRef.current;
    const stillWanted = () =>
      startId === cameraStartIdRef.current && isCameraRunningRef.current;
    startOnDeviceExpressionDetection(video, {
      onChange: (out) => sendDeviceExpressionRef.current?.(out),
      onError: (error) => {
        console.warn("[ChatHeader] On-device expression detection stopped:", error?.message || error);
        onDeviceDetectorRef.current = null;
        onDeviceFailedRef.current = true;
        if (stillWanted()) startServerDetection();
      },
    })
      .then((detector) => {
        onDeviceStartingRef.current = false;
        if (!stillWanted()) {
          detector.stop();
          // Another chat was opened while the model loaded: its camera is on
          // and was waiting for this start to finish.
          if (isCameraRunningRef.current) startDetectorRef.current?.();
          return;
        }
        onDeviceDetectorRef.current = detector;
        console.log("[ChatHeader] ✅ On-device expression detection running");
      })
      .catch((error) => {
        onDeviceStartingRef.current = false;
        onDeviceFailedRef.current = true;
        console.warn(
          "[ChatHeader] On-device expression detection unavailable, using the face service:",
          error?.message || error,
        );
        if (isCameraRunningRef.current) startServerDetection();
      });
  }, [initializeEmotionServerSocket, detectEmotions]);

  useEffect(() => {
    startDetectorRef.current = startDetector;
  }, [startDetector]);

  const startEmotionDetection = useCallback(() => {
    // Use connectProfile._id directly if connectId state is not yet set
    const currentConnectId = connectId || connectProfile?._id;

    // Don't start detection if we don't have required IDs
    if (
      !profileId ||
      typeof profileId !== "string" ||
      profileId.length === 0 ||
      !currentConnectId ||
      typeof currentConnectId !== "string" ||
      currentConnectId.length === 0
    ) {
      console.warn("⚠️ Not starting emotion detection - invalid IDs:", {
        profileId: profileId || "missing",
        profileIdType: typeof profileId,
        connectId: currentConnectId || "missing",
        connectIdType: typeof currentConnectId,
        connectProfileId: connectProfile?._id || "missing",
      });
      return;
    }

    startDetector();
  }, [profileId, connectId, connectProfile?._id, startDetector]);

  const handleBumpBtnClick = useCallback(async (e) => {
    e?.preventDefault?.();
    e?.stopPropagation?.();
    if (isChatLoadingRef.current) return;
    if (bumpInFlightRef.current) return;
    const targetConnectId = connectProfile?._id || connectId;
    const myId = profile?._id;
    if (!targetConnectId || !myId) return;
    bumpInFlightRef.current = true;
    try {
      await sendBumpToConnect(targetConnectId, myId);
      setIsChatOptionMenu(false);
    } catch (error) {
      console.error("Error sending bump:", error);
    } finally {
      setTimeout(() => {
        bumpInFlightRef.current = false;
      }, 800);
    }
  }, [connectProfile, connectId, profile]);

  useEffect(() => {
    // Use connectProfile._id directly if connectId state is not yet set
    // Wait for connectProfile to be loaded before starting detection
    if (!connectProfile || !connectProfile._id) {
      // connectProfile not loaded yet, don't start detection
      return;
    }

    const currentConnectId = connectId || connectProfile._id;
    const hasValidIds =
      profileId &&
      typeof profileId === "string" &&
      profileId.length > 0 &&
      currentConnectId &&
      typeof currentConnectId === "string" &&
      currentConnectId.length > 0;

    if (room && settings.isShareEmotion && hasValidIds && !callBusy) {
      // Only start if camera is not already running (prevent unnecessary restarts)
      if (!isCameraRunningRef.current) {
        // The model loads while the camera starts, not after it.
        if (!onDeviceFailedRef.current) preloadFaceLandmarker();
        (async () => {
          try {
            console.log(
              "✅ Starting server-side emotion detection with profileId:",
              profileId,
              "connectId:",
              currentConnectId,
            );
            await startVideo();
            if (cameraVideoRef.current && isCameraRunningRef.current) {
              // Start server-side emotion detection
              startEmotionDetection();
            }
          } catch (e) {
            console.error("Failed to start server-side emotion detection:", e);
          }
        })();
      } else {
        // Camera already running, just ensure detection is running
        if (
          !emotionIntervalRef.current &&
          !onDeviceDetectorRef.current &&
          !onDeviceStartingRef.current
        ) {
          startEmotionDetection();
        }
      }
    } else {
      // Only stop if emotion sharing is disabled or conditions not met
      if (isCameraRunningRef.current) {
        stopCamera();
      }
    }
    return () => {
      // Don't stop camera on dependency changes - only stop when truly leaving
      // Cleanup will happen on unmount or when emotion sharing is disabled
    };
  }, [
    room,
    settings.isShareEmotion,
    profileId,
    connectId,
    connectProfile,
    startVideo,
    startEmotionDetection,
    callBusy,
  ]);

  useEffect(() => {
    const previousPath = lastChatPathRef.current;
    const pathChanged = previousPath !== null && previousPath !== location.pathname;
    lastChatPathRef.current = location.pathname;

    const isStillOnChatPage =
      location.pathname.includes("/chat") ||
      location.pathname.includes("/message");

    if (pathChanged || !isStillOnChatPage) {
      // Stop media immediately before another page or chat route takes over.
      stopCamera(true);
    }
    // Always stop calling beep on location change
    stopCallingBeep();
  }, [location]);

  // Cleanup on component unmount
  useEffect(() => {
    return () => {
      // Stop ringtone on unmount
      stopCallingBeep();
      // Clear any running intervals on unmount
      if (remoteUserCheckInterval.current) {
        clearInterval(remoteUserCheckInterval.current);
        remoteUserCheckInterval.current = null;
      }
      if (emotionIntervalRef.current) {
        clearInterval(emotionIntervalRef.current);
        emotionIntervalRef.current = null;
      }
      try {
        stopCamera(true);
      } catch (_) {
        // Ignore camera stop errors
      }
      // Disconnect Python emotion detection server socket
      if (emotionServerSocketRef.current) {
        emotionServerSocketRef.current.disconnect();
        emotionServerSocketRef.current = null;
      }
    };
  }, []);

  useEffect(() => {
    const resolvedConnectId = connectProfile?._id || routeConnectId || null;
    if (!resolvedConnectId) {
      setIsLoaded(false);
      return;
    }

    setConnectId(resolvedConnectId);
    setIsLoaded(true);
    if (connectProfile?.profilePic) {
      setConnectPP(connectProfile.profilePic);
    }
    socket.emit("last_emotion", { connectId: resolvedConnectId, profileId });
  }, [connectProfile, routeConnectId, profileId]);

  useEffect(() => {
    if (isValidUrl(connectPP))
      checkImgLoading(sanitizeProfileImageUrl(connectPP, 200), () => {}); // Warms the avatar shown in User info
    else setConnectPP("");
  }, [connectPP]);

  // The expression on screen belongs to the friend of the previous chat.
  useEffect(() => {
    setEmotion(false);
    setExpression(null);
  }, [routeConnectId]);

  useEffect(() => {
    const handleEmotionChange = (data) => {
      // Every friend's expression arrives on this socket: show only the one
      // of the friend whose chat is open.
      const friendId = routeConnectId || connectProfile?._id;
      if (!data || (data.profileId && String(data.profileId) !== String(friendId))) return;
      // An empty one means the friend stopped sharing.
      setEmotion(data.emotion || false);
      setExpression(
        data.emotion && data.expression && data.expression !== "none" ? data.expression : null,
      );
    };

    socket.on("emotion_change", handleEmotionChange);

    // Handle connect location updates
    const handleConnectLocationUpdate = (data) => {
      const { profileId: connectProfileId, location } = data;
      if (
        connectProfileId &&
        location &&
        connectProfileId === connectProfile?._id
      ) {
        console.log(
          "📍 Connect location update received:",
          connectProfileId,
          location,
        );
        setConnectLocation({
          latitude: location.latitude,
          longitude: location.longitude,
          timestamp: location.timestamp || Date.now(),
        });
      }
    };
    socket.on("connect_location_update", handleConnectLocationUpdate);

    return () => {
      socket.off("emotion_change", handleEmotionChange);
      socket.off("connect_location_update", handleConnectLocationUpdate);
    };
  }, [connectProfile, routeConnectId]);

  // const handleSwitchClick = useCallback(async () => {
  //     const videoTrack = localTracks.current.find(track => track.kind === 'video');
  //     if (videoTrack && callAccepted && clientRef.current) {
  //         try {
  //             // Unpublish current video track
  //             await clientRef.current.unpublish([videoTrack]);

  //             // Stop current video track
  //             videoTrack.close();

  //             // Create new video track with switched camera
  //             const newVideoTrack = await AgoraRTC.createCameraVideoTrack({
  //                 facingMode: isBackCamera ? "user" : "environment"
  //             });

  //             // Replace the track in the array
  //             const videoIndex = localTracks.current.findIndex(track => track.kind === 'video');
  //             if (videoIndex !== -1) {
  //                 localTracks.current[videoIndex] = newVideoTrack;
  //             }

  //             // Publish new track
  //             await clientRef.current.publish([newVideoTrack]);

  //             // Play new track in local video element
  //             if (myVideo.current) {
  //                 newVideoTrack.play(myVideo.current);
  //             }

  //             setIsBackCamera(prev => !prev);
  //         } catch (error) {
  //             console.error('Failed to switch camera:', error);
  //         }
  //     } else {
  //         setIsBackCamera(prev => !prev);
  //     }
  // }, [isBackCamera, callAccepted]);

  const toggleVideoFilter = useCallback(() => {
    const filters = [
      "video-vivid-filter",
      "video-vivid-warm",
      "video-vivid-cool",
      "video-vivid-dramatic",
      "",
    ];
    const currentIndex = filters.indexOf(filterMyVideo);
    const nextIndex = (currentIndex + 1) % filters.length;
    const newFilter = filters[nextIndex];
    setFilterMyVideo(newFilter);
    socket.emit("filter-video", { to: connectId, filter: newFilter });
  }, [filterMyVideo, connectId]);

  const toggleFullscreen = useCallback(async () => {
    if (!isFullscreen) {
      // Enter fullscreen
      try {
        const modalElement = document.getElementById("videoCallModal");
        if (modalElement && modalElement.requestFullscreen) {
          await modalElement.requestFullscreen();
        } else if (modalElement && modalElement.webkitRequestFullscreen) {
          await modalElement.webkitRequestFullscreen();
        } else if (modalElement && modalElement.mozRequestFullScreen) {
          await modalElement.mozRequestFullScreen();
        } else if (modalElement && modalElement.msRequestFullscreen) {
          await modalElement.msRequestFullscreen();
        }
        setIsFullscreen(true);
      } catch (err) {
        console.error("Failed to enter fullscreen:", err);
        // Fallback to CSS fullscreen
        setIsFullscreen(true);
      }
    } else {
      // Exit fullscreen
      try {
        if (document.fullscreenElement) {
          await document.exitFullscreen();
        } else if (document.webkitFullscreenElement) {
          await document.webkitExitFullscreen();
        } else if (document.mozFullScreenElement) {
          await document.mozCancelFullScreen();
        } else if (document.msFullscreenElement) {
          await document.msExitFullscreen();
        }
        setIsFullscreen(false);
      } catch (err) {
        console.error("Failed to exit fullscreen:", err);
        // Fallback to CSS fullscreen
        setIsFullscreen(false);
      }
    }
  }, [isFullscreen]);

  // Handle fullscreen change events (e.g., when user presses ESC)
  useEffect(() => {
    const handleFullscreenChange = () => {
      const isCurrentlyFullscreen = !!(
        document.fullscreenElement ||
        document.webkitFullscreenElement ||
        document.mozFullScreenElement ||
        document.msFullscreenElement
      );
      setIsFullscreen(isCurrentlyFullscreen);
    };

    document.addEventListener("fullscreenchange", handleFullscreenChange);
    document.addEventListener("webkitfullscreenchange", handleFullscreenChange);
    document.addEventListener("mozfullscreenchange", handleFullscreenChange);
    document.addEventListener("MSFullscreenChange", handleFullscreenChange);

    return () => {
      document.removeEventListener("fullscreenchange", handleFullscreenChange);
      document.removeEventListener(
        "webkitfullscreenchange",
        handleFullscreenChange,
      );
      document.removeEventListener(
        "mozfullscreenchange",
        handleFullscreenChange,
      );
      document.removeEventListener(
        "MSFullscreenChange",
        handleFullscreenChange,
      );
    };
  }, []);

  const formatDuration = (seconds) => {
    const mins = Math.floor(seconds / 60);
    const secs = seconds % 60;
    return `${mins.toString().padStart(2, "0")}:${secs.toString().padStart(2, "0")}`;
  };

  const chatOptionRef = useRef(null);
  const callDropdownRef = useRef(null);
  useEffect(() => {
    const handleClickOutside = (e) => {
      if (chatOptionRef.current && !chatOptionRef.current.contains(e.target)) {
        setIsChatOptionMenu(false);
      }
      if (
        callDropdownRef.current &&
        !callDropdownRef.current.contains(e.target)
      ) {
        setIsCallDropdownOpen(false);
      }
    };
    document.addEventListener("mousedown", handleClickOutside);
    return () => document.removeEventListener("mousedown", handleClickOutside);
  }, []);

  const handleCallDropdownToggle = useCallback(() => {
    if (isChatLoadingRef.current) return;
    setIsChatOptionMenu(false);
    setIsCallDropdownOpen((prev) => !prev);
  }, []);

  const handleChatOptionClick = useCallback(() => {
    if (isChatLoadingRef.current) return;
    setIsCallDropdownOpen(false);
    setIsChatOptionMenu((prev) => !prev);
  }, []);

  const handleChatInfoClick = useCallback(() => {
    setIsChatOptionMenu(false);
    setIsCallDropdownOpen(false);
    setIsUserInfoModalOpen((prev) => !prev);
  }, []);

  const handleChatSettingsClick = useCallback(() => {
    setIsChatOptionMenu(false);
    setIsCallDropdownOpen(false);
    setIsChatSettingsOpen(true);
  }, []);

  // Phones have no room for the Shared Media sidebar: it opens as a screen of
  // its own, kept in the history so the phone's back button closes it.
  const openSharedMedia = useCallback(() => {
    if (isChatLoadingRef.current) return;
    setIsChatOptionMenu(false);
    setIsCallDropdownOpen(false);
    navigate(
      { pathname: location.pathname, search: location.search },
      { state: { ...location.state, sharedMedia: true } },
    );
  }, [navigate, location.pathname, location.search, location.state]);

  const handleOpenStickyChat = useCallback(() => {
    if (isChatLoadingRef.current) return;
    // Dispatch event to open sticky chat box
    const openChatEvent = new CustomEvent("openStickyChat", {
      detail: { profileId: connectId },
    });
    window.dispatchEvent(openChatEvent);
  }, [connectId]);
  const handleBlockUser = useCallback(async () => {
    const targetId = currentConnectId;
    if (!targetId || isBlocking) return;
    setIsBlocking(true);
    try {
      const res = await api.post("connects/block", { connectId: targetId });
      if (res.status === 200) {
        patchMyBlockedUsers(true, targetId);
        setIsChatOptionMenu(false);
      } else {
        alert("Failed to block user. Please try again.");
      }
    } catch (error) {
      console.error("Error blocking user:", error);
      alert("Failed to block user. Please try again.");
    } finally {
      setIsBlocking(false);
    }
  }, [currentConnectId, isBlocking, patchMyBlockedUsers]);

  const handleUnBlockUser = useCallback(async () => {
    const targetId = currentConnectId;
    if (!targetId || isBlocking) return;
    setIsBlocking(true);
    try {
      const res = await api.post("connects/unblock", { connectId: targetId });
      if (res.status === 200) {
        patchMyBlockedUsers(false, targetId);
        setIsChatOptionMenu(false);
      } else {
        alert("Failed to unblock user. Please try again.");
      }
    } catch (error) {
      console.error("Error unblocking user:", error);
      alert("Failed to unblock user. Please try again.");
    } finally {
      setIsBlocking(false);
    }
  }, [currentConnectId, isBlocking, patchMyBlockedUsers]);

  const [isDeletingConversation, setIsDeletingConversation] = useState(false);
  const handleDeleteConversation = useCallback(async () => {
    const targetId = currentConnectId || connectId;
    if (!targetId || !profileId || isDeletingConversation) return;
    setIsChatOptionMenu(false);
    const name = connectProfile?.user?.firstName || "this connect";
    if (
      !window.confirm(
        `Delete your conversation with ${name}? This removes every message for both of you and can't be undone.`,
      )
    ) {
      return;
    }
    setIsDeletingConversation(true);
    try {
      await deleteConversation({ profileId, connectId: targetId });
      navigate("/message", { replace: true });
    } catch (error) {
      console.error("Error deleting conversation:", error);
      alert(getDeleteConversationError(error));
    } finally {
      setIsDeletingConversation(false);
    }
  }, [
    currentConnectId,
    connectId,
    profileId,
    isDeletingConversation,
    connectProfile?.user?.firstName,
    navigate,
  ]);

  const handleViewProfile = useCallback(
    () => navigate(getProfilePath(connectId, "", connectProfile?.username)),
    [navigate, connectId, connectProfile?.username],
  );

  const connectDisplayName =
    connectProfile?.fullName ||
    `${connectProfile?.user?.firstName || ""} ${connectProfile?.user?.surname || ""}`.trim() ||
    "Connect";

  // Share my screen with this person: into our call, or a new voice call.
  // Runs inside the click (the screen picker needs it).
  const handleShareScreen = useCallback(() => {
    setIsChatOptionMenu(false);
    if (!connectId || isChatLoadingRef.current) return;
    shareScreenWith({
      myId: profileId,
      peerId: connectId,
      peerName: connectDisplayName,
      peerPic: connectProfile?.profilePic,
    });
  }, [connectId, profileId, connectDisplayName, connectProfile?.profilePic]);

  const handleRequestScreenShare = useCallback(() => {
    setIsChatOptionMenu(false);
    if (!connectId || isChatLoadingRef.current) return;
    requestScreenShare({
      peerId: connectId,
      peerName: connectDisplayName,
      peerPic: connectProfile?.profilePic,
    });
  }, [connectId, connectDisplayName, connectProfile?.profilePic]);

  const handleWalkieTalkie = useCallback(() => {
    if (!connectId || isChatLoadingRef.current) return;
    openWalkieTalkie({
      peerId: connectId,
      peerName: connectDisplayName,
      peerPic: connectProfile?.profilePic,
    });
  }, [connectId, connectDisplayName, connectProfile?.profilePic]);

  // Removed Google Maps initialization - using Leaflet map component instead

  useEffect(() => {
    if (!isUserInfoModalOpen || !connectId) return undefined;

    let cancelled = false;
    setLoadingUserInfo(true);
    fetchProfileCached(connectId, { ttlMs: 60000, storageTtlMs: 300000 })
      .then((profileData) => {
        if (cancelled || !profileData) return;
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
      })
      .catch((err) => {
        if (!cancelled) console.error("Error fetching user info:", err);
      })
      .finally(() => {
        if (!cancelled) setLoadingUserInfo(false);
      });

    return () => {
      cancelled = true;
    };
  }, [isUserInfoModalOpen, connectId]);

  // Handle map loading state when modal opens
  useEffect(() => {
    if (!isUserInfoModalOpen) {
      setMapLoading(false);
      return;
    }

    const location =
      connectLocation ||
      userInfoData?.lastLocation ||
      connectProfile?.lastLocation;
    if (!location || !location.latitude || !location.longitude) {
      setMapLoading(false);
      return;
    }

    // Show loading briefly, then hide it as Leaflet renders quickly
    setMapLoading(true);
    const timer = setTimeout(() => {
      setMapLoading(false);
    }, 500);

    return () => {
      clearTimeout(timer);
    };
  }, [
    isUserInfoModalOpen,
    connectLocation,
    userInfoData?.lastLocation,
    connectProfile?.lastLocation,
  ]);

  // Format last active time
  const formatLastActive = useCallback((lastSeenValue) => {
    if (!lastSeenValue) return "Never";
    if (typeof lastSeenValue === "string") {
      // If it's already formatted, return as is
      if (lastSeenValue.includes("Last Seen:")) {
        return lastSeenValue.replace("Last Seen:", "").trim();
      }
      return lastSeenValue;
    }
    // If it's a timestamp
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
  }, []);

  // Get user location
  const getUserLocation = useCallback(() => {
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
  }, [userInfoData, connectProfile, connectLocation]);

  // Get user emotion
  const getUserEmotion = useCallback(() => {
    if (emotion) return emotion;
    const data = userInfoData || connectProfile;
    if (data?.lastEmotion) return data.lastEmotion;
    if (data?.lastEmotionText && data?.lastEmotionEmoji) {
      return `${data.lastEmotionEmoji} ${data.lastEmotionText}`;
    }
    return "No emotion detected";
  }, [emotion, userInfoData, connectProfile]);

  // Get last action (inferred from recent activity)
  const getLastAction = useCallback(() => {
    const data = userInfoData || connectProfile;
    if (emotion) {
      return "Sharing emotion";
    }
    if (isConnectActive ?? data?.isActive) {
      return "Currently active";
    }
    if (lastSeen) {
      const lastSeenLower = lastSeen.toLowerCase();
      if (
        lastSeenLower.includes("minute") ||
        lastSeenLower.includes("just now")
      ) {
        return "Recently active";
      }
      return "Last seen recently";
    }
    return "Unknown";
  }, [emotion, userInfoData, connectProfile, lastSeen, isConnectActive]);

  const getUserName = useCallback(() => {
    const data = userInfoData || connectProfile;
    return (
      data?.fullName ||
      (data?.user?.firstName && data?.user?.surname
        ? `${data.user.firstName} ${data.user.surname}`
        : "Unknown User")
    );
  }, [userInfoData, connectProfile]);

  const getUserProfilePic = useCallback(() => {
    const data = userInfoData || connectProfile;
    return sanitizeProfileImageUrl(data?.profilePic || connectPP || "", 200);
  }, [userInfoData, connectProfile, connectPP]);

  // Mobile chat top bar back button: pop back to the inbox when we came from
  // it, otherwise open the inbox in place of this chat (direct links/notifications).
  const handleBackToInbox = useCallback(() => {
    if (location.state?.fromInbox) navigate(-1);
    else navigate("/message", { replace: true });
  }, [location.state, navigate]);

  const displayName =
    connectProfile === true
      ? connectProfile?.fullName || ""
      : connectProfile?.user
        ? `${connectProfile.user.firstName} ${connectProfile.user.surname}`
        : connectProfile?.fullName || "";

  return (
    <>
      <div className="chat-header-main">
        {isMobile && (
          <button
            type="button"
            className="message-back-btn"
            onClick={handleBackToInbox}
            aria-label="Back to conversations"
          >
            <i className="fas fa-chevron-left" aria-hidden="true"></i>
          </button>
        )}
        <div className={`chat-header-user ${"skleton-card"}`}>
          {isMobile && emotion && (
            <div
              style={{
                fontSize: "24px",
                marginRight: "8px",
                display: "flex",
                alignItems: "center",
              }}
            >
              {emotion.split(" ")[0]}
            </div>
          )}
          <div className="chat-header-profilePic">
            {!isLoaded ? (
              <div className="skeleton-header">
                <div className="skeleton-avatar" />
              </div>
            ) : (
              <UserPP
                profilePic={`${connectPP || connectProfilePic || ""}`}
                size="full"
                hasStory={false}
                profile={connectProfile?._id || routeConnectId}
                active={Boolean(isConnectActive ?? connectProfile.isActive)}
              ></UserPP>
            )}
          </div>

          {isLoaded === true ? (
            <div className="chat-header-user-info">
              <h4 className="chat-header-username" title={displayName}>
                {displayName}
              </h4>
              {isMobile ? (
                emotion ? (
                  <span className="chat-header-active-status text-capitalized">
                    {emotion.split(" ").slice(1).join(" ")}
                    {expression && expression !== "none" && ` • ${expression}`}
                  </span>
                ) : isConnectActive ? (
                  <span className="chat-header-active-status">Active now</span>
                ) : lastSeen ? (
                  <span className="chat-header-active-status text-capitalized">
                    Last Seen: {lastSeen}
                  </span>
                ) : null
              ) : (
                <>
                  {emotion && (
                    <span className="chat-header-active-status text-capitalized">
                      {emotion}
                      {expression &&
                        expression !== "none" &&
                        ` • ${expression}`}
                      {isConnectActive || lastSeen ? " |" : ""}
                    </span>
                  )}
                  {isConnectActive ? (
                    <span className="chat-header-active-status"> Active now</span>
                  ) : lastSeen ? (
                    <span className="chat-header-active-status text-capitalized">
                      {" "}
                      Last Seen: {lastSeen}
                    </span>
                  ) : null}
                </>
              )}
            </div>
          ) : (
            <div className="chat-header-user-info">
              <div className="skeleton-lines">
                <div
                  style={{ maxWidth: 300 }}
                  className="skeleton-line short"
                />
                <div
                  style={{ maxWidth: 100 }}
                  className="skeleton-line medium"
                />
              </div>
            </div>
          )}
        </div>

        <div
          className={`chat-header-action${isChatLoading ? " is-chat-loading" : ""}`}
          aria-busy={isChatLoading || undefined}
          inert={isChatLoading ? "" : undefined}
        >
          <div className="chat-header-action-btn-container">
            {!isMobile && (
              <div
                onClick={isChatLoading ? undefined : handleBumpBtnClick}
                onKeyDown={
                  isChatLoading
                    ? undefined
                    : (e) => {
                        if (e.key === "Enter" || e.key === " ") {
                          e.preventDefault();
                          handleBumpBtnClick();
                        }
                      }
                }
                role="button"
                tabIndex={isChatLoading ? -1 : 0}
                className={`bump-button action-button${isChatLoading ? " disabled" : ""}`}
                title="Bump"
                aria-label="Bump"
                aria-disabled={isChatLoading}
              >
                <i className="fas fa-record-vinyl"></i>
              </div>
            )}
            <div
              style={{ position: "relative", overflow: "visible", zIndex: 2 }}
              ref={callDropdownRef}
            >
              <div
                onClick={isChatLoading ? undefined : handleCallDropdownToggle}
                onKeyDown={
                  isChatLoading
                    ? undefined
                    : (e) => {
                        if (e.key === "Enter" || e.key === " ") {
                          e.preventDefault();
                          handleCallDropdownToggle();
                        }
                      }
                }
                role="button"
                tabIndex={isChatLoading ? -1 : 0}
                data-id={connectId}
                className={`call-button action-button${isChatLoading ? " disabled" : ""}`}
                title="Audio call"
                aria-label="Audio call"
                aria-expanded={isCallDropdownOpen}
                aria-haspopup="true"
                aria-disabled={isChatLoading}
              >
                <i className="fas fa-phone-alt"></i>
              </div>
              {isCallDropdownOpen && (
                <div
                  className="call-dropdown-menu"
                  style={{
                    position: "absolute",
                    top: "100%",
                    right: 0,
                    backgroundColor: "#1a2428",
                    border: "1px solid rgba(255, 255, 255, 0.12)",
                    borderRadius: "8px",
                    boxShadow: "0 8px 24px rgba(0, 0, 0, 0.45)",
                    zIndex: 80,
                    minWidth: "150px",
                    marginTop: "4px",
                    color: "#ffffff",
                  }}
                >
                  <ul style={{ listStyle: "none", margin: 0, padding: 0 }}>
                    <li
                      onClick={(e) => {
                        setIsCallDropdownOpen(false);
                        handleAudioCallBtn(e);
                      }}
                      onKeyDown={(e) => {
                        if (e.key === "Enter" || e.key === " ") {
                          e.preventDefault();
                          setIsCallDropdownOpen(false);
                          handleAudioCallBtn(e);
                        }
                      }}
                      tabIndex={0}
                      style={{
                        padding: "12px 16px",
                        cursor: "pointer",
                        display: "flex",
                        alignItems: "center",
                        gap: "8px",
                        borderBottom: "1px solid rgba(255, 255, 255, 0.1)",
                        transition: "background-color 0.2s",
                        color: "#ffffff",
                      }}
                    >
                      <i
                        className="fas fa-phone-alt"
                        style={{ width: "16px", color: "#ffffff" }}
                      ></i>
                      <span>Audio Call</span>
                    </li>
                    <li
                      onClick={(e) => {
                        setIsCallDropdownOpen(false);
                        handleVideoCallBtn(e);
                      }}
                      onKeyDown={(e) => {
                        if (e.key === "Enter" || e.key === " ") {
                          e.preventDefault();
                          setIsCallDropdownOpen(false);
                          handleVideoCallBtn(e);
                        }
                      }}
                      tabIndex={0}
                      style={{
                        padding: "12px 16px",
                        cursor: "pointer",
                        display: "flex",
                        alignItems: "center",
                        gap: "8px",
                        transition: "background-color 0.2s",
                        color: "#ffffff",
                      }}
                    >
                      <i
                        className="fas fa-video"
                        style={{ width: "16px", color: "#ffffff" }}
                      ></i>
                      <span>Video Call</span>
                    </li>
                    <li
                      onClick={() => {
                        setIsCallDropdownOpen(false);
                        handleWalkieTalkie();
                      }}
                      onKeyDown={(e) => {
                        if (e.key === "Enter" || e.key === " ") {
                          e.preventDefault();
                          setIsCallDropdownOpen(false);
                          handleWalkieTalkie();
                        }
                      }}
                      tabIndex={0}
                      style={{
                        padding: "12px 16px",
                        cursor: "pointer",
                        display: "flex",
                        alignItems: "center",
                        gap: "8px",
                        borderTop: "1px solid rgba(255, 255, 255, 0.1)",
                        transition: "background-color 0.2s",
                        color: "#ffffff",
                      }}
                    >
                      <i
                        className="fas fa-walkie-talkie"
                        style={{ width: "16px", color: "#ffffff" }}
                      ></i>
                      <span>Walkie-talkie</span>
                    </li>
                  </ul>
                </div>
              )}
            </div>
            {isMobile && (
              <button
                type="button"
                onClick={openSharedMedia}
                className="shared-media-button action-button"
                title="Shared media"
                aria-label="Shared media"
                disabled={isChatLoading}
              >
                <i className="fas fa-images" aria-hidden="true"></i>
              </button>
            )}
            <div
              style={{ position: "relative", overflow: "visible", zIndex: 2 }}
              ref={chatOptionRef}
            >
              <div
                onClick={isChatLoading ? undefined : handleChatOptionClick}
                onKeyDown={
                  isChatLoading
                    ? undefined
                    : (e) => {
                        if (e.key === "Enter" || e.key === " ") {
                          e.preventDefault();
                          handleChatOptionClick();
                        }
                      }
                }
                role="button"
                tabIndex={isChatLoading ? -1 : 0}
                className={`more-button action-button${isChatLoading ? " disabled" : ""}`}
                title="More options"
                aria-label="More options"
                aria-expanded={isChatOptionMenu}
                aria-haspopup="true"
                aria-disabled={isChatLoading}
              >
                <i className="fas fa-ellipsis-v"></i>
              </div>
              {isChatOptionMenu && (
                <div className="chat-option-menu">
                  <ul>
                    {isMobile && (
                      <li
                        onClick={openSharedMedia}
                        onKeyDown={(e) => {
                          if (e.key === "Enter" || e.key === " ") {
                            e.preventDefault();
                            openSharedMedia();
                          }
                        }}
                        tabIndex={0}
                      >
                        <i
                          className="fas fa-images"
                          style={{ marginRight: "8px" }}
                        ></i>
                        Shared media
                      </li>
                    )}
                    <li
                      onClick={handleChatSettingsClick}
                      onKeyDown={(e) => {
                        if (e.key === "Enter" || e.key === " ") {
                          e.preventDefault();
                          handleChatSettingsClick();
                        }
                      }}
                      tabIndex={0}
                    >
                      <i
                        className="fas fa-palette"
                        style={{ marginRight: "8px" }}
                      ></i>
                      Chat appearance
                    </li>
                    <li
                      onClick={handleChatInfoClick}
                      onKeyDown={(e) => {
                        if (e.key === "Enter" || e.key === " ") {
                          e.preventDefault();
                          handleChatInfoClick();
                        }
                      }}
                      tabIndex={0}
                    >
                      <i
                        className="fas fa-info-circle"
                        style={{ marginRight: "8px" }}
                      ></i>
                      Info
                    </li>
                    <li
                      onClick={handleViewProfile}
                      onKeyDown={(e) => {
                        if (e.key === "Enter" || e.key === " ") {
                          e.preventDefault();
                          handleViewProfile();
                        }
                      }}
                      tabIndex={0}
                    >
                      <i
                        className="fas fa-user"
                        style={{ marginRight: "8px" }}
                      ></i>
                      View Profile
                    </li>
                    {isMobile && (
                      <li
                        onClick={handleBumpBtnClick}
                        onKeyDown={(e) => {
                          if (e.key === "Enter" || e.key === " ") {
                            e.preventDefault();
                            handleBumpBtnClick();
                          }
                        }}
                        tabIndex={0}
                      >
                        <i
                          className="fas fa-record-vinyl"
                          style={{ marginRight: "8px" }}
                        ></i>
                        Bump
                      </li>
                    )}
                    {isMobile && (
                      <li
                        onClick={handleOpenStickyChat}
                        onKeyDown={(e) => {
                          if (e.key === "Enter" || e.key === " ") {
                            e.preventDefault();
                            handleOpenStickyChat();
                          }
                        }}
                        tabIndex={0}
                      >
                        <i
                          className="fas fa-comment-dots"
                          style={{ marginRight: "8px" }}
                        ></i>
                        Sticky Chat
                      </li>
                    )}
                    {!isBlocked && (
                      <li
                        onClick={handleShareScreen}
                        onKeyDown={(e) => {
                          if (e.key === "Enter" || e.key === " ") {
                            e.preventDefault();
                            handleShareScreen();
                          }
                        }}
                        tabIndex={0}
                        title={
                          canShareScreen()
                            ? "Share your screen in a call"
                            : "Screen sharing isn't available in this browser"
                        }
                        aria-disabled={!canShareScreen()}
                        style={canShareScreen() ? undefined : { opacity: 0.55 }}
                      >
                        <i
                          className="fas fa-desktop"
                          style={{ marginRight: "8px" }}
                        ></i>
                        Share screen
                      </li>
                    )}
                    {!isBlocked && (
                      <li
                        onClick={handleRequestScreenShare}
                        onKeyDown={(e) => {
                          if (e.key === "Enter" || e.key === " ") {
                            e.preventDefault();
                            handleRequestScreenShare();
                          }
                        }}
                        tabIndex={0}
                      >
                        <i
                          className="fas fa-chalkboard"
                          style={{ marginRight: "8px" }}
                        ></i>
                        Request screen share
                      </li>
                    )}
                    {isBlocked ? (
                      <li
                        onClick={handleUnBlockUser}
                        onKeyDown={(e) => {
                          if (e.key === "Enter" || e.key === " ") {
                            e.preventDefault();
                            handleUnBlockUser();
                          }
                        }}
                        tabIndex={0}
                        aria-disabled={isBlocking}
                      >
                        <i
                          className="fas fa-unlock"
                          style={{ marginRight: "8px" }}
                        ></i>
                        Unblock {connectProfile.user.firstName}
                      </li>
                    ) : (
                      <li
                        onClick={handleBlockUser}
                        onKeyDown={(e) => {
                          if (e.key === "Enter" || e.key === " ") {
                            e.preventDefault();
                            handleBlockUser();
                          }
                        }}
                        tabIndex={0}
                        aria-disabled={isBlocking}
                      >
                        <i
                          className="fas fa-ban"
                          style={{ marginRight: "8px" }}
                        ></i>
                        Block {connectProfile.user.firstName}
                      </li>
                    )}
                    <li
                      onClick={() => {
                        setIsChatOptionMenu(false);
                        setIsReportModal(true);
                      }}
                      onKeyDown={(e) => {
                        if (e.key === "Enter" || e.key === " ") {
                          e.preventDefault();
                          setIsChatOptionMenu(false);
                          setIsReportModal(true);
                        }
                      }}
                      tabIndex={0}
                    >
                      <i
                        className="fas fa-flag"
                        style={{ marginRight: "8px" }}
                      ></i>
                      Report {connectProfile.user.firstName}
                    </li>
                    <li
                      className="danger"
                      onClick={handleDeleteConversation}
                      onKeyDown={(e) => {
                        if (e.key === "Enter" || e.key === " ") {
                          e.preventDefault();
                          handleDeleteConversation();
                        }
                      }}
                      tabIndex={0}
                      aria-disabled={isDeletingConversation}
                      style={{ color: "#e53935" }}
                    >
                      <i
                        className={
                          isDeletingConversation
                            ? "fas fa-spinner fa-spin"
                            : "fas fa-trash"
                        }
                        style={{ marginRight: "8px" }}
                      ></i>
                      Delete conversation
                    </li>
                  </ul>
                </div>
              )}
            </div>
            {!isMobile && (
              <div
                onClick={isChatLoading ? undefined : handleOpenStickyChat}
                onKeyDown={
                  isChatLoading
                    ? undefined
                    : (e) => {
                        if (e.key === "Enter" || e.key === " ") {
                          e.preventDefault();
                          handleOpenStickyChat();
                        }
                      }
                }
                role="button"
                tabIndex={isChatLoading ? -1 : 0}
                className={`sticky-chat-button action-button${isChatLoading ? " disabled" : ""}`}
                title="Open Sticky Chat"
                aria-label="Open sticky chat"
                aria-disabled={isChatLoading}
              >
                <i className="fas fa-comment-dots"></i>
              </div>
            )}
          </div>
        </div>
      </div>

      <div className="chat-header-modals">
        <ModalContainer
          title="Video Call"
          style={
            isFullscreen
              ? {}
              : {
                  height: "auto",
                }
          }
          isOpen={(isVideoCalling || callAccepted) && !isMinimized}
          onRequestClose={closeVideoCall}
          id="videoCallModal"
          isFullscreen={isFullscreen}
        >
          <div
            className={`${callAccepted ? "call-accepted" : ""} ${isFullscreen ? "fullscreen-content" : ""}`}
            style={{ padding: 0 }}
          >
            {
              <h2 className="text-center vc-modal-heading">
                Video Call - {connectProfile && connectProfile.fullName}
                {callAccepted ? ` • ${formatDuration(callDuration)}` : ""}
              </h2>
            }
            {!isFullscreen && (
              <p className="fs-4 text-center">
                {!callAccepted &&
                  (incomingCall ? (
                    <>{incomingCall.name || "Someone"} is calling you</>
                  ) : (
                    <>
                      Calling {connectProfile && connectProfile.fullName}
                      {outgoingCallStatus ? ` • ${outgoingCallStatus}` : ""}
                    </>
                  ))}
              </p>
            )}
            <div
              className={`video-call-container ${isMobile ? "mobile" : ""}`}
              style={{
                width: "100%",
                height: "400px",
                position: "relative",
                overflow: "hidden",
              }}
            >
              <div
                ref={userVideo}
                className={`receive-connects-video ${filterConnectVideo}`}
                style={{
                  width: "100%",
                  height: "100%",
                  minHeight: "400px",
                  display: callAccepted ? "block" : "none",
                  background: "#000",
                  border: filterConnectVideo ? "3px solid #06ACCE" : "none", // Green border when filter is active
                  objectFit: "contain",
                }}
                data-video-type="connect-remote-video"
              />
              <div
                ref={myVideo}
                className={`receive-my-video ${filterMyVideo}`}
                style={{
                  width: "150px",
                  height: "100px",
                  position: "absolute",
                  bottom: "10px",
                  right: "10px",
                  background: "#222",
                  display: isVideoCalling || incomingCall ? "block" : "none",
                  borderRadius: "8px",
                  zIndex: 10,
                  border: "2px solid gray", // Match VideoCall border style
                  objectFit: "contain",
                }}
                data-video-type="my-local-video"
              />
            </div>
            <div
              className="call-buttons"
              style={
                isMobile
                  ? {
                      display: "flex",
                      gap: "10px",
                      justifyContent: "space-between",
                      alignItems: "center",
                      background: "rgba(26,35,38,0.6)",
                      backdropFilter: "blur(8px)",
                      border: "1px solid rgba(255,255,255,0.1)",
                      borderRadius: "16px",
                      padding: "10px 12px",
                      marginTop: "12px",
                    }
                  : {}
              }
            >
              <button
                onClick={handleLeaveCall.bind(this)}
                ref={callEndBtn}
                className="call-button-ends call-button bg-danger"
                style={mobileActionButtonStyle}
              >
                <i className="fa fa-phone" style={{ color: "white" }}></i>
              </button>
              {!callAccepted && incomingCall && (
                <button
                  onClick={() => answerCall(incomingCall)}
                  className="call-button-receive call-button bg-success"
                  style={mobileActionButtonStyle}
                >
                  <i
                    className="fa fa-phone-volume"
                    style={{ color: "white" }}
                  ></i>
                </button>
              )}
              {callAccepted && (
                <>
                  <button
                    onClick={handleMicrophoneClick.bind(this)}
                    className="call-button-microphone call-button"
                    style={mobileActionButtonStyle}
                  >
                    {isMicrophone ? (
                      <i
                        className="fa fa-microphone"
                        style={{ color: "white" }}
                      ></i>
                    ) : (
                      <i
                        className="fa fa-microphone-slash"
                        style={{ color: "white" }}
                      ></i>
                    )}
                  </button>
                  {
                    <button
                      onClick={handleCameraToggle}
                      className="call-button-camera call-button"
                      style={mobileActionButtonStyle}
                    >
                      {isCameraOn ? (
                        <i className="fa fa-video" style={{ color: "white" }} />
                      ) : (
                        <i
                          className="fa fa-video-slash"
                          style={{ color: "white" }}
                        />
                      )}
                    </button>
                  }

                  <button
                    onClick={toggleVideoFilter}
                    className={`call-button-filter call-button ${filterMyVideo ? "active" : ""}`}
                    title={
                      filterMyVideo
                        ? `Filter: ${filterMyVideo.replace("video-vivid-", "").replace("filter", "vivid")}`
                        : "No filter"
                    }
                    style={mobileActionButtonStyle}
                  >
                    <svg
                      xmlns="http://www.w3.org/2000/svg"
                      width="24"
                      height="24"
                      fill="none"
                      stroke="white"
                      strokeWidth="2"
                      strokeLinecap="round"
                      strokeLinejoin="round"
                      viewBox="0 0 24 24"
                    >
                      <polygon points="22 3 2 3 10 12.46 10 19 14 21 14 12.46 22 3" />
                    </svg>
                  </button>
                  {!isMobile && (
                    <>
                      <button
                        onClick={toggleFullscreen}
                        className="call-button-fullscreen call-button"
                      >
                        {isFullscreen ? (
                          <svg
                            xmlns="http://www.w3.org/2000/svg"
                            width="24"
                            height="24"
                            fill="none"
                            stroke="white"
                            strokeWidth="2"
                            strokeLinecap="round"
                            strokeLinejoin="round"
                            viewBox="0 0 24 24"
                          >
                            <path d="M8 3v3a2 2 0 0 1-2 2H3" />
                            <path d="M21 8h-3a2 2 0 0 1-2-2V3" />
                            <path d="M3 16h3a2 2 0 0 1 2 2v3" />
                            <path d="M16 21v-3a2 2 0 0 1 2-2h3" />
                          </svg>
                        ) : (
                          <svg
                            xmlns="http://www.w3.org/2000/svg"
                            width="24"
                            height="24"
                            fill="none"
                            stroke="white"
                            strokeWidth="2"
                            strokeLinecap="round"
                            strokeLinejoin="round"
                            viewBox="0 0 24 24"
                          >
                            <path d="M3 7V3a2 2 0 0 1 2-2h4" />
                            <path d="M17 3h4a2 2 0 0 1 2 2v4" />
                            <path d="M21 17v4a2 2 0 0 1-2 2h-4" />
                            <path d="M7 21H3a2 2 0 0 1-2-2v-4" />
                          </svg>
                        )}
                      </button>
                      <button
                        onClick={minimizeVideoCall}
                        className="call-button-minimize call-button"
                        title="Minimize"
                      >
                        <svg
                          xmlns="http://www.w3.org/2000/svg"
                          width="24"
                          height="24"
                          fill="none"
                          stroke="white"
                          strokeWidth="2"
                          strokeLinecap="round"
                          strokeLinejoin="round"
                          viewBox="0 0 24 24"
                        >
                          <path d="M6 9l6 6 6-6" />
                        </svg>
                      </button>
                    </>
                  )}
                </>
              )}
            </div>
          </div>
        </ModalContainer>

        {settings.isShareEmotion === true && (
          <video
            style={{ display: "none" }}
            ref={cameraVideoRef}
            autoPlay
            muted
            playsInline
            width="600"
            height="400"
          />
        )}

        {/* Always render audio element to avoid autoplay issues when tab is not focused */}
        <audio
          ref={callingBeepAudio}
          loop
          preload="auto"
          style={{ display: "none" }}
        >
          <track kind="captions" />
        </audio>

        {/* User Info Modal */}
        {isUserInfoModalOpen && (
        <ModalContainer
          title="User Information"
          isOpen
          onRequestClose={() => setIsUserInfoModalOpen(false)}
          id="userInfoModal"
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
                    {(isConnectActive ?? connectProfile?.isActive) && (
                      <span className="user-info-status-badge active"></span>
                    )}
                  </div>
                  <h2 className="user-info-name">{getUserName()}</h2>
                  {(isConnectActive ?? connectProfile?.isActive) ? (
                    <span className="user-info-status-text active">Online</span>
                  ) : (
                    <span className="user-info-status-text">Offline</span>
                  )}
                </div>

                <div className="user-info-cards">
                  <div className="user-info-card user-info-card--map">
                    <div className="user-info-card-row">
                      <div className="user-info-card-icon location">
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
                          <path d="M21 10c0 7-9 13-9 13s-9-6-9-13a9 9 0 0 1 18 0z"></path>
                          <circle cx="12" cy="10" r="3"></circle>
                        </svg>
                      </div>
                      <div className="user-info-card-content">
                        <h3 className="user-info-card-label">
                          {connectLocation ||
                          userInfoData?.lastLocation ||
                          connectProfile?.lastLocation
                            ? "Current Location"
                            : "Last Location"}
                        </h3>
                        <p className="user-info-card-value">
                          {getUserLocation()}
                        </p>
                        {(connectLocation ||
                          userInfoData?.lastLocation ||
                          connectProfile?.lastLocation) && (
                          <button
                            type="button"
                            className="user-info-maps-btn"
                            onClick={() => {
                              const loc =
                                connectLocation ||
                                userInfoData?.lastLocation ||
                                connectProfile?.lastLocation;
                              if (loc) {
                                window.open(
                                  `https://www.google.com/maps?q=${loc.latitude},${loc.longitude}`,
                                  "_blank",
                                );
                              }
                            }}
                          >
                            Open in Maps
                          </button>
                        )}
                      </div>
                    </div>
                    {(connectLocation ||
                      userInfoData?.lastLocation ||
                      connectProfile?.lastLocation) && (
                      <LocationMap
                        latitude={
                          connectLocation?.latitude ||
                          userInfoData?.lastLocation?.latitude ||
                          connectProfile?.lastLocation?.latitude
                        }
                        longitude={
                          connectLocation?.longitude ||
                          userInfoData?.lastLocation?.longitude ||
                          connectProfile?.lastLocation?.longitude
                        }
                        userName={getUserName()}
                        isLoading={mapLoading}
                      />
                    )}
                  </div>

                  {/* Last Active Card */}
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

                  {/* Emotion Card */}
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

                  {/* Last Action Card */}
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
                    connectId={currentConnectId}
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
                  handleViewProfile();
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

        {isReportModal && (connectId || connectProfile?._id) && (
          <ReportModal
            isOpen={isReportModal}
            onRequestClose={() => setIsReportModal(false)}
            type="profile"
            targetId={connectId || connectProfile._id}
            targetLabel={
              connectProfile?.user
                ? `${connectProfile.user.firstName || ""} ${connectProfile.user.surname || ""}`.trim()
                : "this profile"
            }
          />
        )}

        <ChatSettingsModal
          isOpen={isChatSettingsOpen}
          onRequestClose={() => setIsChatSettingsOpen(false)}
          connectId={connectId || routeConnectId || connectProfile?._id}
          connectProfile={connectProfile}
        />

        {isMobile && location.state?.sharedMedia && connectId && (
          <SharedMediaPhone
            key={connectId}
            connectId={connectId}
            connectName={displayName}
            myId={profileId}
          />
        )}

      </div>
    </>
  );
};

export default ChatHeader;
