import React, { useCallback, useEffect, useRef, useState } from 'react';
import { useSelector } from 'react-redux';
import api from '../../api/api';
import webNotificationService from '../../services/webNotificationService';
import {
    describeMediaError,
    queryPermission,
    requestMediaAccess,
    watchPermission,
} from '../../utils/mediaPermissions';
import { showErrorToast, showSuccessToast } from '../../utils/toastUtils';
import './PermissionsSetting.css';

// Settings → Permissions: what Connect may use in this browser, a way to ask
// for each, a live microphone / camera test, and how to unblock one.

const PERMISSIONS = [
    {
        id: 'microphone',
        icon: 'fa-microphone',
        title: 'Microphone',
        purpose: 'Audio and video calls, voice messages, voice typing and live voice.',
    },
    {
        id: 'camera',
        icon: 'fa-video',
        title: 'Camera',
        purpose: 'Video calls, photos and videos from the camera, face login.',
    },
    {
        id: 'notifications',
        icon: 'fa-bell',
        title: 'Notifications',
        purpose: 'Incoming calls and new messages while Connect is in the background.',
    },
    {
        id: 'geolocation',
        icon: 'fa-location-arrow',
        title: 'Location',
        purpose: 'Sharing your location in chats and nearby features.',
    },
];

const STATUS = {
    granted: { label: 'Allowed', tone: 'ok' },
    denied: { label: 'Blocked', tone: 'bad' },
    prompt: { label: 'Not asked yet', tone: 'idle' },
    unknown: { label: 'Not checked', tone: 'idle' },
    unsupported: { label: 'Not available', tone: 'off' },
};

