import React, { useEffect, useMemo, useState } from 'react';
import api from '../../api/api';
import Masonry, { ResponsiveMasonry } from 'react-responsive-masonry';
import { useParams } from 'react-router-dom';
import SingleMedia from './SingleMedia';
import Lightbox from './Lightbox';
import { driveDownloadName, fetchDriveChatFile } from '../../utils/privateChatFiles';
import { searchSharedMedia, sharedMediaItems } from '../../utils/sharedMedia';

const TABS = [
    { id: 'all', label: 'All', icon: 'fa-th-large' },
    { id: 'images', label: 'Photos', icon: 'fa-image', empty: 'No photos yet' },
    { id: 'files', label: 'Files', icon: 'fa-file', empty: 'No files yet' },
    { id: 'links', label: 'Links', icon: 'fa-link', empty: 'No links yet' },
];
const KINDS = TABS.slice(1);
// How many of each kind the All tab shows before "See all"
const PREVIEW = { images: 10, files: 4, links: 4 };
const PAGE_SIZE = 30;

const shortDate = (timestamp) => {
    const date = new Date(timestamp);
    return timestamp && !Number.isNaN(date.getTime())
        ? date.toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' })
        : '';
};

const RowContent = ({ icon, title, detail }) => (
    <>
        <span className="shared-row-icon"><i className={`fas ${icon}`} aria-hidden="true"></i></span>
        <span className="shared-row-text">
            <span className="shared-row-title">{title}</span>
            {detail && <span className="shared-row-detail">{detail}</span>}
        </span>
    </>
);

// Private Drive files need the signed-in request, so they can't be plain links.
const PrivateFileRow = ({ item }) => {
    const [status, setStatus] = useState('');

    const download = async () => {
        setStatus('Downloading…');
        try {
            const { data, headers } = await fetchDriveChatFile(item.url);
            const url = URL.createObjectURL(data);
            const link = document.createElement('a');
            link.href = url;
            link.download = driveDownloadName(headers['content-disposition']);
            link.click();
            setTimeout(() => URL.revokeObjectURL(url), 10000);
            setStatus('');
        } catch {
            setStatus('File unavailable');
        }
    };

    return (
        <button type="button" className="shared-row" onClick={download} disabled={status === 'Downloading…'}>
            <RowContent icon={item.icon} title={item.name} detail={status || shortDate(item.timestamp)} />
        </button>
    );
};

const SharedRow = ({ item }) => {
    if (item.isPrivate) return <PrivateFileRow item={item} />;
    const isLink = item.kind === 'links';
    return (
        <a className="shared-row" href={item.url} target="_blank" rel="noopener noreferrer" title={item.url}>
            <RowContent
                icon={isLink ? 'fa-link' : item.icon}
                title={item.name}
                detail={isLink ? item.url.replace(/^https?:\/\/(www\.)?/i, '') : shortDate(item.timestamp)}
            />
        </a>
    );
};

