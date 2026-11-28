import { createHmac, timingSafeEqual } from "node:crypto";

export function sessionSecret() {
  const secret = process.env.SESSION_SECRET || process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!secret || secret.length < 32) throw new Error("A strong session signing secret is required");
  return secret;
}

export function signToken(scope: string, maxAge: number, secret = sessionSecret(), now = Date.now()) {
  const payload = Buffer.from(JSON.stringify({ scope, expires: now + maxAge * 1000 })).toString("base64url");
  const signature = createHmac("sha256", secret).update(payload).digest("base64url");
  return `${payload}.${signature}`;
}

export function verifyToken(token: string | undefined, scope: string, secret?: string, now = Date.now()) {
  if (!token || token.length > 2048) return false;
  try {
    const [payload, signature, extra] = token.split(".");
    if (!payload || !signature || extra !== undefined) return false;
    const expected = createHmac("sha256", secret ?? sessionSecret()).update(payload).digest();
    const actual = Buffer.from(signature, "base64url");
    if (actual.length !== expected.length || !timingSafeEqual(actual, expected)) return false;
    const claims = JSON.parse(Buffer.from(payload, "base64url").toString("utf8"));
    return claims.scope === scope && Number.isFinite(claims.expires) && claims.expires > now;
  } catch {
    return false;
  }
}
