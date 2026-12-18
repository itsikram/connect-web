import React, { useState } from 'react';
import { showSuccessToast, showErrorToast } from '../../utils/toastUtils';
import { SAVED_VIDEO_DB_NAME } from '../../utils/useSavedVideos';
import { THUMBNAIL_CACHE_NAME } from '../../utils/mediaThumbnails';
import { LOCAL_VIDEO_DB_NAME } from '../../utils/localVideoStore';
import { SESSION_CACHE } from '../../utils/accountWorker';
import { SettingCard, SettingRow } from './settingUi';

// Databases holding the user's own content, not cache. Never cleared here:
// downloaded videos, and videos added to the media player from this device.
const PRESERVED_DATABASES = new Set([SAVED_VIDEO_DB_NAME, LOCAL_VIDEO_DB_NAME]);

// With a full localStorage the sign-in is kept in sessionStorage instead
// (utils/storageUtils.js); clearing it would sign the user out.
const PRESERVED_SESSION_KEYS = ['user', 'authToken', 'connect_browser_id'];

const clearSessionStorage = () => {
    const kept = PRESERVED_SESSION_KEYS.map((key) => [key, sessionStorage.getItem(key)]);
    sessionStorage.clear();
    kept.forEach(([key, value]) => {
        if (value !== null) sessionStorage.setItem(key, value);
    });
};

// The "free up space" row, shown on the Storage page.
const CacheSetting = () => {
    const [isClearing, setIsClearing] = useState(false);

    const handleClearCache = async () => {
        setIsClearing(true);
        try {
            if ('caches' in window) {
                const cacheNames = await caches.keys();
                await Promise.all(
                    // The pictures of saved videos stay, like the videos, and
                    // so does the list of accounts notifications can be for.
                    cacheNames
                        .filter(cacheName => cacheName !== THUMBNAIL_CACHE_NAME && cacheName !== SESSION_CACHE)
                        .map(cacheName => caches.delete(cacheName))
                );
            }

            clearSessionStorage();

            if ('indexedDB' in window && typeof indexedDB.databases === 'function') {
                try {
                    const databases = await indexedDB.databases();
                    await Promise.all(
                        databases
                            .filter((db) => db?.name && !PRESERVED_DATABASES.has(db.name))
                            .map((db) => new Promise((resolve) => {
                                const request = indexedDB.deleteDatabase(db.name);
                                request.onsuccess = resolve;
                                request.onerror = resolve;
                                request.onblocked = resolve;
                            })),
                    );
                } catch (error) {
                    console.warn('Failed to clear IndexedDB:', error);
                }
            }

            showSuccessToast('Temporary files cleared. Connect is reloading…');
            setTimeout(() => {
                window.location.reload();
            }, 1500);
        } catch (error) {
            console.error('Error clearing cache:', error);
            showErrorToast("That didn't work. Please try again.");
        } finally {
            setIsClearing(false);
        }
    };

    return (
        <SettingCard title="This device">
            <SettingRow
                inputId="clearCache"
                label="Temporary files"
                tip="Clear these if a page looks old or something is stuck. Connect reloads and you stay signed in. Your chats and saved videos are kept."
                plain
            >
                <button
                    type="button"
                    className="set-btn"
                    aria-describedby="clearCache-tip"
                    onClick={handleClearCache}
                    disabled={isClearing}
                >
                    {isClearing ? 'Clearing…' : 'Clear'}
                </button>
            </SettingRow>
        </SettingCard>
    );
};

export default CacheSetting;
