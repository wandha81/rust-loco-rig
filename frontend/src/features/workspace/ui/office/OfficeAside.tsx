"use client";

import { PROVIDER_LABEL } from "@/shared/model";
import { ROOMS } from "@/features/workspace";
import { ChatPanel } from "./ChatPanel";
import { GuardPanel } from "./GuardPanel";
import { MeetingPanel } from "./MeetingPanel";
import { ScrumPanel } from "./ScrumPanel";
import { WalkPanel } from "./WalkPanel";
import { AgentCard } from "./AgentCard";
import { AreaCard } from "./AreaCard";
import { RoomCard } from "./RoomCard";
import { Overview } from "./Overview";
import { BOT_MOVEMENT } from "./office-walk-planning";
import type { OfficeViewModel } from "./use-office-actions";

export function OfficeAside({ panel }: { panel: OfficeViewModel }) {
  const { acts, agents, asideRef, availableWalkIds, backToOverview, bookRoom, byId, callScrum, chatAgent, concierge, counts, ctx, fetchScrum, focusAgent, focusArea, focusRoom, guard, latestMeeting, linkedChat, liveMeeting, meetingActive, meetingCaller, meetingCallerAgent, minute, modelOf, modelReady, officeLayout, onlineNames, onCheckedIn, onWalkReturned, openChat, openGuard, openScreen, override, panel: panelState, panelAgent, panelProject, pickAgent, pickRoom, places, projects, replayMeeting, scrum, scrumActive, setLiveMeeting, setOverride, setPanel, showMeeting, screenHrefsForRoom, skills, staff, startWalk, stopWalk, visitorName, walkActive } = panel;
  return (
    <aside
      ref={asideRef}
      aria-label="Office details"
      className="thin-scroll scroll-mt-14 border-line bg-surface backdrop-blur-xl lg:min-h-0 lg:w-[400px] lg:shrink-0 lg:overflow-y-auto lg:border-l"
    >
      {panelState.kind === "guard" && guard ? (
        <GuardPanel
          guard={guard}
          concierge={concierge}
          hosts={staff}
          minute={minute}
          onBack={backToOverview}
          onCheckedIn={onCheckedIn}
          onAskConcierge={() => concierge && openChat(concierge.id)}
        />
      ) : panelState.kind === "chat" && chatAgent ? (
        <ChatPanel
          key={chatAgent.id}
          agent={chatAgent}
          model={modelOf(chatAgent)}
          connected={Boolean(modelOf(chatAgent) && modelReady(modelOf(chatAgent)!))}
          initialSessionId={linkedChat}
          visitorName={chatAgent.tier === "concierge" ? visitorName : null}
          suggestions={
            chatAgent.tier === "concierge"
              ? ["Which projects are at risk?", "Who should I talk to about data pipelines?", "What are the working hours?", "Where can I get lunch?"]
              : ["What are you working on?", "Which projects are at risk?", "When are the daily stand-ups?"]
          }
          onBack={() => (chatAgent.tier === "concierge" ? backToOverview() : setPanel({ kind: "agent", id: chatAgent.id }))}
        />
      ) : panelState.kind === "scrum" && panelProject ? (
        <ScrumPanel
          project={panelProject}
          agents={byId}
          state={scrum && scrum.projectId === panelProject.id ? scrum : null}
          active={scrumActive && override?.projectId === panelProject.id}
          onEnd={() => setOverride(null)}
          onRetry={() => void fetchScrum(panelProject.id)}
          onBack={() => {
            setOverride(null);
            backToOverview();
          }}
        />
      ) : panelState.kind === "walk" ? (
        <WalkPanel
          key={panelState.callerId}
          caller={byId.get(panelState.callerId) ?? null}
          agents={agents}
          availableIds={availableWalkIds}
          movement={BOT_MOVEMENT}
          liveWalk={ctx.liveWalk ?? null}
          active={walkActive}
          onStart={(inviteeIds) => startWalk(panelState.callerId, inviteeIds)}
          onBack={backToOverview}
          onEnd={stopWalk}
        />
      ) : panelState.kind === "meeting" ? (
        <MeetingPanel
          key={meetingCallerAgent?.id ?? "no-caller"}
          meetingCaller={meetingCaller}
          agents={agents}
          places={places}
          defaultRoom={panelState.room}
          live={liveMeeting}
          active={meetingActive}
          onHeld={showMeeting}
          onBack={backToOverview}
          onEnd={() => setLiveMeeting(null)}
        />
      ) : panelState.kind === "agent" && panelAgent ? (
        <AgentCard
          agent={panelAgent}
          activity={acts.get(panelAgent.id)}
          minute={minute}
          modelLabel={modelOf(panelAgent)?.label ?? null}
          providerLabel={modelOf(panelAgent) ? PROVIDER_LABEL[modelOf(panelAgent)!.provider] : null}
          connected={Boolean(modelOf(panelAgent) && modelReady(modelOf(panelAgent)!))}
          skills={skills.filter((s) => panelAgent.skillIds.includes(s.id)).map((s) => s.name)}
          projects={projects.filter((p) => p.memberIds.includes(panelAgent.id))}
          canWalk={availableWalkIds.includes(panelAgent.id) && !ctx.liveWalk}
          conveneAs={meetingCallerAgent ? { id: meetingCallerAgent.id, name: meetingCallerAgent.name } : null}
          onBack={backToOverview}
          onChat={() => openChat(panelAgent.id)}
          onLocate={() => focusAgent(panelAgent.id)}
          onWalk={() => {
            setPanel({ kind: "walk", callerId: panelAgent.id });
            focusAgent(panelAgent.id);
          }}
          onConvene={() => {
            setPanel({ kind: "meeting" });
            focusRoom("scrum");
          }}
        />
      ) : panelState.kind === "area" ? (
        <AreaCard
          key={panelState.key}
          area={(officeLayout.customRooms ?? []).find((room) => room.id === panelState.key) ?? null}
          agents={agents}
          acts={acts}
          screenHrefs={screenHrefsForRoom(panelState.key)}
          onBack={backToOverview}
          onPickAgent={pickAgent}
          onOpenScreen={openScreen}
          onBook={({ room }: { room: string }) => {
            setPanel({ kind: "meeting", room });
            focusArea(room);
          }}
        />
      ) : panelState.kind === "room" && ROOMS[panelState.key] ? (
        <RoomCard
          roomKey={panelState.key}
          agents={agents}
          acts={acts}
          projects={projects}
          guard={guard}
          concierge={concierge}
          screenHrefs={screenHrefsForRoom(panelState.key)}
          onBack={backToOverview}
          onPickAgent={pickAgent}
          onGuard={openGuard}
          onChat={openChat}
          onScrum={callScrum}
          onOpenScreen={openScreen}
          onBook={() => bookRoom(panelState.key)}
        />
      ) : (
        <Overview
          staff={staff}
          acts={acts}
          counts={counts}
          ready={minute !== null}
          projects={projects}
          guard={guard}
          concierge={concierge}
          onPickAgent={pickAgent}
          onPickRoom={pickRoom}
          onGuard={openGuard}
          onChat={openChat}
          onScrum={callScrum}
          latestMeeting={latestMeeting}
          onReplayMeeting={replayMeeting}
          onlineNames={onlineNames}
        />
      )}
    </aside>
  );
}
