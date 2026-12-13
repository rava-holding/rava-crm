export type TimeEntry = { userId?:number|null; internalNote?:string; id: number; projectId: number; person: string; workDate: string; minutes: number; description: string; tags: string[]; projectName: string; companyId: number | null; companyName: string; createdAt: string };
export type ClientUser = { id: number; companyId: number; email: string; name: string; createdAt: string; lastLoginAt: string | null; isPrimary: boolean };
export type ReportComment = { id: number; companyId: number; month: string; entryId: number | null; taskId: number | null; authorKind: "client" | "owner"; authorName: string; body: string; createdAt: string };
export type ReportApproval = { id: number; companyId: number; month: string; approverName: string; approverEmail: string; approvedMinutes: number; approvedAt: string };
export type ReportEmail = { id: number; companyId: number; weekStart: string; weekEnd: string; recipients: string; totalMinutes: number; note: string; sentAt: string };
