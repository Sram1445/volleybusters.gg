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

Apply migrations and import using an owner connection for the selected database. For the hosted runtime, provision a dedicated PostgreSQL login and grant it only `USAGE ON SCHEMA mdvt` and `SELECT ON mdvt.public_division`. Keep the schema outside Supabase's exposed Data API schemas. All table writes are private to the importer in this release. Staff authentication belongs to the scoring PR.

The server reads one ordered projection and shares it through a Next.js remote cache keyed by environment, edition and division. The browser polls every 10 seconds while visible and filters courts locally. A successful online import expires each affected division tag. An offline import leaves a pending invalidation that the next import can deliver. Cached projections also have a 10-second hard expiry. [Approved design](docs/system-design.md)
