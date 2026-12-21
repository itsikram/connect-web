import { useEffect } from 'react';
import { useLocation } from 'react-router-dom';

const LOOK_EVERY_MS = 100;
// Pages that ask the server first (Feed, Storage) add their rows late.
const GIVE_UP_AFTER_MS = 8000;
const SHOW_FOR_MS = 2600;

const findSetting = (id) => {
    const found = document.getElementById(id) || document.getElementById(`${id}-label`);
    return found?.closest('.set-row, .perm-item, .set-card') || null;
};

/**
 * Opens one setting: "/settings/account#passwordRow" scrolls to the password
 * row and lights it up for a moment. The header search links this way. The
 * part after # is the id of a row, its control or a card.
 */
const useSettingTarget = () => {
    const { hash, key, pathname } = useLocation();

    useEffect(() => {
        let id = '';
        try {
            id = decodeURIComponent(hash.slice(1));
        } catch (_) {
            // not a link of ours
        }
        if (!id) return undefined;

        const startedAt = Date.now();
        let row = null;
        let timer;

        const show = () => {
            row.setAttribute('data-found', 'true');
            // Screen readers continue from here; no keyboard pops up on phones.
            if (!row.hasAttribute('tabindex')) row.setAttribute('tabindex', '-1');
            row.focus({ preventScroll: true });
            row.scrollIntoView({ block: 'center', behavior: 'instant' });
        };
        const look = () => {
            row = findSetting(id);
            if (row) {
                show();
                timer = setTimeout(() => row.removeAttribute('data-found'), SHOW_FOR_MS);
            } else if (Date.now() - startedAt < GIVE_UP_AFTER_MS) {
                timer = setTimeout(look, LOOK_EVERY_MS);
            }
        };
        look();

        return () => {
            clearTimeout(timer);
            row?.removeAttribute('data-found');
        };
    }, [hash, key, pathname]);
};

export default useSettingTarget;
