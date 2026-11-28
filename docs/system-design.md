# MDVT tournament day

**Design for review.** A player at the gym should be able to open the schedule, choose a division and find the next match or referee duty on a phone. Scorekeepers confirm a whole match once. Organizers can correct the official record and decide when each division's seeds become public. The first implementation PR delivers the read-only schedule after design approval and merge.

## System boundary

```mermaid
flowchart LR
    B["Browser · React + TypeScript"] -->|"Page, division poll, confirmed actions"| N["Next.js App Router · Node.js on Vercel"]
    N -->|"Sign in and verify session"| A["Supabase Auth"]
    N -->|"Public projection or authorized transaction"| P[("Supabase PostgreSQL")]
    N <-->|"Read or expire division snapshot"| C["Shared Next.js data cache"]
    G["Prepared fixture files + SQL migrations in Git"] --> I["Node.js importer · npm command"]
    I -->|"Validate and import one edition"| P
```

One GitHub repository holds the application, database migrations, scoring rules, importer and tests. Server Components render the first view. Route Handlers serve the same division projection to subsequent polls and handle submissions. PostgreSQL owns the official state. The importer is a separately invoked command in the same repository. Google Forms registration, payment and roster check-in happen upstream. The MVP starts when the organizer has prepared the schedule.

## The 2026 schedule

Use November 14, 2026 and the venue time zone `America/Chicago`. The eight supplied court sheets give each timed row's opponents or seed labels, court, division, round, start, end and referee entry. Exclude BREAK rows. For example, the opening Silver match on Court 1 is Volleybusters vs MN Goats at 8:30 AM, with Jump Up High refereeing. Court 8 has two additional Beginner playoff slots after its final and Court 7 has a third. Preserve all three as “To be announced.”

| Division | Team entries | League on Courts 1–8 | Reconstructed on Court 9 | Total league | Timed playoff slots on Courts 1–8 |
| --- | ---: | ---: | ---: | ---: | ---: |
| Gold | 5 | 10 | 0 | 10 | 4 |
| Silver | 8 | 16 | 0 | 16 | 7 |
| Bronze | 12 | 24 | 0 | 24 | 11 |
| Beginner | 14 | 24 | 4 | 28 | 7 |
| Women | 5 | 6 | 4 | 10 | 4 |
| **Total** | **44** | **80** | **8** | **88** | **33** |

The handbook lists 13 Beginner teams. The organizer's later field included a 14th, giving each of the 44 division entries four distinct league opponents. Of the 80 league rows on Courts 1–8, 73 name a referee team. Seven league rows and all 33 postseason rows say “TBD – Organizers.” The original Court 9 sheet is unavailable. The participant-approved reconstruction supplies the following league fixtures and times. Referee teams for these eight rows are unknown. No source supplies played scores, certified standings or winners. [Tournament brief](https://chatgpt.com/space/page_006ec5d4811c8191a29e085be72f347b) · [Schedule analysis and approved reconstruction](https://chatgpt.com/space/page_c888a76b26ac8191a37ebff654d7f612)

| Court 9, local time (24-hour) | Division | Side A | Side B |
| --- | --- | --- | --- |
| 08:30–08:55 | Beginner | Woodbury Dynamos | Krazy Bulls |
| 09:10–09:35 | Beginner | Woodbury Dynamos | Elite Breakers |
| 09:50–10:15 | Beginner | Woodbury Dynamos | Death Volley |
| 10:30–11:00 | Women | Volley Spark | Volley buster |
| 11:20–11:45 | Beginner | Death Volley | Elite Breakers |
| 11:45–12:15 | Women | Volley ninja | Volley Spark |
| 12:15–12:45 | Women | Volley ninja | Volley buster |
| 12:50–13:20 | Women | Thunderbirdz | Volley Spark |

**Import contract.** Commit reviewed, machine-readable rows with stable edition-local fixture keys, source court and row references, original labels, and provenance (`court_sheet` or `approved_reconstruction`). Allocate keys once so changing the scheduled time or a label preserves fixture identity. Check edition, team aliases, distinct opponents, court, valid time range, stage, source and duplicate keys before writing. Print counts and source-row diagnostics. Within one transaction lock the edition and insert missing rows by their unique keys. Identical rows are a no-op. A changed existing row yields a diff for review and rolls back the batch. This keeps re-imports from overwriting tournament-day decisions. Source rows referencing “Winner B025,” for example, retain that label until the corresponding upstream fixture has been verified. The sheets omit each row's own official match ID.

## Persistent state

