import api from '../api/api';
import { getReactIcon } from './reactTypes';
import { GAMES } from '../constants/games';

// Send notification to specific browser IDs
export const sendNotificationToBrowsers = async (profileId, browserIds, notificationData) => {
    try {
        const response = await api.post('/web-notification/send-to-browsers', {
            profileId,
            browserIds,
            notificationData
        });
        
        return response.data;
    } catch (error) {
        console.error('Error sending notification to browsers:', error);
        throw error;
    }
};

// Send notification to all browsers of a profile
export const sendNotificationToAllBrowsers = async (profileId, notificationData) => {
    try {
        const response = await api.post('/web-notification/send-to-all-browsers', {
            profileId,
            notificationData
        });
        
        return response.data;
    } catch (error) {
        console.error('Error sending notification to all browsers:', error);
        throw error;
    }
};

// Get browser IDs for a profile
export const getBrowserIds = async (profileId) => {
    try {
        const response = await api.get(`/web-notification/browser-ids/${profileId}`);
        return response.data;
    } catch (error) {
        console.error('Error getting browser IDs:', error);
        throw error;
    }
};

// Update browser activity
export const updateBrowserActivity = async (profileId, browserId) => {
    try {
        const response = await api.post('/web-notification/update-activity', {
            profileId,
            browserId
        });
        return response.data;
    } catch (error) {
        console.error('Error updating browser activity:', error);
        throw error;
    }
};

// Helper function to create notification data
export const createNotificationData = (options = {}) => {
    return {
        title: options.title || 'Connect App',
        text: options.text || 'New notification',
        icon: options.icon || '/logo192.png',
        link: options.link || '/',
        type: options.type || 'general',
        data: options.data || {},
        image: options.image,
        requireInteraction: options.requireInteraction || false,
        silent: options.silent || false,
        vibrate: options.vibrate || [200, 100, 200]
    };
};

const VALID_POST_LINK = /^\/post\/([a-f0-9]{24})$/i;
const OBJECT_ID_IN_TEXT = /([a-f0-9]{24})/i;

function extractPostId(value) {
    if (value == null || value === '') return '';
    if (typeof value === 'object' && value._id != null) {
        return String(value._id);
    }
    const str = String(value);
    if (/^[a-f0-9]{24}$/i.test(str)) return str;
    const match = str.match(OBJECT_ID_IN_TEXT);
    return match ? match[1] : '';
}

// Notifications open pages of Connect. An address of another site, also in
// disguise ("//site", "/\site"), becomes the home page.
const ownPath = (link) => {
    try {
        const url = new URL(link, window.location.origin);
        if (url.origin !== window.location.origin) return '/';
        return `${url.pathname.replace(/^\/+/, '/')}${url.search}${url.hash}`;
    } catch (_) {
        return '/';
    }
};

/** Resolve a safe in-app path for notification clicks */
export const getNotificationLink = (notification) => ownPath(notificationLink(notification));

function notificationLink(notification) {
    const link = String(notification?.link || '').trim();
    const data = notification?.data && typeof notification.data === 'object' ? notification.data : {};
    const postId = extractPostId(data.postId);
    const storyId = extractPostId(data.storyId);
    const senderId = data.senderId ? String(data.senderId) : '';

    if (VALID_POST_LINK.test(link)) return link;

    if (link.startsWith('/post/')) {
        if (postId) return `/post/${postId}`;
        const match = link.match(OBJECT_ID_IN_TEXT);
        if (match) return `/post/${match[1]}`;
    }

    if (link.startsWith('/story/') || notification?.type === 'storyComment' || notification?.type === 'storyReact') {
        if (storyId) return `/story/${storyId}`;
        const match = link.match(OBJECT_ID_IN_TEXT);
        if (match) return `/story/${match[1]}`;
        if (link.startsWith('/story/')) return link;
    }

    if (postId) return `/post/${postId}`;

    if ((notification?.type === 'connectReq' || notification?.type === 'connectReqAccept') && senderId) {
        return `/${senderId}`;
    }

    const game = GAMES.find(({ inviteType }) => inviteType === notification?.type);
    if (game) {
        const gameId = data.gameId || notification?.gameId;
        return gameId
            ? `${game.path}/${encodeURIComponent(String(gameId))}`
            : game.path;
    }

    return link || '/';
}

