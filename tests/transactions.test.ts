import { PGlite } from "@electric-sql/pglite";
import { readFile } from "node:fs/promises";
import assert from "node:assert/strict";
import test from "node:test";

test("database writes are atomic, scoped and closed to public roles", async (t) => {
  const db = new PGlite();
  t.after(() => db.close());
  await db.exec("create role anon; create role authenticated; create role service_role bypassrls;");
  const schema = await readFile("supabase/schema.sql", "utf8");
  // gen_random_uuid is built in; this isolated PostgreSQL runtime needs no pgcrypto extension.
  await db.exec(schema.replace("create extension if not exists pgcrypto;", ""));
  await db.exec(await readFile("supabase/secure-writes.sql", "utf8"));
  const date = "2030-01-01T19:00:00Z";
  const created = await db.query<{ id: string }>(
    "select id from public.create_event_atomic($1,$2,$3,$4,$5::jsonb)",
    ["Test", "", "ja", "test", JSON.stringify([date])],
  );
  const eventId = created.rows[0].id;
  const dates = await db.query<{ id: string }>("select id from public.event_dates where event_id=$1", [eventId]);
  const items = [{ eventDateId: dates.rows[0].id, status: "available" }];
  const save = (name: string, values: unknown, id: string | null = null, comment: string | null = null, requireOpen = true) =>
    db.query<{ id: string; name: string; comment: string }>(
      "select * from public.save_response_atomic($1,$2,$3::jsonb,$4,$5,$6)",
      [eventId, name, JSON.stringify(values), id, comment, requireOpen],
    );
  const reply = await save("Before", items, null, "Keep this comment");
  const responseId = reply.rows[0].id;

  await t.test("failed replacement rolls back both the name and deleted answer items", async () => {
    await assert.rejects(save("After", [{ ...items[0], status: "bad-status" }], responseId));
    const row = await db.query<{ name: string }>("select name from public.responses where id=$1", [responseId]);
    assert.equal(row.rows[0].name, "Before");
    const answer = await db.query<{ status: string }>("select status from public.response_items where response_id=$1", [responseId]);
    assert.equal(answer.rows[0].status, "available");
  });
  await t.test("successful update preserves omitted comments and does not duplicate items", async () => {
    const result = await save("After", [{ ...items[0], status: "maybe" }], responseId);
    assert.equal(result.rows[0].comment, "Keep this comment");
    const count = await db.query<{ count: number }>("select count(*)::int as count from public.response_items where response_id=$1", [responseId]);
    assert.equal(count.rows[0].count, 1);
  });
  await t.test("invalid new responses and missing or duplicate candidates leave no orphan records", async () => {
    await assert.rejects(save("Invalid", [{ ...items[0], status: "bad-status" }]));
    await assert.rejects(save("Invalid", []));
    await assert.rejects(save("Invalid", [items[0], items[0]]));
    const count = await db.query<{ count: number }>("select count(*)::int as count from public.responses");
    assert.equal(count.rows[0].count, 1);
  });
  await t.test("paused, closed, disabled and expired events reject public writes", async () => {
    for (const assignment of ["reception_status='paused'", "reception_status='closed'", "share_enabled=false", "response_deadline=now() - interval '1 second'"]) {
      await db.exec(`update public.events set ${assignment}`);
      await assert.rejects(save("Blocked", items, responseId));
      await db.exec("update public.events set reception_status='open',share_enabled=true,response_deadline=null");
    }
  });
  await t.test("invalid event creation rolls back its parent record", async () => {
    await assert.rejects(db.query("select public.create_event_atomic('Invalid','','ja','invalid',$1::jsonb)", [JSON.stringify([date, date])]));
    const count = await db.query<{ count: number }>("select count(*)::int as count from public.events");
    assert.equal(count.rows[0].count, 1);
  });
  await t.test("null payloads cannot create orphan events or erase answers", async () => {
    await assert.rejects(db.query("select public.create_event_atomic('Invalid','','ja','invalid',null)"));
    await assert.rejects(db.query("select public.update_event_atomic($1,'{}'::jsonb)", [eventId]));
    await assert.rejects(db.query("select public.save_response_atomic($1,'Invalid',null,$2)", [eventId, responseId]));
  });
  await t.test("candidate IDs and response IDs must belong to the requested event", async () => {
    const other = await db.query<{ id: string }>("select id from public.create_event_atomic('Other','','ja','other',$1::jsonb)", [JSON.stringify([date])]);
    await assert.rejects(db.query("select public.save_response_atomic($1,'Invalid',$2::jsonb,$3)", [other.rows[0].id, JSON.stringify(items), responseId]));
    const otherDate = await db.query<{ id: string }>("select id from public.event_dates where event_id=$1", [other.rows[0].id]);
    await assert.rejects(db.query("select public.save_response_atomic($1,'Invalid',$2::jsonb,$3)", [other.rows[0].id, JSON.stringify([{ eventDateId: otherDate.rows[0].id, status: "available" }]), responseId]));
    await db.query("delete from public.events where id=$1", [other.rows[0].id]);
  });
  await t.test("privileged server role can update closed events without granting public access", async () => {
    await db.exec("update public.events set reception_status='closed'; set role service_role;");
    try {
      await save("Admin edit", items, responseId, null, false);
    } finally {
      await db.exec("reset role; update public.events set reception_status='open';");
    }
  });
  await t.test("failed candidate replacement restores the event and existing responses", async () => {
    const payload = { title: "Changed", description: "", language: "ja", receptionStatus: "open", shareEnabled: true, responseDeadline: null,
      candidateDates: [{ candidateDate: date, displayOrder: 0 }, { candidateDate: date, displayOrder: 1 }] };
    await assert.rejects(db.query("select public.update_event_atomic($1,$2::jsonb)", [eventId, JSON.stringify(payload)]));
    const row = await db.query<{ title: string }>("select title from public.events where id=$1", [eventId]);
    assert.equal(row.rows[0].title, "Test");
    const count = await db.query<{ count: number }>("select count(*)::int as count from public.response_items");
    assert.equal(count.rows[0].count, 1);
  });
  await t.test("public roles cannot execute privileged write functions", async () => {
    for (const role of ["anon", "authenticated"]) {
      for (const signature of ["public.save_response_atomic(uuid,text,jsonb,uuid,text,boolean)", "public.create_event_atomic(text,text,text,text,jsonb)", "public.update_event_atomic(uuid,jsonb)"]) {
        const check = await db.query<{ allowed: boolean }>("select has_function_privilege($1,$2,'EXECUTE') as allowed", [role, signature]);
        assert.equal(check.rows[0].allowed, false);
      }
      for (const table of ["events", "event_dates", "responses", "response_items"]) {
        const check = await db.query<{ allowed: boolean }>("select has_table_privilege($1,$2,'SELECT,INSERT,UPDATE,DELETE') as allowed", [role, `public.${table}`]);
        assert.equal(check.rows[0].allowed, false);
      }
    }
  });
  await t.test("deleting an event cascades to all child tables", async () => {
    await db.query("delete from public.events where id=$1", [eventId]);
    for (const table of ["event_dates", "responses", "response_items"]) {
      const count = await db.query<{ count: number }>(`select count(*)::int as count from public.${table}`);
      assert.equal(count.rows[0].count, 0);
    }
  });
});
