import { useCallback, useEffect, useState } from 'react';
import api from '../api/api';
import { sharedMediaItems } from '../utils/sharedMedia';

/**
 * The photos, files and links shared with a profile, newest first.
 * `fresh` asks the server again instead of taking an answer up to a minute old.
 */
const useSharedMedia = (profileId, { fresh = false } = {}) => {
    const [items, setItems] = useState([]);
    const [loading, setLoading] = useState(Boolean(profileId));
    const [error, setError] = useState(false);
    const [attempt, setAttempt] = useState(0);

    useEffect(() => {
        setItems([]);
        setError(false);
        if (!profileId) {
            setLoading(false);
            return undefined;
        }

        // A slow answer for the previous chat must not land in this one
        let current = true;
        setLoading(true);
        api.get('message/media/', { params: { profileId, all: 1 }, skipGetCache: fresh })
            .then((res) => {
                if (current) setItems(sharedMediaItems(res.data));
            })
            .catch((err) => {
                console.error('Error loading media:', err);
                if (current) setError(true);
            })
            .finally(() => {
                if (current) setLoading(false);
            });
        return () => { current = false; };
    }, [profileId, attempt, fresh]);

    const retry = useCallback(() => setAttempt((n) => n + 1), []);

    return { items, loading, error, retry };
};

export default useSharedMedia;
