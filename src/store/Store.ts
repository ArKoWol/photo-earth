import type { Library, Photo } from '../types';

export interface Store {
  load(): Promise<Library>;
  save(lib: Library): Promise<void>;
  writePhoto(photoId: string, original: File, thumb: Blob): Promise<{ file: string; thumb: string }>;
  photoUrl(key: string): Promise<string>;
  deletePhoto(photo: Photo): Promise<void>;
}
