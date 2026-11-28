import { cookies } from "next/headers";
import { isAdminAuthenticated } from "@/lib/admin/auth";
import { signToken, verifyToken } from "./tokens";

const maxAge = 60 * 60 * 24 * 365;
const cookieName = (eventId: string) => `atsumarukun_edit_${eventId}`;

export async function canEditResponse(eventId: string, responseId: string) {
  if (await isAdminAuthenticated()) return true;
  const cookieStore = await cookies();
  return verifyToken(cookieStore.get(cookieName(eventId))?.value, `response:${eventId}:${responseId}`);
}

export async function grantResponseAccess(eventId: string, responseId: string) {
  const cookieStore = await cookies();
  cookieStore.set(cookieName(eventId), signToken(`response:${eventId}:${responseId}`, maxAge), {
    httpOnly: true, secure: process.env.NODE_ENV === "production", sameSite: "lax", path: "/", maxAge,
  });
}

export async function editableResponseIds(eventId: string, ids: string[]) {
  if (await isAdminAuthenticated()) return ids;
  const cookieStore = await cookies();
  const token = cookieStore.get(cookieName(eventId))?.value;
  return ids.filter((id) => verifyToken(token, `response:${eventId}:${id}`));
}
