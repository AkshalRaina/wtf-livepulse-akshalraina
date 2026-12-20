# WTF LivePulse

A real-time operations dashboard for 10 WTF Gyms locations: live occupancy, today's revenue, an
activity feed, analytics, and an anomaly engine that raises and auto-resolves alerts. A built-in
simulator generates realistic check-ins, check-outs and payments.

**Stack:** PostgreSQL 15 · Node.js 20 + Express 4 + ws · React 18 + Vite + Zustand + Recharts · Docker Compose

---

## 1. Quick Start

**Prerequisites:** Docker Desktop (or Docker Engine with Compose v2). Ports **3000**, **3001** and
**5432** must be free. If a local Postgres is already running on 5432, stop it first.
Running the tests also needs **Node.js 18+ with npm** on your machine. The app itself needs only Docker.

```bash
docker compose up
```

That's all. On first launch:
1. Postgres runs the migrations in `backend/src/db/migrations` (tables, indexes, materialized view).
2. The backend waits for the database, sees it is empty and seeds it (10 gyms, 5,000 members,
   ~270,000 check-ins and 6,000 payments over 90 days; about 10 seconds). The logs show the data
   specification's validation checks V1–V10, all `PASS`.
3. The first anomaly check runs at once and raises the 3 seeded scenarios:
   - Bandra West over capacity (critical)
   - Salt Lake revenue drop (warning)
   - Velachery with no check-ins (warning; only shown between 8am and 9pm IST, see Known Limitations)

Open **http://localhost:3000**. The simulator starts **paused** so the seeded state is visible first.
Press **Start** in the Simulator panel to see live events.

Every environment variable has a local-dev default in `docker-compose.yml`, so no `.env` is needed.
`.env.example` documents each one. To reseed from scratch: `docker compose down -v && docker compose up`.

### Running the tests

With the stack running (`docker compose up`):

```bash
cd backend && npm test             # Jest unit + Supertest integration tests, with coverage
cd frontend && npx playwright test # Playwright E2E, headless
```

- **Backend:** `npm test` installs its own dev dependencies first, through a `pretest` script.
  - The integration tests create a separate database, `wtf_livepulse_test`, on the same Postgres,
    then migrate and seed it. Your live data is never touched.
  - The coverage report is written to `backend/coverage/`. Open `index.html` for the per-file view.
- **Frontend:** the E2E tests run against http://localhost:3000.
  - On a fresh clone, the Playwright config installs the frontend's dependencies on the first run,
    then re-runs the same command. No `npm install` is needed.
  - They use Playwright's Chromium if it is installed, otherwise the Google Chrome already on the
    machine. If neither exists, Chromium is downloaded once.
  - The anomaly-badge test waits for real detector cycles (every 30s), so the suite takes about a minute.

| Layer | Tool | Tests | Result |
|---|---|---|---|
| Unit | Jest | 24 (anomaly rules, auto-resolve, simulator time distribution) | all pass |
| Integration | Jest + Supertest | 36 (every endpoint, 400/403/404 cases, WebSocket broadcast, seed checks) | all pass |
| E2E | Playwright | 4 (dashboard load, gym switch, simulator → feed in < 2s, anomaly → badge) | all pass |

Backend coverage: **82% statements · 85% lines** (`backend/coverage/`).

---

## 2. Architecture Decisions

```
Browser (React SPA) ──HTTP /api──► nginx (frontend container :3000) ──► backend :3001 (Express)
        ▲                                                                   │  services ─► pg Pool ─► PostgreSQL 15
        └────────── WebSocket /ws (push only, no polling) ◄─ broadcast() ◄──┘  jobs: simulator 2s · anomalies 30s · heatmap refresh 15m
```

The backend follows an MVC-style split:
- `routes/`: validate input and return JSON.
- `services/`: business logic and SQL.
- `jobs/`: timers.
- `websocket/`: broadcast.

A diagram with more detail is in [`backend/architecture.html`](backend/architecture.html); open it in a browser.

### Index choices

