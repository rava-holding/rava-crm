import { CLIENT_COOKIE, revokeSession } from "@/lib/auth";
import { redirectTo } from "@/lib/redirect";
import { cookieValue, crossOriginResponse } from "@/lib/request-security";

export async function POST(request: Request) {
  const blocked = crossOriginResponse(request);
  if (blocked) return blocked;
  await revokeSession(cookieValue(request, CLIENT_COOKIE), "client");
  const response = redirectTo(request, "/client/login");
  response.cookies.set(CLIENT_COOKIE, "", { httpOnly: true, sameSite: "lax", path: "/", maxAge: 0, secure: process.env.NODE_ENV === "production" });
  return response;
}
