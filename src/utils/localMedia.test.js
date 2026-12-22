import { isLocalSrc, readyStateToStart, sniffMediaType, withMediaType } from './localMedia';

const bytes = (...parts) =>
    Uint8Array.from(
        parts.flatMap((part) =>
            typeof part === 'string' ? [...part].map((c) => c.charCodeAt(0)) : part,
        ),
    );

describe('sniffMediaType', () => {
    it('knows MP4, QuickTime and M4A by their ftyp brand', () => {
        expect(sniffMediaType(bytes([0, 0, 0, 24], 'ftypisom', [0, 0, 2, 0]))).toBe('video/mp4');
        expect(sniffMediaType(bytes([0, 0, 0, 20], 'ftypqt  ', [0, 0, 0, 0]))).toBe('video/quicktime');
        expect(sniffMediaType(bytes([0, 0, 0, 32], 'ftypM4A ', [0, 0, 0, 0]))).toBe('audio/mp4');
    });

    it('knows WebM, Ogg, WAV and MP3', () => {
        expect(sniffMediaType(bytes([0x1a, 0x45, 0xdf, 0xa3], [0, 0, 0, 0, 0, 0, 0, 0]))).toBe('video/webm');
        expect(sniffMediaType(bytes('OggS', [0, 2, 0, 0, 0, 0, 0, 0]))).toBe('video/ogg');
        expect(sniffMediaType(bytes('RIFF', [0, 0, 0, 0], 'WAVE'))).toBe('audio/wav');
        expect(sniffMediaType(bytes('ID3', [4, 0, 0, 0, 0, 0, 0, 0, 0]))).toBe('audio/mpeg');
    });

    it('gives up on anything else', () => {
        expect(sniffMediaType(bytes('<!DOCTYPE html>'))).toBe('');
        expect(sniffMediaType(bytes('abc'))).toBe('');
        expect(sniffMediaType(null)).toBe('');
    });
});

describe('withMediaType', () => {
    const mp4 = bytes([0, 0, 0, 24], 'ftypmp42', [0, 0, 0, 0], 'rest of the file');

    it('labels a download that came without a media type', async () => {
        for (const type of ['', 'application/octet-stream', 'binary/octet-stream']) {
            const labelled = await withMediaType(new Blob([mp4], { type }));
            expect(labelled.type).toBe('video/mp4');
            expect(labelled.size).toBe(mp4.length);
        }
    });

    it('sniffs the real type and falls back to MP4', async () => {
        const mov = await withMediaType(new Blob([bytes([0, 0, 0, 20], 'ftypqt  ', [0, 0, 0, 0])]));
        expect(mov.type).toBe('video/quicktime');
        const unknown = await withMediaType(new Blob([bytes('????????????????')]));
        expect(unknown.type).toBe('video/mp4');
    });

    it('leaves a labelled file and non-files alone', async () => {
        const blob = new Blob([mp4], { type: 'video/webm' });
        expect(await withMediaType(blob)).toBe(blob);
        expect(await withMediaType(null)).toBe(null);
    });
});

describe('stored or streamed', () => {
    it('tells files on this device from streams', () => {
        expect(isLocalSrc('blob:https://connect-bd.online/1234')).toBe(true);
        expect(isLocalSrc('https://example.com/a.mp4')).toBe(false);
        expect(isLocalSrc('')).toBe(false);
        expect(readyStateToStart('blob:x')).toBe(1);
        expect(readyStateToStart('https://example.com/a.mp4')).toBe(3);
    });
});
