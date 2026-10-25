import { NextRequest, NextResponse } from "next/server";
import { db } from "@/db";
import { activities, contacts, files, followups, projects } from "@/db/schema";
import { asc, desc, eq } from "drizzle-orm";

export const dynamic = "force-dynamic";

const text = (value: unknown) => typeof value === "string" ? value.trim() : "";
const number = (value: unknown) => Number.isFinite(Number(value)) ? Number(value) : 0;
const dateAfter = (days: number) => {
  const date = new Date();
  date.setDate(date.getDate() + days);
  return date.toISOString().slice(0, 10);
};

async function seedIfEmpty() {
  const existing = await db.select({ id: projects.id }).from(projects).limit(1);
  if (existing.length) return;

  const inserted = await db.insert(projects).values([
    { name: "بازطراحی وب‌سایت آوان", client: "استودیو آوان", description: "طراحی و توسعه تجربه‌ی جدید وب‌سایت برند آوان", status: "در حال انجام", progress: 72, dueDate: dateAfter(18), color: "#8577df" },
    { name: "هویت بصری نوما", client: "شرکت نوما", description: "تدوین هویت بصری و اقلام برند", status: "در حال انجام", progress: 45, dueDate: dateAfter(32), color: "#e3a56f" },
    { name: "کمپین بهار مانا", client: "گروه مانا", description: "برنامه‌ریزی و اجرای کمپین فصلی", status: "در انتظار", progress: 25, dueDate: dateAfter(47), color: "#79a9a3" },
    { name: "اپلیکیشن همراه رستا", client: "رستا", description: "طراحی رابط کاربری نسخه‌ی موبایل", status: "تکمیل شده", progress: 100, dueDate: dateAfter(-8), color: "#87a5cc" },
  ]).returning();

  await db.insert(contacts).values([
    { projectId: inserted[0].id, name: "سارا احمدی", role: "مدیر پروژه", company: "استودیو آوان", phone: "۰۹۱۲۳۴۵۶۷۸۹", email: "sara@avaan.ir" },
    { projectId: inserted[1].id, name: "امیر رضایی", role: "مدیرعامل", company: "شرکت نوما", phone: "۰۹۱۲۸۷۶۵۴۳۲", email: "amir@noma.ir" },
    { projectId: inserted[2].id, name: "نازنین محمدی", role: "مدیر مارکتینگ", company: "گروه مانا", phone: "۰۹۳۵۱۲۳۴۵۶۷", email: "nazanin@mana.ir" },
    { projectId: inserted[3].id, name: "علی کریمی", role: "مدیر محصول", company: "رستا", phone: "۰۹۱۹۱۲۳۴۵۶۷", email: "ali@rasta.ir" },
  ]);
  await db.insert(activities).values([
    { projectId: inserted[0].id, kind: "جلسه", title: "جلسه بررسی طرح اولیه", content: "طرح صفحه اصلی تایید شد. اصلاحات بخش خدمات تا جلسه بعد انجام شود." },
    { projectId: inserted[1].id, kind: "گفتگو", title: "گفتگو درباره پالت رنگ", content: "کارفرما رنگ‌های گرم و مینیمال را ترجیح می‌دهد." },
    { projectId: inserted[2].id, kind: "یادداشت", title: "خلاصه نیازمندی‌های کمپین", content: "تمرکز اصلی روی معرفی محصولات جدید در شبکه‌های اجتماعی است." },
  ]);
  await db.insert(followups).values([
    { projectId: inserted[0].id, title: "ارسال نسخه اصلاح‌شده طرح صفحه اصلی", dueDate: dateAfter(1), priority: "مهم" },
    { projectId: inserted[1].id, title: "هماهنگی جلسه ارائه هویت بصری", dueDate: dateAfter(3), priority: "معمولی" },
    { projectId: inserted[2].id, title: "دریافت تاییدیه بودجه کمپین", dueDate: dateAfter(5), priority: "مهم" },
  ]);
}

