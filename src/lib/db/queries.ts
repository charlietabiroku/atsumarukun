import { checkLookupError } from "@/lib/db/errors";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { buildAbsoluteUrl, buildEventUrl } from "@/lib/utils";
import { createEventSlug } from "@/lib/utils/slug";
import { scoreStatus } from "@/lib/utils/scoring";
import { EventDetail, EventRecord } from "@/types/event";
import {
  EventDateResult,
  EventResultsPayload,
  ResponseItemRecord,
  ResponseRecord,
  ResponseStatus,
  ResponseWithItems,
} from "@/types/response";

type CreateEventInput = {
  title: string;
  description: string;
  language: "ja" | "zh" | "en" | "ko";
  candidateDates: string[];
};

type UpdateEventInput = {
  id: string;
  title: string;
  description: string;
  language: "ja" | "zh" | "en" | "ko";
  candidateDates: string[];
};

type AdminUpdateEventInput = {
  id: string;
  title: string;
  description: string;
  language: "ja" | "zh" | "en" | "ko";
  responseDeadline: string | null;
  receptionStatus: "open" | "paused" | "closed";
  shareEnabled: boolean;
  candidateDates: Array<{
    id?: string;
    candidateDate: string;
    displayOrder: number;
  }>;
};

type CreateResponseInput = {
  eventId: string;
  responseId?: string;
  name: string;
  comment?: string;
  items: Array<{
    eventDateId: string;
    status: ResponseStatus;
  }>;
};

type AdminUpdateResponseInput = {
  eventId: string;
  responseId: string;
  name: string;
  comment?: string;
  items: Array<{
    eventDateId: string;
    status: ResponseStatus;
  }>;
};

export type AdminEventSummary = {
  id: string;
  slug: string;
  title: string;
  description: string | null;
  language: "ja" | "zh" | "en" | "ko";
  responseDeadline: string | null;
  receptionStatus: "open" | "paused" | "closed";
  shareEnabled: boolean;
  createdAt: string;
  shareUrl: string;
  responseCount: number;
  candidateCount: number;
  bestCandidate: {
    candidateDate: string;
    availableCount: number;
  } | null;
};

type EventDateRow = {
  id: string;
  candidate_date: string;
  display_order: number | null;
};

function normalizeDisplayOrder(index: number, value?: number | null) {
  return value ?? index;
}

function mapEventDetail(event: EventRecord, candidateDates: EventDateRow[]): EventDetail {
  return {
    id: event.id,
    slug: event.slug,
    title: event.title,
    description: event.description,
    language: event.language,
    responseDeadline: event.response_deadline,
    receptionStatus: event.reception_status,
    shareEnabled: event.share_enabled,
    createdAt: event.created_at,
    candidateDates: candidateDates.map((date, index) => ({
      id: date.id,
      candidateDate: date.candidate_date,
      displayOrder: normalizeDisplayOrder(index, date.display_order),
    })),
  };
}

async function fetchEventDates(eventId: string) {
  const supabase = createSupabaseServerClient();

  const { data, error } = await supabase
    .from("event_dates")
    .select("id, candidate_date, display_order")
    .eq("event_id", eventId)
    .order("display_order", { ascending: true })
    .order("candidate_date", { ascending: true });

  if (error) {
    throw new Error(error.message);
  }

  return (data || []) as EventDateRow[];
}

export async function createEvent(input: CreateEventInput) {
  const { data, error } = await createSupabaseServerClient().rpc("create_event_atomic", {
    p_title: input.title, p_description: input.description, p_language: input.language,
    p_slug: createEventSlug(input.title), p_dates: input.candidateDates,
  }).single<EventRecord>();
  if (error || !data) throw new Error("Could not save event. Please try again.");
  return data;
}
export async function getEventById(id: string) {
  const supabase = createSupabaseServerClient();
  const { data: event, error: eventError } = await supabase
    .from("events")
    .select("*")
    .eq("id", id)
    .single<EventRecord>();

  checkLookupError(eventError);
  if (!event) return null;

  const dates = await fetchEventDates(event.id);
  return mapEventDetail(event, dates);
}

