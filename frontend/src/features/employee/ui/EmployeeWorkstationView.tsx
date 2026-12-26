"use client";

import { useEmployeeWorkstationView, type EmployeeWorkstationViewProps } from "./use-employee-workstation-view";
import { WorkstationScene } from "./WorkstationScene";
import { WorkstationChrome } from "./WorkstationChrome";
import { WorkstationHud } from "./WorkstationHud";
import { WorkstationPresence } from "./WorkstationPresence";
import { WorkstationControls } from "./WorkstationControls";
import { WorkstationChat } from "./WorkstationChat";

export default function EmployeeWorkstationView(props: EmployeeWorkstationViewProps) {
  const panel = useEmployeeWorkstationView(props);
  return (
    <main className="relative h-dvh w-full overflow-hidden bg-paper">
      <WorkstationScene panel={panel} />
      <WorkstationChrome panel={panel} />
      <WorkstationHud panel={panel} />
      <WorkstationPresence panel={panel} />
      <WorkstationControls panel={panel} />
      <WorkstationChat panel={panel} />
    </main>
  );
}
