import * as THREE from "three";
import { type GLTF } from "three/examples/jsm/loaders/GLTFLoader.js";
import * as SkeletonUtils from "three/examples/jsm/utils/SkeletonUtils.js";
import { ANIM_ORDER, matchBotClips, type BotAnim } from "@/features/workspace/ui/office/bot-anim";
import { fetchGlbArrayBuffer, parseGlbBuffer } from "./bot-glb-load";
import { attachRoleCues } from "./bot-glb-cues";
import type { BotGlbPool } from "./bot-glb-types";

/**
 * The bot GLB template pool: clone-on-instantiate with per-instance
 * animation mixers, colors, and disposal. Extracted verbatim
 * (slice 4ax).
 */
export function createBotGlbPool(): BotGlbPool {
  const templates = new Map<string, Promise<GLTF>>();
  let poolDisposed = false;

  const loadTemplate = (url: string): Promise<GLTF> => {
    let entry = templates.get(url);
    if (!entry) {
      entry = fetchGlbArrayBuffer(url)
        .then((buf) => parseGlbBuffer(buf))
        .catch((err) => {
          templates.delete(url);
          throw err;
        });
      templates.set(url, entry);
    }
    return entry;
  };

  return {
    async instantiate({ url, isCustom, agent, colors, phase }) {
      const gltf = await loadTemplate(url);
      if (poolDisposed) {
        throw new Error("Bot GLB pool disposed during load.");
      }

      const wrapper = new THREE.Group();
      const modelRoot = SkeletonUtils.clone(gltf.scene);
      wrapper.add(modelRoot);

      const shirtMats: THREE.MeshStandardMaterial[] = [];
      const hairMats: THREE.MeshStandardMaterial[] = [];
      const tieMats: THREE.MeshStandardMaterial[] = [];
      const clonedPerSource = new Map<THREE.Material, THREE.Material>();
      const cueMaterials: THREE.Material[] = [];

      modelRoot.traverse((obj) => {
        const mesh = obj as THREE.Mesh;
        if (!mesh.isMesh) return;
        mesh.castShadow = true;
        mesh.receiveShadow = true;

        const mapSlot = (source: THREE.Material): THREE.Material => {
          const name = (source.name || "").trim().toLowerCase();
          if (name !== "shirt" && name !== "hair" && name !== "tie") return source;
          let cloned = clonedPerSource.get(source);
          if (!cloned) {
            cloned = source.clone();
            clonedPerSource.set(source, cloned);
            const std = cloned as THREE.MeshStandardMaterial;
            if (std.color) {
              if (name === "shirt") shirtMats.push(std);
              else if (name === "hair") hairMats.push(std);
              else if (name === "tie") tieMats.push(std);
            }
          }
          return cloned;
        };

        if (Array.isArray(mesh.material)) {
          mesh.material = mesh.material.map(mapSlot);
        } else if (mesh.material) {
          mesh.material = mapSlot(mesh.material);
        }
      });

      const applyColors = (next: { shirt: string; hair: string; tie: string }) => {
        for (const m of shirtMats) m.color.set(next.shirt);
        for (const m of hairMats) m.color.set(next.hair);
        for (const m of tieMats) m.color.set(next.tie);
      };
      applyColors(colors);

      modelRoot.updateMatrixWorld(true);
      const rawBox = new THREE.Box3().setFromObject(modelRoot);
      const rawSize = rawBox.getSize(new THREE.Vector3());

      if (isCustom) {
        if (rawSize.y > 1e-4) {
          modelRoot.scale.multiplyScalar(1.6 / rawSize.y);
        }
        modelRoot.updateMatrixWorld(true);
        const scaledBox = new THREE.Box3().setFromObject(modelRoot);
        const scaledCenter = scaledBox.getCenter(new THREE.Vector3());
        modelRoot.position.set(
          modelRoot.position.x - scaledCenter.x,
          modelRoot.position.y - scaledBox.min.y,
          modelRoot.position.z - scaledCenter.z,
        );
      } else {
        if (rawSize.y > 1e-4 && (rawSize.y < 1 || rawSize.y > 2.5)) {
          modelRoot.scale.multiplyScalar(1.6 / rawSize.y);
        }
        modelRoot.updateMatrixWorld(true);
        const scaledBox = new THREE.Box3().setFromObject(modelRoot);
        if (Math.abs(scaledBox.min.y) > 0.02) {
          modelRoot.position.y -= scaledBox.min.y;
        }
      }

      wrapper.updateMatrixWorld(true);
      const finalBox = new THREE.Box3().setFromObject(wrapper);
      attachRoleCues(wrapper, modelRoot, agent, finalBox, cueMaterials);

      const clips = matchBotClips(gltf.animations);
      const matchedClipNames: Partial<Record<BotAnim, string>> = {};
      for (const anim of ANIM_ORDER) {
        const c = clips[anim];
        if (c) matchedClipNames[anim] = c.name;
      }

      const mixer = new THREE.AnimationMixer(modelRoot);
      const actions = new Map<THREE.AnimationClip, THREE.AnimationAction>();
      const actionFor = (clip: THREE.AnimationClip | undefined) => {
        if (!clip) return null;
        let action = actions.get(clip);
        if (!action) {
          action = mixer.clipAction(clip);
          actions.set(clip, action);
        }
        return action;
      };

      let currentAnim: BotAnim | null = null;
      let currentAction: THREE.AnimationAction | null = null;

      const setAnim = (next: BotAnim, instant: boolean) => {
        const clip = clips[next];
        const nextAction = actionFor(clip);
        if (!nextAction) {
          currentAnim = next;
          return;
        }
        if (next === currentAnim && nextAction === currentAction) return;
        currentAnim = next;
        if (nextAction === currentAction) return;

        const prev = currentAction;
        currentAction = nextAction;

        const fade = instant ? 0 : 0.2;
        const dur = Math.max(0.1, nextAction.getClip().duration);
        nextAction.reset().stopFading();
        nextAction.time = instant ? 0 : (Math.abs(phase) * 0.37) % dur;
        nextAction.setEffectiveTimeScale(1).setEffectiveWeight(1);
        if (fade > 0) nextAction.fadeIn(fade);
        nextAction.play();
        if (prev && prev !== nextAction) {
          if (fade > 0) prev.fadeOut(fade);
          else prev.stop();
        }
      };

      setAnim("Idle", true);
      mixer.update(0);

      return {
        root: wrapper,
        url,
        isCustom,
        matchedClipNames,
        applyColors,
        update(anim, dt, timeScale, reducedMotion) {
          setAnim(anim, reducedMotion);
          if (currentAction) {
            const effectiveScale =
              timeScale <= 0
                ? 0
                : reducedMotion
                  ? anim === "Idle"
                    ? 0
                    : Math.min(0.45, Math.max(0.25, timeScale * 0.45))
                  : timeScale;
            currentAction.setEffectiveTimeScale(effectiveScale);
          }
          mixer.update(dt);
        },
        disposeInstance() {
          mixer.stopAllAction();
          for (const mat of clonedPerSource.values()) mat.dispose();
          for (const mat of cueMaterials) mat.dispose();
          wrapper.traverse((obj) => {
            const mesh = obj as THREE.Mesh;
            if (mesh.isMesh && cueMaterials.includes(mesh.material as THREE.Material)) {
              mesh.geometry.dispose();
            }
          });
        },
      };
    },

    dispose() {
      poolDisposed = true;
      templates.clear();
    },
  };
}
