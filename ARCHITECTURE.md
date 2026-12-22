# How Twiggy Genie works

```mermaid
flowchart TD
  A[Web app] --> B[REST and chat]
  X[External MCP client] --> C[Streamable HTTP at /mcp]
  B --> D[Identify user]
  C --> D
  D --> E[Dialogue or direct request]
  E --> F[Eight typed tool handlers]
  F --> G[Catalogue and cart rules]
  G --> H[Read-only JSON catalogue]
  G --> I[SQLite or D1]
  I --> J[Order simulator]
  J --> K[Server-sent events]
  K --> A
```

## One business layer

The portable edition serves HTML, CSS and JavaScript from Node. The hosted preview mounts the same browser code in React and passes requests to a Worker backed by D1. Only the HTTP and database adapters differ. The shared routes live in core/http.mjs.

core/tools.mjs defines the schemas and validates both inputs and outputs. The MCP transport supports stateless JSON responses, notifications, initialization, tool listing and invocation. Genie uses the same dispatcher in process to avoid network round trips. It emits tool names and non-sensitive arguments over the chat stream. Order updates arrive on a separate authenticated stream.

## Data model

| Entity | Key | Contents |
|---|---|---|
| restaurants | id | City, coordinates, cuisine, open flag and rating |
| dishes | id | Restaurant ID, diet, allergens, price, spice and preparation time |
| users | id | Optional unique email and password verifier, profile, cart lines, pending preview, dialogue state and revision |
| sessions | digest | User ID and expiry. Tokens use random bytes. Passwords use salted PBKDF2. |
| orders | id | User ID, immutable receipt, placement and optional cancellation timestamps |

The catalogue loads into two read-only maps at startup. The drizzle directory contains the SQL schema for mutable data. Cart lines contain IDs and quantities. Orders use an owner/time index. Each cart holds food from one restaurant. Prices are integer rupees. There are no delivery fees or payments in this simulation.

## Ordering rules

1. Identify the session before accessing an order or cart. The tool caller cannot supply an owner ID.
2. Filter by city, profile and request. The cart validator independently checks availability, quantity, diet and allergens. Vegetarian excludes egg and meat. Jain also requires the Jain flag. Eggetarian permits eggs and vegetarian dishes. Non-veg accepts all diet categories.
3. Compute Haversine distance at a simulated 24 km/h. Round travel up to whole minutes and add preparation time. Cart ETA uses the longest preparation time, assuming concurrent cooking. Missing coordinates default to the city centre. A text address is a label and is never geocoded.
4. Rebuild prices and totals from source IDs for every change and checkout. Enforce the profile ceiling and check request-specific caps during chat.
5. Bind a random confirmation ID to one user, exact lines, profile, approval step and five-minute expiry. Edits revoke it. Above ₹2,000 the first approval rotates the ID and prompts again.
6. Place with a conditional insert and cart clear using one transaction and the same revision predicate. A concurrent caller using the old revision cannot insert another order. External MCP clients must show the preview and collect a real response before invoking placement. The server can validate the ID but cannot observe the external conversation.
7. Compute stages from elapsed server time. PLACED, ACCEPTED, PREPARING, OUT_FOR_DELIVERY and DELIVERED start at 0, 10, 25, 50 and 75 seconds. Cancellation is accepted before 50 seconds. Persisted timestamps survive restarts.

## Dialogue, privacy and trade-offs

The default planner recognises food names, cuisines, quantity, budget, time, spice and common Latin-script Hindi phrases. It handles cart edits, ordinal references, and repeating the last non-cancelled order. A configured model can narrow an unresolved search to a known cuisine or dish. Neither user consent nor customer account access is delegated to the model. An allowlist keeps all source descriptions out of the browser menu, model and tool results.

Group links contain a random secret in the URL fragment. The server stores its digest, restaurant and 30-minute deadline. Guests can add one eligible dish at a time. They see a filtered menu and cannot confirm the host's order. Contributions revoke pending previews. The host can end the link.

The planner handles one new dish per turn and ranks up to three candidates per restaurant. Explore and get_menu expose all eligible dishes. Multiple edits can require review if a second user changes the cart concurrently. SQLite with one persistent volume suits a single demo instance. Production work would include shared storage, distributed rate limiting, session hardening, verified addresses and guest cleanup. The test catalogue cannot verify real ingredients or cross-contact.
