import { downloadFileWithProgress } from './downloadFileWithProgress';
import { enqueueDownload } from './downloadQueue';

const EXTENSIONS = { 'image/jpeg': 'jpg', 'image/png': 'png', 'image/gif': 'gif', 'image/webp': 'webp' };

const isIos = () =>
  /iPad|iPhone|iPod/.test(navigator.userAgent) ||
  (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);

/** A name the phone's gallery understands: the photo's own, with an extension. */
export const photoFileName = (url, type) => {
  const last = /^blob:/i.test(url) ? '' : url.split(/[?#]/)[0].split('/').pop() || '';
  let name = last;
  try {
    name = decodeURIComponent(last);
  } catch {
    // Keep it as it is written in the address.
  }
  if (/\.(jpe?g|png|gif|webp|heic|bmp)$/i.test(name)) return name;
  return `connect-photo-${Date.now()}.${EXTENSIONS[type] || 'jpg'}`;
};

/**
 * Saves a photo on this device. iPhone puts a downloaded picture in Files, so
 * there the share sheet opens instead: it has "Save Image", which goes to Photos.
 * It takes its turn behind other downloads, unless the photo is here already.
 */
export const savePhoto = async (url) => {
  const download = () => downloadFileWithProgress(url, '', { saveToDisk: false });
  const { blob } = await (/^blob:/i.test(url) ? download() : enqueueDownload(url, download));
  const name = photoFileName(url, blob.type);

  if (isIos() && navigator.canShare) {
    const files = [new File([blob], name, { type: blob.type || 'image/jpeg' })];
    if (navigator.canShare({ files })) {
      try {
        await navigator.share({ files });
        return;
      } catch (error) {
        // The person closed the sheet
        if (error?.name === 'AbortError') return;
      }
    }
  }

  const objectUrl = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = objectUrl;
  link.download = name;
  document.body.appendChild(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(objectUrl), 10000);
};
