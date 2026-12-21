import React, { useCallback, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { isVideoFileUrl, screenImage, sizedImage } from '../../utils/imageUrl';
import { driveChatFile } from '../../utils/privateChatFiles';
import { useDriveChatMedia } from './DriveChatAttachment';
import usePinchZoom from '../../hooks/usePinchZoom';
import { savePhoto } from '../../utils/savePhoto';
import './Lightbox.css';

const SWIPE_DISTANCE = 50;
// Thumbnails shown on each side of the current photo
const STRIP_REACH = 10;

const Thumbnail = ({ src, active, label, onClick }) => {
    const ref = useRef(null);

    useEffect(() => {
        if (active) ref.current?.scrollIntoView?.({ behavior: 'instant', block: 'nearest', inline: 'center' });
    }, [active]);

    return (
        <button
            ref={ref}
            type="button"
            className={`photo-viewer-thumb${active ? ' is-active' : ''}`}
            onClick={onClick}
            aria-label={label}
            aria-current={active ? 'true' : undefined}
        >
            {/* Private Drive photos have no small copy: don't download them all for the strip */}
            {driveChatFile(src) || isVideoFileUrl(src)
                ? <i className={`fas ${isVideoFileUrl(src) ? 'fa-play' : 'fa-image'}`} aria-hidden="true"></i>
                : <img src={sizedImage(src, 56)} alt="" decoding="async" />}
        </button>
    );
};

const SAVE_LABEL = { '': 'Save photo', saving: 'Saving photo', failed: 'Not saved. Try again' };

const SaveButton = ({ src }) => {
    const [status, setStatus] = useState(''); // '', saving, failed

    const save = async () => {
        setStatus('saving');
        try {
            await savePhoto(src);
            setStatus('');
        } catch {
            setStatus('failed');
        }
    };

    return (
        <button
            type="button"
            className="photo-viewer-btn photo-viewer-save"
            onClick={save}
            disabled={status === 'saving'}
            aria-label={SAVE_LABEL[status]}
        >
            <i className={`fas ${status === 'saving' ? 'fa-spinner fa-spin' : 'fa-download'}`} aria-hidden="true"></i>
            <span aria-live="polite">{status === 'failed' ? 'Not saved. Try again' : 'Save'}</span>
        </button>
    );
};

/**
 * Full-screen photo and video viewer (shared media in a chat, photos on a profile).
 * `caption` (who sent it and when) and `canSave` are for the phone's Shared media.
 */
const Lightbox = ({ images, imageIndex, setIsLightbox, setImageIndex, caption, canSave = false }) => {
    const src = images[imageIndex];
    const isPrivate = Boolean(driveChatFile(src));
    const { media, failed: driveFailed } = useDriveChatMedia(src);
    const [loadedSrc, setLoadedSrc] = useState(null);
    const [failedSrc, setFailedSrc] = useState(null);
    const closeRef = useRef(null);
    const touchStart = useRef(null);
    const zoom = usePinchZoom(src);

    const last = images.length - 1;
    const close = useCallback(() => setIsLightbox(false), [setIsLightbox]);
    const showPrev = useCallback(() => setImageIndex((i) => Math.max(i - 1, 0)), [setImageIndex]);
    const showNext = useCallback(() => setImageIndex((i) => Math.min(i + 1, last)), [setImageIndex, last]);

    useEffect(() => {
        const onKey = (e) => {
            if (e.key === 'Escape') close();
            // The arrow keys seek inside a focused video
            else if (e.target?.tagName === 'VIDEO') return;
            else if (e.key === 'ArrowLeft') showPrev();
            else if (e.key === 'ArrowRight') showNext();
        };
        document.addEventListener('keydown', onKey);
        return () => document.removeEventListener('keydown', onKey);
    }, [close, showPrev, showNext]);

    useEffect(() => {
        const previousFocus = document.activeElement;
        const previousOverflow = document.body.style.overflow;
        document.body.style.overflow = 'hidden';
        closeRef.current?.focus();
        return () => {
            document.body.style.overflow = previousOverflow;
            previousFocus?.focus?.();
        };
    }, []);

    if (!src) return null;

    const originalSrc = isPrivate ? media?.url : src;
    const shownSrc = isPrivate ? media?.url : screenImage(src);
    const failed = failedSrc === src || driveFailed;
    const loaded = loadedSrc === src;

    const onTouchStart = (e) => {
        // Dragging on a video moves its seek bar
        const canSwipe = e.touches.length === 1 && e.target.tagName !== 'VIDEO' && !zoom.zoomed;
        touchStart.current = canSwipe ? e.touches[0] : null;
        zoom.touch.onTouchStart(e);
    };
    const onTouchEnd = (e) => {
        const start = touchStart.current;
        touchStart.current = null;
        zoom.touch.onTouchEnd(e);
        if (!start) return;
        const x = e.changedTouches[0].clientX - start.clientX;
        const y = e.changedTouches[0].clientY - start.clientY;
        if (Math.abs(x) < SWIPE_DISTANCE || Math.abs(x) < Math.abs(y)) return;
        if (x > 0) showPrev();
        else showNext();
    };

    const stripStart = Math.max(imageIndex - STRIP_REACH, 0);

    return createPortal(
        <div className="photo-viewer" role="dialog" aria-modal="true" aria-label="Photo viewer">
            <div className="photo-viewer-bar">
                <div className="photo-viewer-info">
                    {caption && <span className="photo-viewer-caption">{caption}</span>}
                    <span className="photo-viewer-count" aria-live="polite">
                        {imageIndex + 1} / {images.length}
                    </span>
                </div>
                <div className="photo-viewer-actions">
                    {canSave && originalSrc && !failed && <SaveButton key={src} src={originalSrc} />}
                    {!canSave && originalSrc && (
                        <a
                            href={originalSrc}
                            target="_blank"
                            rel="noreferrer"
                            className="photo-viewer-btn"
                            aria-label="Open original"
                            title="Open original"
                        >
                            <i className="fas fa-external-link-alt" aria-hidden="true"></i>
                        </a>
                    )}
                    <button
                        ref={closeRef}
                        type="button"
                        onClick={close}
                        className="photo-viewer-btn"
                        aria-label="Close"
                        title="Close"
                    >
                        <i className="fas fa-times" aria-hidden="true"></i>
                    </button>
                </div>
            </div>

            {/* A click beside the photo closes the viewer; keyboard users have Escape */}
            {/* eslint-disable-next-line jsx-a11y/click-events-have-key-events, jsx-a11y/no-static-element-interactions */}
            <div
                ref={zoom.stageRef}
                className={`photo-viewer-stage${zoom.zoomed ? ' is-zoomed' : ''}`}
                onClick={(e) => { if (e.target === e.currentTarget) close(); }}
                onTouchStart={onTouchStart}
                onTouchMove={zoom.touch.onTouchMove}
                onTouchEnd={onTouchEnd}
            >
                {failed ? (
                    <div className="photo-viewer-failed">
                        <i className="fas fa-image" aria-hidden="true"></i>
                        <span>Photo unavailable</span>
                    </div>
                ) : (
                    <>
                        {!loaded && <span className="photo-viewer-spinner" role="status" aria-label="Loading photo" />}
                        {isVideoFileUrl(src) ? (
                            // A video file saved where a post's photo goes
                            <video
                                key={src}
                                src={src}
                                className={`photo-viewer-img${loaded ? ' is-loaded' : ''}`}
                                controls
                                autoPlay
                                playsInline
                                onLoadedMetadata={() => setLoadedSrc(src)}
                                onError={() => setFailedSrc(src)}
                            />
                        ) : shownSrc && (
                            <img
                                key={src}
                                src={shownSrc}
                                alt={`${imageIndex + 1} of ${images.length}`}
                                className={`photo-viewer-img${loaded ? ' is-loaded' : ''}`}
                                style={zoom.style}
                                onLoad={() => setLoadedSrc(src)}
                                onError={() => setFailedSrc(src)}
                                draggable={false}
                            />
                        )}
                    </>
                )}

                {imageIndex > 0 && (
                    <button type="button" onClick={showPrev} className="photo-viewer-btn photo-viewer-prev" aria-label="Previous photo">
                        <i className="fas fa-chevron-left" aria-hidden="true"></i>
                    </button>
                )}
                {imageIndex < last && (
                    <button type="button" onClick={showNext} className="photo-viewer-btn photo-viewer-next" aria-label="Next photo">
                        <i className="fas fa-chevron-right" aria-hidden="true"></i>
                    </button>
                )}
            </div>

            {images.length > 1 && (
                <div className="photo-viewer-strip">
                    {images.slice(stripStart, imageIndex + STRIP_REACH + 1).map((image, offset) => {
                        const index = stripStart + offset;
                        return (
                            <Thumbnail
                                key={index}
                                src={image}
                                active={index === imageIndex}
                                label={`Photo ${index + 1}`}
                                onClick={() => setImageIndex(index)}
                            />
                        );
                    })}
                </div>
            )}
        </div>,
        document.body,
    );
};

export default Lightbox;