const browserName = () => {
    const ua = navigator.userAgent || '';
    if (/Edg\//.test(ua)) return 'edge';
    if (/OPR\/|Opera/.test(ua)) return 'opera';
    if (/Firefox\//.test(ua)) return 'firefox';
    if (/iPhone|iPad|iPod/.test(ua) || (/Macintosh/.test(ua) && navigator.maxTouchPoints > 1)) return 'ios';
    if (/Safari\//.test(ua) && !/Chrome\//.test(ua)) return 'safari';
    return 'chrome';
};

const unblockSteps = (id) => {
    const name = { microphone: 'Microphone', camera: 'Camera', notifications: 'Notifications', geolocation: 'Location' }[id];
    switch (browserName()) {
        case 'firefox':
            return [`Click the permissions icon left of the address bar.`, `Next to ${name}, remove "Blocked" (×).`, 'Reload Connect and allow it when asked.'];
        case 'safari':
            return ['Safari menu → Settings → Websites.', `Choose ${name} on the left.`, `Set ${window.location.hostname} to Allow, then reload Connect.`];
        case 'ios':
            return [`Open the Settings app → Apps → Safari → ${name} (or Settings → Safari).`, 'Set it to Allow or Ask.', 'Reopen Connect and try again.'];
        default:
            return ['Click the lock or settings icon left of the address bar.', 'Open Site settings (or "Permissions for this site").', `Set ${name} to Allow, then reload Connect.`];
    }
};

const SYSTEM_STEPS = {
    microphone: [
        'Windows: Settings → Privacy & security → Microphone → turn on "Let desktop apps access your microphone" (and your browser).',
        'Mac: System Settings → Privacy & Security → Microphone → turn on your browser.',
    ],
    camera: [
        'Windows: Settings → Privacy & security → Camera → turn on "Let desktop apps access your camera" (and your browser).',
        'Mac: System Settings → Privacy & Security → Camera → turn on your browser.',
    ],
};

const stopStream = (stream) => stream?.getTracks?.().forEach((track) => track.stop());

// Live microphone level and device choice; proves the microphone works.
const MicTest = ({ onProblem }) => {
    const [devices, setDevices] = useState([]);
    const [deviceId, setDeviceId] = useState('');
    const [level, setLevel] = useState(0);
    const [running, setRunning] = useState(false);
    const streamRef = useRef(null);
    const contextRef = useRef(null);
    const frameRef = useRef(0);

    const stop = useCallback(() => {
        cancelAnimationFrame(frameRef.current);
        stopStream(streamRef.current);
        streamRef.current = null;
        contextRef.current?.close?.().catch(() => {});
        contextRef.current = null;
        setRunning(false);
        setLevel(0);
    }, []);

    const start = useCallback(async (id) => {
        stop();
        try {
            const stream = await navigator.mediaDevices.getUserMedia({
                audio: id ? { deviceId: { exact: id } } : true,
            });
            streamRef.current = stream;
            const AudioCtx = window.AudioContext || window.webkitAudioContext;
            const context = new AudioCtx();
            contextRef.current = context;
            const analyser = context.createAnalyser();
            analyser.fftSize = 512;
            context.createMediaStreamSource(stream).connect(analyser);
            const data = new Uint8Array(analyser.fftSize);
            const tick = () => {
                analyser.getByteTimeDomainData(data);
                let sum = 0;
                for (let i = 0; i < data.length; i += 1) {
                    const v = (data[i] - 128) / 128;
                    sum += v * v;
                }
                setLevel(Math.min(1, Math.sqrt(sum / data.length) * 4));
                frameRef.current = requestAnimationFrame(tick);
            };
            tick();
            setRunning(true);
            const list = (await navigator.mediaDevices.enumerateDevices()).filter((d) => d.kind === 'audioinput');
            setDevices(list);
            setDeviceId(stream.getAudioTracks()[0]?.getSettings?.().deviceId || id || '');
        } catch (error) {
            stop();
            onProblem(describeMediaError(error, 'microphone'));
        }
    }, [onProblem, stop]);

    useEffect(() => stop, [stop]);

    return (
        <div className="perm-test">
            {running ? (
                <>
                    <div className="perm-meter" aria-label="Microphone level">
                        <span style={{ width: `${Math.round(level * 100)}%` }} />
                    </div>
                    <p className="perm-test-hint">Speak: the bar should move.</p>
                    {devices.length > 1 ? (
                        <select className="form-select" value={deviceId} onChange={(e) => start(e.target.value)} aria-label="Microphone to use">
                            {devices.map((d, i) => (
                                <option key={d.deviceId || i} value={d.deviceId}>{d.label || `Microphone ${i + 1}`}</option>
                            ))}
                        </select>
                    ) : null}
                    <button type="button" className="btn btn-secondary" onClick={stop}>Stop test</button>
                </>
            ) : (
                <button type="button" className="btn btn-secondary" onClick={() => start('')}>Test microphone</button>
            )}
        </div>
    );
};

const CameraTest = ({ onProblem }) => {
    const [running, setRunning] = useState(false);
    const videoRef = useRef(null);
    const streamRef = useRef(null);

    const stop = useCallback(() => {
        stopStream(streamRef.current);
        streamRef.current = null;
        if (videoRef.current) videoRef.current.srcObject = null;
        setRunning(false);
    }, []);

    const start = async () => {
        stop();
        try {
            const stream = await navigator.mediaDevices.getUserMedia({ video: true });
            streamRef.current = stream;
            setRunning(true);
            requestAnimationFrame(() => {
                if (videoRef.current) videoRef.current.srcObject = stream;
            });
        } catch (error) {
            stop();
            onProblem(describeMediaError(error, 'camera'));
        }
    };

    useEffect(() => stop, [stop]);

    return (
        <div className="perm-test">
            {running ? (
                <>
                    <video ref={videoRef} className="perm-camera-preview" autoPlay playsInline muted />
                    <button type="button" className="btn btn-secondary" onClick={stop}>Stop test</button>
                </>
            ) : (
                <button type="button" className="btn btn-secondary" onClick={start}>Test camera</button>
            )}
        </div>
    );
};

const PermissionsSetting = () => {
    const profileId = useSelector((state) => state.profile?._id);
    const [states, setStates] = useState({});
    const [problems, setProblems] = useState({});
    const [busy, setBusy] = useState('');
    // Firefox can't report microphone/camera state: remember a successful ask.
    const [confirmed, setConfirmed] = useState({});

    const refresh = useCallback(async () => {
        const entries = await Promise.all(PERMISSIONS.map(async (p) => [p.id, await queryPermission(p.id)]));
        setStates(Object.fromEntries(entries));
    }, []);

    useEffect(() => {
        refresh();
        const unwatch = PERMISSIONS.map((p) => watchPermission(p.id, () => refresh()));
        // Changed in the browser's site settings or the OS, then back here.
        const onFocus = () => refresh();
        window.addEventListener('focus', onFocus);
        document.addEventListener('visibilitychange', onFocus);
        return () => {
            unwatch.forEach((fn) => fn());
            window.removeEventListener('focus', onFocus);
            document.removeEventListener('visibilitychange', onFocus);
        };
    }, [refresh]);

    const setProblem = useCallback((id, problem) => {
        setProblems((prev) => ({ ...prev, [id]: problem }));
    }, []);

    const allow = async (id) => {
        setBusy(id);
        setProblem(id, null);
        try {
            if (id === 'microphone' || id === 'camera') {
                const result = await requestMediaAccess(id);
                if (result.ok) {
                    setConfirmed((prev) => ({ ...prev, [id]: true }));
                    showSuccessToast(`${id === 'camera' ? 'Camera' : 'Microphone'} allowed`);
                }
                else setProblem(id, result.problem);
            } else if (id === 'notifications') {
                try {
                    await webNotificationService.enableBackgroundNotifications(profileId, api);
                    showSuccessToast('Notifications are on');
                } catch (error) {
                    // Permission granted but push sign-up failed (e.g. dev build): still useful.
                    if (window.Notification?.permission === 'granted') {
                        showErrorToast(`Notifications allowed, but background alerts could not be set up: ${error?.message || error}`);
                    } else {
                        setProblem(id, { reason: 'blocked', title: 'Notifications are blocked', message: error?.message || 'The browser did not allow notifications.' });
                    }
                }
            } else if (id === 'geolocation') {
                await new Promise((resolve) => {
                    navigator.geolocation.getCurrentPosition(
                        () => { showSuccessToast('Location allowed'); resolve(); },
                        (error) => {
                            setProblem(id, error?.code === 1
                                ? { reason: 'blocked', title: 'Location is blocked', message: 'Connect is not allowed to use your location.' }
                                : { reason: 'unknown', title: 'Location unavailable', message: error?.message || 'Your location could not be found. Turn on location services and try again.' });
                            resolve();
                        },
                        { timeout: 15000 },
                    );
                });
            }
        } finally {
            setBusy('');
            refresh();
        }
    };

    const insecure = typeof window !== 'undefined' && !window.isSecureContext;

    return (
        <div className="profile-setting permissions-setting">
            <div className="setting-field-container">
                <h3>Permissions</h3>
                <p className="setting-section-desc">
                    What Connect may use in this browser. Allow what you need, test your microphone and camera, or see how to unblock one.
                </p>

                {insecure ? (
                    <div className="perm-banner bad">
                        This page is not on a secure (https) address, so the browser will not let Connect use the microphone, camera or notifications here.
                    </div>
                ) : null}

                <ul className="perm-list">
                    {PERMISSIONS.map((p) => {
                        const reported = states[p.id] || 'unknown';
                        const state = reported === 'unknown' && confirmed[p.id] ? 'granted' : reported;
                        const status = STATUS[state] || STATUS.unknown;
                        const problem = problems[p.id];
                        const blocked = state === 'denied' || problem?.reason === 'blocked';
                        const systemBlocked = problem?.reason === 'system-blocked';
                        const canAsk = state === 'prompt' || state === 'unknown';
                        return (
                            <li key={p.id} className="perm-item">
                                <div className="perm-row">
                                    <span className="perm-icon" aria-hidden="true"><i className={`fas ${p.icon}`}></i></span>
                                    <div className="perm-text">
                                        <div className="perm-title">
                                            {p.title}
                                            <span className={`perm-pill ${status.tone}`}>{status.label}</span>
                                        </div>
                                        <div className="perm-purpose">{p.purpose}</div>
                                    </div>
                                    {canAsk && state !== 'unsupported' ? (
                                        <button type="button" className="btn btn-primary perm-action" disabled={busy === p.id} onClick={() => allow(p.id)}>
                                            {busy === p.id ? 'Asking…' : 'Allow'}
                                        </button>
                                    ) : null}
                                </div>

                                {problem && !blocked ? (
                                    <div className={`perm-banner ${problem.reason === 'busy' || problem.reason === 'speech-service' ? 'warn' : 'bad'}`}>
                                        <strong>{problem.title}.</strong> {problem.message}
                                        {systemBlocked && SYSTEM_STEPS[p.id] ? (
                                            <ul>{SYSTEM_STEPS[p.id].map((step) => <li key={step}>{step}</li>)}</ul>
                                        ) : null}
                                    </div>
                                ) : null}

                                {blocked ? (
                                    <div className="perm-banner bad">
                                        <strong>Blocked in this browser.</strong> The browser will not ask again until you allow it:
                                        <ol>{unblockSteps(p.id).map((step) => <li key={step}>{step}</li>)}</ol>
                                        {SYSTEM_STEPS[p.id] ? (
                                            <p className="perm-note">Still blocked after that? Your computer's privacy settings may also block the browser:</p>
                                        ) : null}
                                        {SYSTEM_STEPS[p.id] ? <ul>{SYSTEM_STEPS[p.id].map((step) => <li key={step}>{step}</li>)}</ul> : null}
                                        <button type="button" className="btn btn-secondary" onClick={() => window.location.reload()}>I changed it — reload</button>
                                    </div>
                                ) : null}

                                {state === 'granted' && p.id === 'microphone' ? <MicTest onProblem={(pr) => setProblem('microphone', pr)} /> : null}
                                {state === 'granted' && p.id === 'camera' ? <CameraTest onProblem={(pr) => setProblem('camera', pr)} /> : null}
                                {state === 'unknown' && (p.id === 'microphone' || p.id === 'camera') ? (
                                    <p className="perm-note">This browser can't report this permission; press Allow to check it.</p>
                                ) : null}
                            </li>
                        );
                    })}
                </ul>
            </div>
        </div>
    );
};

export default PermissionsSetting;
