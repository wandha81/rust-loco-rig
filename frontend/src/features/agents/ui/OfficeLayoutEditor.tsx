"use client";

import { useOfficeLayoutEditor } from "./use-office-layout-editor";
import { useOfficeLayoutEditorActions } from "./use-office-layout-editor-actions";
import { LayoutEditorHeader } from "./LayoutEditorHeader";
import { LayoutEditorCanvas } from "./LayoutEditorCanvas";
import { LayoutEditorInspector } from "./LayoutEditorInspector";
import type { OfficeLayoutEditorProps } from "./use-office-layout-editor";

export default function OfficeLayoutEditor(props: OfficeLayoutEditorProps) {
  const core = useOfficeLayoutEditor(props);
  const panel = { ...core, ...useOfficeLayoutEditorActions(core) };
  return (
    <section className="card p-5" aria-labelledby="floorplan-editor-title">
      <LayoutEditorHeader panel={panel} />
      <div className="mt-4 grid gap-4 xl:grid-cols-[minmax(0,1fr)_270px]">
        <LayoutEditorCanvas panel={panel} />
        <LayoutEditorInspector panel={panel} />
      </div>
    </section>
  );
}
