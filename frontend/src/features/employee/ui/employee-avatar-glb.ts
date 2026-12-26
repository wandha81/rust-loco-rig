import * as THREE from "three";
import { createBotGlbPool, type BotGlbInstance } from "@/features/workspace/ui/office/bot-glb";
import { buildHumanAvatar, type AvatarAgent } from "@/features/workspace/ui/office/avatar-mesh";
import type { AgentRosterDTO } from "@/features/agents";
import type { BotAnim } from "@/features/workspace/ui/office/bot-anim";

/**
 * Photoreal avatars for the employee workstation room.
 *
 * The /employee/[employeeId]/workstation route used to render procedural box figures; the
 * photoreal figures are the Rocketbox avatars (Microsoft Rocketbox, MIT) exported to
 * public/glb/avatar_{male,female}.glb by scripts/generate-employee-avatars.mjs. Each GLB
 * carries Idle / Walk / Talk / Typing clips and a 768px color / 256px normal map, so the
 * figures stay smooth without inflating the page.
 *
 * The voxel avatars in the office scene keep the full shirt/hair recolor pipeline; the
 * photoreal GLBs carry the upstream business attire baked in, so `colors` are accepted and
 * passed down but intentionally not cloned-to-material here.
 */

const AVATAR_GLB_URLS = {
  male: "/glb/avatar_male.glb",
  female: "/glb/avatar_female.glb",
} as const;

export function createAvatarLabel(text: string, color: string): THREE.Sprite {
  const canvas = document.createElement("canvas");
  canvas.width = 512;
  canvas.height = 128;
  const context = canvas.getContext("2d");
  if (context) {
    context.fillStyle = "rgba(18, 36, 32, 0.88)";
    context.beginPath();
    context.roundRect(10, 10, 492, 108, 28);
    context.fill();
    context.fillStyle = color;
    context.font = "bold 48px system-ui, sans-serif";
    context.textAlign = "center";
    context.textBaseline = "middle";
    context.fillText(text.slice(0, 24), 256, 65);
  }
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  const material = new THREE.SpriteMaterial({ map: texture, transparent: true, depthTest: false });
  const sprite = new THREE.Sprite(material);
  sprite.scale.set(1.2, 0.3, 1);
  return sprite;
}

/** A figure's box-body fallback in front of the photoreal GLB slot. */
export function addAvatarFallback(parent: THREE.Group, agent: AvatarAgent, box: (parent: THREE.Object3D, w: number, h: number, d: number, color: number, x: number, y: number, z: number) => void): THREE.Group {
  const fallback = new THREE.Group();
  parent.add(fallback);
  buildHumanAvatar(fallback, agent, undefined, box);
  return fallback;
}

export interface AvatarFigure {
  group: THREE.Group;
  fallback: THREE.Group;
}

/** Builds a figure group (fallback box body + nameplate label) for the workstation room. */
export function makeAvatarFigure(opts: {
  scene: THREE.Scene;
  boxFor: (parent: THREE.Object3D, w: number, h: number, d: number, color: number, x: number, y: number, z: number) => void;
  appearance: AvatarAgent;
  scale: number;
  position: [number, number, number];
  label: string;
  labelY: number;
}): AvatarFigure {
  const group = new THREE.Group();
  group.scale.setScalar(opts.scale);
  group.position.set(opts.position[0], opts.position[1], opts.position[2]);
  group.rotation.y = Math.PI;
  const fallback = addAvatarFallback(group, opts.appearance, opts.boxFor);
  opts.scene.add(group);
  const sprite = createAvatarLabel(opts.label, "#ffffff");
  sprite.position.set(opts.position[0], opts.labelY, opts.position[2]);
  opts.scene.add(sprite);
  return { group, fallback };
}

export function avatarGlbUrl(gender: string | undefined): string {
  return gender === "feminine" || gender === "female" ? AVATAR_GLB_URLS.female : AVATAR_GLB_URLS.male;
}

export interface PhotorealAvatar {
  /** The wrapper the pool adds to the avatar's parent group. */
  instance: BotGlbInstance;
  update(anim: BotAnim, dt: number, reducedMotion: boolean): void;
  dispose(): void;
}

