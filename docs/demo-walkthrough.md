# Lead Inbox: 60-second walkthrough

**What to watch for:** A CRM can save a record without sending back a success response. Retrying should not create a second record.

| Time | On screen | What to say |
| --- | --- | --- |
| 0–10s | Open the Lead Inbox. | “A CRM outage shouldn’t cost a business a customer inquiry.” |
| 10–25s | Choose **Timeout after write**, then **Send sample**. | “The form saved this test inquiry. The simulated CRM wrote one record but didn’t confirm it. The inbox shows it as queued.” |
| 25–40s | Click **Retry delivery**. Pause on **Synced** and **1 CRM record**. | “The retry uses the same inquiry ID. It’s synced now, and there’s still only one CRM record.” |
| 40–55s | Point to the result, then show the GitHub architecture or verification page. | “This was tested with Next.js, Supabase, and a manual n8n run. The CRM in this walkthrough is simulated.” |

Record just the app window. Use the preset fictional inquiry and keep account screens, credentials, and real client data out of the recording. The protected Vercel preview is for owner review; use a recording or the GitHub documentation when the reviewer cannot sign in.

[Architecture and diagrams](architecture.md) · [Verification record](verification.md) · [Run it locally](../README.md#run-it)
