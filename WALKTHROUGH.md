# 20-minute walkthrough

| Min | Topic | Show |
|---|---|---|
| 0-2 | Problem and architecture | `ARCHITECTURE.md` |
| 2-4 | Auth and isolation | `packages/core/src/auth.ts`, `userId` filters in `orders.ts` |
| 4-5 | Commerce API | `apps/api/src/commerce/routes.ts`, `packages/shared/src/eta.ts` |
| 5-7 | MCP server | `apps/mcp-server/src/transport/http.ts`, `tools/index.ts` |
| 7-10 | Agent and multi-turn editing | `packages/agent/src/agent.ts`, `constraints.ts` |
| 10-12 | Confirmation security | `packages/core/src/orders.ts` |
| 12-14 | Allergen, diet, injection | `packages/shared/src/safety.ts`, `injection.ts`, `forModel` in `agent.ts` |
| 14-16 | Evaluation and a real failure | `evals/run-evals.ts` |
| 16-20 | Live demo | search, add, change, preview, "yes", track, cancel |

## Answers
**Why does the confirmation ID live in code?** A model can invent or repeat text. The server creates a random ID, stores only its hash, and checks owner, expiry, single use and cart hash. The agent keeps the ID out of the model's context.

**Ask or act?** The prompt tells the model to ask one question when a request is too vague. That is model behaviour, so it needs a real-LLM eval. Ordering is different: code decides it from the user's own "yes".

**Allergens?** `evaluateDishSafety` handles synonyms and treats missing data as unsafe. It runs on add, preview and place.

**Prompt injection?** Restaurant text is wrapped as untrusted and removed or omitted before the model sees it. Money, safety and approval never depend on that text. Keyword detection is only a second layer.

**Cross-user access?** The user comes from the verified JWT, never a tool argument, and every query is scoped by `userId`.

**Cart changes after preview?** The hash or total differs, so placement fails with `CART_CHANGED`.

**₹2,000 rule?** The server sets a flag at preview and re-checks the total at placement. Over MCP, only approval recorded in the app counts.

**Limit of the approval design?** Software holding the user's token could call the REST approval itself.

## A real evaluation failure
Offline planner (not an LLM), intent 5: "order 10 paneer biryanis", vegetarian, Pune. It ordered nothing and offered another dish. The data has 68 paneer biryani entries but none at an open Pune restaurant, while the intent expects a second approval above ₹2,000. **Unresolved:** I did not change the expected result. A possible improvement is to suggest a specific safe alternative.

## A bug found and fixed (not from the eval)
"Allergic to peanuts and soy" kept only peanuts in the chat-constraint parser. Fixed in `constraints.ts`, with a test.

## Before presenting
Run the tests, a real-LLM eval and the demo. Replace the failure above with one from the real run.
