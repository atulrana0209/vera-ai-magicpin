# Conversation states

Each accepted opening receives a unique ID. `conversationStore` records the intended merchant, optional customer, trigger, opening, simulated timestamps and turns.

| Condition | Outcome |
|---|---|
| Recipient or role mismatch | Return `end` without affecting the intended recipient. |
| STOP or explicit opt-out | End and suppress future outreach for that recipient. |
| Duplicate or out-of-order inbound | Wait without sending the answer again. |
| Withdrawn consent, changed audience or expired trigger | End. |
| Canned response | Wait on the first two and end on the third consecutive auto-reply. |
| Requested delay | Wait and pause proactive outreach for the requested interval. |
| Direct acceptance | Deliver the relevant draft, finding or next step when still available. |
| Refusal or conversation limit | End. |

A commitment can still be handled on incoming turn five. A later turn ends the conversation. A customer who gives a bare yes to two proposed appointments must select a time. The chosen slot is checked against the latest list before the bot acknowledges a preference.

An ended conversation stays closed. Standalone affirmative requests from known merchants can receive a single reversible listing check. Unknown or mismatched customer conversations receive no customer data.

Merchant business states in `StateManager` are separate from conversation state. A performance signal cannot change a recall into a marketing campaign.
