// The same vocabulary drives the role editor and the access preview. Keep the SQL templates in sync.
export const capabilities = {
  "projects.read": "دیدن پروژه",
  "projects.create": "ایجاد پروژه",
  "projects.edit": "ویرایش پروژه",
  "projects.delete": "حذف پروژه",
  "companies.read": "دیدن شرکت",
  "companies.create": "ایجاد شرکت",
  "companies.edit": "ویرایش شرکت",
  "companies.delete": "حذف شرکت",
  "contacts.read": "دیدن مخاطبان",
  "contacts.create": "ایجاد مخاطب",
  "contacts.edit": "ویرایش مخاطب",
  "contacts.delete": "حذف مخاطب",
  "tasks.self": "تسک‌های خودم و تغییر وضعیت",
  "tasks.read": "دیدن تسک‌های تیم",
  "tasks.create": "ساخت تسک",
  "tasks.edit": "ویرایش و واگذاری",
  "tasks.delete": "حذف تسک",
  "tasks.comment": "ثبت نظر",
  "tasks.share": "نمایش تسک در پورتال مشتری",
  "time.self": "ثبت و ویرایش ساعت خودم",
  "time.read": "دیدن کارکرد تیم",
  "time.edit": "ثبت و ویرایش ساعت تیم",
  "time.delete": "حذف ساعت",
  "files.read": "دیدن فهرست فایل‌ها",
  "files.download": "دانلود فایل",
  "files.create": "بارگذاری فایل",
  "files.delete": "حذف فایل",
  "contracts.read": "دیدن قرارداد و مبلغ",
  "contracts.edit": "ویرایش قرارداد",
  "finance.read": "مشاهده حساب‌ها",
  "finance.edit": "ثبت و ویرایش مالی",
  "finance.delete": "حذف اسناد مالی",
  "payments.edit": "ثبت پرداخت",
  "reports.read": "گزارش کامل شرکت",
  "reports.export": "خروجی PDF گزارش",
  "finance.export": "چاپ و خروجی فاکتور",
  "reports.send": "ارسال گزارش",
  "clients.manage": "مدیریت پورتال مشتری",
  "team.manage": "مدیریت کاربران و نقش‌ها",
};
export type Grant = { roleId: number; projectId?: number | null; companyId?: number | null };
export type Role = { id: number; name: string; permissions: string[]; builtin: boolean };
export type Person = { id: number; name: string };
export type Member = Person & { email: string; status: string; grants: Grant[] };
export type TeamInfo = {
  me: Person;
  people: Person[];
  users: Member[];
  roles: Role[];
  grants: Grant[];
  manage: boolean;
  shares: { noteId: number; userId: number }[];
};
export function permissionsFor(team: TeamInfo, project?: number | null, company?: number | null) {
  const grant =
    (project && team.grants.find((g) => g.projectId === project)) ||
    (company && team.grants.find((g) => g.companyId === company)) ||
    team.grants.find((g) => !g.projectId && !g.companyId);
  return team.me.id === 1
    ? Object.keys(capabilities)
    : (team.roles.find((r) => r.id === grant?.roleId)?.permissions ?? []);
}
