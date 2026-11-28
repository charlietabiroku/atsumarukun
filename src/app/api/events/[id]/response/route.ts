import { handleResponseRequest } from "@/lib/security/response-handler";
export async function POST(request: Request, context: { params: Promise<{ id: string }> }) {
  const { id } = await context.params;
  return handleResponseRequest(request, id);
}