| Relation | Identity and constraints |
| --- | --- |
| Edition, division | Edition has a unique slug, event date and IANA zone. Division belongs to one edition, unique by edition and slug. It holds its current public revision, rules version and active bracket publication ID. |
| Division rules | Versioned by division and round. Store league or best-of-three format, target and cap policy per set (`fixed`, `uncapped` or `unconfirmed`), margin rule, league bonus threshold and edition tiebreak order. A result references the exact rules version used. |
| Team, team alias | Unique stable team key within a division. Keep the source display name and explicitly reviewed aliases. Gold Volleybusters and Silver Volleybusters are different entries. Composite foreign keys enforce the division on every participant and referee team reference. |
| Court, fixture | Court number unique per edition. Fixture unique by edition and prepared key, with edition-matching court, division, stage, round, scheduled instants, source locator and provenance. Index by division, start, court and key for deterministic schedule ordering. |
| Fixture side, referee assignment | Exactly A and B per fixture. Each side has one source type (team, seed, winner of prior fixture, or unassigned), its original label and the corresponding key when known. One referee assignment per fixture records named team, organizer TBD or unknown. A named league referee must be a non-playing team in the same division. |
| Result, result version, set | At most one result per fixture (unique fixture FK). Its current-version pointer references a version of that result. Immutable versions store participants as played, match winner, rule version, confirmer and time. Set rows have primary key (version, set number), ordered A/B points and nonnegative integer checks. Zero versions before confirmation. |
| Correction, write receipt | A correction links consecutive versions of the same result, admin, time and reason. A unique (actor, operation, request ID) receipt records a canonical payload hash and committed response in the same transaction. |
| Tie decision | Division, exact tied teams, standings input revision, organizer-recorded coin-toss outcome, admin and time. Recheck applicability after any change to the inputs. |
| Bracket publication, published slot | A versioned publication belongs to one division and records approver, time, reviewed result versions, ordered seed snapshot, tie decisions and revision reason. Each slot is keyed by publication, fixture and side. It records seed value, assigned team, verified winner dependency or unassigned place. Record a winner filling a slot with the upstream result version. Keep prior publications and advancement history. |
| Staff grants, feedback | Bind Auth user UUIDs to edition roles in a server-managed grants table. A report contains edition, optional division/fixture, message, receipt time and review status. The admin inbox and unread count query these rows directly. Feedback is private. |

Keep database grants narrow. Deny direct table writes to anonymous and authenticated browser roles and apply row-level security on exposed tables. Put mutations behind narrowly granted database functions. Each reads the verified user identity and checks its edition grant inside the transaction. Fix function search paths and revoke default public execute permissions. The anonymous feedback operation accepts only validated report fields through the server. Give the import command a dedicated, environment-scoped role with access to schedule inputs. Keep provisioning privileges outside request handling.

## Reads, writes and identity

| Actor | Route Handler operation | Authority |
| --- | --- | --- |
| Everyone | GET division snapshot | Public schedule, current confirmed scores, provisional standings and the published bracket or placeholders. Court filtering is local. |
| Player, including unsigned visitors | POST feedback | File a length-limited, rate-limited report for the selected edition. Return a receipt. A new unread item notifies the admin in the inbox. |
| Staff | POST login / logout | Accept credentials over HTTPS, issue or end a secure session. Verify session and edition grant for each protected request. |
| Referee | POST fixture result | Confirm any eligible unscored match in the edition. The scheduled referee team is a duty label. Account holders share the same scoring authority. |
| Admin | Read/acknowledge reports, POST correction or tie decision | Review a report independently, confirm a replacement result, record the outcome of an organizer's toss. Each mutation checks its target edition. |
| Admin | Preview, publish or revise division bracket | Review seeds and affected fixtures privately. A confirmation publishes one division's version. Capture an explicit reason for a later revision. |

Provision one Supabase email/password identity for the shared login. When the organizer enters the literal username `referee`, the login handler maps it to the server-only `REFEREE_AUTH_EMAIL` and passes the entered password to Supabase Auth. The provisioning command takes that email and the initial password from environment secrets. Admins use individual provisioned identities and their own emails. Grant each role by Auth UUID, independently of the typed name. Disable public staff signup. Validate inputs and same-origin requests on cookie-authenticated writes. Exclude credentials, sessions and provisioning keys from logs, Git, public bundles and cached responses.

### Confirming and correcting a result

