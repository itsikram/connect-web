import React from 'react';
import config from '../config/config.json';

// The pictures shown when someone has no profile photo or no cover photo.
// Every size is cut from two masters by brand-tools/default-pics/make-default-pics.py;
// the files live in public/assets/images.
const AVATAR_BASE = '/assets/images/default-profile-pic';
const COVER_BASE = '/assets/images/default-cover';

export const DEFAULT_AVATAR = config.defaultProfile;
export const DEFAULT_AVATAR_SRCSET = [96, 192, 512]
  .map((size) => `${AVATAR_BASE}-${size}.webp ${size}w`)
  .join(', ');

export const DEFAULT_COVER = `${COVER_BASE}.jpg`;
// Desktop: a wide 3:1 strip. Phones: a taller 2:1 cut of the same picture, so
// the waves are not cropped away at the sides.
export const DEFAULT_COVER_SRCSET = [768, 1152, 1536]
  .map((width) => `${COVER_BASE}-${width}.webp ${width}w`)
  .join(', ');
export const DEFAULT_COVER_MOBILE_SRCSET = [480, 768, 1080]
  .map((width) => `${COVER_BASE}-m-${width}.webp ${width}w`)
  .join(', ');

export const isDefaultAvatar = (src) => !src || String(src).includes('default-profile-pic');
// Older accounts (the official one too) have the default cover's address saved
// as if it were their own photo.
export const isDefaultCover = (src) => !src || /\/default-cover/.test(String(src));

/** src, srcSet and sizes for an <img> that shows the default avatar `cssPx` wide. */
export const defaultAvatarProps = (cssPx) => {
  const px = Number(cssPx) > 0 ? Math.round(Number(cssPx)) : 192;
  return { src: DEFAULT_AVATAR, srcSet: DEFAULT_AVATAR_SRCSET, sizes: `${px}px` };
};

/**
 * The default cover as a responsive picture. `sizes` is how wide it is drawn
 * on a desktop; on a phone it always spans the screen.
 */
export const DefaultCover = ({ className, sizes = '100vw', alt = '', ...rest }) => (
  <picture className="default-cover-picture">
    <source media="(max-width: 768px)" type="image/webp" srcSet={DEFAULT_COVER_MOBILE_SRCSET} sizes="100vw" />
    <source type="image/webp" srcSet={DEFAULT_COVER_SRCSET} sizes={sizes} />
    <img className={className} src={DEFAULT_COVER} alt={alt} width="1536" height="512" decoding="async" {...rest} />
  </picture>
);
