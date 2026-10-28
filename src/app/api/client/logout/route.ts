import { CLIENT_COOKIE } from "@/lib/auth";
import { redirectTo } from "@/lib/redirect";

export async function POST(request: Request) {
  const response = redirectTo(request, "/client/login");
  response.cookies.delete(CLIENT_COOKIE);
  return response;
}
