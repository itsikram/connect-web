import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useLocation, useNavigate } from 'react-router-dom';
import Lightbox from './Lightbox';
import { useDriveChatMedia } from './DriveChatAttachment';
import useSharedMedia from '../../hooks/useSharedMedia';
import useListPlayer from '../../hooks/useListPlayer';
import { sizedImage } from '../../utils/imageUrl';
import { driveChatFile, saveDriveChatFile } from '../../utils/privateChatFiles';
import {
    countByKind,
    fileTypeLabel,
    groupByMonth,
    isPlayable,
    linkPath,
    searchSharedMedia,
} from '../../utils/sharedMedia';
import './SharedMediaPhone.css';

const TABS = [
    { id: 'images', label: 'Photos', one: 'photo', many: 'photos', icon: 'fa-image' },
    { id: 'files', label: 'Files', one: 'file', many: 'files', icon: 'fa-file-alt' },
    { id: 'links', label: 'Links', one: 'link', many: 'links', icon: 'fa-link' },
];
const PAGE_SIZE = 45;
// The server sends this many of the newest attachments, and as many messages with links
const SERVER_LIMIT = 200;
const SWIPE_DISTANCE = 60;
// The browser's own back gesture starts this close to the screen's edge
const EDGE = 32;

const FILE_TONES = {
    'fa-microphone': 'audio',
    'fa-music': 'audio',
    'fa-film': 'video',
    'fa-file-pdf': 'pdf',
    'fa-file-archive': 'archive',
};

const shortDate = (timestamp) => {
    const date = new Date(timestamp);
    if (!timestamp || Number.isNaN(date.getTime())) return '';
    const thisYear = date.getFullYear() === new Date().getFullYear();
    return date.toLocaleDateString(undefined, {
        day: 'numeric', month: 'short', year: thisYear ? undefined : 'numeric',
    });
};

const clock = (seconds) => {
    const whole = Math.max(Math.floor(seconds || 0), 0);
    return `${Math.floor(whole / 60)}:${String(whole % 60).padStart(2, '0')}`;
};

const joined = (...parts) => parts.filter(Boolean).join(' · ');

const PhotoTile = ({ item, label, onOpen }) => {
    const { media, failed: driveFailed } = useDriveChatMedia(item.url);
    const [status, setStatus] = useState('loading'); // loading, loaded, failed
    const src = driveChatFile(item.url) ? media?.url : sizedImage(item.url, 140);
    const failed = status === 'failed' || driveFailed;

    return (
        <button
            type="button"
            className={`smp-photo is-${failed ? 'failed' : status}`}
            onClick={onOpen}
            aria-label={failed ? `${label}, not available` : label}
        >
            {failed && <i className="fas fa-image" aria-hidden="true"></i>}
            {!failed && src && (
                <img
                    src={src}
                    alt=""
                    decoding="async"
                    onLoad={() => setStatus('loaded')}
                    onError={() => setStatus('failed')}
                />
            )}
        </button>
    );
};

const RowContent = ({ tone = 'file', icon, letter, title, detail, action }) => (
    <>
        <span className={`smp-row-icon is-${tone}`} aria-hidden="true">
            {letter || <i className={`fas ${icon}`}></i>}
        </span>
        <span className="smp-row-text">
            <span className="smp-row-title">{title}</span>
            <span className="smp-row-detail">{detail}</span>
        </span>
        <span className="smp-row-action" aria-hidden="true"><i className={`fas ${action}`}></i></span>
    </>
);

// Private Drive files need the signed-in request, so they can't be plain links.
const PrivateFileRow = ({ item, about }) => {
    const [status, setStatus] = useState('idle');
    const detail = {
        idle: about,
        busy: 'Downloading…',
        failed: 'Not available. Tap to try again',
    };

    const download = async () => {
        setStatus('busy');
        try {
            await saveDriveChatFile(item.url);
            setStatus('idle');
        } catch {
            setStatus('failed');
        }
    };

    return (
        <button type="button" className="smp-row" onClick={download} disabled={status === 'busy'}>
            <RowContent
                icon={item.icon}
                title={item.name}
                detail={detail[status]}
                action={status === 'busy' ? 'fa-spinner fa-spin' : 'fa-download'}
            />
        </button>
    );
};

