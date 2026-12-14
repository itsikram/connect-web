import React, { useCallback, useEffect, useRef, useState } from 'react';
import { useSelector } from 'react-redux';
import { CONNECT_RINGTONES } from '../../config/notificationSounds';
import { normalizeRingtoneId } from '../../utils/normalizeRingtoneId';
import audioPreloader from '../../utils/audioPreloader';
import { SelectRow, useSettingSaver } from './settingUi';

const PREVIEW_MS = 4000;
const OPTIONS = CONNECT_RINGTONES.map((ringtone) => ({ value: String(ringtone.id), label: ringtone.name }));

// The calling ringtone row, shown on the "Display and sound" page.
const SoundSetting = () => {
    const ringtone = normalizeRingtoneId(useSelector((state) => state.setting.ringtone));
    const { save, statusOf } = useSettingSaver();
    const [isPreviewing, setIsPreviewing] = useState(false);
    const previewAudioRef = useRef(null);
    const previewTimerRef = useRef(null);

    const stopPreview = useCallback(() => {
        clearTimeout(previewTimerRef.current);
        const audio = previewAudioRef.current;
        previewAudioRef.current = null;
        if (audio) {
            try {
                audio.pause();
                audio.currentTime = 0;
            } catch (_) {}
        }
        setIsPreviewing(false);
    }, []);

    const playPreview = useCallback((ringtoneId) => {
        stopPreview();
        const audio = audioPreloader.getRingtone(ringtoneId);
        if (!audio) return;

        audio.loop = false;
        audio.muted = false;
        audio.volume = 1;
        try {
            audio.currentTime = 0;
        } catch (_) {}

        previewAudioRef.current = audio;
        setIsPreviewing(true);
        const stopThis = () => {
            if (previewAudioRef.current === audio) stopPreview();
        };
        audio.addEventListener('ended', stopThis, { once: true });
        audio.play()?.catch?.((error) => {
            console.warn('Ringtone preview failed:', error);
            stopThis();
        });
        previewTimerRef.current = setTimeout(stopThis, PREVIEW_MS);
    }, [stopPreview]);

    useEffect(() => () => stopPreview(), [stopPreview]);

    return (
        <SelectRow
            id="ringTone"
            label="Ringtone"
            tip="Plays when someone calls you. Picking one plays a short sample. To give one person their own ringtone, open your chat with them, then User info, Sounds."
            value={String(ringtone)}
            status={statusOf('ringtone')}
            options={OPTIONS}
            onChange={(value) => {
                const next = normalizeRingtoneId(value);
                save({ ringtone: next });
                playPreview(next);
            }}
        >
            <button
                type="button"
                className="set-icon-btn"
                onClick={() => (isPreviewing ? stopPreview() : playPreview(ringtone))}
                aria-label={isPreviewing ? 'Stop ringtone' : 'Play ringtone'}
            >
                <i className={`fas ${isPreviewing ? 'fa-stop' : 'fa-play'}`} aria-hidden="true"></i>
            </button>
        </SelectRow>
    );
};

export default SoundSetting;
