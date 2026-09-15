# Bhasha AI

Bhasha AI is a mobile-friendly multilingual translation workspace for carrying short messages and everyday writing between languages.

## Run & Operate

- `pnpm --filter @workspace/api-server run dev` — run the API server (port 5000)
- `pnpm run typecheck` — full typecheck across all packages
- `pnpm run build` — typecheck + build all packages
- `pnpm --filter @workspace/api-spec run codegen` — regenerate API hooks and Zod schemas from the OpenAPI spec
- `pnpm --filter @workspace/db run push` — push DB schema changes (dev only)
- Required env: `DATABASE_URL` — Postgres connection string

## Stack

- pnpm workspaces, Node.js 24, TypeScript 5.9
- API: Express 5
- DB: PostgreSQL + Drizzle ORM
- Validation: Zod (`zod/v4`), `drizzle-zod`
- API codegen: Orval (from OpenAPI spec)
- Build: esbuild (CJS bundle)

## Where things live

- `artifacts/bhasha-ai` — the main React + Vite translation experience
- `artifacts/api-server` — Express API, including language discovery and translation requests
- `lib/api-spec/openapi.yaml` — source of truth for API contracts and generated hooks
- `lib/api-client-react` — generated React Query client used by the web app
- `artifacts/bhasha-ai/src/index.css` — Bhasha visual theme and responsive layout utilities

## Architecture decisions

- Translation requests run server-side so the provider credential never reaches the browser.
- The UI keeps recent translations in session memory for a quick, private retry workflow.
- Language metadata is served by the API so the client can stay typed and provider-independent.
- RTL metadata is applied to the translation input and output areas for Arabic and Urdu.

## Product

- Translate text between eleven supported languages.
- Swap source and target languages, preserve formatting, copy results, and retry failed requests.
- Surface loading, empty, provider-error, and recent-translation states without losing the current draft.

## User preferences

 - Keep the interface clean, mobile-friendly, and focused on useful everyday translation.
 - Preserve existing working features when extending the project.

## Gotchas

- Translation uses the no-key MyMemory free translation service with regional language codes, protected stable tokens, and strict provider-response validation; the API returns an actionable 502 when the public provider cannot serve a usable translation.
- After changing `lib/api-spec/openapi.yaml`, run the API codegen command before using updated generated hooks.

## Pointers

- See the `pnpm-workspace` skill for workspace structure, TypeScript setup, and package details
