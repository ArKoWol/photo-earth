import { appDataDir, join } from '@tauri-apps/api/path';
import { convertFileSrc } from '@tauri-apps/api/core';
import { BaseDirectory, exists, mkdir, readFile, readTextFile, stat, remove, rename, writeFile, writeTextFile } from '@tauri-apps/plugin-fs';
import { emptyLibrary, type Library, type Photo } from '../types';
import type { Store } from './Store';

const LIB_FILE = 'library.json';
const BASE = { baseDir: BaseDirectory.AppData };

export class TauriStore implements Store {
  private ready: Promise<void> | null = null;

  private init(): Promise<void> {
    if (!this.ready) {
      this.ready = (async () => {
        for (const dir of ['', 'photos', 'thumbs']) {
          if (!(await exists(dir, BASE))) await mkdir(dir, { ...BASE, recursive: true });
        }
      })();
    }
    return this.ready;
  }

  async load(): Promise<Library> {
    await this.init();
    if (!(await exists(LIB_FILE, BASE))) return emptyLibrary();
    try {
      const lib = JSON.parse(await readTextFile(LIB_FILE, BASE)) as Library;
      return { ...emptyLibrary(), ...lib };
    } catch {
      return emptyLibrary();
    }
  }

  async save(lib: Library): Promise<void> {
    await this.init();
    const tmp = LIB_FILE + '.tmp';
    await writeTextFile(tmp, JSON.stringify(lib), BASE);
    await rename(tmp, LIB_FILE, { oldPathBaseDir: BaseDirectory.AppData, newPathBaseDir: BaseDirectory.AppData });
  }

  async writePhoto(photoId: string, data: Blob, ext: string, thumb: Blob): Promise<{ file: string; thumb: string }> {
    await this.init();
    const file = await this.putPhotoFile(photoId, data, ext);
    const thumbKey = `thumbs/${photoId}.jpg`;
    await writeFile(thumbKey, new Uint8Array(await thumb.arrayBuffer()), BASE);
    return { file, thumb: thumbKey };
  }

  async putPhotoFile(photoId: string, data: Blob, ext: string): Promise<string> {
    await this.init();
    const key = `photos/${photoId}.${ext}`;
    await writeFile(key, new Uint8Array(await data.arrayBuffer()), BASE);
    return key;
  }

  async readPhoto(key: string): Promise<Blob> {
    return new Blob([await readFile(key, BASE)]);
  }

  async removeFile(key: string): Promise<void> {
    if (await exists(key, BASE)) await remove(key, BASE);
  }

  async fileSize(key: string): Promise<number> {
    return (await stat(key, BASE)).size;
  }

  async photoUrl(key: string): Promise<string> {
    const dir = await appDataDir();
    return convertFileSrc(await join(dir, key));
  }

  async deletePhoto(photo: Photo): Promise<void> {
    for (const key of [photo.file, photo.thumb]) {
      try {
        if (await exists(key, BASE)) await remove(key, BASE);
      } catch (e) {
        console.warn('deletePhoto failed', key, e);
      }
    }
  }
}
