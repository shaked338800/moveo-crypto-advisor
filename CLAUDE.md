# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Project

AI Crypto Advisor — a personalized crypto dashboard (Moveo coding assignment). Two independent npm packages, `backend/` and `frontend/`, each with its own `package.json` and lockfile; there is no root workspace. Frontend deploys to Vercel (root `vercel.json` builds `frontend/`), backend deploys to Render.

## Commands

Run each from its own package directory.

**Backend** (`backend/`)
- `npm run dev` — nodemon + ts-node on `src/server.ts` (port 5000 by default)
- `npm run build` — `prisma generate && tsc` → `dist/`
- `npm start` — run compiled `dist/server.js`
- `npx prisma migrate dev --name <name>` — create/apply a migration after editing `prisma/schema.prisma`
- `npx prisma generate` — regenerate the client after schema changes
- `npx prisma migrate deploy` — apply pending migrations. The build does **not** run migrations, so new migrations must be applied to the production database before the backend that depends on them is deployed. The local `backend/.env` may point at the production Neon database: don't run migrations against it casually.

**Frontend** (`frontend/`)
- `npm run dev` — Vite dev server (port 5173)
- `npm run build` — `tsc -b && vite build` (type errors fail the build, which is what Vercel runs)
- `npm run lint` — ESLint

There is no test suite in either package. Verify changes with `npm run build` (both packages) and `npm run lint` (frontend), which must stay at 0 errors. Prefer a targeted `eslint-disable-next-line` with a reason over turning a rule off for a directory (the shadcn `button`/`badge` variant exports are the existing examples).

## Environment

