import { type MediaRef, mediaUrl } from '../../api/client';
import { apiFetch } from '../../api/transport';

/**
 * Figures fetched from the server with the bearer token (an `<img>` cannot send it) and shown
 * through object URLs, kept for the lifetime of the page.
 */
export class RemoteMediaLoader {
  private readonly urls = new Map<string, Promise<string>>();

  load(ref: MediaRef): Promise<string> {
    const path = mediaUrl(ref.ownerId, ref.materiaSlug, ref.path);
    let url = this.urls.get(path);
    if (!url) {
      url = fetchAsObjectUrl(path);
      this.urls.set(path, url);
      // A failure is not cached: the next render tries again.
      url.catch(() => this.urls.delete(path));
    }
    return url;
  }
}

async function fetchAsObjectUrl(path: string): Promise<string> {
  const res = await apiFetch(path);
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return URL.createObjectURL(await res.blob());
}
