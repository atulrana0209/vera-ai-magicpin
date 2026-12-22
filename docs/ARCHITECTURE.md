# Request flow

`server.js` binds the Express app from `app.js` to the platform port. Routes beneath `/v1` pass JSON through the request-size and rate limits, validators, controllers and services.

| Path | Main code | Operation |
|---|---|---|
| `/context` | `contextService` → `ContextManager` → `MerchantRepository` | Accept a versioned record and update lookup data. |
| `/tick` | `tickService` → `TickManager` → `DecisionEngine` | Resolve distinct trigger IDs and return eligible openings. |
| `/reply` | `replyService` → `ReplyEngine` → `ReplayGuard` and `FollowUpStrategy` | Check identity, consent and state before continuing. |
| `/healthz` and `/metadata` | `systemController` | Return process and team information. |
| `/teardown` | `contextService.clearAll` | Clear raw contexts, derived state and conversations. |

One process owns all memory. Message composition is synchronous. No API key, job worker, external database or access to the dataset on disk is needed by the service. The dataset is a test input. The bot only uses records pushed to it.

See [decision logic](DECISION_ENGINE.md), [memory](MEMORY_ENGINE.md) and [conversations](STATE_MACHINE.md).
