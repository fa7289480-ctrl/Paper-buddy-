# Service objectives and error budgets

These are proposed launch objectives, not historical uptime or performance claims. No production telemetry is currently available to calculate compliance. Review the targets after collecting at least one full measurement window.

## Measurement policy

- Window: calendar month in UTC, reported separately for staging and production.
- Availability numerator: eligible requests that complete successfully within the applicable objective. Denominator: all eligible requests received by the service.
- Exclude malformed client requests, unauthenticated/unauthorized requests, user cancellations, and requests rejected by documented quotas. Count internal failures, upstream service errors, and timeouts against the objective.
- Record endpoint, status class, duration, environment, and request correlation ID. Do not log request bodies, credentials, or user document contents.
- Use Cloudflare/hosting telemetry plus application-level counters. Until those metrics are retained and independently queryable, these objectives are defined but not measurable.

## Objectives

| Service indicator | Initial objective | Success definition |
|---|---:|---|
| Authentication availability | 99.9% per month | Login, signup, session validation, and password reset complete with the documented success response |
| API availability | 99.5% per month | Eligible authenticated API calls return their documented success response without a server or upstream error |
| Document generation success | 99.0% per month | Valid generation requests return a non-empty document matching the response contract |
| File upload/download success | 99.0% per month | Valid, scanner-approved uploads are persisted and authorized downloads return the complete stored object |
| AI request success | 97.0% per month | Eligible requests produce a final successful response/event; provider failures and timeouts count as failures |

## Error-budget policy

The monthly error budget is `1 - SLO`. At 30 days, the corresponding time-equivalent budgets are 43.2 minutes (99.9%), 3.6 hours (99.5%), 7.2 hours (99.0%), and 21.6 hours (97.0%). Request-based SLOs are evaluated by failed-request ratios, not by treating these time equivalents as observed downtime.

- At 50% budget consumption, review the top failure modes and assign corrective work.
- At 80%, pause non-essential releases and require a regression plan for any emergency release.
- At 100%, freeze feature releases until reliability work restores sufficient budget; security fixes and incident mitigation remain allowed.
- Page the assigned operator for sustained 5xx/timeout increases or any data-integrity incident. The organization must assign an on-call owner and alert channel before production launch.
