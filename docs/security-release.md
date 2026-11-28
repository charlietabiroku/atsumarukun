# Security release checklist

## Deployment order

1. Back up the database and test this release in a separate Supabase project.
2. Verify the existing foreign keys use `ON DELETE CASCADE`, as defined in
   `supabase/schema.sql`. Verify the `service_role` role has `BYPASSRLS`.
3. Configure Vercel server-only `SUPABASE_SERVICE_ROLE_KEY`, `ADMIN_EMAIL`,
   `ADMIN_PASSWORD`, and a random `SESSION_SECRET` of at least 32 characters.
   Never expose these through `NEXT_PUBLIC_` variables. If `SESSION_SECRET` is
   omitted, the service-role key signs sessions; a dedicated secret is preferred.
4. Apply `supabase/secure-writes.sql` before deploying the application. It keeps
   existing rows, adds transactional RPC functions, enables RLS and revokes
   direct table/RPC access from public roles. The application uses service_role
   on the server, not the anonymous browser client. Verify any external consumers
   before applying these permission changes. Do not rerun schema.sql blindly.
5. Run `npm test`, `npm run lint`, `npm run typecheck`, `npm run build` and
   `npm run test:http`. Deploy the reviewed commit to preview first.
6. Verify the flows below in preview, then promote to production.

## Behavior changes

- Old admin sessions are invalid. Log in again at `/admin/login`.
- New responses receive an HttpOnly, signed editing cookie scoped to the event
  and response. A response ID or localStorage record alone no longer authorizes
  edits. Administrators can still edit all responses through the admin UI.
- Legacy responses without a signed cookie require administrator assistance.
  Clearing cookies or switching browsers also removes editing access. One
  response per event is remembered in a browser; a new response replaces that
  browser's remembered editing capability. Do not auto-claim a legacy response.
- Signing-secret rotation invalidates all existing admin and response cookies.
- The participant denominator is unknown, so the UI shows the actual respondent
  count rather than a misleading 100% response rate.
- Failed database reads show a retry message rather than a false not-found page.

## Verification in preview

1. Confirm an unauthenticated admin page redirects to login and admin writes
   reject forged `atsumarukun_admin_session=1` cookies.
2. Log in, create a disposable event with two candidates, and view its share URL.
3. In a separate browser profile, submit a response, reload, and edit it. Confirm
   the name, answers, and unchanged comment appear correctly in results.
4. In another profile, open the same responseId URL. It must not permit editing;
   both PATCH and legacy POST-with-responseId must reject the update.
5. Pause reception, expire the deadline, then disable sharing. Check API writes
   are refused and disabled links no longer reveal the event publicly.
6. From admin, edit a candidate while keeping its ID and verify answers remain.
   Delete the disposable event with confirmation and verify children are gone.
7. Simulate a database outage in preview: show a retry UI, never an empty event
   list or a successful-save message. Restore connectivity and retry.

The automated PostgreSQL tests are isolated and never connect to production.
Production schema permissions and authenticated browser flows still require the
checks above. Do not roll back to the old application authentication code; retain
the permission restrictions and fix forward if deployment verification fails.