1. After play, the referee enters one league set or every played playoff set, checks the sides and reviews the final score with the captains. The confirmation request carries ordered set scores, fixture ID, expected participant/fixture revision and a client-generated request ID kept across retries. Draft entry stays on the device.
2. A single PostgreSQL function starts from the caller's verified identity. All result and bracket writers lock the division first, then the affected fixture rows in stable ID order. A division lock is inexpensive at scorekeeping volume and serializes a seeding review against a last-minute correction. Inside the lock, check the receipt before the fixture's current state. An identical replay returns the saved response. A reused key with a different payload conflicts.
3. Check authority, resolved participants, expected revision and absence of an official result. Validate every score against the fixture's rule version, compute the winner server-side, and reject the entire request for a partial match, tied set, illegal endpoint or set played after a clinch. A playoff sweep has two sets and a deciding win has three.
4. Insert the unique result, immutable version and all sets. Set the current-version pointer, fill eligible published winner slots once, bump the division revision and save the receipt. Commit together. A failure rolls everything back. A different submission that loses the race sees the locked result and receives a conflict with the current official score. The browser displays the committed version returned by the server immediately. On replay of an older receipt, reconcile against the latest known revision.
5. For a correction, an admin reviews the current sets, enters the complete replacement and reason, and confirms with the expected current version. Under the same locks and validation, append a version and correction record, swap the pointer and save the receipt. A stale editor must reload. The official result exists throughout, so referees cannot reopen or replace it. A changed knockout winner creates an admin review item for affected occupied slots. Reassigning a published opponent requires an explicit bracket revision.

### Scoring and standings

The following targets and caps come from the 2026 handbook, “Division Formats and Scoring” and the five playoff paths. Each pair below is target/cap. In a best-of-three match a single pair applies to all played sets unless the cell gives three pairs.

| Division | League (one set) | Opening / play-in | Quarterfinal | Semifinal | Final |
| --- | --- | --- | --- | --- | --- |
| Gold | 25/27 | 21/25 | — | 25/27 | 25/uncapped |
| Silver | 25/27 | — | 21/25 | 25/27 | 25/uncapped |
| Bronze | 25/27 | 15/21 | 21/25 | 25/27 | 25/27 |
| Beginner | 21/23 | Additional assignments TBD | 15/21 | 21/25, 21/25, 15/21 | 21/25, 21/25, 21/21 |
| Women | 25/27 | 15/21 | — | 25/27 | 25/27 |

For uncapped play the winner must reach target and lead by two, ending at the first winning score. **Proposed for capped sets, pending organizer confirmation:** apply the same margin until the cap, where a one-point win is legal. For example, the Beginner final's third set has both target and cap 21. Keep the additional Beginner playoff format unconfirmed until the organizer supplies it. Display those slots even while score validation is unavailable.

Aggregate only current, confirmed league result versions. For each team count played matches and wins, sum points for and against, and award one bonus for a win holding the opponent to at most 11 in a set to 25 or 9 in a set to 21. Bonuses never enter the points totals. Rank by wins, then exact points ratio (compare fractions before rounding for display), then bonus total, then applicable head-to-head, then an organizer-recorded toss. Show played count, the deciding criterion and unresolved ties. **Proposed edge cases:** positive points over zero conceded rank as infinity, and a team with no scores displays an undefined ratio. Use head-to-head for two tied teams with a confirmed meeting. Confirm the multi-team procedure before certification. A provisional display order inside a tie confers no seed.

### Publishing a bracket

Before approval show the scheduled knockout rounds with labels such as “S1,” “Winner S022” and “To be announced.” Gold and Women have a 4–5 play-in, Silver opens with quarterfinals, Bronze gives seeds 1–4 byes, and Beginner has a main top-eight bracket plus extra assignments. A timed sheet slot and a handbook bracket position are distinct. Link them when verified and leave unverified times, feeder IDs and teams open.

The admin previews a division's completed league results, resolves ties and reviews the proposed seeds, byes and feeder links. Confirming with the reviewed division revision rechecks completeness and ties under lock. A stale preview gets a conflict and a new preview. Write the publication, seed snapshot and slots and switch the active pointer atomically. Other divisions can still be playing. Open reports never block scoring, play or approval.

A confirmed knockout win fills its verified, empty downstream slot in the active publication. A league correction recomputes standings from the new official version. Public bracket reads continue to use the saved publication. To change a published matchup, including after play starts, the admin previews the affected path, specifies the new assignments and disposition of any played matches, and confirms a new version against the current revision. Preserve historical participants and results as played. Never silently transfer a score to different teams. Exact remedies for a played match require an organizer decision.

## Refresh and capacity

Fetch one coherent public projection per edition and selected division, using one SQL statement or a consistent read snapshot. Include a monotonic division revision. The browser loads it on entry, on division switch and on becoming visible, then polls every 10 seconds while visible. Cancel the prior division's timer and requests, prevent overlapping fetches, and discard older revisions and late responses for another division. Filter by court on the client. Sort by start instant, court number and stable key, rendering times in the venue zone. On network failure keep the last view with its last successful refresh time and retry at the next visible poll.

Use one shared, tagged Next.js cache entry per environment, edition and division. Cache only the anonymous projection and share concurrent fills. The HTTP route rechecks this cache on every request, with no independently stale browser or CDN copy. Expire the division tag immediately after each committed public change, including importer changes, advancement, correction and publication. Route the importer's post-commit invalidation through a server-authenticated internal operation. Use a hard expiry of at most 10 seconds as recovery for a lost invalidation. Queue an invalidation intent in the write transaction for retry on failure. Reject a fill superseded by a newer revision during invalidation. Score submissions and private reads bypass the public cache. The next poll can fetch the committed revision even if the submitter has already navigated away.

