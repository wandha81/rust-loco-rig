"use client";

import { useWorkflowEditor } from "./use-workflow-editor";
import { WorkflowEditorView } from "./WorkflowEditorView";
import type { WorkflowDTO } from "../domain/workflow-format";

/**
 * One workflow definition editor: graph state from useWorkflowEditor,
 * canvas/inspector JSX from WorkflowEditorView (slice 4aj).
 */
export function WorkflowEditor({ workflow, onSaved }: {
  workflow: WorkflowDTO;
  onSaved: (saved: WorkflowDTO) => void;
}) {
  const panel = useWorkflowEditor({ workflow, onSaved });
  return <WorkflowEditorView panel={panel} />;
}
