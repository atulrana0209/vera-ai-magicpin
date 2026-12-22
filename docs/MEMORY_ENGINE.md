# Records and session lifetime

The raw `contextStore` keys records by scope and context ID. The four scopes are category, merchant, customer and trigger. `/healthz` counts only accepted raw records. An internal lookup entry created by an early trigger does not count as a loaded merchant.

| Incoming version | Result |
|---|---|
| First or greater | Store the snapshot, replacing fields previously supplied. |
| Same | Return the existing stored time and stable acknowledgement without reapplying the payload. |
| Older | Return HTTP 409 with `stale_version` and the current version. |

`MerchantRepository` updates membership when the owning merchant changes. It resolves the current category by slug. A merchant snapshot stores the supplied history separately from live conversation turns. Refreshing business details preserves session suppressions and opt-outs.

The service keeps context and conversation data in process memory. Teardown, inactivity cleanup and a process restart discard that state. Use one instance and avoid deploys during evaluation. Run only synthetic challenge traffic on this service.
