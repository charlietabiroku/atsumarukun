import { handleResponseRequest } from "@/lib/security/response-handler";
export async function PATCH(request: Request, context: { params: Promise<{ id: string; responseId: string }> }) {
  const { id, responseId } = await context.params;
  return handleResponseRequest(request, id, responseId);
}
