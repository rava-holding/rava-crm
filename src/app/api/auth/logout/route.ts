import { SESSION_COOKIE, revokeSession } from "@/lib/auth";
import { redirectTo } from "@/lib/redirect";
import { cookieValue, crossOriginResponse } from "@/lib/request-security";

export async function POST(request: Request) {
  const blocked = crossOriginResponse(request);
  if (blocked) return blocked;
  await revokeSession(cookieValue(request, SESSION_COOKIE), "admin");
  const response = redirectTo(request, "/login");
  response.cookies.set(SESSION_COOKIE, "", { httpOnly: true, sameSite: "lax", path: "/", maxAge: 0, secure: process.env.NODE_ENV === "production" });
  return response;
}