export interface PhotorealAvatarSpec {
  /** Group the wrapper is added into (holds position/rotation/scale). */
  parent: THREE.Object3D;
  /** The procedural box fallback — hidden once the GLB loads. */
  fallback: THREE.Object3D;
  gender: string | undefined;
  agent: Pick<AgentRosterDTO, "isOwner" | "tier"> & { gender?: string };
  colors: { shirt: string; hair: string; tie: string };
  /** Idle phase offset so two avatars do not loop in perfect sync. */
  phase?: number;
  /** Marks the assistant figure whose avatar switches to Talk while a chat is open. */
  talks?: boolean;
}

export interface PhotorealAvatarSet {
  /** Live GLB handles; empty while loading. */
  handles: PhotorealAvatar[];
  update(dt: number, reducedMotion: boolean, talk: boolean): void;
  dispose(): void;
}

/**
 * Instantiate photoreal avatars for the room. Falls back gracefully (resolves the handles to
 * null) so the caller keeps the procedural box figures on failure. The pool is shared by
 * both figures and is disposed by `dispose()`.
 */
/**
 * Runs `run` once the browser is idle, bounded so it cannot wait forever. Returns a cancel function.
 * Without a window (tests, prerender) it runs at once, so behaviour there is unchanged.
 */
export type AvatarLoadScheduler = (run: () => void) => () => void;

export const scheduleAvatarLoadWhenIdle: AvatarLoadScheduler = (run) => {
  if (typeof window === "undefined") {
    run();
    return () => {};
  }
  if (typeof window.requestIdleCallback === "function") {
    const id = window.requestIdleCallback(run, { timeout: 1500 });
    return () => window.cancelIdleCallback(id);
  }
  const id = window.setTimeout(run, 300);
  return () => window.clearTimeout(id);
};

/**
 * Lazy avatar loading (N5.1, user decision 2026-12-25). The GLBs (about 11.7 MB each) are requested
 * only after the workstation has painted its box figures, and never if the room is disposed first.
 * The pool caches each URL once, so two figures that share a file download it once.
 */
export function attachPhotorealAvatars(
  pool: ReturnType<typeof createBotGlbPool>,
  specs: PhotorealAvatarSpec[],
  schedule: AvatarLoadScheduler = scheduleAvatarLoadWhenIdle,
): PhotorealAvatarSet {
  const handles: PhotorealAvatar[] = [];
  let disposed = false;
  let cancelScheduled: (() => void) | null = null;

  const specByHandle = new Map<PhotorealAvatar, PhotorealAvatarSpec>();
  const load = async () => {
    for (const spec of specs) {
      if (disposed) break;
      const url = avatarGlbUrl(spec.gender);
      try {
        const instance = await pool.instantiate({ url, isCustom: false, agent: spec.agent, colors: spec.colors, phase: spec.phase ?? 0 });
        if (disposed) {
          instance.disposeInstance();
          continue;
        }
        spec.parent.add(instance.root);
        spec.fallback.visible = false;
        const handle: PhotorealAvatar = {
          instance,
          update: (anim, dt, reducedMotion) => instance.update(anim, dt, 1, reducedMotion),
          dispose: () => instance.disposeInstance(),
        };
        specByHandle.set(handle, spec);
        handles.push(handle);
      } catch {
        // Fallback stays visible — nothing to clean up.
      }
    }
  };
  cancelScheduled = schedule(() => {
    cancelScheduled = null;
    void load();
  });

  return {
    handles,
    update: (dt, reducedMotion, talk) => {
      for (const handle of handles) {
        const spec = specByHandle.get(handle);
        handle.update(talk && spec?.talks ? "Talk" : "Idle", dt, reducedMotion);
      }
    },
    dispose: () => {
      disposed = true;
      cancelScheduled?.();
      cancelScheduled = null;
      for (const handle of handles) handle.dispose();
      handles.length = 0;
      specByHandle.clear();
      pool.dispose();
    },
  };
}
