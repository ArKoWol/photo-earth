import { emptyLibrary, type Library, type Photo } from '../types';
import type { Store } from './Store';

const DB_NAME = 'photo-earth';
const META = 'meta';
const BLOBS = 'blobs';

function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, 1);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(META)) db.createObjectStore(META);
      if (!db.objectStoreNames.contains(BLOBS)) db.createObjectStore(BLOBS);
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

function wrap<T>(req: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

export class BrowserStore implements Store {
  private dbP: Promise<IDBDatabase> | null = null;
  private urls = new Map<string, string>();

  private db(): Promise<IDBDatabase> {
    return (this.dbP ??= openDb());
  }

  private async put(storeName: string, key: string, value: unknown): Promise<void> {
    const db = await this.db();
    await wrap(db.transaction(storeName, 'readwrite').objectStore(storeName).put(value, key));
  }

  private async get<T>(storeName: string, key: string): Promise<T | undefined> {
    const db = await this.db();
    return wrap(db.transaction(storeName).objectStore(storeName).get(key)) as Promise<T | undefined>;
  }

  async load(): Promise<Library> {
    const lib = await this.get<Library>(META, 'library');
    return lib ? { ...emptyLibrary(), ...lib } : emptyLibrary();
  }

  async save(lib: Library): Promise<void> {
    await this.put(META, 'library', JSON.parse(JSON.stringify(lib)));
  }

  async putPhotoFile(photoId: string, data: Blob, ext: string): Promise<string> {
    const key = `photos/${photoId}.${ext}`;
    await this.put(BLOBS, key, data);
    return key;
  }

  async readPhoto(key: string): Promise<Blob> {
    const blob = await this.get<Blob>(BLOBS, key);
    if (!blob) throw new Error(`Blob not found: ${key}`);
    return blob;
  }

  async removeFile(key: string): Promise<void> {
    const db = await this.db();
    await wrap(db.transaction(BLOBS, 'readwrite').objectStore(BLOBS).delete(key));
    const u = this.urls.get(key);
    if (u) {
      URL.revokeObjectURL(u);
      this.urls.delete(key);
    }
  }

  async fileSize(key: string): Promise<number> {
    return (await this.readPhoto(key)).size;
  }

  async writePhoto(photoId: string, data: Blob, ext: string, thumb: Blob): Promise<{ file: string; thumb: string }> {
    const file = await this.putPhotoFile(photoId, data, ext);
    const thumbKey = `thumbs/${photoId}.jpg`;
    await this.put(BLOBS, thumbKey, thumb);
    return { file, thumb: thumbKey };
  }

  async photoUrl(key: string): Promise<string> {
    const cached = this.urls.get(key);
    if (cached) return cached;
    const blob = await this.get<Blob>(BLOBS, key);
    if (!blob) throw new Error(`Blob not found: ${key}`);
    const url = URL.createObjectURL(blob);
    this.urls.set(key, url);
    return url;
  }

  async deletePhoto(photo: Photo): Promise<void> {
    const db = await this.db();
    for (const key of [photo.file, photo.thumb]) {
      await wrap(db.transaction(BLOBS, 'readwrite').objectStore(BLOBS).delete(key));
      const u = this.urls.get(key);
      if (u) {
        URL.revokeObjectURL(u);
        this.urls.delete(key);
      }
    }
  }
}
