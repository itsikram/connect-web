import React, { useCallback, useEffect, useRef, useState } from "react";
import { useSelector } from "react-redux";
import useConnectChatSettings from "../../hooks/useConnectChatSettings";
import audioPreloader from "../../utils/audioPreloader";
import { normalizeRingtoneId } from "../../utils/normalizeRingtoneId";
import {
  CONNECT_RINGTONES,
  NOTIFICATION_SOUNDS,
} from "../../config/notificationSounds";
import "./ConnectSoundSettings.css";

const PREVIEW_MS = 4000;

/**
 * Ringtone and message sound for one connection. Shown in the chat's
 * "User information" panel. Choices save straight away (with the chat's
 * theme in Setting.connectChatSettings) and apply to this person only:
 * the web rings / dings here, and the server picks the same sound for
 * phone pushes.
 */
const ConnectSoundSettings = ({ connectId, connectName }) => {
  const { settings, updateSettings } = useConnectChatSettings(connectId);
  const defaultRingtoneId = normalizeRingtoneId(
    useSelector((state) => state.setting?.ringtone),
  );
  const [previewKey, setPreviewKey] = useState(null);
  const [savedKey, setSavedKey] = useState(null);
  const previewRef = useRef({ audio: null, timer: null });
  const savedTimerRef = useRef(null);

  const stopPreview = useCallback(() => {
    const { audio, timer } = previewRef.current;
    if (timer) clearTimeout(timer);
    if (audio) {
      try {
        audio.pause();
        audio.currentTime = 0;
      } catch (_) {}
    }
    previewRef.current = { audio: null, timer: null };
    setPreviewKey(null);
  }, []);

  useEffect(
    () => () => {
      stopPreview();
      if (savedTimerRef.current) clearTimeout(savedTimerRef.current);
    },
    [stopPreview],
  );

  const playPreview = useCallback(
    (key, audio) => {
      stopPreview();
      if (!audio) return;
      audio.loop = false;
      audio.muted = false;
      audio.volume = 1;
      try {
        audio.currentTime = 0;
      } catch (_) {}
      const timer = setTimeout(() => {
        if (previewRef.current.audio === audio) stopPreview();
      }, PREVIEW_MS);
      previewRef.current = { audio, timer };
      setPreviewKey(key);
      audio.addEventListener(
        "ended",
        () => {
          if (previewRef.current.audio === audio) stopPreview();
        },
        { once: true },
      );
      const played = audio.play();
      if (played?.catch) {
        played.catch((error) => {
          console.warn("Sound preview failed:", error);
          if (previewRef.current.audio === audio) stopPreview();
        });
      }
    },
    [stopPreview],
  );

  const flashSaved = useCallback((key) => {
    setSavedKey(key);
    if (savedTimerRef.current) clearTimeout(savedTimerRef.current);
    savedTimerRef.current = setTimeout(() => setSavedKey(null), 1800);
  }, []);

  const pickRingtone = useCallback(
    (ringtone) => {
      updateSettings({ ringtone });
      flashSaved("ringtone");
      const id = ringtone || defaultRingtoneId;
      playPreview(`ringtone-${ringtone || "default"}`, audioPreloader.getRingtone(id));
    },
    [updateSettings, flashSaved, playPreview, defaultRingtoneId],
  );

  const pickMessageSound = useCallback(
    (sound) => {
      const value = sound.id === "default" ? null : sound.id;
      updateSettings({ notificationSound: value });
      flashSaved("message");
      if (sound.src) {
        playPreview(`message-${sound.id}`, audioPreloader.getAudio(sound.src));
      } else {
        stopPreview();
      }
    },
    [updateSettings, flashSaved, playPreview, stopPreview],
  );

  if (!connectId) return null;

  const defaultRingtoneName =
    CONNECT_RINGTONES.find((tone) => tone.id === defaultRingtoneId)?.name ||
    "Default Ringtone";
  const selectedSound = settings.notificationSound || "default";
  const firstName = (connectName || "").split(" ")[0] || "this person";

  return (
    <div className="user-info-card connect-sounds">
      <div className="user-info-card-icon sounds" aria-hidden="true">
        <i className="fas fa-music" />
      </div>
      <div className="user-info-card-content">
        <h3 className="user-info-card-label">Sounds for {firstName}</h3>
        <p className="connect-sounds-hint">
          Only for calls and messages from {firstName}. Tap a sound to hear it.
        </p>

        <div className="connect-sounds-group">
          <div className="connect-sounds-group-head">
            <span>Calling ringtone</span>
            {savedKey === "ringtone" && (
              <small className="connect-sounds-saved">Saved</small>
            )}
          </div>
          <div className="connect-sounds-options" role="radiogroup" aria-label="Calling ringtone">
            <SoundOption
              label="My default"
              sublabel={defaultRingtoneName}
              selected={!settings.ringtone}
              playing={previewKey === "ringtone-default"}
              onPick={() => pickRingtone(null)}
            />
            {CONNECT_RINGTONES.map((tone) => (
              <SoundOption
                key={tone.id}
                label={tone.name}
                selected={settings.ringtone === tone.id}
                playing={previewKey === `ringtone-${tone.id}`}
                onPick={() => pickRingtone(tone.id)}
              />
            ))}
          </div>
        </div>

        <div className="connect-sounds-group">
          <div className="connect-sounds-group-head">
            <span>Message sound</span>
            {savedKey === "message" && (
              <small className="connect-sounds-saved">Saved</small>
            )}
          </div>
          <div className="connect-sounds-options" role="radiogroup" aria-label="Message sound">
            {NOTIFICATION_SOUNDS.map((sound) => (
              <SoundOption
                key={sound.id}
                label={sound.name}
                icon={sound.id === "none" ? "fa-bell-slash" : null}
                selected={selectedSound === sound.id}
                playing={previewKey === `message-${sound.id}`}
                onPick={() => pickMessageSound(sound)}
              />
            ))}
          </div>
        </div>

        {previewKey && (
          <button type="button" className="connect-sounds-stop" onClick={stopPreview}>
            <i className="fas fa-stop" aria-hidden="true" /> Stop preview
          </button>
        )}
      </div>
    </div>
  );
};

const SoundOption = ({ label, sublabel, icon, selected, playing, onPick }) => (
  <button
    type="button"
    role="radio"
    aria-checked={selected}
    className={`connect-sound-option ${selected ? "is-selected" : ""} ${playing ? "is-playing" : ""}`}
    onClick={onPick}
  >
    <i
      className={`fas ${playing ? "fa-volume-up" : icon || (selected ? "fa-check" : "fa-play")}`}
      aria-hidden="true"
    />
    <span className="connect-sound-option-text">
      <span>{label}</span>
      {sublabel && <small>{sublabel}</small>}
    </span>
  </button>
);

export default ConnectSoundSettings;
