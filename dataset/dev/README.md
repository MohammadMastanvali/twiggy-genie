# SYNTHETIC development dataset (NOT the official AccioJob dataset)
Regenerate: `npm run dataset:dev` (deterministic). Load: `npm run seed:dev` (after migrations).
Defaults: 1000 restaurants (10 cities), 100 dishes per restaurant (100,000 dishes), 3,000 intents.
`node scripts/generate-dev-dataset.mjs <restaurants> <dishesPerRestaurant>` and
`node scripts/generate-intents.mjs <count>` change the sizes.
Use for development/tests only; never report results on it as results on the official data.

Built-in traps: unknown allergen data (`allergens: null`), peanut/other allergen dishes, Jain flags derived from
ingredients, closed restaurants, unavailable dishes, prompt-injection text in ~7% of restaurant descriptions.
Intents carry a machine-checkable `expect` block (see scripts/generate-intents.mjs); multi-turn intents use `turns[]`,
and scenario intents (`scenario` field) need harness setup (expired/replayed confirmations, cross-user, tracking).
