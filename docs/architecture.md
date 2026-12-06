# Architecture and failure tests

## Ownership of each piece

| Piece | Responsibility |
| --- | --- |
| Browser | Select a fictional inquiry, choose a test scenario and show the outcome. No service credentials. |
| Next.js server | Validate the demo inputs, scope the inbox to the visitor and coordinate an attempt. |
| Supabase | Keep inquiries and simulated destination records durable when configured. |
| Simulated CRM | Store at most one destination record for a given inquiry. It can “lose” a success response after writing. |
| Optional n8n worker | Call the authenticated app endpoint to retry pending synthetic records. The workflow export is not a running worker or a live CRM integration. |

## Why a stable inquiry ID matters

A timeout does not tell the app whether the destination wrote anything. Treat it as unknown, not as “nothing happened.” Use the **same inquiry ID on each retry**. Do not use the email or a new random ID for every attempt. A repeat submission is not the same as a second, genuine inquiry from one contact.

```mermaid
sequenceDiagram
  participant Visitor
  participant App as Next.js
  participant Inbox as Supabase inbox
  participant CRM as Simulated CRM
  Visitor->>App: Submit fictional inquiry A
  App->>Inbox: Save A
  App->>CRM: Write A with stable key
  CRM->>CRM: Store one record for A
  CRM--xApp: Simulated timeout after write
  App->>Inbox: Keep A pending
  App-->>Visitor: Saved; retry needed
  Visitor->>App: Retry A in Healthy mode
  App->>CRM: Write again with the same key A
  CRM->>CRM: Reuse A; no second record
  CRM-->>App: Success
  App->>Inbox: Mark A synced
  App-->>Visitor: Synced; one CRM record
```

## Acceptance tests

| Test | Steps | Pass condition |
| --- | --- | --- |
| Save then sync | New inquiry in Healthy mode | One inbox item and one destination record. |
| Duplicate click | Send same inquiry ID again | Still one inbox item; no extra destination record. |
| Separate inquiries | Send two new inquiry IDs with the same template | Two inbox items, each with its own destination record. |
| Failure before destination writes | Start offline, then retry in Healthy mode | First attempt stays pending with no CRM write; the retry syncs. |
| Failure after destination writes | Choose Timeout after write, then retry in Healthy mode | First attempt stays pending with one CRM write; after retry the total is still one. |
| Visitor isolation | Open a clean browser session | The other session's inbox is not shown. |
| Persistence | Use configured Supabase, restart Next.js, reload in the same session | Existing inbox records survive the server restart. Do not expect this of temporary mode. |

## Production boundary

This is a synthetic test project. Before adapting it to real leads, restrict access, define retention, add abuse protection and monitoring, then prove the provider’s idempotency in a test environment. Real background retries need an available worker and a bounded retry rule; the manual walkthrough is not proof of either. See [n8n's error-handling guide](https://docs.n8n.io/flow-logic/error-handling/).
