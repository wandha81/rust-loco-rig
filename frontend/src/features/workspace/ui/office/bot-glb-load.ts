import { GLTFLoader, type GLTF } from "three/examples/jsm/loaders/GLTFLoader.js";

/**
 * Shared GLB fetching/parsing for bot models: one cached ArrayBuffer
 * promise per URL, parsed on a copy so loaders never detach the cache.
 * Extracted verbatim (slice 4ax).
 */
const sharedArrayBuffers = new Map<string, Promise<ArrayBuffer>>();

export function fetchGlbArrayBuffer(url: string): Promise<ArrayBuffer> {
  // Always read blob: URLs fresh (they live in RAM and can be revoked); cache static assets.
  if (url.startsWith("blob:")) {
    return fetch(url).then((res) => {
      if (!res.ok) throw new Error(`Failed to read GLB (${res.status})`);
      return res.arrayBuffer();
    });
  }
  let cached = sharedArrayBuffers.get(url);
  if (!cached) {
    cached = fetch(url)
      .then((res) => {
        if (!res.ok) throw new Error(`Failed to fetch ${url} (${res.status})`);
        return res.arrayBuffer();
      })
      .catch((err) => {
        sharedArrayBuffers.delete(url);
        throw err;
      });
    sharedArrayBuffers.set(url, cached);
  }
  return cached;
}

export function parseGlbBuffer(buffer: ArrayBuffer): Promise<GLTF> {
  const loader = new GLTFLoader();
  // Copy slice so GLTFLoader never detaches a cached ArrayBuffer if workers transfer buffers.
  const copy = buffer.slice(0);
  return new Promise((resolve, reject) => {
    loader.parse(copy, "", resolve, reject);
  });
}
