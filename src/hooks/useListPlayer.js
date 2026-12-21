import React, { useCallback, useEffect, useRef, useState } from 'react';
import { fetchDriveChatFile } from '../utils/privateChatFiles';

const IDLE = { key: null, status: 'idle', time: 0, duration: 0 };

/**
 * Plays the voice messages and music in a list, one at a time. Render `element`
 * once; `key` and `status` (idle, loading, playing, paused, failed) say which
 * item is on.
 */
const useListPlayer = () => {
    const audioRef = useRef(null);
    const objectUrl = useRef('');
    const wanted = useRef(null);
    const [state, setState] = useState(IDLE);

    const release = () => {
        if (objectUrl.current) URL.revokeObjectURL(objectUrl.current);
        objectUrl.current = '';
    };

    useEffect(() => () => {
        wanted.current = null;
        release();
    }, []);

    const update = (changes) => setState((now) => (now.key ? { ...now, ...changes } : now));

    const play = async (key) => {
        try {
            await audioRef.current.play();
        } catch (error) {
            if (wanted.current !== key || error?.name === 'AbortError') return;
            // The browser wants another tap first: show it as paused, ready to go
            update({ status: error?.name === 'NotAllowedError' ? 'paused' : 'failed' });
        }
    };

    const start = async (item) => {
        const audio = audioRef.current;
        audio.pause();
        wanted.current = item.key;
        setState({ ...IDLE, key: item.key, status: 'loading' });
        let src = item.url;
        if (item.isPrivate) {
            try {
                const { data } = await fetchDriveChatFile(item.url);
                if (wanted.current !== item.key) return;
                src = URL.createObjectURL(data);
            } catch {
                if (wanted.current === item.key) update({ status: 'failed' });
                return;
            }
        }
        release();
        if (item.isPrivate) objectUrl.current = src;
        audio.src = src;
        play(item.key);
    };

    const toggle = (item) => {
        const status = state.key === item.key ? state.status : 'idle';
        if (status === 'playing') audioRef.current.pause();
        else if (status === 'paused') play(item.key);
        else if (status !== 'loading') start(item);
    };

    const stop = useCallback(() => {
        wanted.current = null;
        audioRef.current?.pause();
        setState(IDLE);
    }, []);

    const element = (
        // eslint-disable-next-line jsx-a11y/media-has-caption
        <audio
            ref={audioRef}
            preload="none"
            onPlaying={() => update({ status: 'playing' })}
            onPause={() => setState((now) => (now.status === 'playing' ? { ...now, status: 'paused' } : now))}
            onEnded={stop}
            onError={() => update({ status: 'failed' })}
            onTimeUpdate={(e) => update({ time: e.target.currentTime })}
            onDurationChange={(e) => update({
                duration: Number.isFinite(e.target.duration) ? e.target.duration : 0,
            })}
        />
    );

    return { ...state, toggle, stop, element };
};

export default useListPlayer;
