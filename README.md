# SquadBus — Group Bus Reservation & Trip Planner

SquadBus is a full-stack web application for collaborative group coach travel and fleet charter operations. Groups can plan trips together—selecting adjacent seats, splitting fares and shared expenses, voting on departures, tracking packing lists, issuing QR boarding passes, and monitoring live Trip Day updates—while operators can manage buses, drivers, regional routes, pricing, and multi-day dispatch inside a protected Admin Portal.

## Key Features

### Group Travelers & Organizers
- **Route Discovery & Trip Creation**: Browse routes across regions with multiple bus layouts (18-seat minibus, 32-seat touring coach, 48-seat luxury coach), optional round-trip return legs, and shareable invite codes.
- **Interactive Seat Map & Sit-Together Engine**: Real-time visual layouts with driver/door/WC/luggage landmarks, one-click adjacent seat finding, seat-preference requests, auto-rebalance, separate outbound/return seat maps, and atomic double-booking prevention.
- **Shared Group Trip Room**: Passenger manifest with pickup stops, bags, dietary/accessibility notes, RSVP status, deadline countdowns, `+24h` hold extensions, seat swaps, organizer notes, trip settings, and permanent trip deletion.
- **Split-Pay Ledger & Shared Expenses**: Tracks per-person fares, return legs, baggage fees, and add-ons alongside a non-bus group expense splitter with minimal "who owes whom" settlement plans and simulated receipts.
- **Group Coordination Tools**: Departure/pickup polls (with one-click winner application), shared packing list, automated nudge drafts with reminder history, and live Trip Day status with curbside alerts and map pin links.
- **Digital QR Boarding Passes & Exports**: Scannable QR passes (outbound & return), printable manifests/ledgers/driver sheets, and formula-safe CSV downloads.
- **AI Trip Assistant**: Server-side Gemini assistant (`/api/assistant`) returning structured seat swap proposals, payment reminder drafts, and weekend itineraries with Apply / Log / Copy / Dismiss controls.

### Business Operations (Admin & Dispatch Portal)
- **Protected Access**: One-time first-run admin password setup or `ADMIN_PASSCODE` environment override, backed by salted `scrypt` hashing, strict rate limiting, and in-memory HMAC-signed Bearer session tokens.
- **Operations Overview**: Revenue collected vs. booked, active charters, fleet readiness, driver availability, seat utilization, and regional breakdown.
- **Bookings & Multi-Day Dispatch**: Filter trips across regions, update booking status and trip duration, assign buses and drivers with automatic date-overlap conflict prevention, and export all bookings as CSV.
- **Fleet & Driver Management**: Add, update, and retire buses across hubs (status, plate, layout, daily rate) and manage driver rosters (CDL, contact, hub, availability).
- **Routes & Pricing Catalog**: Publish new regional routes, adjust base fares live, and remove unused routes.

## Tech Stack

- **Frontend**: React 19, TypeScript, Vite, Tailwind CSS v4, Lucide icons, `qrcode`
- **Backend**: Node.js, Express 4, Zod validation, `@google/genai` (server-side only)
- **Persistence**: Atomic local JSON datastore (`./data/squadbus-db.json`, configurable via `DATA_DIR`) with automatic schema upgrades and corrupt-file backups

## Getting Started

1. **Install dependencies**:
   ```bash
   npm install
   ```

2. **Configure environment variables**:
   Copy `.env.example` to `.env` and set your values:
   ```bash
   cp .env.example .env
   ```

   | Variable | Required | Description |
   | --- | --- | --- |
   | `GEMINI_API_KEY` | For AI Assistant | Server-side Gemini API key used by `/api/assistant` |
   | `ADMIN_PASSCODE` | Recommended | Master passcode for the Admin & Dispatch Portal (overrides any first-run claimed password) |
   | `APP_URL` | Optional | Public base URL where the app is hosted |
   | `PORT` | Optional | HTTP port for Express (defaults to `3000`) |
   | `NODE_ENV` | Production | Set to `production` when serving the built app |
   | `DATA_DIR` | Optional | Persistent directory path for `squadbus-db.json` (defaults to `./data`) |
   | `SEED_SAMPLE_DATA` | Optional | Set to `false` on a clean production deploy to start with zero sample trips |

3. **Run in development**:
   ```bash
   npm run dev
   ```
   Open [http://localhost:3000](http://localhost:3000).

## Scripts

- `npm run dev` — Start Express + Vite middleware dev server (`tsx server.ts`)
- `npm run build` — Build the production frontend into `dist/`
- `npm run start` — Start the server (`node server.ts`)
- `npm run lint` — Type-check the codebase (`tsc --noEmit`)

## Production & Deployment

1. Build the client bundle:
   ```bash
   npm run build
   ```
2. Set `NODE_ENV=production`, `GEMINI_API_KEY`, `ADMIN_PASSCODE`, and a persistent `DATA_DIR` mount (so trip data survives container restarts).
3. Start the server with `npm run start` on a Node/container host (such as Cloud Run, Render, Railway, or Fly.io).
4. **Before sharing widely**: Open the **Admin** tab to verify your passcode is locked in (setting `ADMIN_PASSCODE` in your host's secrets is recommended).

> **Note on Vercel & serverless hosts**: Because SquadBus currently runs as a persistent Express server backed by a local JSON file, deploying to Vercel requires converting the API routes into stateless serverless functions and moving persistence to a hosted database (e.g., PostgreSQL or Firestore).

## Key API Endpoints

- `GET /api/health` — Server status, environment, uptime, trip/route counts, and AI assistant readiness
- `GET /api/bootstrap` — Initial routes, layouts, trips, and add-on catalog
- `GET/POST/PATCH/DELETE /api/trips/*` — Trip CRUD, passengers, atomic seat assignment/swaps/rebalance, polls, packing list, shared expenses, reminders, Trip Day status, and CSV exports
- `POST /api/assistant` — Server-side Gemini Trip Assistant (rate-limited)
- `GET/POST /api/admin/auth/*` — Admin status, first-run setup, login, and logout
- `GET/POST/PATCH/DELETE /api/admin/*` — Protected operations overview, fleet CRUD, driver CRUD, dispatch assignments, routes & pricing CRUD, and all-bookings CSV export

## Security Highlights

- API keys and admin credentials stay strictly on the server; admin tokens live only in React memory.
- All endpoints validate input with Zod and apply rate limiting (stricter limits on `/api/assistant` and `/api/admin/auth/*`).
- Safe HTTP headers are set (`X-Content-Type-Options`, `Referrer-Policy`, `Permissions-Policy`), and `X-Powered-By` is disabled.
- CSV exports neutralize formula-leading characters, and QR passes render safely as image data URLs.
