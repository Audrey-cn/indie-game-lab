import { gunzipSync } from 'three/addons/libs/fflate.module.js';

// The text container is offline. Model files round-trip exactly; no geometry,
// normals, UVs, skins, animation tracks or textures have been quantized.
const prefix = 'data:application/gzip;base64,';
export async function unpackGlb(url, forceFallback = false) {
  if (!url.startsWith(prefix)) throw new TypeError('Expected an inline gzip GLB');
  const raw = atob(url.slice(prefix.length));
  const gzip = Uint8Array.from(raw, c => c.charCodeAt(0));
  if (!forceFallback && typeof DecompressionStream === 'function') {
    try {
      return await new Response(new Blob([gzip]).stream().pipeThrough(new DecompressionStream('gzip'))).arrayBuffer();
    } catch {
      // Browser implementations with an unavailable gzip stream use the
      // bundled exact decoder. Corrupt data still goes through GLTF validation.
    }
  }
  const decoded = gunzipSync(gzip);
  return decoded.buffer.slice(decoded.byteOffset, decoded.byteOffset + decoded.byteLength);
}
