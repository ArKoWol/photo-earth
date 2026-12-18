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

export async function importPhotos(store: Store, placeId: string, files: File[]): Promise<Photo[]> {
  const result: Photo[] = [];
  for (const file of files) {
    if (!isImage(file)) continue;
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
      console.warn('Import failed for', file.name, e);
    }
  }
  return result;
}

function keyExt(key: string): string {
  const m = /\.([A-Za-z0-9]{1,8})$/.exec(key);
  return m ? m[1].toLowerCase() : '';
}

/** Stored photo that could still be shrunk: not a GIF and not a JPEG already within the size limit. */
export function needsCompression(p: Photo): boolean {
  if (p.compact) return false;
  const ext = keyExt(p.file);
  if (ext === 'gif') return false;
  if ((ext === 'jpg' || ext === 'jpeg') && Math.max(p.width, p.height) <= MAX_VIEW_EDGE) return false;
  return true;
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

export interface CompressResult {
  processed: number;
  skipped: number;
  failed: number;
  bytesBefore: number;
  bytesAfter: number;
}

/**
 * Re-encode already stored photos to the viewing copy. Per photo: write new file → `commit`
 * (updates the record AND saves the library) → delete old file if its key differs.
 */
export async function compressLibrary(
  store: Store,
  lib: Library,
  onProgress: (done: number, total: number) => void,
  commit: (id: string, patch: Partial<Pick<Photo, 'file' | 'width' | 'height' | 'compact'>>) => Promise<void>,
): Promise<CompressResult> {
  const todo = lib.photos.filter(needsCompression);
  const r: CompressResult = { processed: 0, skipped: 0, failed: 0, bytesBefore: 0, bytesAfter: 0 };
  onProgress(0, todo.length);
  let done = 0;
  for (const ph of todo) {
    try {
      const blob = await store.readPhoto(ph.file);
      const ext = keyExt(ph.file);
      const named = Object.assign(blob, { name: ph.file });
      const p = await prepare(ext ? named : blob, ext, false);
      if (!p || p.data === blob) {
        r.skipped++; // already fine (extensionless JPEG within limits, or re-encode not smaller)
        await commit(ph.id, { compact: true });
      } else {
        // Never overwrite the stored file in place: if the new key would equal the old one,
        // write under a different name so a crash mid-write can't lose the photo.
        const base = `photos/${ph.id}.${p.ext}` === ph.file ? `${ph.id}-v` : ph.id;
        const newKey = await store.putPhotoFile(base, p.data, p.ext);
        await commit(ph.id, { file: newKey, width: p.width, height: p.height, compact: true });
        if (newKey !== ph.file) await store.removeFile(ph.file);
        r.processed++;
        r.bytesBefore += blob.size;
        r.bytesAfter += p.data.size;
      }
    } catch (e) {
      console.warn('Compress failed for', ph.id, e);
      r.failed++;
    }
    onProgress(++done, todo.length);
  }
  return r;
}
