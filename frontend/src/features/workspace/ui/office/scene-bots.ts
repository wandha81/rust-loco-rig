import * as THREE from "three";
import { buildHumanAvatar } from "./avatar-mesh";
import {
  DEFAULT_BOT_GLB_URL,
  createBotGlbPool,
  resolveBotGlbUrl,
  type BotGlbInstance,
} from "./bot-glb";
import { resolveBotOutfitColors } from "@/shared/avatar";
import type { TourAgentDTO } from "@/features/agents";
import type { BotModelMap } from "@/features/agents/ui/bot-model-store";
import { buildRanks } from "@/features/workspace/ui/office/walk-graph";
import { OFFICE_BOT_MOVEMENT_PRESETS } from "@/features/workspace";
import type { MicroPhase } from "@/features/workspace/ui/office/micro-sim";
import type { OfficeLayoutConfig, Pt } from "@/features/workspace";
import type { createBuildingHelpers } from "./scene-building";
import { RING } from "./scene-palette";
import type { Bot } from "./scene-bot-types";
import type { OfficeOptions } from "./scene-types";

interface BotsDeps {
  root: THREE.Group;
  layout: OfficeLayoutConfig;
  labels: HTMLElement;
  opts: OfficeOptions;
  helpers: ReturnType<typeof createBuildingHelpers>;
}

/**
 * Creates the office bots and the tour guest avatar: rank-ordered agents with
 * procedural/GLB bodies, click tags, hit meshes, walk state for live
 * consultations, and the tour visitor. Extracted verbatim from scene.ts
 * createOffice (slice 4v stage 4). Stable collections are returned directly;
 * the mutable `let` state crosses to later sections through accessors on the
 * returned handle (botSys) so reads/writes always see the live value.
 */
