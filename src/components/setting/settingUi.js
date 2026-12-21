import React, { useCallback, useEffect, useRef, useState } from 'react';
import { useDispatch, useStore } from 'react-redux';
import api from '../../api/api';
import { loadSettings } from '../../services/actions/settingsActions';
import { showErrorToast } from '../../utils/toastUtils';

// Building blocks shared by every page in Settings. Styles: pages/Settings.css.
//
// Switches and choices save by themselves the moment they change (see
// useSettingSaver); only forms with text to type have a Save button.

const SAVED_NOTE_MS = 2000;

/**
 * The "?" next to a setting. Tap or click keeps the help open, a mouse also
 * shows it on hover, Escape or a tap elsewhere closes it. The text always
 * stays in the page so the setting itself can point to it (aria-describedby).
 */
export const SettingTip = ({ id, label, children }) => {
    const [pinned, setPinned] = useState(false);
    const [hovered, setHovered] = useState(false);
    const rootRef = useRef(null);
    const open = pinned || hovered;

    useEffect(() => {
        if (!open) return undefined;
        const close = () => {
            setPinned(false);
            setHovered(false);
        };
        const onPointerDown = (event) => {
            if (!rootRef.current?.contains(event.target)) close();
        };
        const onKeyDown = (event) => {
            if (event.key === 'Escape') close();
        };
        document.addEventListener('pointerdown', onPointerDown);
        document.addEventListener('keydown', onKeyDown);
        return () => {
            document.removeEventListener('pointerdown', onPointerDown);
            document.removeEventListener('keydown', onKeyDown);
        };
    }, [open]);

    return (
        <span className="set-tip" ref={rootRef}>
            <button
                type="button"
                className="set-tip-btn"
                aria-label={`Help: ${label}`}
                aria-expanded={open}
                aria-controls={id}
                onClick={() => setPinned((prev) => !prev)}
                onPointerEnter={(event) => event.pointerType === 'mouse' && setHovered(true)}
                onPointerLeave={(event) => event.pointerType === 'mouse' && setHovered(false)}
            >
                <span aria-hidden="true">?</span>
            </button>
            <span className="set-tip-bubble" role="tooltip" id={id} hidden={!open}>
                {children}
            </span>
        </span>
    );
};

// A spinner, then a tick. Its space is always kept, so the rows never move
// under the finger; the words are for screen readers.
const SaveNote = ({ status }) => (
    <span className={`set-note${status ? ` ${status}` : ''}`} role="status">
        <span className="set-sr">{status === 'saving' ? 'Saving…' : status === 'saved' ? 'Saved' : ''}</span>
    </span>
);

// `id` is for links to the card (see useSettingTarget.js).
export const SettingCard = ({ id, title, danger, children, className = '' }) => (
    <section id={id} className={`set-card${danger ? ' danger' : ''} ${className}`.trim()}>
        {title ? <h3 className="set-card-title">{title}</h3> : null}
        {children}
    </section>
);

/**
 * One setting. `inputId` ties the label and the help text to the control;
 * `stacked` puts the control under the label instead of beside it; `note` is
 * a value to show under the label.
 */
export const SettingRow = ({ inputId, label, tip, status, note, stacked, plain, children }) => {
    const labelId = `${inputId}-label`;
    return (
        <div className={`set-row${stacked ? ' stacked' : ''}`}>
            <div className={`set-row-head${note ? ' with-note' : ''}`}>
                {plain ? (
                    <span className="set-label" id={labelId}>{label}</span>
                ) : (
                    <label className="set-label" id={labelId} htmlFor={inputId}>{label}</label>
                )}
                {tip ? <SettingTip id={`${inputId}-tip`} label={label}>{tip}</SettingTip> : null}
                {status === undefined ? null : <SaveNote status={status} />}
                {note ? <span className="set-value">{note}</span> : null}
            </div>
            {children ? <div className="set-control">{children}</div> : null}
        </div>
    );
};

export const SwitchRow = ({ id, label, tip, status, checked, onChange, disabled }) => (
    <SettingRow inputId={id} label={label} tip={tip} status={status}>
        <input
            type="checkbox"
            role="switch"
            className="set-switch"
            id={id}
            checked={Boolean(checked)}
            disabled={disabled}
            aria-describedby={tip ? `${id}-tip` : undefined}
            onChange={(event) => onChange(event.target.checked)}
        />
    </SettingRow>
);

