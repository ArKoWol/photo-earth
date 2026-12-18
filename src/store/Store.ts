import type { Library, Photo } from '../types';

export interface Store {
  load(): Promise<Library>;
  save(lib: Library): Promise<void>;
  writePhoto(photoId: string, data: Blob, ext: string, thumb: Blob): Promise<{ file: string; thumb: string }>;
  /** Bytes of a stored file (photo or thumb). */
  readPhoto(key: string): Promise<Blob>;
  /** Write a photo file under photos/<id>.<ext>; returns its key. */
  putPhotoFile(photoId: string, data: Blob, ext: string): Promise<string>;
  removeFile(key: string): Promise<void>;
  fileSize(key: string): Promise<number>;
  photoUrl(key: string): Promise<string>;
  deletePhoto(photo: Photo): Promise<void>;
}