export async function getEventBySlug(slug: string) {
  const supabase = createSupabaseServerClient();
  const { data: event, error: eventError } = await supabase
    .from("events")
    .select("*")
    .eq("slug", slug)
    .single<EventRecord>();

  checkLookupError(eventError);
  if (!event) return null;

  const dates = await fetchEventDates(event.id);
  return mapEventDetail(event, dates);
}

export async function updateEvent(input: UpdateEventInput) {
  const current = await getEventById(input.id);

  if (!current) {
    throw new Error("Event not found");
  }

  return updateEventAdmin({
    id: input.id,
    title: input.title,
    description: input.description,
    language: input.language,
    responseDeadline: current.responseDeadline,
    receptionStatus: current.receptionStatus,
    shareEnabled: current.shareEnabled,
    candidateDates: input.candidateDates.map((candidateDate, index) => ({
      id: current.candidateDates.find((item) => item.candidateDate === candidateDate)?.id,
      candidateDate,
      displayOrder: index,
    })),
  });
}

export async function updateEventAdmin(input: AdminUpdateEventInput) {
  const { data, error } = await createSupabaseServerClient().rpc("update_event_atomic", {
    p_event_id: input.id, p_event: input,
  }).single<EventRecord>();
  if (error || !data) throw new Error("Could not save event. Please try again.");
  return data;
}

export async function createResponse(input: CreateResponseInput, requireOpen = true) {
  const { data, error } = await createSupabaseServerClient().rpc("save_response_atomic", {
    p_event_id: input.eventId, p_name: input.name, p_items: input.items,
    p_response_id: input.responseId ?? null, p_comment: input.comment ?? null,
    p_require_open: requireOpen,
  }).single<ResponseRecord>();
  if (error || !data) throw new Error("Could not save response. Please try again.");
  return data;
}
export async function updateResponseAdmin(input: AdminUpdateResponseInput) {
  return createResponse({
    eventId: input.eventId,
    responseId: input.responseId,
    name: input.name,
    comment: input.comment,
    items: input.items,
  }, false);
}

export async function deleteResponseAdmin(eventId: string, responseId: string) {
  const supabase = createSupabaseServerClient();
  const { error } = await supabase
    .from("responses")
    .delete()
    .eq("id", responseId)
    .eq("event_id", eventId);

  if (error) {
    throw new Error(error.message);
  }
}

export async function deleteEventAdmin(eventId: string) {
  // Foreign-key cascades delete related records in the same transaction.
  const { error } = await createSupabaseServerClient().from("events").delete().eq("id", eventId);
  if (error) throw new Error("Could not delete event. Please try again.");
}
export async function getResponseByIdForEvent(eventId: string, responseId: string) {
  const supabase = createSupabaseServerClient();

  const { data: response, error: responseError } = await supabase
    .from("responses")
    .select("*")
    .eq("id", responseId)
    .eq("event_id", eventId)
    .single<ResponseRecord>();

  checkLookupError(responseError);
  if (!response) return null;

  const { data: items, error: itemsError } = await supabase
    .from("response_items")
    .select("*")
    .eq("response_id", responseId);

    if (itemsError) {
    throw new Error(itemsError.message);
  }

  return {
    id: response.id,
    name: response.name,
    comment: response.comment,
    createdAt: response.created_at,
    items: (items || []).map((item) => ({
      eventDateId: item.event_date_id,
      status: item.status,
    })),
  } satisfies ResponseWithItems;
}

export async function getAllEventsForAdmin() {
  const supabase = createSupabaseServerClient();
  const { data, error } = await supabase
    .from("events")
    .select("*")
    .order("created_at", { ascending: false });

  if (error) {
    throw new Error(error.message);
  }

  return (data || []) as EventRecord[];
}

