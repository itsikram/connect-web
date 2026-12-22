/**
 * Helpers for videos kept on this device (Saved videos, imported files). They
 * play from blob: URLs, which iPhone Safari treats differently from streams:
 *
 * - It plays a stored file only when its Blob says what it is (video/mp4 and
 *   the like). A download saved as application/octet-stream, or with no type,
 *   does not play at all.
 * - Since iOS 17.4 it reads such a file only once play() is called, so
 *   "canplay" never comes before that; "loadedmetadata" does.
 */

export const isLocalSrc = (src) => /^(blob|data|filesystem):/i.test(String(src || ''));

export const isOffline = () => typeof navigator !== 'undefined' && navigator.onLine === false;

// How far a player must have loaded before it starts: a stored file only has
// its metadata until play() (see above), a stream can wait for real data.
export const readyStateToStart = (src) => (isLocalSrc(src) ? 1 : 3);

const MEDIA_TYPE = /^(video|audio)\/[\w.+-]+/i;

const ascii = (bytes, from, to) => String.fromCharCode(...bytes.slice(from, to));

/** The media type from a file's first bytes, or '' when it is not known. */
export const sniffMediaType = (bytes) => {
    if (!bytes || bytes.length < 12) return '';
    if (ascii(bytes, 4, 8) === 'ftyp') {
        const brand = ascii(bytes, 8, 12);
        if (brand === 'qt  ') return 'video/quicktime';
        if (/^M4[AB]/.test(brand)) return 'audio/mp4';
        return 'video/mp4';
    }
    if (bytes[0] === 0x1a && bytes[1] === 0x45 && bytes[2] === 0xdf && bytes[3] === 0xa3) return 'video/webm';
    if (ascii(bytes, 0, 4) === 'OggS') return 'video/ogg';
    if (ascii(bytes, 0, 4) === 'RIFF' && ascii(bytes, 8, 12) === 'WAVE') return 'audio/wav';
    if (ascii(bytes, 0, 3) === 'ID3' || (bytes[0] === 0xff && (bytes[1] & 0xe0) === 0xe0)) return 'audio/mpeg';
    return '';
};

const readHead = async (blob) => {
    const head = blob.slice(0, 16);
    if (typeof head.arrayBuffer === 'function') return new Uint8Array(await head.arrayBuffer());
    return new Promise((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(new Uint8Array(reader.result));
        reader.onerror = () => reject(reader.error);
        reader.readAsArrayBuffer(head);
    });
};

/**
 * The same file, labelled with its media type when it has none (or only
 * application/octet-stream). Nothing is copied: slice() only relabels it.
 */
export const withMediaType = async (blob) => {
    if (!(blob instanceof Blob) || MEDIA_TYPE.test(blob.type || '')) return blob;
    let type = '';
    try {
        type = sniffMediaType(await readHead(blob));
    } catch (_) {}
    return blob.slice(0, blob.size, type || 'video/mp4');
};