| Index | Type | Why |
|---|---|---|
| `idx_checkins_time_brin` on `checkins(checked_in)` | **BRIN** | Check-ins are append-only and arrive in time order, so each block covers a narrow time range. BRIN stores only min/max per block range: a few KB instead of several MB for a B-tree, and good enough for "last N days" scans. |
| `idx_checkins_gym_time` on `(gym_id, checked_in DESC)` | B-tree | "Latest check-in at this gym" and per-gym recent events need an exact, ordered lookup by gym, which BRIN cannot do. |
| `idx_checkins_live_occupancy` on `(gym_id, checked_out) WHERE checked_out IS NULL` | **Partial** B-tree | Only about 300 of 270k rows are open visits. The index holds just those, so live occupancy is an index-only scan of a few hundred entries (Q1). |
| `idx_payments_gym_date` on `(gym_id, paid_at DESC) INCLUDE (amount)` | Composite + covering | Today's revenue for one gym is a range scan, and `amount` is in the index, so the table is never read (Q2). |
| `idx_payments_date` on `(paid_at DESC) INCLUDE (gym_id, amount)` | Covering | The cross-gym 30-day revenue ranking reads only the index (index-only scan, 0 heap fetches) (Q5). |
| `idx_members_churn_risk` on `(last_checkin_at) WHERE status = 'active'` | **Partial** | Churn risk only concerns active members. Inactive and frozen members are left out of the index entirely (Q3). |
| `idx_anomalies_active` on `(gym_id, detected_at DESC) WHERE resolved = FALSE` | **Partial** | Active anomalies, for all gyms (Q6) or one gym (`/live`). Resolved rows pile up over time while active ones stay few, so the index stays tiny. It is created after the unique index below on purpose: both cover `resolved = FALSE`, and when their costs tie Postgres uses the most recently created index. |
| `uq_anomalies_one_open_per_type` on `(gym_id, type) WHERE resolved = FALSE` | Unique partial | Guarantees at most one open anomaly per gym and type. The detector inserts with `ON CONFLICT DO NOTHING`, so a 30-second loop can never create duplicates, even across restarts. |

### Why a materialized view for the heatmap

The 7-day heatmap aggregates about 20,000 check-ins per gym into 7×24 cells. That changes slowly and
is read often, so `gym_hourly_stats` precomputes it, and Q4 becomes a lookup of 126 rows by a unique
index.
- **Refresh:** `REFRESH ... CONCURRENTLY` every 15 minutes, so readers are never blocked. That is what
  the unique index is for.
- **When the backend refreshes it:** right after seeding.

### Other design choices

- **No N+1 queries:**
  - `GET /api/gyms` gets occupancy and revenue for all gyms in one query.
  - The detector loads every gym's state in one query.
  - Simulator ticks and anomaly inserts/resolves are each **one statement**, however many rows they
    touch (`unnest` arrays and CTEs).
- **Set-based seed:** `seed.sql` uses `generate_series` and temp tables and runs in one transaction.
  - It produces exact per-gym member counts, plan mixes, hourly and weekday patterns, and the 3 anomaly
    scenarios.
  - `seed.js` runs it only when `gyms` is empty, so restarts never duplicate data.
- **Pure, testable logic:** the anomaly rules (`checkZeroCheckins`, `checkCapacity`,
  `checkRevenueDrop`) and the simulator's `planTick()` are pure functions. Unit tests run them without
  a database.
- **Auto-resolve has a buffer:** capacity triggers above 90% and clears below 85%; revenue triggers at
  a 30% drop and clears within 20%. This stops alerts flickering on and off at the threshold.
- **Realistic simulator:** each gym fills towards a target of `capacity × 75% × hourly traffic level`
  (high 6–10am and 5–9pm, low midday, minimal overnight). Members leave after 45–90 minutes. 1x, 5x and
  10x multiply the events per 2-second tick. All events are real rows in Postgres, then broadcast.
- **WebSocket only:** the UI receives all 5 event types by push.
  - After a reconnect (with backoff) it fetches fresh data once.
  - There is no `setInterval` polling anywhere in the UI.
- **Zustand store:** WebSocket events update one store. The summary bar, gym grid, KPI cards, feed and
  badge all read from it, so one event updates every widget.
