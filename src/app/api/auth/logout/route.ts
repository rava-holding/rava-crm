import { SESSION_COOKIE } from "@/lib/auth";
import { redirectTo } from "@/lib/redirect";

export async function POST(request: Request) {
  const response = redirectTo(request, "/login");
  response.cookies.delete(SESSION_COOKIE);
  return response;
}
