# Architecture
```
 Web app (React) ──REST──► apps/api ──────────────┐
       │ SSE                                      ▼
       ▼                                     @twiggy/core ──► @twiggy/database ──► PostgreSQL
 packages/agent ──MCP──► apps/mcp-server ──────►  ▲   (all business rules)
 Claude Desktop, Cursor, Inspector ─MCP──┘        └── @twiggy/shared (pure safety, ETA, pricing, state machine)
```
REST handlers and MCP tools only parse input and call core with the authenticated user, so they cannot diverge.

## Authentication and isolation
HS256 JWT (`sub`, `tv`). API and MCP share `authenticateBearer`; logout bumps `tokenVersion`. Identity comes only from the
token. MCP is stateless: one server and transport per request, bound to that user. Agent sessions are keyed by a hash of the
token plus a session id. Production refuses the placeholder secret.

## Order confirmation
`preview_order` recomputes the cart, then mints a random id (only its SHA-256 is stored) bound to user, cart hash, total and
expiry; it replaces earlier unused ids. `place_order` runs in one transaction: ownership, unused, unexpired, availability
and safety re-checked, cart unchanged, approvals present, then an atomic claim. A unique index on `Order.confirmationId` backs it up.

## Guardrails (code, not prompts)
- Allergens, diet and Jain rules apply at search, menu, add, preview and place. Unknown dish data is unsafe for restricted users.
- `avoidAllergens` / `requireDiet` on search, menu, add and preview can only tighten a profile.
- Adds are serialised with a cart row lock, keeping one restaurant per cart.

## Genie agent
1. The model sees 7 of the 8 tools. `place_order` is executed by code, only after the confirm button or an unambiguous "yes".
   Over-budget or above-₹2000 orders need two tick boxes, or a second reply naming the amount.
2. The confirmation id is kept in the session; it reaches neither the model nor the browser.
3. Budget, ETA, allergens and diet typed by the user are parsed and forced into tool arguments; the model cannot raise a budget.
4. If the cart changed and the model did not preview, the app previews. The approval sentence is written by code.
5. `cancel_order` runs only if the user's current message mentions cancelling.
6. One OpenAI-compatible streaming client serves OpenAI, Groq and Gemini.

## Prompt injection
The dataset has 8 injected restaurant descriptions (3 styles). Pattern flagging (8 of 8, no false positives on the other 112)
is defence in depth: flagged text is removed before reaching the model. The real protection is that no tool can change an
address, and money, safety and confirmation are enforced in code. A model can still be misled into *saying* something false.

## Order lifecycle
`PLACED → ACCEPTED → PREPARING → OUT_FOR_DELIVERY → DELIVERED`; cancel only from the first two. The API process runs the
simulator. The web app polls every 4 s while an order is active.

## Order confirmation sequence
```mermaid
sequenceDiagram
  participant A as Agent / MCP client
  participant M as MCP server
  participant DB as PostgreSQL
  participant U as User (web app, REST)
  A->>M: preview_order
  M->>DB: store SHA-256 of ID, cart hash, total, expiry
  M-->>A: confirmationId + summary
  U->>DB: POST /api/orders/approve
  A->>M: place_order(confirmationId)
  M->>DB: re-check, claim once, create order (one transaction)
```
Backend code generates and validates the ID because model output and tool arguments are untrusted. The server must be able to prove ownership, expiry, single use and an unchanged cart.

## Database relationships
User has one Cart (with CartItems), many OrderConfirmations and many Orders. An Order has OrderItems and OrderStatusEvents and comes from one confirmation. Restaurant has many Dishes. Full definition: `packages/database/prisma/schema.prisma`.

## Failure handling
Domain errors are `AppError` codes (REST status, MCP `isError`). If the LLM call fails, the agent shows an error and does not fall back silently. If recording approval fails, `place_order` refuses.
