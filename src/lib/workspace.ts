import { WORKSPACE_PERSONAL, type WorkspaceType } from "@/lib/constants";

export { WORKSPACE_BUSINESS, WORKSPACE_PERSONAL } from "@/lib/constants";
export type { WorkspaceType };

export function isPersonalWorkspace(workspaceType?: string) {
  return workspaceType === WORKSPACE_PERSONAL;
}