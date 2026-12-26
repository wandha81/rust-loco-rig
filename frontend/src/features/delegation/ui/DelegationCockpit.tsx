"use client";

import "@xyflow/react/dist/style.css";
import { useDelegationCockpit, type DelegationCockpitProps } from "./use-delegation-cockpit";
import { CockpitHeader } from "./CockpitHeader";
import { CockpitGraphPanel } from "./CockpitGraphPanel";
import { CockpitStreamPanel } from "./CockpitStreamPanel";
import { CockpitInspector } from "./CockpitInspector";

export default function DelegationCockpit(props: DelegationCockpitProps) {
  const panel = useDelegationCockpit(props);
  const { playError } = panel;
  return (
    <section aria-labelledby="delegation-cockpit" className="card mt-6 overflow-hidden">
      <CockpitHeader panel={panel} />
    {playError && (
      <p role="alert" className="border-b border-line bg-clay-100 px-5 py-2 text-[12px] font-medium text-clay-800">
        {playError}
      </p>
    )}
      <div className="grid min-w-0 gap-3 p-3 xl:grid-cols-[minmax(0,20rem)_minmax(0,1fr)_minmax(0,19rem)]">
        <CockpitGraphPanel panel={panel} />
        <CockpitStreamPanel panel={panel} />
        <CockpitInspector panel={panel} />
      </div>
    </section>
  );
}