const PLAYER_ICONS = { loading: 'fa-spinner fa-spin', playing: 'fa-pause' };

const AudioRow = ({ item, about, player }) => {
    const status = player.key === item.key ? player.status : 'idle';
    const time = player.duration > 0
        ? `${clock(player.time)} / ${clock(player.duration)}`
        : clock(player.time);
    const detail = {
        idle: about,
        loading: 'Loading…',
        playing: time,
        paused: time,
        failed: 'This phone could not play it',
    };

    return (
        <button
            type="button"
            className="smp-row"
            onClick={() => player.toggle(item)}
            aria-label={joined(`${status === 'playing' ? 'Pause' : 'Play'} ${item.name}`, about)}
        >
            <RowContent
                tone="audio"
                icon={item.icon}
                title={item.name}
                detail={detail[status]}
                action={PLAYER_ICONS[status] || 'fa-play'}
            />
        </button>
    );
};

const FileRow = ({ item, about, player }) => {
    if (isPlayable(item)) return <AudioRow item={item} about={about} player={player} />;
    if (item.isPrivate) return <PrivateFileRow item={item} about={about} />;
    return (
        <a className="smp-row" href={item.url} target="_blank" rel="noopener noreferrer">
            <RowContent
                tone={FILE_TONES[item.icon]}
                icon={item.icon}
                title={item.name}
                detail={joined(fileTypeLabel(item), about)}
                action="fa-external-link-alt"
            />
        </a>
    );
};

const LinkRow = ({ item, about }) => {
    const path = linkPath(item.url);
    return (
        <a className="smp-row" href={item.url} target="_blank" rel="noopener noreferrer">
            <RowContent
                tone="link"
                letter={item.name.charAt(0).toUpperCase()}
                title={item.name}
                detail={(
                    <>
                        {path && <span className="smp-row-path">{path}</span>}
                        <span>{about}</span>
                    </>
                )}
                action="fa-external-link-alt"
            />
        </a>
    );
};

const Notice = ({ icon, title, text, children }) => (
    <div className="smp-notice">
        <span className="smp-notice-icon" aria-hidden="true"><i className={`fas ${icon}`}></i></span>
        <h2>{title}</h2>
        <p>{text}</p>
        {children && <div className="smp-notice-actions">{children}</div>}
    </div>
);

const Skeleton = ({ kind }) => (kind === 'images' ? (
    <div className="smp-grid is-skeleton" role="status" aria-label="Loading">
        {Array.from({ length: 15 }, (_, index) => <span key={index} className="smp-photo is-loading" />)}
    </div>
) : (
    <div className="smp-rows is-skeleton" role="status" aria-label="Loading">
        {Array.from({ length: 7 }, (_, index) => (
            <span key={index} className="smp-row">
                <span className="smp-row-icon" />
                <span className="smp-row-text"><span /><span /></span>
            </span>
        ))}
    </div>
));

/** Shows the next part of the list when it comes near the screen. */
const ShowMore = ({ onMore }) => {
    const ref = useRef(null);
    useEffect(() => {
        if (typeof IntersectionObserver === 'undefined') return undefined;
        const observer = new IntersectionObserver(
            (entries) => { if (entries.some((entry) => entry.isIntersecting)) onMore(); },
            { rootMargin: '600px 0px' },
        );
        observer.observe(ref.current);
        return () => observer.disconnect();
    }, [onMore]);
    return <button ref={ref} type="button" className="smp-more" onClick={onMore}>Show more</button>;
};

/**
 * Shared media on a phone: a full screen over the chat with the photos, files
 * and links two people sent each other. The browser's history holds what is
 * open (`sharedMedia`, and `sharedPhoto` for the viewer), so the phone's back
 * button and back swipe close the photo first, then this screen.
 */
