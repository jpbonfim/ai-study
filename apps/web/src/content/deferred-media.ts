import { parseMediaUrl } from '../api/client';
import { contentSource } from './content-source';

/**
 * Figures whose URL the page cannot load by itself (the Android app has no cookie session, and
 * downloaded figures live on the device) are rendered without `src`: the media URL goes in
 * `data-media-ref` and an observer fills `src` with what the content source resolves.
 */

const REF_ATTRIBUTE = 'data-media-ref';
const STATE_ATTRIBUTE = 'data-media-state';

/** Whether figures are rendered deferred on this platform. */
export function mediaIsDeferred(): boolean {
  return contentSource().resolvesMedia;
}

/** Moves the `src` of media-endpoint images of an HTML fragment into `data-media-ref`. */
export function deferMediaImages(html: string): string {
  if (!mediaIsDeferred() || !html.includes('<img')) return html;
  const template = document.createElement('template');
  template.innerHTML = html;
  for (const img of template.content.querySelectorAll('img[src]')) {
    const src = img.getAttribute('src') ?? '';
    if (!parseMediaUrl(src)) continue;
    img.setAttribute(REF_ATTRIBUTE, src);
    img.removeAttribute('src');
  }
  return template.innerHTML;
}

/** Attributes of an `<img>` rendered by React for a (possibly media-endpoint) URL. */
export function mediaImageProps(src: string): { src?: string; [REF_ATTRIBUTE]?: string } {
  return mediaIsDeferred() && parseMediaUrl(src) ? { [REF_ATTRIBUTE]: src } : { src };
}

function resolveImage(img: HTMLImageElement): void {
  const ref = parseMediaUrl(img.getAttribute(REF_ATTRIBUTE) ?? '');
  if (!ref || img.hasAttribute(STATE_ATTRIBUTE)) return;
  img.setAttribute(STATE_ATTRIBUTE, 'loading');
  contentSource()
    .mediaSource(ref)
    .then((url) => {
      img.src = url;
      img.setAttribute(STATE_ATTRIBUTE, 'ready');
    })
    .catch((err: unknown) => {
      img.setAttribute(STATE_ATTRIBUTE, 'error');
      console.warn(`[media] ${ref.path}:`, err);
    });
}

function resolveWithin(node: Node): void {
  if (!(node instanceof Element)) return;
  if (node instanceof HTMLImageElement && node.hasAttribute(REF_ATTRIBUTE)) resolveImage(node);
  for (const img of node.querySelectorAll<HTMLImageElement>(`img[${REF_ATTRIBUTE}]`)) resolveImage(img);
}

/** Resolves deferred figures as they enter the page (any page, any insertion path). */
export function observeDeferredMedia(root: HTMLElement = document.body): () => void {
  resolveWithin(root);
  const observer = new MutationObserver((mutations) => {
    for (const mutation of mutations) {
      if (mutation.type === 'attributes') {
        // A re-rendered element got a new reference: resolve it again.
        (mutation.target as Element).removeAttribute(STATE_ATTRIBUTE);
        resolveWithin(mutation.target);
      } else {
        mutation.addedNodes.forEach(resolveWithin);
      }
    }
  });
  observer.observe(root, { childList: true, subtree: true, attributes: true, attributeFilter: [REF_ATTRIBUTE] });
  return () => observer.disconnect();
}
