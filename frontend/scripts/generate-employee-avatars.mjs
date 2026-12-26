// Generates the photoreal employee avatars for the /employee workstation view from the
// Rocketbox assets (Microsoft Rocketbox, MIT — Copyright (c) 2020 Microsoft):
//   - public/glb/avatar_male.glb   (Business_Male_06)
//   - public/glb/avatar_female.glb (Business_Female_01)
// Textures are decoded from the raw TGA downloads, downscaled and embedded in the GLB.
// Clips are taken from the per-animation FBX files (Idle / Walk / Talk / Typing) and bound
// to the body skeleton by bone name; any track whose target bone the body does not carry
// is dropped so a missing facial control bone never breaks the scene.
// The raw assets are downloaded separately (see public/glb/LICENSES); pass the asset
// directory as the first CLI argument and the output directory as the second, e.g.
//   node scripts/generate-employee-avatars.mjs /path/to/assets public/glb male
//   node scripts/generate-employee-avatars.mjs /path/to/assets public/glb female
import fs from "node:fs";
import path from "node:path";
import * as THREE from "three";
import { FBXLoader } from "three/examples/jsm/loaders/FBXLoader.js";
import { TGALoader } from "three/examples/jsm/loaders/TGALoader.js";
import { GLTFExporter } from "three/examples/jsm/exporters/GLTFExporter.js";

// Node polyfills — the GLTF exporter relies on FileReader/canvas, and the FBX loader on a
// browser-ish document. The canvas shim renders DataTexture pixel data into PNG frames that
// the exporter accepts under its binary path (mimeType "image/png").
const zlib = await import("node:zlib");
const CRC_TABLE = (() => {
  const table = new Int32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    table[n] = c;
  }
  return table;
})();
function crc32(buf) {
  let c = ~0;
  for (let i = 0; i < buf.length; i++) c = CRC_TABLE[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  return ~c >>> 0;
}
function pngChunk(tag, data) {
  const chunk = Buffer.alloc(8 + data.length + 4);
  chunk.writeUInt32BE(data.length, 0);
  chunk.write(tag, 4, "ascii");
  data.copy(chunk, 8);
  chunk.writeUInt32BE(crc32(Buffer.concat([Buffer.from(tag, "ascii"), data])), 8 + data.length);
  return chunk;
}
function encodePng(width, height, rgba) {
  const stride = width * 4;
  const raw = Buffer.alloc((stride + 1) * height);
  for (let y = 0; y < height; y++) {
    raw[y * (stride + 1)] = 0;
    Buffer.from(rgba.buffer, rgba.byteOffset + y * stride, stride).copy(raw, y * (stride + 1) + 1);
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 6; // color type: RGBA
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    pngChunk("IHDR", ihdr),
    pngChunk("IDAT", zlib.deflateSync(raw, { level: 6 })),
    pngChunk("IEND", Buffer.alloc(0)),
  ]);
}

class MockCanvas {
  constructor() {
    this.width = 0;
    this.height = 0;
    this._image = null;
  }
  getContext() {
    const canvas = this;
    return {
      translate() {},
      scale() {},
      putImageData(imageData) {
        const rgba = imageData.data instanceof Uint8Array || imageData.data instanceof Uint8ClampedArray
          ? new Uint8ClampedArray(imageData.data)
          : imageData.data;
        canvas._image = { data: rgba, width: imageData.width, height: imageData.height };
      },
      drawImage(image) {
        // The normal-map path draws a canvas-like onto a canvas; the data path draws a
        // DataTexture image object. Either way, keep the raw pixels.
        const source = image._image !== undefined ? image._image : image;
        if (!source || source.data === undefined) throw new Error("Canvas mock: drawImage has no pixels.");
        canvas._image = {
          data: new Uint8ClampedArray(source.data instanceof Uint8Array ? source.data : new Uint8Array(source.data)),
          width: image.width ?? source.width,
          height: image.height ?? source.height,
        };
      },
      getImageData(x, y, w, h) {
        if (!canvas._image) throw new Error("Canvas mock: no drawn image.");
        return { data: new Uint8ClampedArray(canvas._image.data), width: canvas._image.width, height: canvas._image.height };
      },
    };
  }
  toBlob(resolve, mimeType) {
    const image = this._image;
    if (!image || image.data === undefined) throw new Error("Canvas mock: toBlob has no pixels.");
    const png = encodePng(image.width, image.height, image.data);
    resolve(new Blob([png], { type: mimeType ?? "image/png" }));
  }
  toDataURL() {
    throw new Error("Canvas mock only supports binary export.");
  }
}

