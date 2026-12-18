import exifr from 'exifr';
import type { Photo } from '../types';
import type { Store } from '../store/Store';

const THUMB_SIZE = 512;
const IMAGE_EXT = /\.(jpe?g|png|gif|webp|heic|heif|avif|bmp|tiff?)$/i;

function isImage(f: File): boolean {
  return f.type.startsWith('image/') || IMAGE_EXT.test(f.name);
}

async function readExifDate(file: File): Promise<string | null> {
  try {
    const d = await exifr.parse(file, ['DateTimeOriginal', 'CreateDate']);
    const v: unknown = d?.DateTimeOriginal ?? d?.CreateDate;
    if (v instanceof Date && !isNaN(v.getTime())) return v.toISOString();
  } catch {
    /* ignore */
  }
  return null;
}

async function makeThumb(file: File): Promise<{ thumb: Blob; width: number; height: number }> {
  const bmp = await createImageBitmap(file, { imageOrientation: 'from-image' });
  try {
    const width = bmp.width;
    const height = bmp.height;
    const scale = Math.min(1, THUMB_SIZE / Math.max(width, height));
    const w = Math.max(1, Math.round(width * scale));
    const h = Math.max(1, Math.round(height * scale));
    let thumb: Blob;
    if (typeof OffscreenCanvas !== 'undefined') {
      const c = new OffscreenCanvas(w, h);
      c.getContext('2d')!.drawImage(bmp, 0, 0, w, h);
      thumb = await c.convertToBlob({ type: 'image/jpeg', quality: 0.82 });
    } else {
      const c = document.createElement('canvas');
      c.width = w;
      c.height = h;
      c.getContext('2d')!.drawImage(bmp, 0, 0, w, h);
      thumb = await new Promise<Blob>((res, rej) =>
        c.toBlob((b) => (b ? res(b) : rej(new Error('toBlob failed'))), 'image/jpeg', 0.82),
      );
    }
    return { thumb, width, height };
  } finally {
    bmp.close();
  }
}

export async function importPhotos(store: Store, placeId: string, files: File[]): Promise<Photo[]> {
  const result: Photo[] = [];
  for (const file of files) {
    if (!isImage(file)) continue;
    try {
      const exifDate = await readExifDate(file);
      const { thumb, width, height } = await makeThumb(file);
      const id = crypto.randomUUID();
      const keys = await store.writePhoto(id, file, thumb);
      result.push({
        id,
        placeId,
        file: keys.file,
        thumb: keys.thumb,
        takenAt: exifDate ?? new Date(file.lastModified).toISOString(),
        dateSource: exifDate ? 'exif' : 'file',
        originalName: file.name,
        width,
        height,
        addedAt: new Date().toISOString(),
      });
    } catch (e) {
      console.warn('Import failed for', file.name, e);
    }
  }
  return result;
}
