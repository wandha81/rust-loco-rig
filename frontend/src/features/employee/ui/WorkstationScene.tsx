"use client";

import SmartVirtualOfficeScene from "@/features/employee/ui/SmartVirtualOfficeScene";
import SmartWorkstationPanels from "@/features/employee/ui/SmartWorkstationPanels";
import OfficeScene from "@/features/workspace/ui/office/OfficeScene";
import type { EmployeeWorkstationViewModel } from "./use-employee-workstation-view";

/**
 The 3D scene: the smart office or the shared office, plus its panels.
 */
export function WorkstationScene({ panel }: { panel: EmployeeWorkstationViewModel }) {
  const { chatOpen, roomPreferences, presenceBlocked, employee, bot, layout, simRef, ctxRef, saveRoomPreferences, sceneAgents, workstation, smartMode, smartData } = panel;
  return (
    <>
    {smartMode && smartData ? (
      <SmartVirtualOfficeScene
        employee={employee}
        orchestrator={bot}
        preferences={roomPreferences ?? smartData.preferences}
        onPreferencesChange={saveRoomPreferences}
        chatting={chatOpen}
      />
    ) : (
      <OfficeScene
        agents={sceneAgents}
        layout={layout}
        simRef={simRef}
        ctxRef={ctxRef}
        selectedAgentId={bot.id}
        chattingAgentId={chatOpen ? bot.id : null}
        activeRoom={null}
        focus={null}
        onPickAgent={() => {}}
        onPickRoom={() => {}}
        workstation={workstation}
        presenceUrl={presenceBlocked ? undefined : "/api/employee/presence"}
      />
    )}

    {smartMode && smartData ? <SmartWorkstationPanels data={smartData} preferences={roomPreferences ?? smartData.preferences} onPreferencesChange={saveRoomPreferences} /> : null}
    </>
  );
}
