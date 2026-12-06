# Setup: Supabase, Vercel and n8n

You can try the first demo locally without connecting a service. Follow this guide when you want durable storage or scheduled retries.

## 1. Set up a dedicated Supabase test project

1. Use a **separate test project**. Do not run demo migrations against a customer or production database.
2. Apply the SQL from [`supabase/migrations/`](../supabase/migrations/) in order. For a dedicated manual test project, run it in the Supabase SQL editor. For CLI-managed projects, use the [Supabase migration guide](https://supabase.com/docs/guides/deployment/database-migrations).
3. Set these values in `.env.local` for Next.js:

   | Variable | What it is for |
   | --- | --- |
   | `SUPABASE_URL` | Project URL for your dedicated test project. |
   | `SUPABASE_SERVICE_ROLE_KEY` | Server-to-Supabase credential. It must not begin with `NEXT_PUBLIC_` or be copied into GitHub. |
   | `DEMO_SESSION_SECRET` | A separate random secret, at least 32 characters, for scoping visitors. |
   | `DEMO_N8N_TOKEN` | Another random secret, at least 32 characters, for the optional n8n request. |

   Generate local secrets independently with `openssl rand -hex 32`. Commit only placeholders. Never share credentials in screenshots or exported workflows.

   **Narrow-token alternative:** instead of the service-role key, set `SUPABASE_PUBLISHABLE_KEY` and a separate `DEMO_DB_TOKEN` (32–256 characters). The second migration adds a narrow demo-only database entry point. Generate the token outside SQL, compute its SHA-256 hex digest, then follow the provisioning statement at the end of [the adapter migration](../supabase/migrations/20261206000001_lead_inbox_adapter.sql) to seed **only the digest** in the test database. Keep the raw token on the server and do not configure both credential paths. For a token already read into a shell variable, compute its digest with `printf %s "$DEMO_DB_TOKEN" | openssl dgst -sha256`.

4. Restart Next.js. Submit a fictional inquiry. Verify the app reports Supabase storage and the inquiry survives restarting the Next.js server in the same browser session.

## 2. Deploy a preview on Vercel

1. Import the separate repository into Vercel, using the Next.js framework preset.
2. Set the server-only variables in the intended preview or production environment. Use test credentials, never a real client’s credentials.
   To try the simulated preview without Supabase, set only `DEMO_SESSION_SECRET`. The signed cookie holds demo state for the current browser; it is not encrypted and is limited to ten fictional records. The n8n endpoint requires Supabase, so leave the workflow unpublished in cookie mode.
3. Check the deployment plan’s terms before using this in commercial promotion. The click-through demo does **not** need Vercel Cron; it uses a visible retry. On Hobby, legacy Vercel Cron supports at most one run per day. [Vercel deployments](https://vercel.com/docs/deployments) · [Cron limits](https://vercel.com/docs/schedules/cron-jobs/usage-and-pricing)
4. Open the preview as an external visitor and run the three [acceptance scenarios](architecture.md#acceptance-tests). If the preview is protected, grant access through Vercel rather than weakening production settings.

## 3. Connect n8n to the synthetic retry endpoint

1. Download [`retry-pending-inquiries.json`](../n8n/retry-pending-inquiries.json) and use **Import from File** on a local or hosted n8n instance. See [n8n import and export](https://docs.n8n.io/workflows/export-import/).
2. Open **Retry pending inquiries** and replace the invalid example URL with the reachable test deployment URL, ending in `/api/automation/retry`. If using Docker, `localhost` in n8n is the container itself, not the host running Next.js.
3. In n8n, create a **Header Auth** credential. Header name: `Authorization`; value: `Bearer <your DEMO_N8N_TOKEN>`. Attach it to the HTTP Request node. The exported JSON intentionally has no credential reference.
4. In the app, leave one inquiry pending using **CRM offline** or **Timeout after write**. Run the workflow once manually. The endpoint accepts `{"limit":5}` and responds with counts: `{"processed":1,"synced":1}` when one pending record is processed and synced. Check the app after refreshing.
5. Keep the workflow unpublished during the interactive walkthrough so an automatic retry cannot clear the expected pending state while somebody is trying it. For a **separate test environment**, publish only after the manual test passes. A published, reachable n8n instance is required for the five-minute schedule. [Schedule Trigger](https://docs.n8n.io/integrations/builtin/core-nodes/n8n-nodes-base.scheduletrigger/) · [HTTP Request node](https://docs.n8n.io/integrations/builtin/core-nodes/n8n-nodes-base.httprequest/)

```mermaid
flowchart LR
  Trigger["Manual trigger or published schedule"] --> Request["POST an authenticated retry request"]
  Request --> Backend["Next.js loads pending test inquiries"]
  Backend --> Destination["Simulated CRM upserts by inquiry ID"]
  Destination --> Result["Processed and synced counts"]
```

**Verification status:** the workflow was imported into n8n 2.50.7 and run manually with Header Auth from the Mac against local Next.js and a live, isolated Supabase test database. The inquiry synced after a simulated lost acknowledgement, with exactly one CRM record. See the [verification record](verification.md). No hosted n8n schedule or live HubSpot connection was enabled.

**Scope:** this workflow does not send email, read a user inbox or write to HubSpot. The sample URL and credentials must be set in your own environment before the workflow can run. It intentionally fails without authentication or a configured persistent demo backend.

## 4. Optional: a real provider test, separate from the click-through demo

The [HubSpot smoke-test script](../n8n/hubspot-test-deal.mjs) checks the official Account Details API before it writes anything. It **rejects standard accounts, nonmatching portal IDs, and unverified account types**. It writes a single fictional deal to the confirmed developer test portal, not a contact, email, or real lead. It is not connected to the public app or scheduled n8n worker.

1. Create a separate [HubSpot developer test account](https://developers.hubspot.com/developer-platform-basics). Configure an access token for that developer test portal; it must be able to read account details and write deals, without unnecessary scopes. If account verification is unavailable to that credential, stop rather than bypassing the check.
2. In that portal, create a unique single-line text property on **Deals**, with internal name `lead_inbox_demo_inquiry_id`. Use a test-only pipeline and stage with no real automations. Get their internal IDs. If the selected test portal does not allow unique deal properties, continue using the simulated CRM; do not substitute an email or switch to production. [Unique properties](https://developers.hubspot.com/docs/api-reference/legacy/crm/properties/guide) · [Deal properties and pipeline IDs](https://developers.hubspot.com/docs/api-reference/legacy/crm/objects/deals/guide)
3. Keep these settings in ignored `.env.hubspot.local`, outside screenshots and workflow exports:

   ```dotenv
   HUBSPOT_TEST_PORTAL_ID=
   HUBSPOT_TEST_PIPELINE_ID=
   HUBSPOT_TEST_STAGE_ID=
   HUBSPOT_TEST_ACCESS_TOKEN=
   ```

4. Run this command twice, with the same fixture:

   ```bash
   node --env-file=.env.hubspot.local n8n/hubspot-test-deal.mjs 001
   ```

   **Success:** both outputs show the same HubSpot deal ID; the test portal has one record for `lead-inbox-demo-001`. Repeat with `002` to test that a distinct inquiry creates a separate record. No contacts are created; no client details or real messages are sent.

**Verification status:** the script’s request construction, exact portal/type guard and same-key retries were tested with mocked HTTP responses, not a live HubSpot account. To re-run those tests: `node --test n8n/hubspot-test-deal.test.mjs`. The [Account Details API](https://developers.hubspot.com/docs/api-reference/latest/account/account-information/get-account-details) and [batch upsert API](https://developers.hubspot.com/docs/api-reference/legacy/crm/objects/objects/batch/upsert-objects) define the provider calls. Production support is out of scope.
