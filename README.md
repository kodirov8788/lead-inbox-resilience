# Lead Inbox

**A lead should survive a CRM outage.** This Next.js portfolio demo saves a fictional inquiry before attempting CRM delivery, shows when it needs a retry, and demonstrates why an uncertain response must not create a duplicate.

**Review the project:** Start with the [60-second walkthrough](docs/demo-walkthrough.md) and [verification record](docs/verification.md). The hosted preview is protected for owner review; a public, no-login demo is not published.

## Try the three cases

| Pick a scenario | What you should see |
| --- | --- |
| **Healthy** | The inquiry is saved and synced. |
| **CRM offline** | The inquiry is still in the inbox, pending retry. Choose **Retry delivery** and it syncs. |
| **Timeout after write** | The destination saves the inquiry, but the app does not receive success. Choose **Retry delivery**. The same destination record is reused. |

Repeat **the same submission** to see that a duplicate click is harmless. Two distinct inquiries should stay distinct, even if their sample category is the same. The demo accepts fictional, preset scenarios only. Do not enter or connect customer data.

## How it works

```mermaid
flowchart LR
  Visitor["Visitor picks a sample"] --> App["Next.js form and inbox"]
  App --> API["Server-side API"]
  API --> Inbox["Durable inquiry in Supabase"]
  Inbox --> Delivery["Attempt delivery with the inquiry ID"]
  Delivery --> CRM["Test CRM: one row per inquiry ID"]
  N8N["Optional n8n worker"] -. "authenticated request to retry pending" .-> API
  Delivery --> Status["Synced or pending retry"]
  Status --> App
```

The click-through demo uses a **simulated CRM**, not a live HubSpot connection. A [separate developer-test-only HubSpot script](docs/setup.md#4-optional-a-real-provider-test-separate-from-the-click-through-demo) illustrates how to upsert the same synthetic inquiry by its unique key. Without Supabase, the app uses simulated storage: temporary in-memory storage locally, or a signed browser cookie if `DEMO_SESSION_SECRET` is set. Neither is evidence of durable database storage. The cookie mode is limited to ten fictional inquiries; do not use it for personal data. The first demo uses a visible retry step by design. It does not claim that a background worker is running.

## Run it

1. Use Node.js 24, then install the project dependencies with `npm ci`.
2. Run `npm run dev` and open [localhost:3000](http://localhost:3000).
3. For persistent storage and n8n, follow [the setup guide](docs/setup.md).
4. Run the automated checks with `npm test`.
5. See [architecture and failure tests](docs/architecture.md) for what the demo proves.
6. See the [verification record](docs/verification.md) for what was actually tested.

### O‘zbekcha qisqa yo‘riqnoma

`npm ci` → `npm run dev` → brauzerda `localhost:3000` ni oching. **Timeout after write** holatini sinang: CRM yozuvni saqlaydi, lekin javob kelmaydi. **Retry delivery** bosilganda ham CRM’da **bitta yozuv** qolishi kerak. Supabase ulanmasa, bu sinovdagi yozuvlar vaqtinchalik bo‘ladi.

## What this proves

- A form and dashboard can keep accepting inquiries when an integration fails.
- Retrying the same inquiry need not duplicate the destination record.
- A support engineer can tell which inquiries are pending or synced.
- A future production rollout still needs authenticated access, a deployed worker, operational monitoring, and a verified CRM test account.
