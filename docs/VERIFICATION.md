# Verification report · VeraAi 2.1

**Local functional checks passed.** The organizer's scoring run and public deployment are still outstanding. No paid scoring service was used. There is no verified numeric score.

## Results

| Check | Observed result |
|---|---|
| Node 24, `npm test` | 70 runner entries passed, comprising the 8 existing file-level suites and 62 HTTP tests. All 48 entries from version 2.0 remain in the run. |
| `npm run lint` | No issues reported. |
| Seed triggers | All 25 opened a conversation for the correct recipient and handled acceptance, an immediate repeat, STOP and a later reply. |
| Dataset | 5 categories, 50 merchants, 200 customers, 100 triggers and 30 generated test pairs. Generator and judge were left unchanged. |
| Warmup | All 255 category, merchant and customer records accepted at up to 10 requests per second. |
| Version handling | Duplicate versions were acknowledged, stale versions returned HTTP 409 and an injected digest item changed the next message. |
| Generated pairs | 21 merchant actions, 4 customer actions and 5 withheld. Zero incorrect recipients, incomplete actions, duplicate sends on immediate retry or multiple actions for one pair. |
| Concurrent ticks | Six simultaneous calls for two competing triggers produced a single action. A separate 21-recipient batch returned 20 actions and then the remaining one. |
| Docker | Production build with a temporary proxy CA secret. Non-root Node server, port 8080, all five endpoints and teardown tested. No certificate was bundled. |
| Supplied simulator | Warmup, canned reply, direct commitment and hostile reply scenarios passed. The simulator’s model-based scoring was not run. |

## What changed since 2.0

The previous archive passed its original 48 checks. An additional 18 cases tested behavior outside that suite. Version 2.0 passed one of those cases. Version 2.1 passed all 18. Four further checks covered positive feedback, adapting research for patients, withdrawn service prices and returning to the topic after an unrelated question.

- After a question about falling calls, a clear acceptance now receives the promised phone and listing checklist. Approving an existing draft leads to instructions for using it. No publication is claimed.
- An updated weekly snapshot that disagrees with an alert triggers a comparison of the date ranges. Distinct reporting intervals stay separate.
- The bot cites supply and compliance notices in its opening. It avoids attributing a Saturday-only restaurant trend to other days.
- Customers can select either of two real appointment times. A vague yes leaves the choice open. Withdrawn slots retain their original numbering and cannot be silently replaced.

### Sample conversations

The same generated inputs produced different opening text in 19 of the 30 pairs. Message count stayed at 25. The table shows actual outputs. No quality score is inferred from the number of changes.

| Pair | Version 2.0 | Version 2.1 |
|---|---|---|
| T01 | Suresh, use “Weekday Lunch Thali @ ₹149” as the reference for an office lunch package. Collect headcount, delivery area and lunch time before quoting a bulk rate. Want the office-order enquiry text? | Suresh, your retail offer is “Weekday Lunch Thali @ ₹149”. For office orders, try — “Team lunch in Indiranagar — send your headcount, address and lunch time for a thali quote.” Want a reply for the first bulk enquiry? |
| T11 | Lakshmi, your current listing features “Haircut @ ₹99”. Which service are people asking for most in Kapra this week? | Lakshmi, this week, let’s feature either Haircut @ ₹99 or Hair Spa @ ₹499. Which gets more enquiries in Kapra? |
| T17 | Anand, your listing had 2,189 profile views and 26 calls in 30 days. Would a short activity summary help? | Anand, your listing had 2,189 profile views and 26 calls in 30 days. Calls are down 21% over 7 days. Want a quick check of the menu, hours and phone number? |
| T21 | Suresh, DC vs MI on 26 Apr, 7:30 pm at Arun Jaitley Stadium. Your team handled 180 deliveries in 30 days. Want a pre-match pickup post for Sant Nagar? | Suresh, DC vs MI on 26 Apr, 7:30 pm at Arun Jaitley Stadium. With 180 deliveries in 30 days and 4 reviews mentioning delays, I’d suggest pickup before the toss. Want a pickup post for Sant Nagar? |
| T27 | Vikas, Gomti Nagar — views rose 2% over 7 days. Want a quick way to check what worked? | Vikas, Gomti Nagar — calls rose 5% over 7 days. Profile views rose 2%. Want a quick check for missed calls at the counter? |
| T28 | Namaste Priya, Dr. Meera's Dental Clinic here. Aapka 6-month cleaning reminder 12 Nov ke liye hai. 5 Nov, 6 pm ka slot theek rahega? | Namaste Priya, Dr. Meera's Dental Clinic here. Aapka 6-month cleaning reminder 12 Nov ke liye hai. 1) 5 Nov, 6 pm · 2) 6 Nov, 5 pm. 1 ya 2, kaunsa time theek rahega? |
| T30 | Dr. Meera, DCI revised radiograph dose limits effective 2026-12-15. Maximum dose per IOPA exposure drops from 1.5 mSv to 1.0 mSv. Want an audit checklist for Lajpat Nagar before 15 Dec? | Dr. Meera, Dental Council of India circular 2026-11-04 — DCI revised radiograph dose limits. Maximum dose per IOPA exposure drops from 1.5 mSv to 1.0 mSv. Want an audit checklist for Lajpat Nagar before 15 Dec? |

## All 100 generated triggers

A separate service-level check used one fresh session per trigger. The bot returned 74 openings and withheld 26. For each send the test checked the recipient, an immediate repeat, acceptance, another turn and STOP. No duplicate replies, wrong senders or blank responses were observed.

The 26 withheld actions comprised 5 recall, 5 appointment, 5 refill, 5 trial, 3 winback, 2 research and 1 renewal triggers. The synthetic fixtures lack relevant consent, matching customer state, a usable study or a current subscription in these cases. These totals describe a specific replay using 26 April 2026 and 2 November 2026 for the November recall. Different simulated times can change the eligible set.

## Five sends withheld

| Pair | Trigger | Reason |
|---|---|---|
| T03 | Appointment tomorrow | Consent covers promotional offers only. |
| T04 | Appointment tomorrow | Consent covers promotional offers only. |
| T08 | Chronic refill reminder | No refill permission. The trigger also lacks a refill date. |
| T15 | Lapsed customer | The latest customer record says active. |
| T29 | Recall | No recall permission. |

The challenge permits an empty action list. These are deliberate choices. The rules can still miss an unfamiliar phrasing or a new trigger type. Functional tests cannot determine how an independent model will judge writing quality.

## Reproduce

Run `npm ci`, `npm test`, `npm run lint` and `python3 -X utf8 verify_vera.py --output my-run.json` from the extracted project. On Windows, replace `python3` with `py -3`. The JSON includes the generated actions and repeat flags. Use a new output filename for each run.

After the verifier generates `expanded/`, run `node tests/checkExpanded.js` for the additional 100-trigger service check.

For optional practice with an installed Ollama service and an available model, run `python3 -X utf8 verify_vera.py --score ollama --model YOUR_MODEL`. This separate step scores returned actions only. It does not measure the five skips, all conversations or the official challenge score.