- **Timezone:** Postgres and Node both run in `Asia/Kolkata`, so "today", operating hours and "same
  day last week" match what an Indian ops team sees.
- **Startup robustness:** on first launch, Postgres runs migrations on a socket-only server, so the
  healthcheck can pass before TCP connections work. The backend retries the connection for up to 30
  seconds before seeding instead of crashing.

---

## 3. AI Tools Used

| Tool | What it was used for |
|---|---|
| **Claude Code (Anthropic, Claude Opus)** in the IDE | The main development tool, used throughout. |

What Claude Code was used for:
- **Specs:** read both PDFs (Technical Assignment and Data Specification) and turned them into a checklist.
- **Seed:** designed and wrote `seed.sql` (exact gym table, member segments, payment scenarios, check-in
  patterns) and the V1–V10 validation report.
- **Backend:** wrote the services, routes, jobs and WebSocket server, and the indexes and their
  reasoning.
- **Frontend:** wrote the React components, the Zustand store and the WebSocket hook.
- **Tests:** wrote the Jest, Supertest and Playwright tests.
- **Benchmarks:** ran the `EXPLAIN ANALYZE` benchmarks and rendered the screenshots.
- **Debugging:**
  - the seed's visit-rate cap;
  - a Zustand selector render loop;
  - the Postgres healthcheck race on first launch;
  - a local Postgres shadowing port 5432 during tests;
  - flaky E2E timing.
- **Docs:** wrote this README and `backend/architecture.html`.

My role: I made the decisions, reviewed each step against the spec, chose how to resolve the places
where the spec contradicts itself (below), ran the app and tests locally, and made the commits.

---

## 4. Query Benchmarks

Run with `EXPLAIN (ANALYZE, BUFFERS, FORMAT TEXT)` against the seeded database (5,000 members, about
270k check-ins, 6,000 payments).
- **SQL:** [`benchmarks/queries.sql`](benchmarks/queries.sql). Run it yourself with
  `docker compose exec -T db psql -U wtf -d wtf_livepulse < benchmarks/queries.sql`.
- **Raw output:** [`benchmarks/results.txt`](benchmarks/results.txt).
- **Screenshots:** in [`benchmarks/screenshots/`](benchmarks/screenshots/), rendered from that raw psql output.

| # | Query | Target | Measured | Plan / index used | Screenshot |
|---|---|---|---|---|---|
| Q1 | Live occupancy, single gym | < 0.5 ms | **0.104 ms** | Index Only Scan · `idx_checkins_live_occupancy` (partial) | [q1.png](benchmarks/screenshots/q1.png) |
| Q2 | Today's revenue, single gym | < 0.8 ms | **0.035 ms** | Index Only Scan · `idx_payments_gym_date` (composite, covering) | [q2.png](benchmarks/screenshots/q2.png) |
| Q3 | Churn risk members | < 1 ms | **0.302 ms** | Bitmap Index Scan · `idx_members_churn_risk` (partial) | [q3.png](benchmarks/screenshots/q3.png) |
| Q4 | Peak hour heatmap (7d) | < 0.3 ms | **0.090 ms** | Bitmap Index Scan · `idx_gym_hourly_stats_key` (materialized view unique index) | [q4.png](benchmarks/screenshots/q4.png) |
| Q5 | Cross-gym revenue (30d) | < 2 ms | **0.222 ms** | Index Only Scan · `idx_payments_date` (covering), 0 heap fetches | [q5.png](benchmarks/screenshots/q5.png) |
| Q6 | Active anomalies, all gyms | < 0.3 ms | **0.026 ms** | Seq Scan on `anomalies` (a handful of rows, see note) | [q6.png](benchmarks/screenshots/q6.png) |
| Q6b | Q6 with `enable_seqscan = off` | — | **0.020 ms** | Index Scan · `idx_anomalies_active` (partial) | [q6b.png](benchmarks/screenshots/q6b.png) |

There is **no Seq Scan on `checkins` or `payments`** in any query. Timings vary by a few hundredths of
a millisecond between runs.

