import { isVideoFileUrl, sizedImage } from '../../utils/imageUrl';
import React, { useCallback } from 'react';
import { Link } from 'react-router-dom';
import checkImgLoading from '../../utils/checkImgLoading';
import ImageSkleton from '../../skletons/ImageSkleton';
import { useState } from 'react';
import { useEffect } from 'react';
const SingleImage = ({ imageData, setImageIndex, setIsLightbox, imageIndex }) => {
    const isVideo = isVideoFileUrl(imageData.photos)
    let [isLoaded, setIsloaded] = useState(isVideo)
    // A picture that was never downloaded cannot show without internet.
    let [failed, setFailed] = useState(false)

    useEffect(() => {
        if (isVideo) return
        checkImgLoading(sizedImage(imageData.photos, 320), (loaded) => {
            setIsloaded(loaded)
            setFailed(!loaded)
        })
    }, [])

    let handleImageClick = useCallback((e) => {
        setIsLightbox(true)
        setImageIndex(imageIndex)
    },[])

    return (

        <>
            {
                isLoaded ?
                    <>
                        <div className='image-item' onClick={handleImageClick.bind(this)}>
                            <div className='profile-image-container'>
                                {isVideo ? (
                                    <div className='profile-image-video'>
                                        <video src={`${imageData.photos}#t=0.1`} preload='metadata' muted playsInline tabIndex={-1} aria-label={imageData.caption || 'Video'} />
                                        <i className='fas fa-play' aria-hidden='true' />
                                    </div>
                                ) : (
                                    <img src={sizedImage(imageData.photos, 320)} alt={imageData.caption || ''} decoding="async" />
                                )}
                            </div>
                            {/* <Link to={`/post/${imageData._id}`}>
                            
                        </Link> */}
                        </div>
                    </>

                    : failed ?

                    <div className='image-item'>
                        <div className='profile-image-container profile-image-unavailable'>
                            Not available offline
                        </div>
                    </div>

                    :

                    <div className='image-item is-skeleton' aria-hidden='true'>
                        <div className='profile-image-container'>
                            <ImageSkleton />
                        </div>
                    </div>
            }

        </>






    );
}

export default SingleImage;
