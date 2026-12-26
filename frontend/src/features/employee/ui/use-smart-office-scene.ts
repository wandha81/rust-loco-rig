"use client";

import * as THREE from "three";
import { useEffect, useRef, useState } from "react";
import { clampSmartRoomItem, DEFAULT_DISPLAY_CONTENT } from "@/features/employee/domain/workstation-preferences";
import type { SmartDisplayContent, SmartRoomItem, SmartRoomItemType } from "@/features/employee";
import { createRoom } from "./smart-office-room";
import type { ContextMenuState, FloorplanDrag, Props, SceneCallbacks } from "./smart-office-types";

export type SmartOfficeSceneState = ReturnType<typeof useSmartOfficeScene>;

/**
 * SmartVirtualOfficeScene core state: scene refs, editor UI state,
 * preference/chatting sync effects, scene lifecycle, and the 3D
 * preview sync. Extracted verbatim (slice 4af); handlers live in
 * useSmartOfficeActions.
 */
export function useSmartOfficeScene({ employee, orchestrator, preferences, onPreferencesChange, editorMode = false, chatting = false }: Props) {
  const hostRef = useRef<HTMLDivElement>(null);
  const roomItemGroupsRef = useRef(new Map<string, THREE.Group>());
  const addTypeRef = useRef<SmartRoomItemType | null>(null);
  const moveIdRef = useRef<string | null>(null);
  const preferencesRef = useRef(preferences);
  const saveRef = useRef(onPreferencesChange);
  const floorplanRef = useRef<HTMLDivElement>(null);
  const floorplanDragRef = useRef<FloorplanDrag | null>(null);
  const suppressFloorplanClickRef = useRef(false);
  const [floorplanView, setFloorplanView] = useState<"2d" | "3d">(editorMode ? "2d" : "3d");
  const [inspectorOpen, setInspectorOpen] = useState(true);
  const [dragPreview, setDragPreview] = useState<{ id: string; x: number; z: number } | null>(null);
  const [failed, setFailed] = useState(false);
  const [contextMenu, setContextMenu] = useState<ContextMenuState | null>(null);
  const [adding, setAdding] = useState(false);
  const [movingId, setMovingId] = useState<string | null>(null);
  const [placementType, setPlacementType] = useState<SmartRoomItemType | "move" | null>(null);
  const [screenItem, setScreenItem] = useState<SmartRoomItem | null>(null);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [transformDraft, setTransformDraft] = useState<SmartRoomItem | null>(null);
  const [draft, setDraft] = useState<SmartDisplayContent>(DEFAULT_DISPLAY_CONTENT);
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const callbacksRef = useRef<SceneCallbacks>({ onItemClick: () => {}, onFloorClick: () => {} });

  useEffect(() => {
    preferencesRef.current = preferences;
    saveRef.current = onPreferencesChange;
  }, [preferences, onPreferencesChange]);

  const chattingRef = useRef(chatting);

  useEffect(() => {
    chattingRef.current = chatting;
  }, [chatting]);

  useEffect(() => {
    const host = hostRef.current;
    if (!host) return;
    try {
      return createRoom(host, employee, orchestrator, {
        roomSizeMeters: preferences.roomSizeMeters,
        fairyCount: preferences.fairyCount,
        roomTheme: preferences.roomTheme,
        roomItems: preferences.roomItems,
      }, callbacksRef, addTypeRef, moveIdRef, roomItemGroupsRef, chattingRef);
    } catch (sceneError) {
      console.error("Private smart workstation room could not start", sceneError);
      const failureFrame = window.requestAnimationFrame(() => setFailed(true));
      return () => window.cancelAnimationFrame(failureFrame);
    }
  }, [employee, orchestrator, preferences.roomSizeMeters, preferences.fairyCount, preferences.roomTheme, preferences.roomItems, editorMode]);

  useEffect(() => {
    for (const item of preferences.roomItems) {
      const group = roomItemGroupsRef.current.get(item.id);
      if (!group) continue;
      const draftItem = transformDraft?.id === item.id ? transformDraft : item;
      const previewItem = clampSmartRoomItem(draftItem, preferences.roomSizeMeters);
      const position = dragPreview?.id === item.id ? dragPreview : previewItem;
      group.position.set(position.x, previewItem.y, position.z);
      group.rotation.set(
        previewItem.rotationX * Math.PI / 180,
        previewItem.rotationY * Math.PI / 180,
        previewItem.rotationZ * Math.PI / 180,
      );
    }
  }, [preferences.roomItems, preferences.roomSizeMeters, transformDraft, dragPreview]);

  const displayCount = preferences.roomItems.filter((item) => item.type === "monitor" || item.type === "tv").length;
  const selectedItem = preferences.roomItems.find((item) => item.id === selectedId) ?? null;

  return {
    addTypeRef, adding, callbacksRef, chattingRef, contextMenu, displayCount, dragPreview, draft, editorMode, moveIdRef, saveRef,
    employee, error, failed, floorplanDragRef, floorplanRef, floorplanView, hostRef, inspectorOpen,
    message, movingId, onPreferencesChange, orchestrator, placementType, preferences, preferencesRef,
    roomItemGroupsRef, saving, screenItem, selectedId, selectedItem, setAdding, setContextMenu,
    setDragPreview, setDraft, setError, setFailed, setFloorplanView, setInspectorOpen, setMessage,
    setMovingId, setPlacementType, setPref: onPreferencesChange, setSaving, setScreenItem,
    setSelectedId, setTransformDraft, suppressFloorplanClickRef, transformDraft,
  };
}