const SharedMediaPhone = ({ connectId, connectName, myId }) => {
    const location = useLocation();
    const navigate = useNavigate();
    const { items, loading, error, retry } = useSharedMedia(connectId, { fresh: true });
    const [tab, setTab] = useState('images');
    const [term, setTerm] = useState('');
    const [visibleCount, setVisibleCount] = useState(PAGE_SIZE);
    const openPhoto = location.state?.sharedPhoto;
    const [photoIndex, setPhotoIndex] = useState(openPhoto || 0);
    const player = useListPlayer();
    const stopPlayer = player.stop;
    const backRef = useRef(null);
    const listRef = useRef(null);
    const touchStart = useRef(null);

    const firstName = (connectName || '').trim().split(/\s+/)[0];
    const search = term.trim();
    const found = useMemo(() => searchSharedMedia(items, term), [items, term]);
    const counts = useMemo(() => countByKind(found), [found]);
    const shown = useMemo(() => found.filter((item) => item.kind === tab), [found, tab]);
    const photos = useMemo(() => found.filter((item) => item.kind === 'images'), [found]);
    const photoUrls = useMemo(() => photos.map((item) => item.url), [photos]);
    const groups = useMemo(() => groupByMonth(shown.slice(0, visibleCount)), [shown, visibleCount]);
    const activeTab = TABS.find((one) => one.id === tab);
    const viewerOpen = openPhoto != null && photoIndex < photos.length;

    // Photos and files share the server's limit, links have their own
    const isLinks = tab === 'links';
    const reachedLimit = useMemo(
        () => items.filter((item) => (item.kind === 'links') === isLinks).length >= SERVER_LIMIT,
        [items, isLinks],
    );

    const goBack = useCallback(() => navigate(-1), [navigate]);
    const showMore = useCallback(() => setVisibleCount((n) => n + PAGE_SIZE), []);

    const showTab = (id) => {
        if (id === tab) return;
        setTab(id);
        stopPlayer();
    };

    useEffect(() => {
        setVisibleCount(PAGE_SIZE);
        if (listRef.current) listRef.current.scrollTop = 0;
    }, [tab, term]);

    useEffect(() => {
        const previousFocus = document.activeElement;
        backRef.current?.focus({ preventScroll: true });
        return () => previousFocus?.focus?.({ preventScroll: true });
    }, []);

    useEffect(() => {
        if (viewerOpen) return undefined;
        const onKey = (e) => { if (e.key === 'Escape') goBack(); };
        document.addEventListener('keydown', onKey);
        return () => document.removeEventListener('keydown', onKey);
    }, [viewerOpen, goBack]);

    const about = (item) => joined(
        item.senderId && (String(item.senderId) === String(myId) ? 'You' : firstName),
        shortDate(item.timestamp),
    );

    const openViewer = (index) => {
        setPhotoIndex(index);
        navigate(
            { pathname: location.pathname, search: location.search },
            { state: { ...location.state, sharedPhoto: index } },
        );
    };

    const onTouchStart = (e) => {
        const { clientX } = e.touches[0];
        const nearEdge = clientX < EDGE || clientX > window.innerWidth - EDGE;
        touchStart.current = e.touches.length === 1 && !nearEdge ? e.touches[0] : null;
    };

    const onTouchEnd = (e) => {
        const start = touchStart.current;
        touchStart.current = null;
        if (!start) return;
        const x = e.changedTouches[0].clientX - start.clientX;
        const y = e.changedTouches[0].clientY - start.clientY;
        if (Math.abs(x) < SWIPE_DISTANCE || Math.abs(x) < Math.abs(y) * 2) return;
        const next = TABS[TABS.indexOf(activeTab) + (x < 0 ? 1 : -1)];
        if (next) showTab(next.id);
    };

    // Nothing in this tab: point to the tabs that do have something
    const elsewhere = TABS.filter((one) => one.id !== tab && counts[one.id] > 0).map((one) => (
        <button key={one.id} type="button" className="smp-button is-quiet" onClick={() => showTab(one.id)}>
            <i className={`fas ${one.icon}`} aria-hidden="true"></i>
            See {counts[one.id]} {counts[one.id] === 1 ? one.one : one.many}
        </button>
    ));

    const renderItem = ({ item, index }) => {
        const details = about(item);
        if (tab === 'files') return <FileRow key={item.key} item={item} about={details} player={player} />;
        if (tab === 'links') return <LinkRow key={item.key} item={item} about={details} />;
        return (
            <PhotoTile
                key={item.key}
                item={item}
                label={joined('Photo', details)}
                onOpen={() => openViewer(index)}
            />
        );
    };

    const renderList = () => {
        if (loading) return <Skeleton kind={tab} />;
        if (error) {
            return (
                <Notice
                    icon="fa-exclamation-triangle"
                    title="Couldn’t load shared media"
                    text="Check your internet connection, then try again."
                >
                    <button type="button" className="smp-button" onClick={retry}>Try again</button>
                </Notice>
            );
        }
        if (shown.length === 0 && search) {
            return (
                <Notice
                    icon="fa-search"
                    title={`No ${activeTab.many} found`}
                    text={`No ${activeTab.many} match “${search}”.`}
                >
                    {elsewhere}
                    <button type="button" className="smp-button is-quiet" onClick={() => setTerm('')}>
                        Clear search
                    </button>
                </Notice>
            );
        }
        if (shown.length === 0) {
            return (
                <Notice
                    icon={activeTab.icon}
                    title={`No ${activeTab.many} yet`}
                    text={`${activeTab.label} you and ${firstName || 'your connect'} send each other will show up here.`}
                >
                    {elsewhere.length > 0 && elsewhere}
                </Notice>
            );
        }
        return (
            <>
                {groups.map((group) => (
                    <section key={group.label}>
                        <h2 className="smp-month">{group.label}</h2>
                        <div className={tab === 'images' ? 'smp-grid' : 'smp-rows'}>
                            {group.items.map(renderItem)}
                        </div>
                    </section>
                ))}
                {shown.length > visibleCount && <ShowMore onMore={showMore} />}
                {shown.length <= visibleCount && !search && reachedLimit && (
                    <p className="smp-end">Only the newest {activeTab.many} are shown here.</p>
                )}
            </>
        );
    };

    return createPortal(
        <div className="smp" role="dialog" aria-modal="true" aria-labelledby="smp-title">
            {player.element}
            <header className="smp-head">
                <div className="smp-bar">
                    <button ref={backRef} type="button" className="smp-back" onClick={goBack} aria-label="Back to chat">
                        <i className="fas fa-arrow-left" aria-hidden="true"></i>
                    </button>
                    <div className="smp-titles">
                        <h1 id="smp-title">Shared media</h1>
                        <p>{connectName ? `You and ${connectName}` : 'In this chat'}</p>
                    </div>
                </div>
                <form
                    className="smp-search"
                    role="search"
                    onSubmit={(e) => {
                        e.preventDefault();
                        document.activeElement?.blur();
                    }}
                >
                    <i className="fas fa-search" aria-hidden="true"></i>
                    <input
                        type="text"
                        inputMode="search"
                        enterKeyHint="search"
                        placeholder="Search shared media"
                        aria-label="Search shared media"
                        value={term}
                        onChange={(e) => setTerm(e.target.value)}
                    />
                    {term && (
                        <button type="button" onClick={() => setTerm('')} aria-label="Clear search">
                            <i className="fas fa-times" aria-hidden="true"></i>
                        </button>
                    )}
                </form>
                <div className="smp-tabs" role="tablist" aria-label="Kind of media">
                    {TABS.map((one) => (
                        <button
                            key={one.id}
                            type="button"
                            role="tab"
                            id={`smp-tab-${one.id}`}
                            aria-selected={tab === one.id}
                            aria-controls="smp-list"
                            className={tab === one.id ? 'is-active' : ''}
                            onClick={() => showTab(one.id)}
                        >
                            <i className={`fas ${one.icon}`} aria-hidden="true"></i>
                            <span>{one.label}</span>
                            {!loading && !error && <span className="smp-count">{counts[one.id]}</span>}
                        </button>
                    ))}
                </div>
            </header>
            <div
                ref={listRef}
                className="smp-list"
                id="smp-list"
                role="tabpanel"
                aria-labelledby={`smp-tab-${tab}`}
                onTouchStart={onTouchStart}
                onTouchEnd={onTouchEnd}
            >
                {renderList()}
            </div>
            {viewerOpen && (
                <Lightbox
                    images={photoUrls}
                    imageIndex={photoIndex}
                    setImageIndex={setPhotoIndex}
                    setIsLightbox={goBack}
                    caption={about(photos[photoIndex])}
                    canSave
                />
            )}
        </div>,
        document.body,
    );
};

export default SharedMediaPhone;
