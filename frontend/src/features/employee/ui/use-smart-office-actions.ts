"use client";

import { useCallback, useEffect, type PointerEvent as ReactPointerEvent } from "react";
import { clampSmartRoomItem, DEFAULT_DISPLAY_CONTENT, isSafeSmartDisplayUrl, MAX_SMART_DISPLAY_CONTENT_LENGTH, moveSmartRoomItem } from "@/features/employee/domain/workstation-preferences";
import type { SmartDisplayContent, SmartRoomItem, SmartRoomItemType, SmartWorkstationPreferences } from "@/features/employee";
import { ITEM_LABELS, normalizeFloorRotation } from "./smart-office-types";
import type { SmartOfficeSceneState } from "./use-smart-office-scene";

export type SmartOfficeSceneModel = SmartOfficeSceneState & ReturnType<typeof useSmartOfficeActions>;

/**
 * SmartVirtualOfficeScene actions: persistence, placement, top-down
 * drag, scene callbacks, and item/display editing. Extracted verbatim
 * (slice 4af) on top of the core scene state.
 */
export function useSmartOfficeActions(core: SmartOfficeSceneState) {
  const { addTypeRef, callbacksRef, contextMenu, draft, editorMode, floorplanDragRef, floorplanRef, moveIdRef, preferencesRef, roomItemGroupsRef, saveRef, saving, screenItem, selectedId, setAdding, setContextMenu, setDragPreview, setDraft, setError, setInspectorOpen, setMessage, setMovingId, setPlacementType, setSaving, setScreenItem, setSelectedId, setTransformDraft, suppressFloorplanClickRef, transformDraft } = core;

  const persist = useCallback(async (next: SmartWorkstationPreferences) => {
    setSaving(true);
    setError("");
    setMessage("");
    try {
      if (!await saveRef.current(next)) throw new Error("Could not save this room change.");
      setMessage("Room saved");
      return true;
    } catch {
      setError("Could not save this room change. Try again.");
      return false;
    } finally {
      setSaving(false);
    }
  }, [setSaving, setError, setMessage, saveRef]);

  const placeAt = useCallback((x: number, z: number) => {
    const current = preferencesRef.current;
    const roomSize = current.roomSizeMeters;
    const half = roomSize / 2;
    const moveId = moveIdRef.current;
    let roomItems: SmartRoomItem[];
    if (moveId) {
      roomItems = current.roomItems.map((item) => item.id === moveId ? clampSmartRoomItem({ ...item, x, z }, roomSize) : item);
      moveIdRef.current = null;
      setMovingId(null);
      setPlacementType(null);
    } else {
      const type = addTypeRef.current;
      if (!type || current.roomItems.length >= 30) return;
      const id = `it-${crypto.randomUUID()}`;
      const item: SmartRoomItem = { id, type, x: Math.max(-half, Math.min(half, x)), y: 0, z: Math.max(-half, Math.min(half, z)), rotationX: 0, rotationY: 0, rotationZ: 0, ...((type === "monitor" || type === "tv") ? { displayContent: DEFAULT_DISPLAY_CONTENT } : {}) };
      roomItems = [...current.roomItems, clampSmartRoomItem(item, roomSize)];
      addTypeRef.current = null;
      setAdding(false);
      setPlacementType(null);
    }
    setContextMenu(null);
    const changedItem = roomItems.find((item) => item.id === moveId);
    if (changedItem) {
      setSelectedId(changedItem.id);
      setTransformDraft({ ...changedItem });
    }
    setMessage("Saving room…");
    void persist({ ...current, roomItems });
  }, [persist, setMovingId, setPlacementType, setAdding, setContextMenu, setSelectedId, setTransformDraft, setMessage, addTypeRef, moveIdRef, preferencesRef]);

  function startTopDownDrag(event: ReactPointerEvent<HTMLButtonElement>, item: SmartRoomItem) {
    if (addTypeRef.current || moveIdRef.current || saving) return;
    const board = floorplanRef.current;
    const rect = board?.getBoundingClientRect();
    if (!rect || rect.width === 0 || rect.height === 0) return;
    event.preventDefault();
    event.stopPropagation();
    event.currentTarget.setPointerCapture(event.pointerId);
    floorplanDragRef.current = {
      id: item.id,
      pointerId: event.pointerId,
      startClientX: event.clientX,
      startClientY: event.clientY,
      startX: item.x,
      startZ: item.z,
      rect: { left: rect.left, top: rect.top, width: rect.width, height: rect.height },
    };
    setSelectedId(item.id);
    setTransformDraft({ ...item });
    setContextMenu(null);
  }

  function moveTopDownDrag(event: ReactPointerEvent<HTMLButtonElement>) {
    const drag = floorplanDragRef.current;
    if (!drag || drag.pointerId !== event.pointerId) return;
    event.preventDefault();
    const roomSize = preferencesRef.current.roomSizeMeters;
    const original = preferencesRef.current.roomItems.find((item) => item.id === drag.id);
    if (!original) {
      floorplanDragRef.current = null;
      setDragPreview(null);
      return;
    }
    const moved = moveSmartRoomItem(
      { ...original, x: drag.startX, z: drag.startZ },
      (event.clientX - drag.startClientX) * roomSize / drag.rect.width,
      (event.clientY - drag.startClientY) * roomSize / drag.rect.height,
      roomSize,
    );
    if (!moved) return;
    setDragPreview({ id: drag.id, x: moved.x, z: moved.z });
  }

  async function finishTopDownDrag(event: ReactPointerEvent<HTMLButtonElement>) {
    const drag = floorplanDragRef.current;
    if (!drag || drag.pointerId !== event.pointerId) return;
    floorplanDragRef.current = null;
    setDragPreview(null);
    if (Math.hypot(event.clientX - drag.startClientX, event.clientY - drag.startClientY) < 4) return;
    suppressFloorplanClickRef.current = true;
    window.setTimeout(() => { suppressFloorplanClickRef.current = false; }, 0);
    const current = preferencesRef.current;
    const original = current.roomItems.find((item) => item.id === drag.id);
    if (!original) return;
    const roomSize = current.roomSizeMeters;
    const movedItem = moveSmartRoomItem(
      { ...original, x: drag.startX, z: drag.startZ },
      (event.clientX - drag.startClientX) * roomSize / drag.rect.width,
      (event.clientY - drag.startClientY) * roomSize / drag.rect.height,
      roomSize,
    );
    if (!movedItem) return;
    const roomItems = current.roomItems.map((item) => item.id === movedItem.id ? movedItem : item);
    setTransformDraft({ ...movedItem });
    if (!await persist({ ...current, roomItems })) setTransformDraft({ ...original });
  }

  function handleFloorplanClick(event: React.MouseEvent<HTMLDivElement>) {
    if (!addTypeRef.current && !moveIdRef.current) return;
    const rect = floorplanRef.current?.getBoundingClientRect();
    if (!rect || rect.width === 0 || rect.height === 0) return;
    const roomSize = preferencesRef.current.roomSizeMeters;
    const x = ((event.clientX - rect.left) / rect.width - 0.5) * roomSize;
    const z = ((event.clientY - rect.top) / rect.height - 0.5) * roomSize;
    placeAt(x, z);
  }

  useEffect(() => {
    callbacksRef.current = {
      onItemClick: (id, clientX, clientY) => {
        const item = preferencesRef.current.roomItems.find((candidate) => candidate.id === id);
        if (!item) return;
        if (editorMode) {
          setSelectedId(item.id);
          setTransformDraft({ ...item });
          setContextMenu(null);
        } else {
          setContextMenu({ item, x: Math.min(clientX, window.innerWidth - 190), y: Math.min(clientY, window.innerHeight - 160) });
        }
        setMessage("");
        setError("");
      },
      onFloorClick: placeAt,
    };
  }, [placeAt, editorMode, setSelectedId, setTransformDraft, setContextMenu, setMessage, setError, callbacksRef, preferencesRef]);

  function beginAdd(type: SmartRoomItemType) {
    addTypeRef.current = type;
    moveIdRef.current = null;
    setPlacementType(type);
    setMovingId(null);
    setContextMenu(null);
    setAdding(true);
    setError("");
    setMessage(`Click a spot in the room to place ${ITEM_LABELS[type].toLowerCase()}.`);
  }

  function beginMove(item: SmartRoomItem) {
    moveIdRef.current = item.id;
    addTypeRef.current = null;
    setPlacementType("move");
    setAdding(false);
    setMovingId(item.id);
    setContextMenu(null);
    setMessage(`Click a destination in the room to move ${ITEM_LABELS[item.type].toLowerCase()}.`);
  }

  async function removeItem(item: SmartRoomItem) {
    setContextMenu(null);
    if (selectedId === item.id) { setSelectedId(null); setTransformDraft(null); }
    const next = { ...preferencesRef.current, roomItems: preferencesRef.current.roomItems.filter((candidate) => candidate.id !== item.id) };
    await persist(next);
  }

  function editDisplay(item: SmartRoomItem) {
    setDraft(item.displayContent ?? DEFAULT_DISPLAY_CONTENT);
    setScreenItem(item);
    setContextMenu(null);
    setError("");
  }

  async function saveDisplay() {
    if (!screenItem || draft.content.length > MAX_SMART_DISPLAY_CONTENT_LENGTH) {
      setError("Display content is too long (maximum 20,000 characters).");
      return;
    }
    if (draft.kind === "url" && !isSafeSmartDisplayUrl(draft.content)) {
      setError("Enter an absolute HTTP or HTTPS URL without embedded credentials (maximum 2,048 characters).");
      return;
    }
    const roomItems = preferencesRef.current.roomItems.map((item) => item.id === screenItem.id ? { ...item, displayContent: draft } : item);
    if (await persist({ ...preferencesRef.current, roomItems })) setScreenItem(null);
  }

  async function saveTransform() {
    if (!transformDraft) return;
    const normalized = {
      ...transformDraft,
      rotationX: Math.max(-180, Math.min(180, transformDraft.rotationX)),
      rotationY: normalizeFloorRotation(transformDraft.rotationY),
      rotationZ: Math.max(-180, Math.min(180, transformDraft.rotationZ)),
    };
    const roomItems = preferencesRef.current.roomItems.map((item) => item.id === normalized.id ? clampSmartRoomItem(normalized, preferencesRef.current.roomSizeMeters) : item);
    const savedItem = roomItems.find((item) => item.id === normalized.id);
    if (savedItem && await persist({ ...preferencesRef.current, roomItems })) {
      setTransformDraft({ ...savedItem });
      setMessage("Item transform saved");
    }
  }

  function resetTransform() {
    setTransformDraft((item) => item ? { ...item, x: 0, y: 0, z: 0, rotationX: 0, rotationY: 0, rotationZ: 0 } : null);
  }

  return {
    beginAdd, beginMove, editDisplay, finishTopDownDrag, handleFloorplanClick, moveTopDownDrag,
    persist, placeAt, removeItem, resetTransform, saveDisplay, saveTransform, startTopDownDrag,
  };
}
