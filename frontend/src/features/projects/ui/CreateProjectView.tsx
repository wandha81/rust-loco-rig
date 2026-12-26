"use client";

import { ArrowLeft } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import CreateProjectForm from "@/features/projects/ui/CreateProjectForm";
import { ProjectRoleBar } from "@/features/projects/ui/ProjectAdmin";
import { PageHeader } from "@/components/ui";
import { ProjectCreateInitial } from "../domain/creation";
import type { ActingRole } from "@/features/projects";
import type { AgentRosterDTO } from "@/features/agents";
import type { WorkflowDTO } from "@/features/workflows";

/**
 * The create-project hand-off page. A chat request arrives here as a link built by the
 * `rimora.projects.create` MCP tool, pre-populated with the parameters the AI gathered —
 * everything stays editable, and Cancel simply leaves without creating anything. Submission
 * goes through the same `createProject` action as the dashboard form.
 */
export default function CreateProjectView({
  role,
  agents,
  workflows,
  initial,
}: {
  role: ActingRole;
  agents: AgentRosterDTO[];
  workflows: WorkflowDTO[];
  initial: ProjectCreateInitial;
}) {
  const router = useRouter();
  return (
    <div>
      <Link href="/dashboard" className="inline-flex items-center gap-1.5 text-[12px] font-semibold text-mint-800 underline-offset-2 hover:underline">
        <ArrowLeft size={13} aria-hidden="true" />
        Back to dashboard
      </Link>
      <PageHeader eyebrow="New project" title="Create a project">
        Review the proposed parameters below — they come from your chat request and are only
        proposals. Edit anything you like, then open the project, or cancel to change your mind.
        Nothing is created until you submit.
      </PageHeader>

      {/* The operating view decides which priorities this form may open; surface it here
          (same switcher as the dashboard) so a hand-off link never dead-ends on a stale view. */}
      <div className="mt-6">
        <ProjectRoleBar role={role} />
      </div>

      <section className="card mt-4 p-5 sm:p-6">
        <CreateProjectForm
          role={role}
          agents={agents}
          workflows={workflows}
          initial={initial}
          formId="create-project-form"
          submitLabel="Open project"
          cancelHref="/dashboard"
          onCreated={(projectId) => router.push(`/project/${projectId}`)}
        />
      </section>
    </div>
  );
}
