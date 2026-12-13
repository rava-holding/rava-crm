import { asStaff, denied } from "@/db";
import { CLIENT_COOKIE, SESSION_COOKIE, sessionUser, verifyClientSession } from "@/lib/auth";
import { cookieValue } from "@/lib/request-security";

export async function adminRequest(request: Request) {
  return (await sessionUser(cookieValue(request, SESSION_COOKIE))) === 1;
}

export async function requireAdmin(request: Request) {
  if (await adminRequest(request)) return null;
  return Response.json({ error: "ابتدا وارد شوید." }, { status: 401, headers: { "Cache-Control": "no-store" } });
}

export async function clientEmail(request: Request) {
  return verifyClientSession(cookieValue(request, CLIENT_COOKIE));
}

export async function requireClient(request: Request) {
  const email = await clientEmail(request);
  return email
    ? { email }
    : {
        response: Response.json(
          { error: "ابتدا وارد شوید." },
          { status: 401, headers: { "Cache-Control": "no-store" } },
        ),
      };
}

class Rejected {
  constructor(readonly response: Response) {}
}

export async function withStaff(request: Request, fn: () => Promise<Response>) {
  const id = await sessionUser(cookieValue(request, SESSION_COOKIE));
  if (!id) return Response.json({ error: "ابتدا وارد شوید." }, { status: 401 });
  try {
    return await asStaff({ id, source: "web" }, async () => {
      const result = await fn();
      if (!result.ok) throw new Rejected(result);
      return result;
    });
  } catch (e) {
    if (e instanceof Rejected) return e.response;
    if (denied(e)) return Response.json({ error: "دسترسی لازم را ندارید." }, { status: 403 });
    throw e;
  }
}
