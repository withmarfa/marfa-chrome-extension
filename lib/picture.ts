import { imageBytes, type ImageDeps } from './image';
import type { PageMetadata } from './page-values';

export const MOST_PICTURE_BYTES = 2 * 1024 * 1024;

/** The bytes in base64, which crosses Chrome's messaging as text. */
export interface Picture {
  base64: string;
  type: string;
}

function toBase64(bytes: Uint8Array): string {
  let text = '';
  const chunk = 0x8000;
  for (let at = 0; at < bytes.length; at += chunk) {
    text += String.fromCharCode(...bytes.subarray(at, at + chunk));
  }
  return btoa(text);
}

/** The popup header's picture: the page's preview image, else its own icon, by the ways an image is saved. */
export async function pagePicture(
  page: Pick<PageMetadata, 'image' | 'favicon'>,
  deps: ImageDeps,
): Promise<Picture | null> {
  for (const address of [page.image, page.favicon]) {
    if (address === null) continue;
    const blob = await imageBytes(address, deps).catch(() => null);
    if (blob === null || blob.size > MOST_PICTURE_BYTES) continue;
    return { base64: toBase64(new Uint8Array(await blob.arrayBuffer())), type: blob.type };
  }
  return null;
}
