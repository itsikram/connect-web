import React, { useEffect, useState } from 'react';
import { sizedImage } from '../../utils/imageUrl';
import { driveChatFile } from '../../utils/privateChatFiles';
import ImageSkleton from '../../skletons/message/ImageSkleton';
import { useDriveChatMedia } from './DriveChatAttachment';

/** One photo in the Shared Media grid. `src` is a link or a private Drive reference. */
const SingleMedia = ({ src, onOpen }) => {
    const { media, failed: driveFailed } = useDriveChatMedia(src);
    const [status, setStatus] = useState('loading'); // loading, loaded, failed
    const thumbSrc = driveChatFile(src) ? media?.url : sizedImage(src, 190);

    if (status === 'failed' || driveFailed) {
        return (
            <div className="msg-media-unavailable">
                <i className="fas fa-image" aria-hidden="true"></i>
                <span>Photo unavailable</span>
            </div>
        );
    }

    return (
        <>
            {status === 'loading' && <ImageSkleton count={1} className="is-grid" />}
            <button
                type="button"
                className="msg-media-item"
                onClick={onOpen}
                aria-label="Open photo"
                hidden={status !== 'loaded'}
            >
                {thumbSrc && (
                    <img
                        src={thumbSrc}
                        className="w-100"
                        alt=""
                        decoding="async"
                        onLoad={() => setStatus('loaded')}
                        onError={() => setStatus('failed')}
                    />
                )}
            </button>
        </>
    );
};

export default SingleMedia;
