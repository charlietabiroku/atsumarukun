import assert from "node:assert/strict";
import test from "node:test";
import { signToken, verifyToken } from "../src/lib/security/tokens";
import { isAcceptingResponses } from "../src/lib/security/response-policy";
import { checkLookupError, DataAccessError } from "../src/lib/db/errors";
import { createResponseSchema } from "../src/lib/validations/response";

const secret = "test-only-signing-secret-not-used-in-production";
test("signed sessions reject forged, expired, altered and wrong-scope tokens", () => {
  const token = signToken("admin", 60, secret, 1000);
  assert.equal(verifyToken(token, "admin", secret, 1001), true);
  for (const value of ["1", undefined, `${token}x`, token.replace(/^./, "x"), `${token}.extra`]) {
    assert.equal(verifyToken(value, "admin", secret, 1001), false);
  }
  assert.equal(verifyToken(token, "admin", secret, 61000), false);
  assert.equal(verifyToken(token, "response:a:b", secret, 1001), false);
  assert.equal(verifyToken(token, "admin", "wrong-secret", 1001), false);
});
test("response capabilities cannot be reused for another event or respondent", () => {
  const token = signToken("response:a:b", 60, secret, 1000);
  assert.equal(verifyToken(token, "response:a:b", secret, 2000), true);
  assert.equal(verifyToken(token, "response:a:c", secret, 2000), false);
  assert.equal(verifyToken(token, "response:c:b", secret, 2000), false);
  assert.equal(verifyToken(token, "admin", secret, 2000), false);
});
test("acceptance policy enforces sharing, status and deadline including equality", () => {
  const open = { shareEnabled: true, receptionStatus: "open" as const, responseDeadline: null };
  assert.equal(isAcceptingResponses(open, 1000), true);
  assert.equal(isAcceptingResponses({ ...open, shareEnabled: false }, 1000), false);
  for (const receptionStatus of ["paused", "closed"] as const) {
    assert.equal(isAcceptingResponses({ ...open, receptionStatus }, 1000), false);
  }
  assert.equal(isAcceptingResponses({ ...open, responseDeadline: new Date(1000).toISOString() }, 1000), false);
  assert.equal(isAcceptingResponses({ ...open, responseDeadline: new Date(1001).toISOString() }, 1000), true);
});
test("connection failures are not treated as missing events", () => {
  assert.doesNotThrow(() => checkLookupError(null));
  assert.doesNotThrow(() => checkLookupError({ code: "PGRST116" }));
  assert.throws(() => checkLookupError({ code: "" }), DataAccessError);
  assert.throws(() => checkLookupError({ code: "42501" }), DataAccessError);
});
test("response validation rejects duplicate candidates and preserves omitted comments", () => {
  const item = { eventDateId: "00000000-0000-4000-8000-000000000001", status: "available" };
  assert.equal(createResponseSchema.safeParse({ name: "Test", items: [item, item] }).success, false);
  const parsed = createResponseSchema.parse({ name: "Test", items: [item] });
  assert.equal(parsed.comment, undefined);
});