export const SelectRow = ({ id, label, tip, status, value, options, onChange, children }) => (
    <SettingRow inputId={id} label={label} tip={tip} status={status} stacked>
        <select
            id={id}
            className="set-input set-select"
            value={value}
            aria-describedby={tip ? `${id}-tip` : undefined}
            onChange={(event) => onChange(event.target.value)}
        >
            {options.map((option) => (
                <option key={option.value} value={option.value}>{option.label}</option>
            ))}
        </select>
        {children}
    </SettingRow>
);

/** Two or three short choices side by side (radio buttons underneath). */
export const ChoiceRow = ({ id, label, tip, status, value, options, onChange }) => (
    <SettingRow inputId={id} label={label} tip={tip} status={status} plain stacked>
        <div
            className="set-choices"
            role="radiogroup"
            aria-labelledby={`${id}-label`}
            aria-describedby={tip ? `${id}-tip` : undefined}
        >
            {options.map((option) => (
                <label key={option.value} className={`set-choice${option.value === value ? ' active' : ''}`}>
                    <input
                        type="radio"
                        name={id}
                        value={option.value}
                        checked={option.value === value}
                        onChange={() => onChange(option.value)}
                    />
                    {option.icon ? <i className={`fas ${option.icon}`} aria-hidden="true"></i> : null}
                    <span>{option.label}</span>
                </label>
            ))}
        </div>
    </SettingRow>
);

export const TextRow = ({ id, label, tip, prefix, children, ...inputProps }) => (
    <SettingRow inputId={id} label={label} tip={tip} stacked>
        <span className={`set-input-wrap${prefix ? ' has-prefix' : ''}`}>
            {prefix ? <span className="set-prefix" aria-hidden="true">{prefix}</span> : null}
            <input
                type="text"
                {...inputProps}
                id={id}
                className="set-input"
                aria-describedby={tip ? `${id}-tip` : undefined}
            />
            {children}
        </span>
    </SettingRow>
);

/**
 * Saves account settings one change at a time. The new value shows at once;
 * if the server refuses it, the old value comes back with an error message.
 *
 *   const { save, statusOf } = useSettingSaver();
 *   save({ showIsTyping: true });   // statusOf('showIsTyping') → 'saving' → 'saved'
 */
export const useSettingSaver = () => {
    const dispatch = useDispatch();
    const store = useStore();
    const [status, setStatus] = useState({});
    const latestRef = useRef({});
    // What the server is known to hold, while a change is on its way.
    const confirmedRef = useRef({});
    const timersRef = useRef({});
    const aliveRef = useRef(true);

    useEffect(() => {
        aliveRef.current = true;
        const timers = timersRef.current;
        return () => {
            aliveRef.current = false;
            Object.values(timers).forEach(clearTimeout);
        };
    }, []);

    const mark = useCallback((keys, value) => {
        if (!aliveRef.current) return;
        setStatus((prev) => ({ ...prev, ...Object.fromEntries(keys.map((key) => [key, value])) }));
    }, []);

    const save = useCallback(async (patch) => {
        const keys = Object.keys(patch);
        const before = store.getState().setting;
        const ticket = {};
        keys.forEach((key) => {
            if (!latestRef.current[key]) confirmedRef.current[key] = before[key];
            latestRef.current[key] = ticket;
        });
        // A newer change to the same setting owns its value from then on.
        const mine = () => keys.filter((key) => latestRef.current[key] === ticket);
        const merge = (source, names) => {
            const values = Object.fromEntries(names.filter((key) => key in source).map((key) => [key, source[key]]));
            dispatch(loadSettings({ ...store.getState().setting, ...values }));
        };

        merge(patch, keys);
        mark(keys, 'saving');
        try {
            const res = await api.post('/setting/update', patch);
            if (res?.status !== 200) throw new Error('Unexpected response');
            const owned = mine();
            const answer = { ...patch, ...(res.data || {}) };
            keys.forEach((key) => { confirmedRef.current[key] = answer[key]; });
            owned.forEach((key) => { latestRef.current[key] = null; });
            merge(answer, owned);
            mark(owned, 'saved');
            owned.forEach((key) => {
                clearTimeout(timersRef.current[key]);
                timersRef.current[key] = setTimeout(() => mark([key], ''), SAVED_NOTE_MS);
            });
            return true;
        } catch (error) {
            console.error('Could not save setting:', error);
            const owned = mine();
            owned.forEach((key) => { latestRef.current[key] = null; });
            merge(confirmedRef.current, owned);
            mark(owned, '');
            showErrorToast(error?.response?.data?.message || "That didn't save. Check your connection and try again.");
            return false;
        }
    }, [dispatch, mark, store]);

    const statusOf = useCallback((key) => status[key] || '', [status]);

    return { save, statusOf };
};