500 visible viewers at one request every 10 seconds average **50 polling requests/second** before caching. Court filters add no cache keys. Use a bounded PostgreSQL connection pool and measure cold fills, warm hits, invalidation delay and connection usage separately.

## Environments and verification

Development and GitHub Actions run migrations against disposable local Supabase/PostgreSQL instances with test identities. Vercel previews use a separate non-production Supabase project or an isolated preview branch with its own Auth users and synthetic results. Scope environment variables by deployment, including the database URL, Auth configuration, referee alias and provisioning credentials. Import and test commands verify the selected environment/project ID before writing. CI and preview jobs receive only test credentials. Public fixture samples can be copied into test storage. Production data and accounts stay in the tournament environment.

| Check | Evidence required in the implementing PR |
| --- | --- |
| Schedule and persistence | From a fresh checkout, document Node/npm versions and commands for install, local DB startup, migrations, import, dev server and checks. Import twice and compare IDs, content and row counts. Check the division totals above, four distinct opponents per team, eight reconstructed rows, 33 separate postseason slots, referee states, and zero result rows. Restart the app and verify the same data. |
| Scoring and permissions | Vitest cases per division/round for cap, deuce, bonus boundaries, 2–0, 2–1, illegal extra sets, exact ratios and unresolved ties. Database integration cases race two confirmations, retry after a lost response, roll back on invalid final set, reject stale corrections or publication and deny unauthorized operations through HTTP and direct data access. |
| Browser workflows | Playwright on mobile and desktop covers chronological filtering, known/unknown duties, placeholders, failed fetch and recovery, visible/hidden polling, shared referee login, instant confirmation, correction, reports, publication and revision after play starts. Verify league correction changes standings while published opponents persist. Attach screenshots to UI PRs. |
| Capacity before tournament use | Run k6 against a production-like isolated deployment. Ramp to 500 viewers, stagger 10-second polls across all five divisions, then hold for 15 minutes. Repeat with one hot division, synchronized wake-ups, cold caches and concurrent test score confirmations. Measure p95 latency, unexpected errors, DB queries/connections and first poll seeing the new revision. Proposed targets are p95 public read under 1 s, under 1% unexpected request failures, no pool exhaustion, and the first poll after successful invalidation seeing the new score. Record environment sizes, results and bottlenecks, tune and rerun before tournament use. |

GitHub Actions runs the applicable type, build, Vitest, database and Playwright checks per PR. The capacity run is a separate pre-event exercise. This design makes no claim about measured capacity.

## Delivery and decisions for review

1. **System design** (this PR). Review the source totals, permission boundaries, locking and independence of standings and published slots.
2. **Read-only schedule** (`feat/tournament-schedule`, after design approval and merge). Commit the prepared rows and migration, repeatable importer, division/court UI, isolated fixtures, reproducible commands, checks and screenshots.
3. **Staff identity and league scoring.** Provision test identities, implement permission checks, review/confirm, immutable results, cache expiry and provisional standings.
4. **Feedback and corrections.** Deliver the admin inbox, correction history and stale-edit protection.
5. **Bracket publication and playoff scoring.** Implement tie resolution, seeding preview/approval, complete-match entry, winner advancement and audited revisions.
6. **Tournament readiness.** Exercise browser workflows, run the 500-viewer test, and verify operational recovery in isolation before production use.

Each change starts from the updated default branch after its predecessor merges. Fetch and merge intervening default-branch changes into the feature branch, resolve by intent, retest and push. Leave each PR open for review with its verification evidence.

| Open choice | Proposed handling for review |
| --- | --- |
| Day-of schedule editing | Ship the prepared schedule first. Organizers need to decide who may move a match, change a referee assignment or publish a revised time, how players learn of changes and how to preserve the original row. |
| Incomplete playoff information | Confirm missing feeder mappings, the remaining Beginner assignments and their scoring rules before enabling the corresponding automated advancement or score entry. |
| Standings and scoring edge cases | Confirm capped-set endpoints, head-to-head among three or more teams and treatment of forfeits or unequal completed schedules. Record organizer decisions per edition. |
| Revision after play begins | Organizer chooses whether to uphold, replay or replace affected downstream matches. Require an explicit disposition and keep the historical record. |
| Report notification channel | Proposed MVP notification is an unread item in the admin inbox. Confirm whether organizers also need off-screen delivery. |

Forms integration, payment processing, pairing generation, automatic court scheduling and captain verification codes are deferred. The 10-second visible-division poll is settled for the MVP.
