# Verification record — December 6, 2026

The demo uses preset fictional inquiries. The CRM destination is simulated; no real leads, outbound emails, or HubSpot records were created.

| Test | Result |
| --- | --- |
| Automated tests | 8 passed, including session isolation, secret handling, duplicate control and mock HubSpot guards. |
| Next.js production build | Passed on Vercel with Node.js 24. |
| Next.js API → isolated hosted Supabase | Confirmed two distinct inquiries stay separate, a repeated submission keeps one row, and an offline inquiry remains pending. |
| Protected Vercel preview → hosted Supabase | Confirmed the page and API, repeat submit, timeout after simulated write, and authenticated retry. The same inquiry ended with one CRM record. |
| Actual n8n 2.50.7 → local Next.js → hosted Supabase | Imported the workflow with temporary Header Auth credentials and ran it manually. One inquiry went from pending/one CRM record to synced/one CRM record. |
| HubSpot developer test adapter | Mock tests passed. No live HubSpot portal was connected. |

An earlier cloud-to-database workflow request returned 503. The database worker itself passed an isolated check. With a longer connection timeout, the protected Vercel worker endpoint and a manual n8n run from the Mac both passed independent end-to-end tests. There is no continuously running n8n schedule.

The preview is protected for owner review. Public commercial sharing has not been enabled.