export function createOfficeBots(deps: BotsDeps) {
  const { root, layout, labels, opts, helpers } = deps;
  const { box, pickMat, screens } = helpers;

  /* ---------- bots ---------- */

  const ranks = buildRanks(opts.agents);
  const hitMeshes: THREE.Mesh[] = [];
  const botGlbPool = createBotGlbPool();
  const movement = opts.movement ?? "full";
  const movementPreset = OFFICE_BOT_MOVEMENT_PRESETS[movement];
  const alwaysOn = opts.alwaysOn === true;
  // A static office also stops the decorative peer visits, so every bot stays at its desk.
  const enableMicroSim = (opts.enableMicroSim ?? true) && movementPreset.scheduleMovement;
  let chattingAgentId: number | null = opts.chattingAgentId ?? null;
  let modelOverrides: BotModelMap | undefined = opts.modelOverrides;
  let disposed = false;

  function loadBotModel(b: Bot) {
    const override = modelOverrides?.get(b.agent.id);
    const nextUrl = resolveBotGlbUrl(b.agent, override?.url);
    const isCustom = Boolean(override);
    if (b.glbUrl === nextUrl && (b.glbInstance || b.glbLoadingUrl === nextUrl)) return;
    b.glbUrl = nextUrl;
    b.glbLoadingUrl = nextUrl;
    const token = ++b.glbRequestToken;

    if (b.glbInstance) {
      b.inner.remove(b.glbInstance.root);
      b.glbInstance.disposeInstance();
      b.glbInstance = null;
      b.fallback.visible = true;
    }

    const colors = resolveBotOutfitColors(b.agent, opts.dressCodeStyle);
    void botGlbPool
      .instantiate({
        url: nextUrl,
        isCustom,
        agent: b.agent,
        colors,
        phase: b.phase,
      })
      .then((instance) => {
        if (disposed || token !== b.glbRequestToken) {
          instance.disposeInstance();
          return;
        }
        b.glbLoadingUrl = null;
        b.glbInstance = instance;
        b.fallback.visible = false;
        b.inner.position.set(0, 0, 0);
        b.inner.rotation.set(0, 0, 0);
        b.inner.add(instance.root);
      })
      .catch((err) => {
        if (!disposed && token === b.glbRequestToken) {
          b.glbLoadingUrl = null;
          console.warn(`Using procedural fallback for ${b.agent.name}`, err);
          b.fallback.visible = true;
        }
      });
  }

  function makeBot(a: TourAgentDTO, index: number): Bot {
    const group = new THREE.Group();
    const inner = new THREE.Group();
    group.add(inner);

    const fallback = new THREE.Group();
    inner.add(fallback);
    buildHumanAvatar(fallback, a, opts.dressCodeStyle, box);

    const ringMat = new THREE.MeshBasicMaterial({ color: RING.work, transparent: true, opacity: 0.95, depthWrite: false });
    const ring = new THREE.Mesh(new THREE.RingGeometry(0.4, 0.5, 36), ringMat);
    ring.rotation.x = -Math.PI / 2;
    ring.position.y = 0.045;
    group.add(ring);

    const hit = new THREE.Mesh(new THREE.CylinderGeometry(0.55, 0.55, 1.8, 10), pickMat);
    hit.position.y = 0.9;
    hit.userData.agentId = a.id;
    group.add(hit);
    hitMeshes.push(hit);

    root.add(group);

    const cta = a.tier === "security" || a.tier === "concierge";
    const tag = document.createElement("button");
    tag.type = "button";
    tag.className = "office-tag";
    tag.dataset.cta = cta ? "1" : "0";
    tag.style.display = "none";
    const nameEl = document.createElement("strong");
    nameEl.textContent = a.tier === "security" ? `${a.name} · Security` : a.tier === "concierge" ? `${a.name} · Concierge` : a.name;
    const statusEl = document.createElement("span");
    statusEl.textContent = a.tier === "security" ? "Check in here" : a.tier === "concierge" ? "Ask me anything" : "";
    statusEl.className = "long";
    tag.append(nameEl, statusEl);
    if (cta) {
      const mini = document.createElement("span");
      mini.className = "mini";
      mini.textContent = a.tier === "security" ? "Check in" : `Ask ${a.name}`;
      tag.append(mini);
    }
    tag.setAttribute(
      "aria-label",
      a.tier === "security" ? `Check in with ${a.name}, the security guard` : a.tier === "concierge" ? `Chat with ${a.name}, the concierge` : `${a.name}, ${a.title}`,
    );
    tag.addEventListener("click", () => opts.onPickAgent(a.id));
    labels.appendChild(tag);

    const bot: Bot = {
      agent: a,
      group,
      inner,
      fallback,
      glbInstance: null,
      glbUrl: "",
      glbLoadingUrl: null,
      glbRequestToken: 0,
      micro: null,
      ring,
      ringMat,
      screen: screens.get(`${a.room}:${a.deskIndex}`) ?? null,
      tag,
      statusEl,
      statusText: statusEl.textContent ?? "",
      cta,
      pos: [0, 0],
      node: [0, 0],
      path: [],
      destKey: "",
      journeyId: null,
      journeyIndex: 0,
      blockedDestKey: null,
      yieldStart: null,
      lastReroute: -10,
      face: 0,
      heading: 0,
      restFace: 0,
      movable: true,
      phase: index * 1.7,
    };
    loadBotModel(bot);
    return bot;
  }

  const bots = opts.agents.map(makeBot);
  const botById = new Map(bots.map((b) => [b.agent.id, b]));
  let liveWalkId: number | null = null;
  let liveWalkIndex = 0;
  const returnedWalkIds = new Set<number>();
  const tourGuest = opts.tour ? new THREE.Group() : null;
  const tourGuestInner = opts.tour ? new THREE.Group() : null;
  const tourGuestFallback = opts.tour ? new THREE.Group() : null;
  let tourGuestGlb: BotGlbInstance | null = null;
  let tourGuestRing: THREE.Mesh | null = null;
  const tourPosition: Pt = opts.tour
    ? [layout.rooms.lobby.x, layout.rooms.lobby.z + layout.rooms.lobby.depth / 2 - 0.8]
    : [0, 0];
  let tourYaw = Math.PI;
  let tourRoom: string | null = null;
  let tourDrag: { x: number; y: number } | null = null;
  if (tourGuest && tourGuestInner && tourGuestFallback) {
    const visitorAgent: Pick<
      TourAgentDTO,
      "id" | "gender" | "avatar" | "accent" | "isOwner" | "tier" | "shirtColor" | "hairColor"
    > = {
      id: 0,
      gender: "neutral",
      avatar: "reed",
      accent: "#456fce",
      shirtColor: "#456fce",
      hairColor: "#2d1b10",
      isOwner: false,
      tier: "employee",
    };
    buildHumanAvatar(tourGuestFallback, visitorAgent, opts.dressCodeStyle, box);
    tourGuestInner.add(tourGuestFallback);
    tourGuest.add(tourGuestInner);

    const ringMat = new THREE.MeshBasicMaterial({
      color: 0x456fce,
      transparent: true,
      opacity: 0.95,
      depthWrite: false,
    });
    tourGuestRing = new THREE.Mesh(new THREE.RingGeometry(0.4, 0.5, 36), ringMat);
    tourGuestRing.rotation.x = -Math.PI / 2;
    tourGuestRing.position.y = 0.045;
    tourGuest.add(tourGuestRing);

    tourGuest.position.set(tourPosition[0], 0, tourPosition[1]);
    root.add(tourGuest);

    const visitorColors = resolveBotOutfitColors(visitorAgent, opts.dressCodeStyle);
    void botGlbPool
      .instantiate({
        url: DEFAULT_BOT_GLB_URL,
        isCustom: false,
        agent: visitorAgent,
        colors: visitorColors,
        phase: 0.5,
      })
      .then((instance) => {
        if (disposed) {
          instance.disposeInstance();
          return;
        }
        tourGuestGlb = instance;
        tourGuestFallback.visible = false;
        tourGuestInner.position.set(0, 0, 0);
        tourGuestInner.rotation.set(0, 0, 0);
        tourGuestInner.add(instance.root);
      })
      .catch((err) => {
        if (!disposed) {
          console.warn("Using procedural fallback for tour visitor", err);
          tourGuestFallback.visible = true;
        }
      });
  }

  return {
    ranks,
    hitMeshes,
    botGlbPool,
    movement,
    movementPreset,
    alwaysOn,
    enableMicroSim,
    loadBotModel,
    bots,
    botById,
    returnedWalkIds,
    tourGuest,
    tourGuestInner,
    tourPosition,
    get chattingAgentId() { return chattingAgentId; },
    set chattingAgentId(value: number | null) { chattingAgentId = value; },
    get modelOverrides() { return modelOverrides; },
    set modelOverrides(value: BotModelMap | undefined) { modelOverrides = value; },
    get disposed() { return disposed; },
    set disposed(value: boolean) { disposed = value; },
    get liveWalkId() { return liveWalkId; },
    set liveWalkId(value: number | null) { liveWalkId = value; },
    get liveWalkIndex() { return liveWalkIndex; },
    set liveWalkIndex(value: number) { liveWalkIndex = value; },
    get tourGuestGlb() { return tourGuestGlb; },
    set tourGuestGlb(value: BotGlbInstance | null) { tourGuestGlb = value; },
    get tourGuestRing() { return tourGuestRing; },
    set tourGuestRing(value: THREE.Mesh | null) { tourGuestRing = value; },
    get tourYaw() { return tourYaw; },
    set tourYaw(value: number) { tourYaw = value; },
    get tourRoom() { return tourRoom; },
    set tourRoom(value: string | null) { tourRoom = value; },
    get tourDrag() { return tourDrag; },
    set tourDrag(value: { x: number; y: number } | null) { tourDrag = value; },
  };
}
