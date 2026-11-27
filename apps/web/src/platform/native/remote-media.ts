import { type MediaRef, mediaUrl } from '../../api/client';
import { apiFetch } from '../../api/transport';

/** A figure downloaded with the bearer token (an `<img>` cannot send it). */
export async function fetchMedia(ref: MediaRef): Promise<Blob> {
  const res = await apiFetch(mediaUrl(ref.ownerId, ref.materiaSlug, ref.path));
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return res.blob();
}

/** Figures fetched from the server and shown through object URLs, kept for the page's lifetime. */
export class RemoteMediaLoader {
  private readonly urls = new Map<string, Promise<string>>();

  load(ref: MediaRef): Promise<string> {
    const key = mediaUrl(ref.ownerId, ref.materiaSlug, ref.path);
    let url = this.urls.get(key);
    if (!url) {
      url = fetchMedia(ref).then((blob) => URL.createObjectURL(blob));
      this.urls.set(key, url);
      // A failure is not cached: the next render tries again.
      url.catch(() => this.urls.delete(key));
    }
    return url;
  }
}
