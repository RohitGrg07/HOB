# AGENTS.md — House of Bamboo (HOB)

## Project overview

HOB is a restaurant table-ordering application. Guests scan a table QR code, browse the menu, place or edit an order, request a waiter, and view their bill. Staff use the kitchen dashboard to manage table-specific orders, waiter requests, and meal completion.

Maintain both customer and staff workflows when changing shared logic.

## Technology stack

- JavaScript (ES modules), HTML and CSS.
- Node.js 22.x and built-in experimental SQLite for the local and Railway backend.
- Vercel for the frontend; Railway for the persistent backend.
- SQL migration files in `drizzle/`.
- Cloudflare Worker-related files are also present; inspect their current purpose before changing them.

Prefer the existing stack and conventions. Do not introduce frameworks or dependencies unless needed and justified.

## Repository layout

| Path | Purpose |
| --- | --- |
| `web/` | Web application source and local backend |
| `web/local.mjs` | Node.js local/backend entry point |
| `web/menu.json` | Menu data and prices |
| `drizzle/` | Database migrations |
| `Table-QR-Current-Site/` | QR assets for the previous hosted domain |
| `build-frontend.mjs` | Frontend build script |
| `build.py` | Existing Python build utility |
| `package.json` | Node version and npm scripts |
| `vercel.json` | Frontend deployment and routing configuration |
| `worker.mjs`, `wrangler.jsonc` | Worker code and configuration |
| `README.md` | Project usage and deployment guidance |

## Setup and development

Use Node.js 22.x. From the repository root:

```sh
npm start
```

Equivalent direct command:

```sh
node --experimental-sqlite web/local.mjs
```

Use the local address printed by the server. A staff access key is printed in the local terminal; treat it as confidential. Use a separate temporary database for testing.

Build the frontend with:

```sh
npm run build:frontend
```

The existing package.json has start, build:frontend and test scripts. Check package.json before using any other npm command.

## Environment configuration

| Environment variable | Purpose |
| --- | --- |
| `TABLEFIRE_STAFF_KEY` | Private staff authentication key |
| `TABLEFIRE_DB` | SQLite database file path |
| `TABLEFIRE_HOST` | Listening host |
| `TABLEFIRE_PUBLIC_ORIGIN` | Public HTTPS frontend origin |
| `PORT` | Service port, supplied by Railway in production |

Never hardcode or commit actual credentials, staff keys, customer details, payment identifiers or database contents. Use environment variables and fake test data. Keep SQLite database files and local secrets out of version control.

## Coding and architecture rules

- Use existing ES module patterns and keep changes focused on the requested feature.
- Preserve working routes and compatibility with QR links: `/table/1` through `/table/6`, and `/staff`.
- Keep table identifiers, order identifiers and order status consistent across customer and staff views.
- Validate inputs on the server, including quantity, table selection and menu item identifiers.
- Recalculate totals from authoritative saved menu prices rather than trusting totals supplied by a browser.
- Keep price-pending menu items unavailable for ordering until a valid price is configured.
- Enforce authentication for staff-only operations and protect customer information.
- Preserve existing responsive design and usability unless a UI change is explicitly requested.
- Make database schema changes using suitable migrations; do not silently reset persistent data.
- Keep the frontend-to-backend interface and deployment routing aligned.
- Do not change production configuration or deploy without the owner's approval.

## Testing and verification

Run `npm test` to execute the API integration suite in `tests/api.test.mjs`. It starts the real backend on loopback with a temporary SQLite database and a randomly generated test key. The HOB CI workflow runs the suite and frontend build on Node.js 22. Do not claim tests passed unless they were executed successfully.

Before reporting changes complete:

1. Run `npm run build:frontend` and check for build errors.
2. Start the Node backend with an isolated SQLite database and dummy staff key.
3. Use synthetic data and test the following workflows locally:
   - Open a valid table page and check the menu.
   - Create an order, modify quantities, and verify the calculated total.
   - Sign in to the staff dashboard and confirm the correct table receives the order.
   - Update order status and verify the guest view remains consistent.
   - Send, accept and resolve a waiter request for the correct table.
   - Complete an order and verify that it moves to recent orders.
   - Verify bill access, totals and order history with mock data; never initiate real payments during testing.
   - Confirm an unauthenticated user cannot perform staff-only actions.
   - Check invalid input, empty orders, and mobile layout.
4. Add focused regression tests when correcting a bug or introducing functionality. Prefer Node's built-in test runner where appropriate.
5. Report commands run, observed results, failed checks and remaining untested scenarios honestly.

## Deployment

The documented deployment uses Vercel for the frontend and Railway for the Node backend. Keep the persistent SQLite database on a Railway-mounted volume, and configure private environment variables on the hosting platform. Verify Vercel routing against the intended backend origin before release.

The README identifies the deployed frontend as https://houseofbamboo.vercel.app/ and the dashboard as https://houseofbamboo.vercel.app/staff. Treat production as read-only during development unless authorized to perform a specific action. Use staging or local data for verification.

## Git and documentation workflow

- Inspect existing files and git changes before editing.
- Preserve unrelated changes and avoid rewriting commit history.
- Make small, meaningful commits with descriptive messages.
- Never publish credentials, real guest information or confidential material.
- Update README.md when setup, deployment or behavior changes.
- Record the actual lifecycle work for the Codex challenge: Understand, Plan, Build, Test, Review, Document, Ship and Automate.
- Record evidence of commands, checks, changes and commits; do not invent model names, token counts, test outcomes or automation history.
- Provide a final summary of changes, validation results, assumptions and outstanding issues.