const MessageOptions = () => {
    const [items, setItems] = useState([]);
    const [viewerIndex, setViewerIndex] = useState(0);
    const [isViewerOpen, setIsViewerOpen] = useState(false);
    const [loading, setLoading] = useState(false);
    const [error, setError] = useState(null);
    const [attempt, setAttempt] = useState(0);
    const [filter, setFilter] = useState('all');
    const [searchTerm, setSearchTerm] = useState('');
    const [visibleCount, setVisibleCount] = useState(PAGE_SIZE);

    const { profile } = useParams();

    useEffect(() => {
        setItems([]);
        setIsViewerOpen(false);
        setError(null);
        if (!profile) return undefined;

        // A slow answer for the previous chat must not land in this one
        let current = true;
        setLoading(true);
        api.get('message/media/', { params: { profileId: profile, all: 1 } })
            .then((res) => {
                if (current) setItems(sharedMediaItems(res.data));
            })
            .catch((err) => {
                console.error('Error loading media:', err);
                if (current) setError('Failed to load media');
            })
            .finally(() => {
                if (current) setLoading(false);
            });
        return () => { current = false; };
    }, [profile, attempt]);

    useEffect(() => setVisibleCount(PAGE_SIZE), [profile, filter, searchTerm]);

    const found = useMemo(() => searchSharedMedia(items, searchTerm), [items, searchTerm]);
    const photos = useMemo(
        () => found.filter((item) => item.kind === 'images').map((item) => item.url),
        [found],
    );
    const shown = filter === 'all' ? found : found.filter((item) => item.kind === filter);
    const activeTab = TABS.find((tab) => tab.id === filter);

    const openPhoto = (index) => {
        setViewerIndex(index);
        setIsViewerOpen(true);
    };

    // `list` always starts at the newest photo, so its indexes match the viewer's
    const renderItems = (kind, list) => (kind === 'images' ? (
        <ResponsiveMasonry columnsCountBreakPoints={{ 240: 1, 280: 2 }}>
            <Masonry columnsCount={2} gutter="8px" className="media-masonry">
                {list.map((item, index) => (
                    <div key={item.key} className="media-item-wrapper">
                        <SingleMedia src={item.url} onOpen={() => openPhoto(index)} />
                    </div>
                ))}
            </Masonry>
        </ResponsiveMasonry>
    ) : (
        <div className="shared-rows">
            {list.map((item) => <SharedRow key={item.key} item={item} />)}
        </div>
    ));

    return (
        <div className='modern-media-sidebar'>
            {isViewerOpen && (
                <Lightbox
                    setIsLightbox={setIsViewerOpen}
                    setImageIndex={setViewerIndex}
                    imageIndex={viewerIndex}
                    images={photos}
                />
            )}

            {/* Header Section */}
            <div className="media-sidebar-header">
                <div className="media-header-content">
                    <h2 className="media-title">Shared Media</h2>
                    <div className="media-count-badge">{shown.length}</div>
                </div>

                {/* Search Bar */}
                <div className="search-section">
                    <div className="search-container">
                        <i className="fas fa-search search-icon"></i>
                        <input
                            type="text"
                            placeholder="Search media..."
                            value={searchTerm}
                            onChange={(e) => setSearchTerm(e.target.value)}
                            className="search-input"
                        />
                    </div>
                </div>
            </div>

            {/* Filter Tabs */}
            <div className="media-filter-tabs">
                {TABS.map((tab) => (
                    <button
                        key={tab.id}
                        type="button"
                        className={`filter-tab ${filter === tab.id ? 'active' : ''}`}
                        aria-pressed={filter === tab.id}
                        onClick={() => setFilter(tab.id)}
                    >
                        <i className={`fas ${tab.icon}`} aria-hidden="true"></i>
                        {tab.label}
                    </button>
                ))}
            </div>

            {/* Content Area */}
            <div className="media-content-area">
                {loading ? (
                    <div className="media-loading-state">
                        <p className="loading-text">Loading media...</p>
                    </div>
                ) : error ? (
                    <div className="media-error-state">
                        <div className="error-icon">
                            <i className="fas fa-exclamation-triangle"></i>
                        </div>
                        <p className="error-text">{error}</p>
                        <button className="retry-btn" onClick={() => setAttempt((n) => n + 1)}>
                            <i className="fas fa-redo"></i>
                            Retry
                        </button>
                    </div>
                ) : shown.length === 0 ? (
                    <div className="media-empty-state">
                        <div className="empty-icon">
                            <i className="fas fa-folder-open"></i>
                        </div>
                        <p className="empty-text">
                            {searchTerm
                                ? `Nothing found for "${searchTerm}"`
                                : activeTab.empty || 'No shared media yet'}
                        </p>
                        <p className="empty-subtext">
                            {searchTerm
                                ? 'Try searching with different keywords'
                                : `${filter === 'all' ? 'Media' : activeTab.label} shared in this conversation will appear here`}
                        </p>
                    </div>
                ) : (
                    <div className="modern-media-grid" key={filter}>
                        {filter === 'all' ? KINDS.map((kind) => {
                            const list = shown.filter((item) => item.kind === kind.id);
                            if (list.length === 0) return null;
                            return (
                                <section key={kind.id} className="shared-section">
                                    <div className="shared-section-head">
                                        <h3>{kind.label}</h3>
                                        {list.length > PREVIEW[kind.id] && (
                                            <button type="button" onClick={() => setFilter(kind.id)}>
                                                See all {list.length}
                                            </button>
                                        )}
                                    </div>
                                    {renderItems(kind.id, list.slice(0, PREVIEW[kind.id]))}
                                </section>
                            );
                        }) : (
                            <>
                                {renderItems(filter, shown.slice(0, visibleCount))}
                                {shown.length > visibleCount && (
                                    <button
                                        type="button"
                                        className="shared-more"
                                        onClick={() => setVisibleCount((n) => n + PAGE_SIZE)}
                                    >
                                        Show more
                                    </button>
                                )}
                            </>
                        )}
                    </div>
                )}
            </div>

            {/* Quick Actions Footer */}
            <div className="media-sidebar-footer">
                <div className="quick-actions">
                    <button className="quick-action-btn export-btn" title="Export Media">
                        <i className="fas fa-download"></i>
                        <span>Export</span>
                    </button>
                    <button className="quick-action-btn clear-btn" title="Clear All">
                        <i className="fas fa-trash-alt"></i>
                        <span>Clear</span>
                    </button>
                </div>
            </div>
        </div>
    );
};

export default MessageOptions;
