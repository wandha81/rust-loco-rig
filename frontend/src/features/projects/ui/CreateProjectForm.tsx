"use client";

import { useCreateProjectForm, type CreateProjectFormProps } from "./use-create-project-form";
import { CreateProjectBasics } from "./CreateProjectBasics";
import { CreateProjectStaffing } from "./CreateProjectStaffing";
import { CreateProjectSchedule } from "./CreateProjectSchedule";
import { CreateProjectActions } from "./CreateProjectActions";

export default function CreateProjectForm(props: CreateProjectFormProps) {
  const panel = useCreateProjectForm(props);
  return (
    <form id={panel.formId} className="rise space-y-3" onSubmit={panel.submit} noValidate>
      <CreateProjectBasics panel={panel} />
      <CreateProjectStaffing panel={panel} />
      <CreateProjectSchedule panel={panel} />
      <CreateProjectActions panel={panel} />
    </form>
  );
}