**Note on Q6:** the `anomalies` table holds only a few rows (one open row per gym and type, at most),
so Postgres correctly decides that reading its single page directly is cheaper than using an index.
Q6b disables sequential scans for that one query to show the required partial index `idx_anomalies_active` is used.
As resolved anomalies pile up, the planner switches to the index on its own.

---

## 5. Known Limitations

Honest list of where the build differs from the spec, or falls short of it.

**Where the data specification contradicts itself.** In each case the seed follows the validation
checklist (§8) and the revenue ranges (§5.3), since those are what reviewers run. The reasoning is also
in the header of `backend/src/db/seeds/seed.sql`.
- **Fewer open check-ins per gym than §4.4 asks.**
  - §4.4 wants 25–35 open check-ins at Powai, 15–25 at medium gyms and 8–15 at small ones.
  - Together with Bandra West's 275+ (§6.2), that is at least 391, even with Velachery at 0 (§6.1).
    That breaks V5's maximum of 350.
  - So Bandra gets 280 and the other 8 gyms with open check-ins share the rest: 3–10 each, 324 in
    total.
- **Annual renewal members joined about a year ago, not 91–180 days ago.**
  - §5.2 puts the renewal payment at joined_at + 365 days, and payments can't be in the future.
  - So an annual renewal must have joined at least 365 days ago. They joined 396–454 days ago.
  - Monthly and quarterly renewals follow the 91–180 day rule.
- **Join dates lean towards the start of the 90 days.** §5.3's revenue ranges allow only about 12% of
  members to have paid in the last 30 days. Spreading join dates evenly across 90 days would put every
  gym over its range.
- **The heatmap shows a spike on the seed day.** Bandra West's 280 open check-ins all fall within the
  90 minutes before seeding (§6.2), so that hour stands out in its 7-day heatmap until the window moves
  past it.

- **Zero check-ins uses each gym's own opening hours, not a fixed 6am–10pm.**
  - The rule fires only after the gym has been open for 2 hours and before it closes. Otherwise every
    gym that opens at 6am would be flagged at 6:30am, since nobody checked in overnight.
  - Side effect: the seeded Velachery alert (opening hours 06:00–21:00) is only raised between
    **08:00 and 21:00 IST**.
- **Revenue drop compares today up to now with last week up to the same time of day.** The spec says
  "same day last week" without saying whether that means the full day. Comparing a half-finished day
  with a full one would fire every morning.
- **Seeded scenarios are relative to the seed time.** "Today" and "same day last week" are fixed when
  the database is seeded. If the stack keeps running past midnight, the Salt Lake revenue-drop scenario
  no longer applies. Reseed with `docker compose down -v && docker compose up`.
- **Capacity breaches are detected on the 30-second cycle,** so an alert can take up to 30 seconds to
  appear. That is within the spec's 30-second window, but not instant.
- **The simulator starts paused** so reviewers see the seeded scenarios first; press Start. Set
  `SIMULATOR_AUTOSTART=true` to start it automatically.
- **Simulated payments are always renewals** of existing members (marked `notes = 'simulator'`). The
  simulator does not create new members.
- **Tests need the Docker stack running,** and port 5432 must reach the Docker Postgres. A local
  Postgres on 5432 takes `localhost` connections first; the test setup detects this and says so.
- **Coverage gaps:** branch coverage is about 70%. Statement and line coverage are above 80%.
  `app.js`'s `start()` (process startup and shutdown) is exercised by Docker, not by Jest.
- **Q6 shows a Seq Scan** on the tiny `anomalies` table (see the note above). Q6b proves the partial
  index is used.
- **Benchmark screenshots are rendered** from the raw `psql` output in `benchmarks/results.txt`, not
  captured from a terminal window. The text is unchanged.
- **No authentication;** it was not in the spec's scope.

---

## Rebuilding from scratch

To stop any running copy, wipe its data and start again with freshly built images (for example, after
pulling new commits):

```bash
cd wtf-livepulse-akshalraina    # the project folder (skip if you are already in it)
docker compose down -v          # stop the stack and delete its database volume
docker compose up --build       # rebuild the images, start, and reseed
```

Then open **http://localhost:3000**. If your terminal shows `quote>`, a pasted line has an unclosed
quote: press `Ctrl+C` and type the command again.
