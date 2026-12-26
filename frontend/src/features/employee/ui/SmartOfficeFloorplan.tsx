"use client";

import { clampSmartRoomItem, smartRoomItemPlanRotation } from "@/features/employee/domain/workstation-preferences";
import { ITEM_FOOTPRINTS, ITEM_LABELS, ITEM_MARKS } from "./smart-office-types";
import type { SmartOfficeSceneModel } from "./use-smart-office-actions";

export function SmartOfficeFloorplan({ panel }: { panel: SmartOfficeSceneModel }) {
  const { dragPreview, editorMode, failed, finishTopDownDrag, floorplanRef, floorplanView, handleFloorplanClick, inspectorOpen, moveTopDownDrag, movingId, placementType, preferences, selectedId, setSelectedId, setTransformDraft, startTopDownDrag, suppressFloorplanClickRef, transformDraft } = panel;
  return (
    <>
    {editorMode && floorplanView === "2d" ? <div className="absolute inset-x-4 bottom-16 top-28 z-10 flex items-center justify-center lg:right-[calc(min(38vw,480px)_+_2rem)]">
      <div
        ref={floorplanRef}
        onClick={handleFloorplanClick}
        className="relative aspect-square max-h-full max-w-full overflow-hidden rounded-2xl border-4 border-[#735a48] bg-[#d7c9ae] shadow-2xl"
        style={{
          width: "min(100%, calc(100dvh - 11rem))",
          backgroundImage: "linear-gradient(to right, rgba(95,75,56,.18) 1px, transparent 1px), linear-gradient(to bottom, rgba(95,75,56,.18) 1px, transparent 1px)",
          backgroundSize: `${100 / preferences.roomSizeMeters}% ${100 / preferences.roomSizeMeters}%`,
          touchAction: "none",
        }}
        aria-label={`${preferences.roomSizeMeters} meter by ${preferences.roomSizeMeters} meter top-down private floorplan`}
      >
        <div className="pointer-events-none absolute inset-0 border border-dashed border-[#735a48]/45" />
        <span className="pointer-events-none absolute left-2 top-2 rounded-md bg-[#fffaf0]/85 px-2 py-1 text-[10px] font-bold text-[#594733]">TOP-DOWN · {preferences.roomSizeMeters} m</span>
        {preferences.roomItems.map((item, index) => {
          const footprint = ITEM_FOOTPRINTS[item.type];
          const selected = selectedId === item.id;
          const draftItem = selected && transformDraft?.id === item.id ? clampSmartRoomItem(transformDraft, preferences.roomSizeMeters) : item;
          const position = dragPreview?.id === item.id ? dragPreview : draftItem;
          const rotationY = draftItem.rotationY;
          const moving = movingId === item.id;
          return <button
            key={item.id}
            type="button"
            aria-label={`Drag ${ITEM_LABELS[item.type]} ${item.id}; position X ${position.x.toFixed(2)}, Z ${position.z.toFixed(2)} meters`}
            title={`${ITEM_LABELS[item.type]} · X ${position.x.toFixed(2)} m · Z ${position.z.toFixed(2)} m`}
            onClick={(event) => { event.stopPropagation(); if (suppressFloorplanClickRef.current) { suppressFloorplanClickRef.current = false; return; } setSelectedId(item.id); setTransformDraft({ ...item }); }}
            onPointerDown={(event) => startTopDownDrag(event, item)}
            onPointerMove={moveTopDownDrag}
            onPointerUp={(event) => { void finishTopDownDrag(event); }}
            onPointerCancel={(event) => { void finishTopDownDrag(event); }}
            className={`absolute z-10 grid place-items-center overflow-hidden rounded-lg border-2 px-1 text-[8px] font-extrabold leading-none shadow-md transition-shadow hover:z-20 hover:shadow-xl focus-visible:z-30 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ink ${selected ? "border-ink ring-2 ring-white" : "border-white/90"} ${moving ? "animate-pulse border-dashed" : "cursor-grab active:cursor-grabbing"}`}
            style={{
              left: `${50 + position.x / preferences.roomSizeMeters * 100}%`,
              top: `${50 + position.z / preferences.roomSizeMeters * 100}%`,
              width: `max(2.8rem, ${footprint.width / preferences.roomSizeMeters * 100}%)`,
              height: `max(2rem, ${footprint.depth / preferences.roomSizeMeters * 100}%)`,
              transform: `translate(-50%, -50%) rotate(${smartRoomItemPlanRotation(rotationY)}deg)`,
              zIndex: selected ? 1000 : Math.max(10, index + 10, Math.round(item.y * 20)),
              backgroundColor: item.type === "rug" ? "#a6d6c0" : item.type === "desk" || item.type === "shelf" ? "#845f49" : item.type === "plant" ? "#5d9c6e" : item.type === "monitor" || item.type === "tv" ? "#34434a" : "#f4eee3",
              color: ["desk", "shelf", "monitor", "tv", "plant"].includes(item.type) ? "#fffaf0" : "#332b24",
              touchAction: "none",
            }}
          >{ITEM_MARKS[item.type]}</button>;
        })}
        {placementType ? <div className="pointer-events-none absolute inset-x-2 bottom-2 rounded-lg bg-ink/85 px-3 py-2 text-center text-xs font-semibold text-white">Click the floor to {placementType === "move" ? "place the selected item" : `add ${ITEM_LABELS[placementType].toLowerCase()}`}</div> : null}
      </div>
    </div> : null}

    {editorMode && floorplanView === "2d" ? <>
      <span className="pointer-events-none absolute right-6 z-20 rounded-md bg-ink/85 px-2 py-1 text-[10px] font-bold uppercase tracking-wide text-white" style={{ top: inspectorOpen ? "calc(min(50dvh, 30rem) + 2.5rem)" : "7.5rem" }}>Live 3D preview</span>
      {failed ? <div className="absolute bottom-16 right-4 z-20 grid place-items-center rounded-2xl border border-line bg-paper/95 p-4 text-center shadow-float" style={{ top: inspectorOpen ? "calc(min(50dvh, 30rem) + 2rem)" : "7rem", width: "max(9rem, min(38vw, 480px))" }}><p className="text-xs leading-relaxed text-ink-2">3D preview needs WebGL. The 2D editor is still available.</p></div> : null}
    </> : null}
    </>
  );
}