globalThis.window ??= globalThis;
globalThis.self ??= globalThis;
globalThis.document = {
  createElement: (tag) => (tag === "canvas" ? new MockCanvas() : { addEventListener() {}, removeEventListener() {}, set src(_v) {} }),
  createElementNS: () => ({ addEventListener() {}, removeEventListener() {}, set src(_v) {} }),
};
globalThis.HTMLCanvasElement = MockCanvas;
globalThis.ImageData = class ImageData {
  constructor(data, width, height) {
    this.data = data;
    this.width = width;
    this.height = height;
  }
};
globalThis.FileReader = class {
  readAsArrayBuffer(blob) {
    blob.arrayBuffer().then((buf) => {
      this.result = buf;
      this.onloadend && this.onloadend({ target: this });
    });
  }
  readAsDataURL(blob) {
    blob.arrayBuffer().then((buf) => {
      this.result = "data:image/png;base64," + Buffer.from(buf).toString("base64");
      this.onloadend && this.onloadend({ target: this });
    });
  }
};

const ASSET_DIR = process.argv[2] ?? "/tmp/rb/src";
const OUT_DIR = process.argv[3] ?? "public/glb";
const VARIANT = process.argv[4] === "female" ? "female" : "male";
const PREFIX = VARIANT === "female" ? "f014" : "m025";
const BODY_FBX = VARIANT === "female" ? "Business_Female_01.fbx" : "Business_Male_06.fbx";
const CLIP_PREFIX = VARIANT === "female" ? "f_" : "m_";
const MAX_COLOR_RESOLUTION = 768;
const MAX_DETAIL_RESOLUTION = 256; // normal maps — tiny detail, half the memory
const HEIGHT = 1.7; // metres, matching the box-avatar fallback
const CLIPS = [
  { file: "idle_neutral_01", name: "Idle" },
  { file: "walk_neutral_01", name: "Walk" },
  { file: "gestic_talk_neutral_01", name: "Talk" },
  { file: "sit_table_idle_neutral_01", name: "Typing" },
];

function loadFBX(file) {
  const b = fs.readFileSync(file);
  return new FBXLoader().parse(b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength), "");
}

/** Decode one TGA, downscale it and configure it for the glTF exporter. */
function textureFromTga(name, maxResolution, srgb) {
  const file = path.join(ASSET_DIR, `${PREFIX}_${name}.tga`);
  const raw = fs.readFileSync(file);
  const loader = new TGALoader();
  const texture = loader.createDataTexture(raw.buffer.slice(raw.byteOffset, raw.byteOffset + raw.byteLength));
  const { width, height, data } = texture.image;
  if (width > maxResolution || height > maxResolution) {
    const factor = Math.min(maxResolution / width, maxResolution / height);
    const w = Math.max(1, Math.floor(width * factor));
    const h = Math.max(1, Math.floor(height * factor));
    const out = new Uint8Array(w * h * 4);
    for (let y = 0; y < h; y++) {
      const sy = Math.min(height - 1, Math.floor(y / factor));
      const rowOut = y * w * 4;
      const rowIn = sy * width * 4;
      for (let x = 0; x < w; x++) {
        const sx = Math.min(width - 1, Math.floor(x / factor));
        const di = rowOut + x * 4;
        const si = rowIn + sx * 4;
        out[di] = data[si];
        out[di + 1] = data[si + 1];
        out[di + 2] = data[si + 2];
        out[di + 3] = data[si + 3];
      }
    }
    texture.image = { data: out, width: w, height: h };
  }
  texture.flipY = false;
  texture.wrapS = THREE.ClampToEdgeWrapping;
  texture.wrapT = THREE.ClampToEdgeWrapping;
  texture.magFilter = THREE.LinearFilter;
  texture.minFilter = THREE.LinearMipmapLinearFilter;
  texture.generateMipmaps = true;
  texture.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  texture.userData = { mimeType: "image/png" };
  texture.needsUpdate = true;
  return texture;
}