export async function getAdminEventSummaries() {
  const events = await getAllEventsForAdmin();

  const summaries = await Promise.all(
    events.map(async (event) => {
      const detail = await getEventById(event.id);

      if (!detail) {
        return null;
      }

      const results = await getEventResultsFromEvent(detail);
      const bestCandidate = results.bestCandidate
        ? {
            candidateDate: results.bestCandidate.candidateDate,
            availableCount: results.bestCandidate.availableCount,
          }
        : null;

      return {
        id: detail.id,
        slug: detail.slug,
        title: detail.title,
        description: detail.description,
        language: detail.language,
        responseDeadline: detail.responseDeadline,
        receptionStatus: detail.receptionStatus,
        shareEnabled: detail.shareEnabled,
        createdAt: detail.createdAt,
        shareUrl: buildAbsoluteUrl(buildEventUrl(detail.language, detail.slug)),
        responseCount: results.responses.length,
        candidateCount: detail.candidateDates.length,
        bestCandidate,
      } satisfies AdminEventSummary;
    }),
  );

  return summaries.filter((item): item is AdminEventSummary => item !== null);
}

export async function getAdminEventById(eventId: string) {
  const event = await getEventById(eventId);

  if (!event) {
    return null;
  }

  const results = await getEventResultsById(eventId);

  if (!results) {
    return null;
  }

  return {
    event,
    results,
  };
}

export async function getEventResultsById(id: string) {
  const event = await getEventById(id);

  if (!event) {
    return null;
  }

  return getEventResultsFromEvent(event);
}

export async function getEventResultsBySlug(slug: string) {
  const event = await getEventBySlug(slug);

  if (!event) {
    return null;
  }

  return getEventResultsFromEvent(event);
}

async function getEventResultsFromEvent(event: EventDetail) {
  const supabase = createSupabaseServerClient();
  const { data: responses, error: responsesError } = await supabase
    .from("responses")
    .select("*")
    .eq("event_id", event.id);

  if (responsesError) {
    throw new Error(responsesError.message);
  }

  const responseIds = (responses as ResponseRecord[]).map((response) => response.id);
  let responseItems: ResponseItemRecord[] = [];

  if (responseIds.length > 0) {
    const { data: items, error: itemsError } = await supabase
      .from("response_items")
      .select("*")
      .in("response_id", responseIds);

    if (itemsError) {
      throw new Error(itemsError.message);
    }

    responseItems = (items || []) as ResponseItemRecord[];
  }

  const responsesWithItems: ResponseWithItems[] = (responses || [])
    .map((response) => ({
      id: response.id,
      name: response.name,
      comment: response.comment,
      createdAt: response.created_at,
      items: responseItems
        .filter((item) => item.response_id === response.id)
        .map((item) => ({
          eventDateId: item.event_date_id,
          status: item.status,
        })),
    }))
    .sort((a, b) => new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime());

  const results: EventDateResult[] = event.candidateDates.map((date) => {
    const items = responseItems.filter((item) => item.event_date_id === date.id);
    const availableCount = items.filter((item) => item.status === "available").length;
    const maybeCount = items.filter((item) => item.status === "maybe").length;
    const unavailableCount = items.filter((item) => item.status === "unavailable").length;
    const score = items.reduce((sum, item) => sum + scoreStatus(item.status), 0);

    return {
      eventDateId: date.id,
      candidateDate: date.candidateDate,
      availableCount,
      maybeCount,
      unavailableCount,
      score,
    };
  });

  const rankedResults = [...results].sort((a, b) => {
    if (b.score !== a.score) return b.score - a.score;
    if (b.availableCount !== a.availableCount) {
      return b.availableCount - a.availableCount;
    }

    return new Date(a.candidateDate).getTime() - new Date(b.candidateDate).getTime();
  });

  const totalResponses = responses?.length || 0;
  const bestCandidate = totalResponses > 0 ? (rankedResults[0] || null) : null;
  const bestCandidates = bestCandidate
    ? rankedResults.filter(
        (result) =>
          result.score === bestCandidate.score &&
          result.availableCount === bestCandidate.availableCount,
      )
    : [];

  return {
    event: {
      id: event.id,
      slug: event.slug,
      title: event.title,
      description: event.description,
      language: event.language,
    },
    candidateDates: event.candidateDates,
    bestCandidates,
    bestCandidate,
    results,
    responses: responsesWithItems,
    totalResponses,
    responseRate: {
      answered: totalResponses,
      total: null,
      percentage: null,
    },
  } satisfies EventResultsPayload;
}
