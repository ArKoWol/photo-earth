import exifr from 'exifr';
import type { Library, Photo } from '../types';
import type { Store } from '../store/Store';

const THUMB_SIZE = 512;
export const MAX_VIEW_EDGE = 3072;
const VIEW_QUALITY = 0.85;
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

async function renderJpeg(bmp: ImageBitmap, w: number, h: number, quality: number): Promise<Blob> {
  const paint = (ctx: OffscreenCanvasRenderingContext2D | CanvasRenderingContext2D) => {
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';
    ctx.fillStyle = '#fff'; // JPEG has no alpha
    ctx.fillRect(0, 0, w, h);
    ctx.drawImage(bmp, 0, 0, w, h);
  };
  if (typeof OffscreenCanvas !== 'undefined') {
    const c = new OffscreenCanvas(w, h);
    paint(c.getContext('2d')!);
    return c.convertToBlob({ type: 'image/jpeg', quality });
  }
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  paint(c.getContext('2d')!);
  return new Promise<Blob>((res, rej) =>
    c.toBlob((b) => (b ? res(b) : rej(new Error('toBlob failed'))), 'image/jpeg', quality),
  );
}

function fitSize(width: number, height: number, max: number): { w: number; h: number } {
  const scale = Math.min(1, max / Math.max(width, height));
  return { w: Math.max(1, Math.round(width * scale)), h: Math.max(1, Math.round(height * scale)) };
}

function isJpegFile(f: Blob & { name?: string }): boolean {
  return f.type === 'image/jpeg' || /\.jpe?g$/i.test(f.name ?? '');
}

interface Prepared {
  data: Blob;
  ext: string;
  width: number;
  height: number;
  thumb?: Blob;
}

/** Decide what to store for an image: the original (GIF / small JPEG) or a ≤3072px JPEG copy. */
async function prepare(file: Blob & { name?: string }, ext: string, withThumb: boolean): Promise<Prepared | null> {
  const bmp = await createImageBitmap(file, { imageOrientation: 'from-image' });
  try {
    const jpeg = isJpegFile(file);
    const gif = file.type === 'image/gif' || /\.gif$/i.test(file.name ?? '');
    const long = Math.max(bmp.width, bmp.height);
    let thumb: Blob | undefined;
    if (withThumb) {
      const t = fitSize(bmp.width, bmp.height, THUMB_SIZE);
      thumb = await renderJpeg(bmp, t.w, t.h, 0.82);
    }
    if (gif) return { data: file, ext: 'gif', width: bmp.width, height: bmp.height, thumb };
    if (jpeg && long <= MAX_VIEW_EDGE) return { data: file, ext: 'jpg', width: bmp.width, height: bmp.height, thumb };
    const v = fitSize(bmp.width, bmp.height, MAX_VIEW_EDGE);
    const view = await renderJpeg(bmp, v.w, v.h, VIEW_QUALITY);
    // Keep the original when it is already smaller than the copy (efficient JPEG/HEIC/WebP).
    const origExt = jpeg ? 'jpg' : (/\.(heic|heif|webp)$/i.exec(file.name ?? '')?.[1].toLowerCase() ?? '');
    if (origExt && view.size >= file.size) return { data: file, ext: origExt, width: bmp.width, height: bmp.height, thumb };
    void ext;
    return { data: view, ext: 'jpg', width: v.w, height: v.h, thumb };
  } finally {
    bmp.close();
  }
}

export interface ImportResult { photos: Photo[]; failed: number }

/** Import files one by one; `onEach(ok)` fires after every file and the event loop is yielded so the UI can repaint. */
export async function importPhotos(
  store: Store, placeId: string, files: File[], onEach?: (ok: boolean) => void,
): Promise<ImportResult> {
  const result: Photo[] = [];
  let failed = 0;
  for (const file of files) {
    if (!isImage(file)) continue;
    let ok = true;
    try {
      const exifDate = await readExifDate(file);
      const p = (await prepare(file, '', true))!;
      const id = crypto.randomUUID();
      const keys = await store.writePhoto(id, p.data, p.ext, p.thumb!);
      result.push({
        id,
        placeId,
        file: keys.file,
        thumb: keys.thumb,
        takenAt: exifDate ?? new Date(file.lastModified).toISOString(),
        dateSource: exifDate ? 'exif' : 'file',
        originalName: file.name,
        width: p.width,
        height: p.height,
        addedAt: new Date().toISOString(),
        compact: true,
      });
    } catch (e) {
      ok = false;
      failed++;
      console.warn('Import failed for', file.name, e);
    }
    onEach?.(ok);
    await new Promise<void>((r) => setTimeout(r, 0));
  }
  return { photos: result, failed };
}

export interface StorageInfo { count: number; bytes: number }

export async function storageInfo(store: Store, lib: Library): Promise<StorageInfo> {
  let bytes = 0;
  for (const p of lib.photos) {
    for (const key of [p.file, p.thumb]) {
      try { bytes += await store.fileSize(key); } catch { /* missing file */ }
    }
  }
  return { count: lib.photos.length, bytes };
}
