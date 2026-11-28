import { NextResponse } from "next/server";
import { ZodError } from "zod";
import { createResponse, getEventById } from "@/lib/db/queries";
import { createResponseSchema } from "@/lib/validations/response";
import { canEditResponse, grantResponseAccess } from "./response-access";
import { isAcceptingResponses } from "./response-policy";
import { sessionSecret } from "./tokens";

export async function handleResponseRequest(request: Request, eventId: string, responseId?: string) {
  try {
    const input = createResponseSchema.parse(await request.json());
    if (responseId && input.responseId && responseId !== input.responseId) {
      return NextResponse.json({ code: "invalid", message: "Invalid response ID" }, { status: 400 });
    }
    const editId = responseId ?? input.responseId;
    if (editId && !(await canEditResponse(eventId, editId))) {
      return NextResponse.json({ code: "forbidden", message: "You cannot edit this response" }, { status: 403 });
    }
    const event = await getEventById(eventId);
    if (!event || !event.shareEnabled) {
      return NextResponse.json({ code: "notFound", message: "Event not found" }, { status: 404 });
    }
    if (!isAcceptingResponses(event)) {
      return NextResponse.json({ code: "closed", message: "Responses are closed" }, { status: 409 });
    }
    // Fail before saving if a capability cannot be issued for a new respondent.
    sessionSecret();
    const response = await createResponse({
      eventId, responseId: editId, name: input.name, items: input.items, comment: input.comment,
    });
    if (!editId) await grantResponseAccess(eventId, response.id);
    return NextResponse.json({ responseId: response.id, success: true }, { status: editId ? 200 : 201 });
  } catch (error) {
    const invalid = error instanceof ZodError || error instanceof SyntaxError;
    return NextResponse.json({ code: invalid ? "invalid" : "failed", message: invalid ? "Invalid response" : "Could not save response. Please try again." }, { status: invalid ? 400 : 503 });
  }
}
