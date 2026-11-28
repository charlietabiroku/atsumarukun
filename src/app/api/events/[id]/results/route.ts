import { NextResponse } from "next/server";

import { getEventById, getEventResultsById } from "@/lib/db/queries";
import { isAdminAuthenticated } from "@/lib/admin/auth";

export async function GET(
  _request: Request,
  context: { params: Promise<{ id: string }> },
) {
  const { id } = await context.params;
  const event = await getEventById(id);
  if (!event || (!event.shareEnabled && !(await isAdminAuthenticated()))) {
    return NextResponse.json({ message: "Event not found" }, { status: 404 });
  }
  const results = await getEventResultsById(id);

  if (!results) {
    return NextResponse.json({ message: "Event not found" }, { status: 404 });
  }

  return NextResponse.json(results);
}
