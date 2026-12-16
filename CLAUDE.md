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

**Frontend** (`frontend/`)
- `npm run dev` — Vite dev server (port 5173)
- `npm run build` — `tsc -b && vite build` (type errors fail the build, which is what Vercel runs)
- `npm run lint` — ESLint

There is no test suite in either package. Verify changes with `npm run build` (both packages) and `npm run lint` (frontend).

## Environment

- Backend reads `backend/.env` (template: `backend/.env.example`). `server.ts` **exits on startup** if any of `DATABASE_URL`, `JWT_SECRET`, `COINGECKO_API_KEY`, `NEWSDATA_API_KEY`, `OPENROUTER_API_KEY` is missing. `FRONTEND_URL` sets the CORS origin (defaults to `http://localhost:5173`).
- Frontend needs `VITE_API_URL` (the backend origin); all API paths already include the `/api/...` prefix.
- Database is PostgreSQL (Neon in production) via Prisma.

## Architecture

**Backend** — Express v5 + TypeScript, layered as `routes/ → controllers/ → services/`, with Zod request schemas in `schemas/` and a shared Prisma client in `src/prisma.ts`.
- Route mounts (`server.ts`): `/api/auth`, `/api/user`, `/api/dashboard`, `/api/votes`, plus `/api/health`. Auth routes are rate-limited (10 req / 15 min per IP).
- Auth: JWT (`{ userId }` payload) + bcryptjs. `middleware/auth.middleware.ts` `authenticate` sets `req.userId` on an `AuthRequest`; protected controllers type `req` as `AuthRequest` and use `req.userId!`.
- Controllers validate with `schema.safeParse(req.body)` and return `400 { error: issues[0].message }`; errors are returned as `{ error: string }`.
- `GET /api/dashboard` loads the user's `Preference` and fetches all four sections in parallel (`Promise.all`): CoinGecko prices, NewsData.io news, OpenRouter AI insight (Mistral 7B), and a random meme. **Every service in `services/` catches its own errors and returns static fallback data** so the dashboard always renders — keep that contract when adding or changing a service.
- Data model (`prisma/schema.prisma`): `User` 1–1 `Preference` (`coins[]`, `investorType`, `contentTypes[]`), `User` 1–N `Vote`. Votes are unique on `(userId, sectionType, contentId)` and written with `upsert`. Saving preferences also sets `User.onboardingCompleted = true`.

**Frontend** — React 19 + Vite + TypeScript, Tailwind v4, shadcn/ui components in `src/components/ui/`, TanStack Query for server state, React Router v7. `@/` aliases `src/`.
- All HTTP calls live in `src/api/auth.api.ts` (single Axios instance whose interceptor attaches the JWT from `localStorage`).
- `src/context/AuthContext.tsx` holds `token`/`user`; on load it rehydrates the user via `GET /api/user/me` and clears an invalid token. Login/register responses must include the user's `preference` so the context is complete without a refetch.
- `ProtectedRoute` redirects unauthenticated users to `/login` and users with `onboardingCompleted === false` to `/onboarding` (the onboarding route itself passes `skipOnboardingCheck`).
- `pages/Dashboard.tsx` contains the dashboard sections, the edit-preferences panel, the coin chart modal (`GET /api/dashboard/chart/:coinId`) and `VoteButtons`. Vote `sectionType`/`contentId` pairs are fixed strings per section (`coins/coin-prices`, `ai/ai-insight`, `news/market-news`), except memes, which use the meme's id.
