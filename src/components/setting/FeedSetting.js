import React, { useCallback, useEffect, useRef, useState } from 'react';
import api from '../../api/api';
import { sizedImage } from '../../utils/imageUrl';
import { showErrorToast } from '../../utils/toastUtils';
import { ChoiceRow, SettingCard, SettingRow } from './settingUi';

// Settings > Feed: how the home feed is ordered and what it knows about you.
// Everything here saves the moment it changes (POST /feed/preferences).

const SAVED_NOTE_MS = 2000;
const FAILED = "That didn't save. Check your connection and try again.";

const ORDER_OPTIONS = [
    { value: 'ranked', label: 'Best for you', icon: 'fa-magic' },
    { value: 'recent', label: 'Newest first', icon: 'fa-clock' },
];

const untilDate = (value) => {
    const date = new Date(value);
    return Number.isNaN(date.getTime())
        ? ''
        : date.toLocaleDateString(undefined, { day: 'numeric', month: 'short' });
};

const FeedSetting = () => {
    const [prefs, setPrefs] = useState(null);
    const [failed, setFailed] = useState(false);
    const [status, setStatus] = useState({});
    const [busy, setBusy] = useState('');
    const aliveRef = useRef(true);
    const timersRef = useRef({});
    // The newest topic choice wins when taps come faster than the answers.
    const topicsTicketRef = useRef(0);

    const mark = useCallback((key, value) => {
        if (!aliveRef.current) return;
        setStatus((prev) => ({ ...prev, [key]: value }));
        clearTimeout(timersRef.current[key]);
        if (value === 'saved') timersRef.current[key] = setTimeout(() => mark(key, ''), SAVED_NOTE_MS);
    }, []);

    const load = useCallback(async () => {
        setFailed(false);
        try {
            const { data } = await api.get('/feed/preferences');
            if (aliveRef.current) setPrefs(data);
        } catch (error) {
            if (aliveRef.current) setFailed(true);
        }
    }, []);

    useEffect(() => {
        aliveRef.current = true;
        const timers = timersRef.current;
        load();
        return () => {
            aliveRef.current = false;
            Object.values(timers).forEach(clearTimeout);
        };
    }, [load]);

    // Shows `optimistic` at once, then what the server holds; on failure the
    // old values come back with a message.
    const save = useCallback(async (key, body, optimistic) => {
        const before = prefs;
        setPrefs((prev) => ({ ...prev, ...optimistic }));
        mark(key, 'saving');
        try {
            const { data } = await api.post('/feed/preferences', body);
            if (!aliveRef.current) return true;
            setPrefs(data);
            mark(key, 'saved');
            return true;
        } catch (error) {
            if (!aliveRef.current) return false;
            setPrefs(before);
            mark(key, '');
            showErrorToast(error?.response?.data?.message || FAILED);
            return false;
        }
    }, [mark, prefs]);

    const toggleTopic = useCallback(async (key) => {
        const picked = prefs.picked.includes(key) ? prefs.picked.filter((item) => item !== key) : [...prefs.picked, key];
        const before = prefs;
        const ticket = (topicsTicketRef.current += 1);
        setPrefs((prev) => ({ ...prev, picked }));
        mark('topics', 'saving');
        try {
            const { data } = await api.post('/feed/preferences', { topics: picked });
            if (!aliveRef.current || ticket !== topicsTicketRef.current) return;
            setPrefs(data);
            mark('topics', 'saved');
        } catch (error) {
            if (!aliveRef.current || ticket !== topicsTicketRef.current) return;
            setPrefs(before);
            mark('topics', '');
            showErrorToast(error?.response?.data?.message || FAILED);
        }
    }, [mark, prefs]);

    const unsnooze = useCallback(async (person) => {
        setBusy(person._id);
        try {
            await api.post('/feed/feedback', { action: 'unsnooze', authorId: person._id });
            if (aliveRef.current) setPrefs((prev) => ({ ...prev, snoozed: prev.snoozed.filter((item) => item._id !== person._id) }));
        } catch (error) {
            showErrorToast(error?.response?.data?.message || FAILED);
        } finally {
            if (aliveRef.current) setBusy('');
        }
    }, []);

    if (!prefs) {
        return (
            <SettingCard>
                {failed ? (
                    <div className="set-row">
                        <p className="set-message" role="alert">Could not load your feed settings.</p>
                        <button type="button" className="set-btn" onClick={load}>Try again</button>
                    </div>
                ) : (
                    <p className="set-message" role="status">Loading…</p>
                )}
            </SettingCard>
        );
    }

    const learned = prefs.learned || [];
    const hiddenCount = prefs.hiddenCount || 0;

    return (
        <>
            <SettingCard>
                <ChoiceRow
                    id="feedOrder"
                    label="Show posts"
                    tip="Best for you puts first the people you are close to, the topics you like and what is new. Newest first is plain time order. Videos follow the same choice."
                    value={prefs.order}
                    status={status.order || ''}
                    options={ORDER_OPTIONS}
                    onChange={(order) => order !== prefs.order && save('order', { order }, { order })}
                />
            </SettingCard>

            <SettingCard title="Topics you like">
                <SettingRow
                    inputId="feedTopics"
                    label="Pick any you like"
                    tip="Posts and videos about the topics you pick come up more often. You still see posts from your connects about anything."
                    status={status.topics || ''}
                    plain
                    stacked
                >
                    <div className="set-chips" role="group" aria-labelledby="feedTopics-label">
                        {prefs.topics.map((topic) => {
                            const on = prefs.picked.includes(topic.key);
                            return (
                                <button
                                    key={topic.key}
                                    type="button"
                                    className={`set-chip${on ? ' active' : ''}`}
                                    aria-pressed={on}
                                    onClick={() => toggleTopic(topic.key)}
                                >
                                    {on ? <i className="fas fa-check" aria-hidden="true"></i> : null}
                                    {topic.label}
                                </button>
                            );
                        })}
                    </div>
                </SettingRow>
                {learned.length ? (
                    <p className="set-message">
                        From what you react to, your feed also thinks you like: {learned.map((topic) => topic.label).join(', ')}.
                    </p>
                ) : null}
            </SettingCard>

            <SettingCard id="snoozedCard" title="Snoozed people">
                {prefs.snoozed.length ? (
                    <ul className="set-people">
                        {prefs.snoozed.map((person) => (
                            <li key={person._id}>
                                {person.profilePic ? (
                                    <img src={sizedImage(person.profilePic, 40)} alt="" />
                                ) : (
                                    <span className="set-person-blank" aria-hidden="true"><i className="fas fa-user"></i></span>
                                )}
                                <span className="set-person-text">
                                    {person.fullName}
                                    <small>Back in your feed on {untilDate(person.until)}</small>
                                </span>
                                <button type="button" className="set-btn" disabled={busy === person._id} onClick={() => unsnooze(person)}>
                                    Show again
                                </button>
                            </li>
                        ))}
                    </ul>
                ) : (
                    <p className="set-message">
                        Nobody is snoozed. To take a break from someone, open the three dots on one of their posts and choose Snooze.
                    </p>
                )}
            </SettingCard>

            <SettingCard title="Hidden posts">
                <SettingRow
                    inputId="feedHidden"
                    label={hiddenCount ? `${hiddenCount} hidden ${hiddenCount === 1 ? 'post' : 'posts'}` : 'No hidden posts'}
                    tip="Posts and videos you hid with Show fewer like this. Showing them again also stops them counting against their topics."
                    status={status.hidden || ''}
                    plain
                >
                    <button
                        type="button"
                        className="set-btn"
                        id="feedHidden"
                        disabled={!hiddenCount}
                        onClick={() => save('hidden', { showHidden: true }, { hiddenCount: 0 })}
                    >
                        Show them again
                    </button>
                </SettingRow>
            </SettingCard>
        </>
    );
};

export default FeedSetting;