const TYPE_META = {
    postComment: { label: 'Comment', icon: 'fas fa-comment', color: '#075F78' },
    storyComment: { label: 'Story comment', icon: 'fas fa-comment', color: '#075F78' },
    commentReact: { label: 'Reaction', icon: 'fas fa-thumbs-up', color: '#0790B0' },
    postCommentReply: { label: 'Reply', icon: 'fas fa-reply', color: '#075F78' },
    commentReply: { label: 'Reply', icon: 'fas fa-reply', color: '#075F78' },
    postReact: { label: 'Reaction', icon: 'fas fa-thumbs-up', color: '#0790B0' },
    storyReact: { label: 'Story reaction', icon: 'fas fa-heart', color: '#057A97' },
    connectReq: { label: 'Connect request', icon: 'fas fa-user-plus', color: '#0790B0' },
    connectReqAccept: { label: 'Connect', icon: 'fas fa-user-check', color: '#0790B0' },
    message: { label: 'Message', icon: 'fas fa-comment-alt', color: '#0790B0' },
    general: { label: 'Update', icon: 'fas fa-bell', color: '#0A465A' },
    test: { label: 'Update', icon: 'fas fa-bell', color: '#0A465A' },
    // ludo_invite, chess_invite, carrom_invite
    ...Object.fromEntries(
        GAMES.map(({ inviteType, name, icon }) => [
            inviteType,
            { label: `${name} Invite`, icon, color: '#0A465A' },
        ]),
    ),
};

const REACT_ICONS = {
    like: { icon: 'fas fa-thumbs-up', color: '#0790B0' },
    love: { icon: 'fas fa-heart', color: '#075F78' },
    haha: { icon: 'fas fa-laugh', color: '#0790B0' },
    wow: { icon: 'fas fa-surprise', color: '#0790B0' },
    sad: { icon: 'fas fa-sad-tear', color: '#0790B0' },
    angry: { icon: 'fas fa-angry', color: '#0A465A' },
};

function inferType(notification, data) {
    const type = notification?.type || '';
    if (type && type !== 'postCommentReply') return type;

    // Legacy: post/story reacts were saved as postCommentReply
    if (data.reactType && data.postId) return 'postReact';
    if (data.reactType && data.storyId) return 'storyReact';
    if (data.reactType && String(notification?.text || '').toLowerCase().includes('story')) return 'storyReact';
    if (data.reactType) return 'postReact';
    if (data.replyBody || data.replyMsg) return 'commentReply';
    if (data.commentBody) return 'postComment';
    return type || 'general';
}

/**
 * Rich display fields for Facebook-style notification rows.
 * Returns: actorName, headline, description, typeMeta, avatar, reactMeta
 */
export function getNotificationDisplayParts(notification) {
    if (!notification) {
        return {
            title: 'Notification',
            headline: 'Notification',
            description: '',
            actorName: '',
            typeMeta: TYPE_META.general,
            avatar: '',
            reactMeta: null,
        };
    }

    const text = String(notification.text || '').trim();
    const storedTitle = String(notification.title || '').trim();
    const data = notification.data && typeof notification.data === 'object' ? notification.data : {};
    const type = inferType(notification, data);
    const actorName = String(data.senderName || '').trim();
    const avatar = data.senderProfilePic || notification.icon || '';

    const dataDescription =
        data.commentBody ||
        data.replyBody ||
        data.replyMsg ||
        data.message ||
        data.body ||
        '';

    let typeMeta = { ...(TYPE_META[type] || TYPE_META.general) };
    let reactMeta = null;
    if (data.reactType) {
        reactMeta = REACT_ICONS[String(data.reactType).toLowerCase()] || REACT_ICONS.like;
        typeMeta = { ...typeMeta, icon: reactMeta.icon, color: reactMeta.color, label: String(data.reactType), image: getReactIcon(String(data.reactType).toLowerCase()) };
    }

    let headline = text || storedTitle || 'Notification';

    // Prefer structured headlines when we know the actor + type
    if (actorName) {
        switch (type) {
            case 'postComment':
                headline = `${actorName} commented on your post`;
                break;
            case 'storyComment':
                headline = `${actorName} commented on your story`;
                break;
            case 'commentReact':
                headline = `${actorName} reacted to your comment`;
                break;
            case 'postCommentReply':
            case 'commentReply':
                headline = `${actorName} replied to your comment`;
                break;
            case 'postReact':
                headline = `${actorName} reacted to your post`;
                break;
            case 'storyReact':
                headline = `${actorName} reacted to your story`;
                break;
            case 'connectReq':
                headline = `${actorName} sent you a connect request`;
                break;
            case 'connectReqAccept':
                headline = `${actorName} accepted your connect request`;
                break;
            case 'message':
                headline = actorName;
                break;
            default:
                if (!text.includes(actorName)) {
                    headline = text || `${actorName} sent you a notification`;
                }
        }
    } else if (type === 'message' && text.includes(': ')) {
        const idx = text.indexOf(': ');
        return {
            title: text.slice(0, idx).trim() || storedTitle || 'Message',
            headline: text.slice(0, idx).trim() || storedTitle || 'Message',
            description: text.slice(idx + 2).trim(),
            actorName: text.slice(0, idx).trim(),
            typeMeta,
            avatar,
            reactMeta,
        };
    }

    const description = dataDescription
        ? String(dataDescription).trim()
        : (storedTitle && text && storedTitle !== text && storedTitle !== 'Connect' ? text : '');

    return {
        title: headline,
        headline,
        description,
        actorName,
        typeMeta,
        avatar,
        reactMeta,
        type,
    };
}
