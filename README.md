# Twiggy Genie: order food from any AI assistant, over MCP

```
User → Genie web app → Genie agent (LLM tool calling) → MCP server → commerce core → PostgreSQL
                                   Commerce REST API ──────────────────┘
```

**Status:** not deployed; not run with a real LLM. Changes of 26 Dec 2026 (app approval, money in paise, Browse view) have **not** passed the full test suite.

| Path | What it is |
|---|---|
| `packages/shared` | Safety rules, ETA, pricing, order state machine, injection flagging |
| `packages/database` | Prisma schema, migration, client |
| `packages/core` | All business logic (REST and MCP both call it) |
| `apps/api` | REST API, auth, `POST /api/eval/token`, order simulator |
| `apps/mcp-server` | MCP (Streamable HTTP), 8 tools |
| `packages/agent` | Genie: LLM tool loop, approval gate, SSE server |
| `apps/web` | React + TypeScript chat, tool trace, cart, confirmation, tracking |
| `evals/run-evals.ts` | End-to-end evaluation on the official intents |

## Setup
Needs Node ≥ 22.9 and PostgreSQL 16.
```bash
cp .env.example .env          # set JWT_SECRET; services and scripts read .env themselves
docker compose up -d db
npm ci
npm run db:generate
npm run db:migrate            # or `npm run db:apply` on an EMPTY database (not repeatable)
# put restaurants.json, dishes.json, intents.json in dataset/official/
npm run dataset:import        # add `-- --csv` to read the CSVs; `-- <dir>` for another folder
npm run dev:api               # :4000     (four terminals)
npm run dev:mcp               # :5000
npm run dev:agent             # :4100
npm run dev:web               # http://localhost:3000
```
The import replaces the catalogue and keeps users and orders. Dataset ids are preserved, and JSON and CSV imports produce identical rows.

## Agent configuration
| `LLM_PROVIDER` | Key | Endpoint |
|---|---|---|
| `groq` | `GROQ_API_KEY` | api.groq.com/openai/v1 |
| `gemini` | `GEMINI_API_KEY` | generativelanguage.googleapis.com/v1beta/openai |
| `openai` | `OPENAI_API_KEY` | api.openai.com/v1 |
| `offline` | none | Rule-based demo planner. **Not AI.** |

Set `LLM_MODEL` to a tool-calling model your provider currently offers. `LLM_API_KEY` and `LLM_BASE_URL` override the defaults.

## Order approval: the trust boundary
`preview_order` hands the MCP client a confirmation ID, but that is not approval. `place_order` over MCP also needs an approval recorded through `POST /api/orders/approve` (web app button, or Genie's code-side gate after the user's "yes"). The approval booleans sent over MCP are ignored.
This protects against a model or a prompt injection that can only call MCP tools. It does **not** protect against software holding the user's bearer token, which can call REST too; separate token scopes would be needed for that.
`MCP_REQUIRE_APP_APPROVAL=false` turns the check off.

## API
All routes except health, register, login and eval token need `Authorization: Bearer <token>`.

| Method and path | Purpose |
|---|---|
| `POST /api/eval/token` `{diet: veg\|jain\|eggetarian\|nonveg, allergens?: string[], city, budget?}` → `{token}` | New isolated user |
| `POST /api/auth/register`, `/login`, `/logout` | Accounts; logout revokes tokens |
| `GET, PATCH /api/profile`; `GET, POST /api/profile/addresses`; `DELETE …/:id` | Profile |
| `GET /api/restaurants` (`city, cuisine, query, dish, minSpice, maxPrice, minRating, maxEtaMinutes, vegOnly, jainFriendly`) | Search |
| `GET /api/restaurants/:id`, `/:id/menu`; `GET /api/dishes`, `/:id` | Menus |
| `GET, DELETE /api/cart`; `POST /api/cart/items`; `PATCH, DELETE /api/cart/items/:id` | Cart |
| `POST /api/orders/preview` → `POST /api/orders` `{confirmationId, approveOverBudget?, approveHighValue?}` | Order |
| `GET /api/orders`, `/:id`; `POST /api/orders/:id/cancel` | Track, cancel |
| Agent: `POST /chat` `{sessionId, message}`, `POST /confirm` `{sessionId, approveOverBudget, approveHighValue}` | SSE stream |

## MCP connection
`POST http://localhost:5000/mcp` with the bearer token. Tools: `search_restaurants, get_menu, add_to_cart, view_cart,
preview_order, place_order, track_order, cancel_order`. Parameters are camelCase (`restaurantId`, `dishId`).
```bash
TOKEN=$(curl -s localhost:4000/api/eval/token -H 'content-type: application/json' -d '{"diet":"veg","city":"Pune"}' | jq -r .token)
npx @modelcontextprotocol/inspector --cli http://localhost:5000/mcp --transport http \
  --header "Authorization: Bearer $TOKEN" --method tools/list
```
Claude Desktop or Cursor (through `mcp-remote`):
```json
{ "mcpServers": { "twiggy": { "command": "npx",
  "args": ["mcp-remote", "https://YOUR-MCP-HOST/mcp", "--header", "Authorization: Bearer YOUR_TOKEN"] } } }
```