export async function GET() {
  try {
    await seedIfEmpty();
    const [projectRows, contactRows, activityRows, followupRows, fileRows] = await Promise.all([
      db.select().from(projects).orderBy(asc(projects.id)),
      db.select().from(contacts).orderBy(desc(contacts.createdAt), desc(contacts.id)),
      db.select().from(activities).orderBy(desc(activities.createdAt), desc(activities.id)),
      db.select().from(followups).orderBy(desc(followups.createdAt), desc(followups.id)),
      db.select().from(files).orderBy(desc(files.createdAt), desc(files.id)),
    ]);
    return NextResponse.json({ projects: projectRows, contacts: contactRows, activities: activityRows, followups: followupRows, files: fileRows });
  } catch (error) {
    console.error("CRM GET error", error);
    return NextResponse.json({ error: "دریافت اطلاعات ممکن نشد." }, { status: 500 });
  }
}

export async function POST(request: NextRequest) {
  try {
    const body = await request.json();
    const { action, payload = {} } = body;
    const projectId = number(payload.projectId);
    const id = number(payload.id);

    if (action === "project.create") {
      if (!text(payload.name)) return NextResponse.json({ error: "نام پروژه الزامی است." }, { status: 400 });
      await db.insert(projects).values({ name: text(payload.name), client: text(payload.client) || "بدون کارفرما", description: text(payload.description), status: text(payload.status) || "در حال انجام", progress: Math.max(0, Math.min(100, number(payload.progress))), dueDate: text(payload.dueDate), color: text(payload.color) || "#8577df" });
    } else if (action === "project.update") {
      if (!id) return NextResponse.json({ error: "پروژه نامعتبر است." }, { status: 400 });
      await db.update(projects).set({ name: text(payload.name), client: text(payload.client) || "بدون کارفرما", description: text(payload.description), status: text(payload.status) || "در حال انجام", progress: Math.max(0, Math.min(100, number(payload.progress))), dueDate: text(payload.dueDate), color: text(payload.color) || "#8577df" }).where(eq(projects.id, id));
    } else if (action === "project.delete") {
      await db.delete(projects).where(eq(projects.id, id));
    } else if (action === "contact.create") {
      if (!text(payload.name)) return NextResponse.json({ error: "نام مخاطب الزامی است." }, { status: 400 });
      await db.insert(contacts).values({ name: text(payload.name), role: text(payload.role), company: text(payload.company), phone: text(payload.phone), email: text(payload.email), projectId: projectId || null });
    } else if (action === "contact.delete") {
      await db.delete(contacts).where(eq(contacts.id, id));
    } else if (action === "activity.create") {
      if (!projectId || !text(payload.title)) return NextResponse.json({ error: "پروژه و عنوان الزامی‌اند." }, { status: 400 });
      await db.insert(activities).values({ projectId, kind: text(payload.kind) || "یادداشت", title: text(payload.title), content: text(payload.content) });
    } else if (action === "activity.delete") {
      await db.delete(activities).where(eq(activities.id, id));
    } else if (action === "followup.create") {
      if (!projectId || !text(payload.title)) return NextResponse.json({ error: "پروژه و عنوان الزامی‌اند." }, { status: 400 });
      await db.insert(followups).values({ projectId, title: text(payload.title), dueDate: text(payload.dueDate), priority: text(payload.priority) || "معمولی" });
    } else if (action === "followup.toggle") {
      await db.update(followups).set({ isDone: Boolean(payload.isDone) }).where(eq(followups.id, id));
    } else if (action === "followup.delete") {
      await db.delete(followups).where(eq(followups.id, id));
    } else if (action === "file.create") {
      if (!projectId || !text(payload.name) || !text(payload.dataUrl)) return NextResponse.json({ error: "فایل نامعتبر است." }, { status: 400 });
      if (text(payload.dataUrl).length > 7_000_000) return NextResponse.json({ error: "حجم فایل باید کمتر از ۵ مگابایت باشد." }, { status: 400 });
      await db.insert(files).values({ projectId, name: text(payload.name), mime: text(payload.mime) || "application/octet-stream", dataUrl: text(payload.dataUrl), category: text(payload.category) || "فایل" });
    } else if (action === "file.delete") {
      await db.delete(files).where(eq(files.id, id));
    } else {
      return NextResponse.json({ error: "درخواست نامعتبر است." }, { status: 400 });
    }
    return NextResponse.json({ success: true });
  } catch (error) {
    console.error("CRM POST error", error);
    return NextResponse.json({ error: "ذخیره اطلاعات ممکن نشد." }, { status: 500 });
  }
}