/** Point the FBX body materials at the decoded textures by slot name. */
function applyTextures(root) {
  const cache = new Map();
  const texture = (name, isColor) => {
    if (!cache.has(name)) cache.set(name, textureFromTga(name, isColor ? MAX_COLOR_RESOLUTION : MAX_DETAIL_RESOLUTION, isColor));
    return cache.get(name);
  };
  root.traverse((obj) => {
    if (!obj.isMesh) return;
    const materialList = Array.isArray(obj.material) ? obj.material : [obj.material];
    const next = materialList.map((mat) => {
      const name = (mat.name || "").trim().toLowerCase();
      const slot = name === `${PREFIX}_opacity` ? "opacity" : name === `${PREFIX}_body` ? "body" : name === `${PREFIX}_head` ? "head" : null;
      if (!slot) return mat;
      // The Rocketbox FBX ships MeshPhongMaterials with specular maps that the glTF
      // exporter cannot carry without an experimental extension. Normalize to
      // MeshStandardMaterial: keep color + normal map, matte shading.
      const next = new THREE.MeshStandardMaterial({
        color: 0xffffff,
        map: texture(slot === "opacity" ? "opacity_color" : `${slot}_color`, true),
        normalMap: slot === "opacity" ? null : texture(`${slot}_normal`, false),
        roughness: 0.82,
        metalness: 0.0,
        transparent: slot === "opacity",
        side: slot === "opacity" ? THREE.DoubleSide : THREE.FrontSide,
      });
      next.name = mat.name || `${slot}`;
      if (slot === "opacity") {
        next.opacity = 0.85;
      }
      return next;
    });
    if (Array.isArray(obj.material)) obj.material = next;
    else obj.material = next[0];
  });
}

/** Load the body FBX (drop its embedded 6-track "Take 001" clip — only generated clips survive). */
function bodyScene() {
  const g = loadFBX(path.join(ASSET_DIR, BODY_FBX));
  g.animations = [];
  g.updateMatrixWorld(true);
  return g;
}

/** Attach one clip per file, keeping only tracks the body skeleton can resolve. */
function bindClips(body) {
  const boneNames = new Set();
  body.traverse((o) => { if (o.isBone) boneNames.add(o.name); });
  const clips = [];
  for (const { file, name } of CLIPS) {
    const g = loadFBX(path.join(ASSET_DIR, `${CLIP_PREFIX}${file}.fbx`));
    const source = g.animations[0];
    if (!source) throw new Error(`no animation inside ${CLIP_PREFIX}${file}.fbx`);
    // Scale tracks are constants (~1.0 on every bone) — dropping them keeps the GLB small.
    const kept = source.tracks.filter(
      (track) => boneNames.has(track.name.split(".")[0]) && !track.name.endsWith(".scale"),
    );
    clips.push(new THREE.AnimationClip(name, source.duration, kept));
    g.traverse((o) => { if (o.isMesh) o.geometry?.dispose?.(); });
  }
  return clips;
}

/** Fit the model to the scene scale: y=0 at the feet, centred on x/z, HEIGHT metres tall. */
function rescale(root) {
  const rawBox = new THREE.Box3().setFromObject(root);
  const rawHeight = Math.max(0.01, rawBox.max.y - rawBox.min.y);
  const scale = HEIGHT / rawHeight;
  root.scale.setScalar(scale);
  const scaledBox = new THREE.Box3().setFromObject(root);
  root.position.x -= (scaledBox.min.x + scaledBox.max.x) / 2;
  root.position.z -= (scaledBox.min.z + scaledBox.max.z) / 2;
  root.position.y -= scaledBox.min.y;
  root.updateMatrixWorld(true);
}

function exportAvatar(root, clips, outPath) {
  const exporter = new GLTFExporter();
  return new Promise((resolve, reject) => {
    exporter.parse(
      root,
      (result) => {
        fs.mkdirSync(path.dirname(outPath), { recursive: true });
        fs.writeFileSync(outPath, Buffer.from(result));
        console.log(`Wrote ${outPath} (${(result.byteLength / 1024 / 1024).toFixed(2)} MB, clips: ${clips.map((c) => `${c.name}(${c.duration.toFixed(1)}s,${c.tracks.length} tracks)`).join(", ")})`);
        resolve();
      },
      reject,
      { binary: true, animations: clips, maxTextureSize: 768 },
    );
  });
}

const body = bodyScene();
applyTextures(body);
const clips = bindClips(body);
rescale(body);
const outPath = path.resolve(OUT_DIR, VARIANT === "female" ? "avatar_female.glb" : "avatar_male.glb");
await exportAvatar(body, clips, outPath);
