# MDVT tournament schedule

A public schedule for the Minnesota Desi Volleyball Tournament on November 14, 2026. The Next.js App Router application reads one division from PostgreSQL. Players can choose a court, read the scheduled opponents and referee duty, and share the filtered URL. All times are local to Eden Prairie, Minnesota.

## Run locally

Use Node.js 22.14 or later, npm and PostgreSQL 17. The example below uses Docker for a development database. Run from the repository root.

```sh
docker run -d --name mdvt-dev -p 127.0.0.1:54322:5432 \
  -e POSTGRES_PASSWORD=postgres -e POSTGRES_DB=mdvt_dev postgres:17
# Wait until this reports "accepting connections".
docker exec mdvt-dev pg_isready -U postgres -d mdvt_dev
cp .env.example .env.local
npm ci
npm run migrate
npm run import
npm run import
npm run dev
```

Open [the local schedule](http://localhost:3000). The first import reports 121 inserted. The second reports 0 inserted and 121 unchanged. Stop and restart the app to read the same fixtures from disk. An existing local PostgreSQL server also works. Create a dedicated database named `mdvt_dev` and adjust the credentials and port in `.env.local`.

## Prepared fixtures

The repository contains the entire import input. Courts 1–8 use the supplied schedule sheets. The row number counts timed rows within the source court. On Court 9 it counts rows of the approved reconstruction. Each fixture has a stable key independent of its scheduled time. Preserve that key when reviewing changes. [Prepared rows](data/2026.tsv) · [Source counts and reconstruction](docs/system-design.md#the-2026-schedule)

| Division | League matches | Scheduled playoff slots |
| --- | ---: | ---: |
| Gold | 10 | 4 |
| Silver | 16 | 7 |
| Bronze | 24 | 11 |
| Beginner | 28 | 7 |
| Women | 10 | 4 |
| **Total** | **88** | **33** |

Court 9 contributes four Beginner and four Women league matches. A blank referee cell means unknown. An organizer TBD is an explicit entry from a sheet. Seed labels, winner references and unassigned playoff places display as supplied. This edition has no recorded scores or winners.

The importer validates the entire file, takes an edition lock, and commits new rows and division revisions together. An existing key with different content or an omitted stored fixture aborts the import. The diagnostic identifies the key and changed fields. Keep day-of edits separate from this command. The migration runner records checksums and applies each SQL file once.

## Reproduce the checks

Run these commands in a fresh shell from the checkout. They override development settings with a dedicated test database. The tests enforce the local host and test database name. The browser checks use a production build and start and stop a private Next.js server on port 3137.

```sh
docker run -d --name mdvt-test -p 127.0.0.1:54323:5432 \
  -e POSTGRES_PASSWORD=test -e POSTGRES_DB=mdvt_test postgres:17
docker exec mdvt-test pg_isready -U postgres -d mdvt_test
export SCHEDULE_ENV=test
export DATABASE_URL=postgres://postgres:test@127.0.0.1:54323/mdvt_test
export IMPORT_DATABASE_URL="$DATABASE_URL"
npm ci
npm run migrate
npm run import
npm test
npm run typecheck
npm run build
npx playwright install chromium
npm run test:e2e
```

Vitest verifies repeated imports, identity and content equality, unknown assignments, divisional totals, and rollback on a changed row. Playwright exercises desktop and mobile filtering, venue time from a different browser timezone, 10-second polling, hidden-tab suspension, recovery and HTTP permissions. Set `CAPTURE_REVIEW=1` when running Playwright to regenerate the PR screenshots in `docs/review`. Use `PLAYWRIGHT_CHROMIUM_EXECUTABLE` to select a local Chromium executable when needed. GitHub Actions runs these checks against a disposable PostgreSQL service. The 500-viewer capacity test belongs to tournament readiness.

## Supabase and Vercel configuration

Use a separate Supabase project for previews. Vercel environment variables select the database at request time. Use an isolated project per simultaneously edited preview dataset, or share a pre-imported, read-only preview dataset. Production and preview never share database credentials. This PR requires no hosted service for local development or CI.

| Variable | Purpose |
| --- | --- |
| `SCHEDULE_ENV` | `development`, `test`, `preview` or `production`. Vercel preview and production builds must match their environment. |
| `DATABASE_URL` | Server-only PostgreSQL connection for schedule reads. For Supabase use the direct or pooler hostname and `sslmode=verify-full`. Provide the Supabase CA to Node if required by your project. |
| `PREVIEW_PROJECT_REF`, `PRODUCTION_PROJECT_REF` | The expected Supabase project for that deployment. Configure different references, and scope each credential to its matching deployment. |
| `IMPORT_DATABASE_URL` | Migration and import credential used by the CLI. Locally it defaults to `DATABASE_URL`. Keep the privileged URL out of the deployed app. |
| `SCHEDULE_APP_ORIGIN`, `INVALIDATION_SECRET` | For an online import set the app origin on the importer and the same secret on importer and server. Use HTTPS on hosted deployments. |

Apply migrations and import using an owner connection for the selected database. For the hosted public runtime, provision a dedicated PostgreSQL login and grant it only `USAGE ON SCHEMA mdvt` and `SELECT ON mdvt.public_division`. Keep the schema outside Supabase's exposed Data API schemas.

The server reads one ordered projection and shares it through a Next.js remote cache keyed by environment, edition and division. The browser polls every 10 seconds while visible and filters courts locally. A successful online import expires each affected division tag. An offline import leaves a pending invalidation that the next import can deliver. Cached projections also have a 10-second hard expiry. [Approved design](docs/system-design.md)

## Staff sign-in and scoring

Use the matching Supabase Auth project for each deployment. For local staff sign-in, run a local Supabase Auth stack and use its URL and publishable key. Disable public signup and provision the users from Auth administration. The shared referee logs in as `referee`, which the server maps to the provisioned `REFEREE_AUTH_EMAIL`. Each admin signs in using their own provisioned email. The optional `ADMIN_AUTH_EMAIL` maps the visible alias `admin` to one of those accounts. Set referee and admin passwords in Auth and share them through your organizer's credential channel. After importing the edition, bind the provisioned Auth user UUIDs to the edition as the database owner.

```sql
insert into mdvt.staff_grant (edition, user_id, role)
values ('mdvt-2026', '<referee-auth-user-uuid>', 'referee'),
       ('mdvt-2026', '<admin-auth-user-uuid>', 'admin');

grant usage on schema mdvt to mdvt_staff_runtime;
grant execute on function mdvt.staff_role(text,uuid) to mdvt_staff_runtime;
grant execute on function mdvt.save_match_score(text,text,uuid,uuid,text,text,jsonb,integer,text) to mdvt_staff_runtime;
grant execute on function mdvt.publish_bracket(text,text,uuid,integer,text[],jsonb,jsonb,jsonb) to mdvt_staff_runtime;
```

Provision `mdvt_staff_runtime` as a separate login without table privileges or membership in an owner role. Set these server-only variables in the corresponding deployment.

| Variable | Purpose |
| --- | --- |
| `SUPABASE_URL`, `SUPABASE_PUBLISHABLE_KEY` | Supabase Auth endpoint and project key. Hosted endpoints must match the environment's configured Supabase project reference. |
| `REFEREE_AUTH_EMAIL`, `ADMIN_AUTH_EMAIL` | Supabase Auth emails for the visible `referee` and optional `admin` aliases. |
| `STAFF_DATABASE_URL` | Connection for the limited staff runtime login. Use the same edition database as the public projection. |
| `STAFF_APP_ORIGIN` | Exact browser origin if a proxy changes the URL the application observes. Use the HTTPS origin for hosted environments. |

Open **Staff sign-in** from the schedule. Referees submit every played set together. A successful confirmation signs out that browser and opens the locked result. Admins stay signed in with a rotating Supabase refresh token and can enter or correct league and assigned knockout scores. A correction requires a reason. PostgreSQL records the previous score, actor, time and revision. The public schedule and standings pick up the change on their next division poll.

When every league match in a division has a confirmed result, the admin can review the seeds and publish the knockout pairings. The published seed order stays fixed if a league result changes. The published schedule supplies the match boxes. Verified feeder connections appear automatically, and admins can assign unverified winner paths and open slots before publication. An assigned additional playoff requires the organizer's set targets and caps. A confirmed knockout winner fills the next eligible slot. Corrections preserve the participants of downstream matches that already have a score.

League entry remains gated per division until the organizer confirms that a capped set ends at the cap with a one-point margin. Once confirmed, the database owner can set `cap_confirmed=true` on the relevant `mdvt.league_rule` rows for the edition. Use test fixtures and test accounts to exercise score submission. Vitest verifies the database permission boundary, capped endpoints and concurrent confirmation. Playwright uses a local Supabase Auth test double to check the browser workflow and public refresh.
