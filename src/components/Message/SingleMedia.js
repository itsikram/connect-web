import { sizedImage } from '../../utils/imageUrl';
import React, { useState, useEffect, useCallback } from 'react';
import ImageSkleton from '../../skletons/message/ImageSkleton';
import checkImgLoading from '../../utils/checkImgLoading';
const SingleMedia = (props) => {

    const [isLoaded, setIsLoaded] = useState(false);
    const thumbSrc = sizedImage(props.src, 190);

    useEffect(() => {
        checkImgLoading(thumbSrc, setIsLoaded);
    }, [thumbSrc]);

    const handleMediaClick = useCallback(() => {
        props.setIsLightbox(true)
        props.setImageIndex(props.index)
        // props.setIsLightbox(true)
        // props.setMediaIndex(props.index)
    }, [props.setIsLightbox, props.setImageIndex, props.index])

    return (
        <>
            {!isLoaded && <ImageSkleton count={1} className="is-grid" />}
            {isLoaded && <div 
                onClick={handleMediaClick} 
                onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); handleMediaClick(); } }}
                role="button"
                tabIndex={0}
                className='msg-media-item'
            >
                <img src={thumbSrc} className='w-100' alt="" decoding="async" />
            </div>}
        </>
    );
}

export default SingleMedia;