- Backend reads `backend/.env` (template: `backend/.env.example`). `server.ts` **exits on startup** if any of `DATABASE_URL`, `JWT_SECRET`, `COINGECKO_API_KEY`, `NEWSDATA_API_KEY`, `OPENROUTER_API_KEY` is missing. `FRONTEND_URL` sets the CORS origin (defaults to `http://localhost:5173`). Optional:
  - `TRUST_PROXY_HOPS` (default `1`, for Render's proxy) sets Express `trust proxy`, which decides `req.ip`; never set it to `true`.
  - `CLIENT_IP_HEADER` (unset by default) makes IP rate limits key on a proxy header such as `cf-connecting-ip` instead of `req.ip`. Only set it after verifying in the deployment that the proxy always overwrites that header: set `IP_DEBUG=1`, call `/api/health` with a forged `CF-Connecting-IP` and `X-Forwarded-For`, and check the logged values show your real IP (then unset `IP_DEBUG`, which logs IPs).
  - `OPENROUTER_MODELS`: comma-separated OpenRouter model ids in fallback order (default `nvidia/nemotron-3.5-lightning:free,google/gemma-4-26b-a4b-it:free`). Only `:free` ids are accepted; others are ignored with a warning, so this can't introduce paid models.
  - `COINGECKO_DAILY_LIMIT`, `NEWSDATA_DAILY_LIMIT`, `OPENROUTER_DAILY_LIMIT` override the app-wide daily external call budgets (defaults 300 / 150 / 40).
- Frontend needs `VITE_API_URL` (the backend origin); all API paths already include the `/api/...` prefix.
- Database is PostgreSQL (Neon in production) via Prisma.

## Architecture

**Backend** — Express v5 + TypeScript, layered as `routes/ → controllers/ → services/`, with Zod request schemas in `schemas/` and a shared Prisma client in `src/prisma.ts`.
- Route mounts (`server.ts`): `/api/auth`, `/api/user`, `/api/dashboard`, `/api/votes`, plus `/api/health`. Rate limiters are built with the helpers in `middleware/rateLimit.ts`: `ipLimiter` (login/register 10 / 15 min, demo 5 / hour, per client IP) and `userLimiter`, keyed by user id and mounted after `authenticate` (dashboard + chart 60 / 15 min, preference saves 20 / hour, votes 100 / 15 min).
- Auth: JWT (`{ userId, demo? }` payload) + bcryptjs. `middleware/auth.middleware.ts` `authenticate` sets `req.userId` and `req.isDemo` on an `AuthRequest`; protected controllers type `req` as `AuthRequest` and use `req.userId!`. Put `blockDemo` after `authenticate` on any future route that changes or deletes account-level data (email, password, deletion).
- Demo mode: `POST /api/auth/demo` creates a fresh `isDemo` user per visitor (random email and unguessable password, onboarding done, preset preferences) and returns a 2h token. Demo visitors can vote and edit preferences; their data is isolated by user id. Demo users older than 24h are deleted (cascading to preference and votes), at most once an hour, triggered by new demo sessions.
- Controllers validate with `schema.safeParse(req.body)` and return `400 { error: issues[0].message }`; errors are returned as `{ error: string }`.
- `GET /api/dashboard` loads the user's `Preference` and fetches the sections in parallel: CoinGecko prices, NewsData.io news, the OpenRouter AI insight, and a random meme. The AI insight waits only for prices, because it is grounded in them.
- AI insight (`services/ai.service.ts`): sends OpenRouter a `models` fallback list, so the next model is tried when one fails. The prompt carries the live CoinGecko figures and forbids any others. `getCoinPrices` returns `{ prices, live }`, and fallback prices are never used for grounding (a no-data prompt is used instead). Replies are reduced to plain text, and an answer containing a price or percentage that isn't in the supplied data is rejected, which means the static fallback. The cache key is investor type + normalized coins + live/no-data, **not prices**, so price moves don't invalidate it (TTL 6h grounded, 30 min no-data). The response keeps `aiInsight` as a string for backward compatibility and adds `aiInsightMeta` (`generatedAt`, `model`, `grounded`, `isFallback`), which the Dashboard uses to say when the insight was generated. **Every service in `services/` catches its own errors and returns static fallback data** so the dashboard always renders — keep that contract when adding or changing a service.
- External API calls go through `cached(key, ttl, fetcher)` in `src/cache.ts`: in-memory, per process, with in-flight dedupe and a size cap. The key must include every input the response depends on (e.g. the coin list or the full AI prompt). The fetcher must **throw** on failure rather than return fallback data, so failures aren't cached; the service's own `catch` returns the fallback. Charts only accept the coin ids in `COIN_ID_MAP`.
- Each fetcher calls `consumeQuota(provider)` (`src/quota.ts`) right before its HTTP request: an in-memory daily budget per provider that resets at 00:00 UTC. When exhausted it throws, so the normal fallback path is used.
- Preference values are allowlisted in `src/preferences.ts` (`SUPPORTED_COINS`, `INVESTOR_TYPES`, `CONTENT_TYPES`). The Zod schema maps any casing to the canonical spelling and stores lists de-duplicated in allowlist order; the dashboard also runs `normalizeCoins` on read. Build cache keys and external queries only from normalized values, which keeps the key space bounded. The frontend keeps its own copies of these lists (`Onboarding.tsx`, `Dashboard.tsx`): change both sides together.
- Data model (`prisma/schema.prisma`): `User` 1–1 `Preference` (`coins[]`, `investorType`, `contentTypes[]`), `User` 1–N `Vote`. Votes are unique on `(userId, sectionType, contentId)` and written with `upsert`. Saving preferences also sets `User.onboardingCompleted = true`.

**Frontend** — React 19 + Vite + TypeScript, Tailwind v4, shadcn/ui components in `src/components/ui/`, TanStack Query for server state, React Router v7. `@/` aliases `src/`.
- All HTTP calls live in `src/api/auth.api.ts` (single Axios instance whose interceptor attaches the JWT from `localStorage`). Show request errors with `getApiErrorMessage(err, fallback)` from `src/lib/api-error.ts`, which reads the backend's `{ error }` body.
- `src/context/AuthContext.tsx` (the `AuthProvider` component only) holds `token`/`user`; the context, its types and the `useAuth` hook live in `src/context/useAuth.ts`, so the provider file only exports a component (React Fast Refresh). On load, the provider rehydrates the user via `GET /api/user/me` and clears an invalid token. Login/register responses must include the user's `preference` so the context is complete without a refetch.
- The Login page's "Try Live Demo" button calls `demoLoginApi`; the user object's `isDemo` drives the Dashboard's demo badge and "Create your account" link.
- `ProtectedRoute` redirects unauthenticated users to `/login` and users with `onboardingCompleted === false` to `/onboarding` (the onboarding route itself passes `skipOnboardingCheck`).
- `pages/Dashboard.tsx` contains the dashboard sections, the edit-preferences panel, the coin chart modal (`GET /api/dashboard/chart/:coinId`) and `VoteButtons`. Vote `sectionType`/`contentId` pairs are fixed strings per section (`coins/coin-prices`, `ai/ai-insight`, `news/market-news`), except memes, which use the meme's id.
