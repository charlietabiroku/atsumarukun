import assert from "node:assert/strict";
import test from "node:test";
import { createEvent, createResponse, updateEventAdmin } from "../src/lib/db/queries";

test("write queries request singular RPC records and preserve their returned IDs", async (t) => {
  const oldUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const oldKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
  process.env.NEXT_PUBLIC_SUPABASE_URL = "https://database.example.invalid";
  process.env.SUPABASE_SERVICE_ROLE_KEY = "test-only-server-key";
  t.after(() => {
    if (oldUrl === undefined) delete process.env.NEXT_PUBLIC_SUPABASE_URL;
    else process.env.NEXT_PUBLIC_SUPABASE_URL = oldUrl;
    if (oldKey === undefined) delete process.env.SUPABASE_SERVICE_ROLE_KEY;
    else process.env.SUPABASE_SERVICE_ROLE_KEY = oldKey;
  });
  const calls: string[] = [];
  t.mock.method(globalThis, "fetch", async (input: string | URL | Request, init?: RequestInit) => {
    const url = new URL(input instanceof Request ? input.url : String(input));
    assert.equal(url.hostname, "database.example.invalid");
    assert.equal(new Headers(init?.headers).get("accept"), "application/vnd.pgrst.object+json");
    calls.push(url.pathname);
    return new Response(JSON.stringify({ id: "saved-id", slug: "saved-slug" }), {
      status: 200, headers: { "content-type": "application/json" },
    });
  });
  assert.equal((await createEvent({ title: "Test", description: "", language: "ja", candidateDates: ["2030-01-01T19:00:00Z"] })).id, "saved-id");
  assert.equal((await updateEventAdmin({ id: "event-id", title: "Test", description: "", language: "ja", responseDeadline: null, receptionStatus: "open", shareEnabled: true,
    candidateDates: [{ id: "date-id", candidateDate: "2030-01-01T19:00:00Z", displayOrder: 0 }] })).id, "saved-id");
  assert.equal((await createResponse({ eventId: "event-id", name: "Test", items: [{ eventDateId: "date-id", status: "available" }] })).id, "saved-id");
  assert.deepEqual(calls, ["/rest/v1/rpc/create_event_atomic", "/rest/v1/rpc/update_event_atomic", "/rest/v1/rpc/save_response_atomic"]);
});
