import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { randomBytes } from "node:crypto";
import { createServer } from "node:net";
import { once } from "node:events";
import test from "node:test";

test("HTTP routes reject forged sessions and unauthorized response updates", { timeout: 30000 }, async (t) => {
  const probe = createServer();
  probe.listen(0, "127.0.0.1");
  await once(probe, "listening");
  const address = probe.address();
  assert.ok(address && typeof address !== "string");
  const port = address.port;
  await new Promise<void>((resolve) => probe.close(() => resolve()));
  const base = `http://127.0.0.1:${port}`;
  const password = randomBytes(32).toString("hex");
  const server = spawn(process.execPath, ["node_modules/next/dist/bin/next", "start", "-p", String(port), "-H", "127.0.0.1"], {
    env: { ...process.env, SESSION_SECRET: randomBytes(32).toString("hex"), ADMIN_EMAIL: "test@example.invalid", ADMIN_PASSWORD: password,
      SUPABASE_SERVICE_ROLE_KEY: "", NEXT_PUBLIC_SUPABASE_URL: "http://127.0.0.1:1" },
    stdio: "ignore",
  });
  t.after(async () => {
    if (server.exitCode === null) {
      const exited = once(server, "exit");
      server.kill("SIGTERM");
      await exited;
    }
  });
  let ready = false;
  for (let attempt = 0; attempt < 100; attempt++) {
    try {
      if ((await fetch(`${base}/admin/login`)).ok) { ready = true; break; }
    } catch { /* Wait only for the isolated local server to start. */ }
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
  assert.ok(ready, "Run npm run build before this HTTP smoke test");
  const eventId = "11111111-1111-4111-8111-111111111111";
  const responseId = "22222222-2222-4222-8222-222222222222";
  const forged = { cookie: "atsumarukun_admin_session=1" };
  const adminPage = await fetch(`${base}/admin/events`, { headers: forged, redirect: "manual" });
  assert.equal(adminPage.status, 307);
  assert.match(adminPage.headers.get("location") ?? "", /\/admin\/login$/);
  for (const method of ["GET", "PATCH", "DELETE"]) {
    const result = await fetch(`${base}/api/admin/events/${eventId}`, { method, headers: forged });
    assert.equal(result.status, 401);
  }
  assert.equal((await fetch(`${base}/api/events/${eventId}`, { method: "PATCH", headers: forged })).status, 403);
  const payload = { responseId, name: "Test", items: [{ eventDateId: eventId, status: "available" }] };
  for (const [method, suffix] of [["POST", ""], ["PATCH", `/${responseId}`]]) {
    const result = await fetch(`${base}/api/events/${eventId}/response${suffix}`, {
      method, headers: { ...forged, "content-type": "application/json" }, body: JSON.stringify(payload),
    });
    assert.equal(result.status, 403);
    assert.equal((await result.json()).code, "forbidden");
  }
  const login = await fetch(`${base}/api/admin/login`, {
    method: "POST", body: new URLSearchParams({ email: "test@example.invalid", password }), redirect: "manual",
  });
  assert.equal(login.status, 303);
  const cookie = login.headers.get("set-cookie") ?? "";
  assert.match(cookie, /HttpOnly/i);
  assert.match(cookie, /SameSite=lax/i);
  assert.match(cookie, /Secure/i);
  assert.doesNotMatch(cookie, /atsumarukun_admin_session=1;/);
  const authenticated = await fetch(`${base}/api/admin/events/${eventId}`, {
    method: "PATCH", headers: { cookie: cookie.split(";")[0], "content-type": "application/json" }, body: "{}",
  });
  assert.equal(authenticated.status, 400, "Valid signed session passes authentication and reaches input validation");
});
