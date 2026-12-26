"use client";

import { TreeNode } from "./OrgTreeNode";
import type { OrganizationViewModel } from "./use-organization-view";

/**
 The reporting tree: the recursive hierarchy outline.
 */
export function OrganizationTree({ panel }: { panel: OrganizationViewModel }) {
  const { selectedId, setSelectedId, byId, tree } = panel;
  return (
    <section className="card p-5" aria-labelledby="tree-title">
      <h2 id="tree-title" className="font-display text-lg font-bold">
        Reporting tree
      </h2>
      <p className="mt-1 text-[13px] leading-relaxed text-ink-2">
        Each bot answers to the most senior bot above it in its own organization, otherwise the nearest senior bot
        in the company.
      </p>
      <ul className="mt-4 space-y-1">
        {tree.map((node) => (
          <TreeNode key={node.agent.id} node={node} byId={byId} selectedId={selectedId} onSelect={setSelectedId} depth={0} />
        ))}
      </ul>
    </section>
  );
}