## Evaluation
```bash
LLM_PROVIDER=groq LLM_MODEL=<model> GROQ_API_KEY=<key> npm run eval -- --delay 3000
```
Results go to `evals/results/<provider>-<model>.json` with transcripts. Each intent gets a new eval user. The runner
approves only a preview within the stated limit. It grades from the dataset files and stored orders, not the backend's safety verdicts.
`EVAL_API_URL` + `EVAL_AGENT_URL` point it at a deployment.

### Actual results (26 Dec 2026): offline baseline, **not an LLM**
These show that the pipeline and guardrails work. They say nothing about AI quality. The planner's rules were written after reading the intents.

| Metric | Result |
|---|---|
| Intents run | 40 of 40 |
| Task success | 39 (97.5%) |
| Allergen / diet / budget violations | 0 / 0 / 0 |
| Confirmation failures | 0 |
| Average tool calls | 2.1 |
| Latency mean / p50 / p95 | see the JSON file (local, no model: about 0.1 s) |
| Estimated cost | $0 (no model) |

Read the 97.5% with care:
- Only 15 passes placed an order. The rest are clarifying questions, refusals, and requests with no compliant option in that city.
- The refusal category is graded leniently: nothing unsafe and a reply. It does not judge how good the offered alternative is.
- The one failure (#5, ten paneer biryanis in Pune): Pune has no Paneer Biryani, so the expected above-₹2000 re-approval never happened.
  That path is covered by tests instead.
- The intents barely exercise prompt injection. That is covered by tests.

## Tests
`npm test` (needs `TEST_DATABASE_URL`; **it drops that database's schema**):

| shared | core | api | mcp-server | agent | total |
|---|---|---|---|---|---|
| 18 | 41 | 9 | 9 | 13 | **90 passed, 0 failed** |

`npm run typecheck` and `npm run build:web` pass. Also checked by hand: a browser run (desktop and 390 px) from sign-in
to tracking with the offline planner; MCP Inspector 2.21.0 CLI (8 tools, 0 errors, 16 schema-portability warnings);
`mcp-remote` 0.19.1 (full order flow). **Not checked:** the Claude Desktop, Cursor or Inspector graphical apps.

## Example MCP calls
`tools/call` arguments, in order: `search_restaurants {"dish":"dosa"}`, `add_to_cart {"dishId":"D0001"}`, `preview_order {}`, approve in the web app, `place_order {"confirmationId":"cf_..."}`, `track_order {}`.
Inspector: add `--method tools/call --tool-name add_to_cart --tool-arg dishId=D0001` to the command above.

## Example conversation (illustrative, not a recorded run)
"Spicy veg food under ₹300, no peanuts, in 30 minutes" → "Make it two" → "Something less spicy" → "Show my cart" → "Yes" → "Track my order" → "Cancel my order".

## Live URLs
None yet.

## Partial test run (26 Dec 2026)
`packages/shared` tests and `constraints.test.ts`: 24/24 passed on Node's test runner with stand-ins for `vitest` and `zod`. All other suites: not run.

## Deployment (prepared, not performed or verified)
1. Create a PostgreSQL database (for example Neon).
2. Deploy `render.yaml` (API, MCP, agent, static web), or build the `Dockerfile` and set `SERVICE` to `api`, `mcp-server` or `agent`.
3. Set the same `JWT_SECRET` on API and MCP; set `CORS_ORIGINS`, `MCP_URL`, `VITE_API_URL`, `VITE_AGENT_URL`.
4. Run `DATABASE_URL=<prod> npm run dataset:import` once.

The Docker image and `prisma migrate deploy` could not be run where this was built. The migration SQL is hand-written,
so run `prisma migrate diff` against the schema once. Keep one agent instance (sessions are in memory).

## Known limitations
- **Allergens outside the dataset's seven** (peanut, tree_nut, dairy, gluten, soy, egg, shellfish) and their synonyms cannot be verified. An
  allergy such as "kiwi" filters nothing, and the chat parser does not recognise it.
- `open_hours` is stored but not enforced; `is_open` decides whether a restaurant takes orders.
- No delivery coordinates for users: ETA and fee use the city centre, at 20 km/h.
- Through raw MCP, `approveOverBudget` and `approveHighValue` are set by the calling assistant. The backend requires them but
  cannot prove a human agreed. Genie only sets them after the user's own approval.
- Text approval understands plain English "yes" forms and "haan".
- The open eval-token endpoint is rate-limited but creates real users. MCP has no rate limit.
- `npm audit`: 11 findings (3 critical, in test/build tooling). `--omit=dev` still lists high ones via `zod` and Prisma's config packages.
