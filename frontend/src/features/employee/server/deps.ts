import "server-only";
import { employeeAdminRepository } from "../infrastructure/admin";

export const employeeAdminDeps = {
  register: employeeAdminRepository.register,
  reset: employeeAdminRepository.reset,
  setActive: employeeAdminRepository.setActive,
};
