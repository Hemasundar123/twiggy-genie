# Twiggy Genie

A food-ordering app and remote MCP server for India AI Open Round 2. The catalogue uses the supplied 120 restaurants and 3,000 dishes. Orders and delivery updates are simulated.

## Run the portable project

Use Node.js 24. The app uses built-in SQLite and requires no npm dependencies, payment account or model API key.

1. Extract the whole ZIP to a writable folder.
2. On Windows, double-click `Start-Twiggy.bat`. On any system, run `npm start` in the project directory.
3. Open [http://localhost:3000](http://localhost:3000). Keep the terminal open. Stop with Ctrl+C.

The database is created as `twiggy.sqlite` on first launch. An experimental SQLite warning is normal on some Node builds. Do not commit the database or a local .env file.

**Reviewer access.** Browse immediately with an isolated guest in a fresh browser. Defaults are Bengaluru, vegetarian and ₹500. Click **Edit** to change the profile. Click the user icon, choose **Create a new account** and enter a unique email and password of at least eight characters to test persistent login. Sign out and back in to see your order history. Use test data. Guest tokens last 24 hours, account tokens seven days. There is no shared password.

## Try it

- Ask “Order something spicy under ₹300 that arrives in 30 minutes, no peanuts, I am vegetarian”. Inspect the trace, total, address and ETA. Say “yes” and watch the simulated order progress.
- Set a ₹1,300 budget and clear the cart. Request “Kadai paneer”, “make it two” and “swap the paneer for something less spicy”. Say “no” to keep the cart without placing the order.
- Try Hyderabad, vegetarian, ₹5,000 and an empty cart. Ask “order 10 paneer biryanis”. Only the second “yes” completes checkout.
- Try “mujhe kuch teekha chahiye 300 ke andar”. Microphone input fills the composer for review. Spoken replies are optional. Both depend on browser speech support. Recording needs microphone permission and HTTPS or localhost.
- For a group, add an item and choose **Invite friends to add dishes**. The guest uses a browser that can access the same origin and chooses the same city. The host sees changes every five seconds and alone can confirm. The link lasts 30 minutes.

## Configure the optional model

Copy `.env.example` to `.env` to override defaults. The built-in planner covers the ordering flow without a model. For unresolved phrases, optionally set LLM_URL to the full chat completions URL of an OpenAI-compatible provider, LLM_MODEL and LLM_API_KEY. This sends the text and the allowed catalogue vocabulary to that provider. The model can propose a search only. No provider key or provider billing was used in the measured run. If changing PORT, open the new address manually.

## Connect an MCP client

Run this PowerShell snippet while the app is running.

```powershell
$base = "http://localhost:3000"
$body = @{diet="veg"; allergens=@("peanut"); city="Bengaluru"; budget=500} | ConvertTo-Json
$session = Invoke-RestMethod -Uri "$base/api/eval/token" -Method Post -ContentType "application/json" -Body $body
$headers = @{Authorization="Bearer " + $session.token}
Invoke-RestMethod -Uri "$base/api/me" -Headers $headers
```

Use **Streamable HTTP** at `http://localhost:3000/mcp` and set the Authorization header to `Bearer <token>` using the value of `$session.token`. Use the proxy transport in MCP Inspector. For a hosted deployment, use the full public base URL. If the app is mounted at `/twiggy`, keep that prefix when appending `/api/eval/token` and `/mcp`. The standalone server exposes both endpoints at the root.

`POST /api/eval/token` accepts `{"diet":"veg","allergens":["peanut"],"city":"Bengaluru","budget":500}` and returns `{"token":"..."}`. Diets include veg, jain, eggetarian and nonveg. The optional address, lat and lng fields define a delivery location. Use the six cities in data/README.md.

| Tool | Input and behavior |
|---|---|
| search_restaurants | Optional query, cuisine, city, veg, min_price, max_price, min_rating, max_eta_minutes, min_spice, max_spice, diet, exclude_allergens, open_only. Includes up to three matches per venue. |
| get_menu | restaurant_id such as R001 and optional filters |
| add_to_cart | dish_id such as D0001, optional quantity and mode. Use mode set for absolute quantity or zero to remove. |
| view_cart | Empty object returns cart, budget and ETA |
| preview_order | Start with an empty object. Above ₹2,000, call again with prior_confirmation_id after the first yes and ask again. |
| place_order | Latest confirmation_id after explicit approval |
| track_order | order_id returned by placement |
| cancel_order | order_id before dispatch |

The official Python SDK client exercises all eight tools. With the app running, open another terminal with Python 3.11 or newer.

```sh
python -m pip install -r tests/requirements.txt
python tests/mcp_client.py
```

## REST routes

| Route | Purpose |
|---|---|
| GET /api/health | Public health and catalogue counts |
| POST /api/signup, /api/login, /api/logout | Signup takes email, password and optional profile |
| GET /api/me, PATCH /api/profile | Preferences. Use clear_cart to explicitly clear an incompatible cart. |
| GET /api/restaurants, /api/restaurants/R001/menu, /api/dishes | Filtered catalogue with ETA |
| GET, POST, DELETE /api/cart | Read, change or clear cart |
| POST /api/orders/preview, POST /api/orders | Same checkout rules as MCP |
| GET /api/orders, GET /api/orders/{id} | History and tracking |
| POST /api/orders/{id}/cancel, GET /api/orders/{id}/events | Cancel or receive live server-sent events |
| POST /api/chat | JSON message, streamed traces, text fragments and final result |
| POST /api/group/create, /api/group/menu, /api/group/add, /api/group/stop | Create or revoke a link, see eligible items and add by invite and dish_id |

## Reproduce the results

```sh
npm test
npm run eval
```

These commands start an in-memory server on port 39179 and stop it automatically. Setting BASE_URL targets an existing test instance instead and creates new test users and simulated orders there. The evaluation overwrites eval-results.json.

| Local measurement | Result |
|---|---:|
| Integration and guardrail checks | 20/20 passed |
| Supplied intents | 35/40 passed (87.5%) |
| Observed constraint violations | 0 |
| Mean tool invocations per task | 2.60 |
| Mean chat latency per task | 81.53 ms |
| Model inference cost | USD 0 |
| Processing errors | 0 |

The bundled eval-results.json contains the individual outcomes. Latency covers streamed chat turns including scripted approvals, excluding setup and evaluator reads. Cost is model inference only. The local suite disables provider calls. External runs report unknown cost. The evaluator checks recorded carts and receipts against original data, premature placement, clarifications, refusal and request-specific conditions. It cannot measure every intermediate action or the organiser's hidden tests.

Five strict tasks failed. Case 5 requests ten paneer biryanis in Pune on a ₹400 budget. The cart stays empty, so the requested second approval cannot be reached. Cases 15 and 29 request chicken biryani in Delhi and Pune. Cases 20 and 34 request desserts in Mumbai and Hyderabad. No matching open entries exist in those cities. Refusals and alternatives receive no exact-fulfilment credit. A separate test verifies double confirmation with an available Hyderabad dish. Case 6 references a missing restaurant. Genie asks for clarification. Another test checks all six cities for injected descriptions.

## Deploy

Use a Node 24 host with HTTPS and persistent storage, or build the supplied container.

```sh
docker build -t twiggy-genie .
docker run --rm -p 3000:3000 -v twiggy-data:/data twiggy-genie
```

Mount a writable persistent volume at /data and run one replica. For a direct Node deployment set HOST to 0.0.0.0 and DB_PATH to a writable persistent file path. The server reads PORT. Set TRUST_PROXY=1 only behind an HTTPS proxy which preserves Host and overwrites X-Forwarded-Proto. Forward Authorization unchanged, permit POST /mcp and disable streaming buffers. The Docker recipe and Windows launcher were not run on the Linux test host.

Verify the homepage, POST /api/eval/token and POST /mcp without a hosting login. Run the Python client with BASE_URL set to the full public base URL including any deployment path. The brief asks that it remain available through 31 January 2027. A private preview alone does not meet that requirement.

## Feature status and AI usage

The project includes the commerce API, authenticated MCP tools, web agent, evaluations, voice controls, basic Hinglish, group invitations, time-based suggestions, repeat orders and live tracking. No real payments, weather service or real courier dispatch are connected.

AI assistance contributed to dataset checks, code, tests, debugging, documentation and illustrative food photography. Lucide icons are covered by LUCIDE-LICENSE. Review the code, test it, and record your own changes before making the portal's authorship declaration. Read ARCHITECTURE.md and WALKTHROUGH.md before the interview.
