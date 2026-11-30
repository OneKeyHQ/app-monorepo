import { OneKeyLocalError } from '@onekeyhq/shared/src/errors';
import { SUPPORT_LOG_HANDOFF_TTL_MS } from '@onekeyhq/shared/src/modules3rdParty/intercom/extensionSupportLogHandoff';
import type { ISupportHandoffPhoto } from '@onekeyhq/shared/src/modules3rdParty/intercom/extensionSupportLogHandoff';
import type { IIntercomImage } from '@onekeyhq/shared/src/modules3rdParty/intercom/messengerTypes';
import { generateUUID } from '@onekeyhq/shared/src/utils/miscUtils';

const CACHE_NAME = 'onekey-support-handoff-photos';

function photoKey(id: string) {
  // Cache Storage keys use HTTP(S); this reserved address is never fetched.
  return `https://support-handoff.invalid/${id}`;
}

async function removeExpiredPhotos(cache: Cache) {
  for (const key of await cache.keys()) {
    const entry = await cache.match(key);
    if (Number(entry?.headers.get('expires')) <= Date.now()) {
      await cache.delete(key);
    }
  }
}

export async function stageSupportHandoffPhoto(
  image: IIntercomImage,
): Promise<ISupportHandoffPhoto> {
  if (!image.blob || image.blob.size !== image.size) {
    throw new OneKeyLocalError('Support photo is no longer available');
  }
  const cache = await globalThis.caches.open(CACHE_NAME);
  await removeExpiredPhotos(cache);
  const id = generateUUID();
  await cache.put(
    photoKey(id),
    new Response(image.blob, {
      headers: { expires: String(Date.now() + SUPPORT_LOG_HANDOFF_TTL_MS) },
    }),
  );
  return {
    id,
    mime: image.mime,
    size: image.size,
    width: image.width,
    height: image.height,
    filename: image.filename,
  };
}

export async function readSupportHandoffPhoto(
  photo: ISupportHandoffPhoto,
): Promise<Omit<IIntercomImage, 'path'> & { blob: Blob }> {
  const cache = await globalThis.caches.open(CACHE_NAME);
  const entry = await cache.match(photoKey(photo.id));
  if (!entry || Number(entry.headers.get('expires')) <= Date.now()) {
    throw new OneKeyLocalError('Support photo is no longer available');
  }
  return {
    blob: await entry.blob(),
    mime: photo.mime,
    size: photo.size,
    width: photo.width,
    height: photo.height,
    filename: photo.filename,
  };
}

export async function removeSupportHandoffPhoto(id: string) {
  const cache = await globalThis.caches.open(CACHE_NAME);
  await cache.delete(photoKey(id));
}
