# Twenty-minute project walkthrough

## Minutes 0–3 | Demo

Open a guest session. Set the diet to vegetarian and exclude peanut. Request a spicy meal below ₹300 within 30 minutes. Expand the tool trace. Show the price, destination and ETA. Demonstrate “no” and explain why the cart is preserved.

## Minutes 3–7 | Trace a request

Start at send() in public/genie.js. Follow /api/chat through core/http.mjs to converse() in core/agent.mjs. Explain why “something nice” needs a question. Clear the cart, increase the budget and try “Kadai paneer”, “make it two” and “swap the paneer for something less spicy”.

## Minutes 7–11 | Demonstrate MCP

Show the schema definitions, call() and rpc() in core/tools.mjs. Run the official SDK client. Compare the underlying tool handlers with the in-process chat path. Explain how the catalogue allowlist prevents text in a restaurant description from pre-approving an order or redirecting delivery.

## Minutes 11–15 | Defend checkout

Point to valid() in core/tools.mjs and save() in core/store.mjs. Explain that the pending ID binds one customer to one exact review. An expired, changed, replayed or cross-user ID fails. The version check in the transaction protects against two rapid clicks. Show tests 10, 12 and 13. Demonstrate the second prompt with the Hyderabad example.

## Minutes 15–18 | Discuss real failures

Show eval-results.json and tests/eval.mjs. Explain why the ₹400 cap prevents case 5 from reaching ₹2,000. Show the independent high-value test. A development test also caught “mujhe kuch teekha chahiye 300 ke andar” being read as a quantity of 300. The quantity parser no longer treats a number after chahiye as a count. Test 17 checks this.

## Minutes 18–20 | Discuss improvements

Explain the deterministic planner, optional constrained model call, speech support and group-order permissions. Mention that the default ETA uses city coordinates. Next steps could include geocoding, multilingual tests and a shared transactional database.

## Suggested three-line description

Twiggy Genie lets customers search food, review a cart and track simulated deliveries in chat or through eight authenticated MCP tools.<br>
A shared JavaScript service enforces diet, allergens, budgets and expiring confirmations, with SQLite storage and streaming updates.<br>
Next I would expand multilingual tests, improve address-based travel estimates and handle more complex group orders.

## Submission checklist

- Review the portable edition and record your own edits and use of AI.
- Create a new public GitHub repository with genuine development commits. Keep credentials, .env and SQLite files out of Git.
- Verify the public live URL, token endpoint and MCP server from an independent session.
- Rerun the evaluation. Check the selected repository and live links carefully because they lock at submission.
- The portal deadline is 27 December 2026 at 11:59 PM IST.
