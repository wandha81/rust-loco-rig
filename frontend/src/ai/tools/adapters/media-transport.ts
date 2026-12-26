import "server-only";
import { lookup } from "node:dns/promises";
import { isIP } from "node:net";
import { withEgressGuard } from "@/features/tooling";

const MAX_IMAGE_BYTES = 8 * 1024 * 1024;
const IMAGE_TYPES = new Set(["image/png", "image/jpeg", "image/webp"]);

function privateAddress(address: string): boolean {
  const ip = isIP(address);
  if (ip === 4) {
    const [a, b] = address.split(".").map(Number);
    return a === 0 || a === 10 || a === 127 || a >= 224 || a === 100 && b >= 64 && b <= 127 || a === 169 && b === 254 || a === 172 && b >= 16 && b <= 31 || a === 192 && (b === 168 || b === 0);
  }
  const value = address.toLowerCase();
  if (value === "::" || value === "::1") return true;
  if (value.startsWith("fc") || value.startsWith("fd") || value.startsWith("fe8") || value.startsWith("fe9") || value.startsWith("fea") || value.startsWith("feb")) return true;
  if (value.startsWith("ff")) return true;
  if (value.startsWith("::ffff:")) {
    const v4 = value.slice(7);
    if (isIP(v4) === 4) return privateAddress(v4);
  }
  // IPv4-compatible, mapped and transition addresses are never needed for provider media.
  return value.startsWith("::") || value.includes(":ffff:") || value.startsWith("2001:db8:");
}

export async function assertPublicMediaHost(url: URL): Promise<void> {
  if (url.protocol !== "https:" || url.username || url.password || url.port && url.port !== "443") throw new Error("Unsafe media URL");
  const host = url.hostname.replace(/^\[/, "").replace(/\]$/, "").toLowerCase();
  if (host === "localhost" || host.endsWith(".localhost") || host.endsWith(".local") || host.endsWith(".internal")) throw new Error("Unsafe media host");
  const addresses = isIP(host) ? [{ address: host }] : await lookup(host, { all: true, verbatim: true });
  if (!addresses.length || addresses.some((entry) => privateAddress(entry.address))) throw new Error("Unsafe media host");
}

/** Redirect-free, timeout-bounded download with public-destination and byte limits. */
export async function downloadPublicImage(rawUrl: string): Promise<Buffer> {
  const url = new URL(rawUrl);
  if (url.protocol !== "https:" || url.username || url.password || url.port && url.port !== "443") throw new Error("Unsafe media URL");
  return withEgressGuard(rawUrl, { method: "GET", headers: {}, timeoutMs: 15_000 }, async (response, metadata) => {
    if (metadata.redirectCount !== 0 || metadata.finalUrl.origin !== url.origin || !response.ok || !IMAGE_TYPES.has((response.headers.get("content-type") ?? "").split(";")[0].trim().toLowerCase())) {
      throw new Error("Invalid media response");
    }
    return readLimitedImageResponse(response as unknown as Response);
  }, { maxRedirects: 0 });
}

export async function readLimitedImageResponse(response: Response): Promise<Buffer> {
  const declared = Number(response.headers.get("content-length") ?? 0);
  if (declared > MAX_IMAGE_BYTES || !response.body) throw new Error("Invalid media size");
  const reader = response.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      total += value.byteLength;
      if (total > MAX_IMAGE_BYTES) { await reader.cancel(); throw new Error("Invalid media size"); }
      chunks.push(value);
    }
  } finally { reader.releaseLock(); }
  const bytes = Buffer.concat(chunks.map((chunk) => Buffer.from(chunk)), total);
  validateImageDimensions(bytes);
  return bytes;
}

/** Parse actual raster dimensions; do not trust provider metadata or a claimed MIME type. */
export function validateImageDimensions(bytes: Buffer): { width: number; height: number } {
  let width = 0;
  let height = 0;
  if (bytes.length >= 24 && bytes.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]))) {
    width = bytes.readUInt32BE(16); height = bytes.readUInt32BE(20);
  } else if (bytes.length >= 32 && bytes.subarray(0, 3).equals(Buffer.from([255, 216, 255]))) {
    let offset = 2;
    while (offset + 9 < bytes.length) {
      if (bytes[offset] !== 255) { offset++; continue; }
      const marker = bytes[offset + 1];
      const length = bytes.readUInt16BE(offset + 2);
      if ([0xc0, 0xc1, 0xc2, 0xc3, 0xc5, 0xc6, 0xc7, 0xc9, 0xca, 0xcb, 0xcd, 0xce, 0xcf].includes(marker)) {
        height = bytes.readUInt16BE(offset + 5); width = bytes.readUInt16BE(offset + 7); break;
      }
      if (length < 2) break;
      offset += 2 + length;
    }
  } else if (bytes.length >= 30 && bytes.toString("ascii", 0, 4) === "RIFF" && bytes.toString("ascii", 8, 12) === "WEBP") {
    const kind = bytes.toString("ascii", 12, 16);
    if (kind === "VP8X") { width = 1 + bytes.readUIntLE(24, 3); height = 1 + bytes.readUIntLE(27, 3); }
    else if (kind === "VP8 " && bytes.length >= 30) { width = bytes.readUInt16LE(26) & 0x3fff; height = bytes.readUInt16LE(28) & 0x3fff; }
    else if (kind === "VP8L" && bytes.length >= 25) {
      const bits = bytes.readUInt32LE(21);
      width = (bits & 0x3fff) + 1; height = ((bits >> 14) & 0x3fff) + 1;
    }
  }
  if (!width || !height || width > 4096 || height > 4096 || bytes.length > MAX_IMAGE_BYTES) throw new Error("Invalid image dimensions");
  return { width, height };
}
