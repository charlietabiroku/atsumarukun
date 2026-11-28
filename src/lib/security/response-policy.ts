import type { EventDetail } from "@/types/event";

export function isAcceptingResponses(event: Pick<EventDetail, "shareEnabled" | "receptionStatus" | "responseDeadline">, now = Date.now()) {
  return event.shareEnabled && event.receptionStatus === "open" &&
    (!event.responseDeadline || new Date(event.responseDeadline).getTime() > now);
}
