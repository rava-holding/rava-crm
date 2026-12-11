import { CLIENT_COOKIE, SESSION_COOKIE, verifyClientSession, verifySession } from "@/lib/auth";
import { cookieValue } from "@/lib/request-security";

export async function adminRequest(request: Request) {
  return await verifySession(cookieValue(request, SESSION_COOKIE));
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
  return email ? { email } : { response: Response.json({ error: "ابتدا وارد شوید." }, { status: 401, headers: { "Cache-Control": "no-store" } }) };
}
