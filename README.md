# HOB · House Of Bamboo

The customer menu is at `/table/1` through `/table/6`. Scan a table code, enter a name and phone number, then add dishes and place an order. Ordering keeps you on the menu. Adjust cart quantities beside the dishes. Use **View order** to review your order and edit an active ticket within the menu, or **Open bill** for payment. The kitchen receives all items on the same ticket.

The separate staff dashboard at `/staff` has a floor plan and kitchen tickets. Staff sign in, select a table to filter the queue, and update each order's status. Completing a meal moves its ticket to Recent orders. Staff can remove one recent ticket or clear the list for the selected table. Customer bill links remain usable. Use **Edit order** on an active ticket to change quantities, remove or add dishes, or cancel an empty order. The bill total is recalculated from saved menu prices. The bell on the customer menu and bill sends a table-specific waiter call. Staff can accept the call and mark it handled. Customers see the updates while staff have the dashboard open.

# HOB · House Of Bamboo - **VIDEO**



https://github.com/user-attachments/assets/ab78e39b-c0e3-457c-9877-abe1eea67228


## Deployed Link

https://houseofbamboo.vercel.app/  - *User Menu/Login*

https://houseofbamboo.vercel.app/staff - *Kitchen Dashboard*

## Run it locally

Use Node.js 22 or later and run `node --experimental-sqlite web/local.mjs`. The terminal prints the admin access key and local address. Set `TABLEFIRE_STAFF_KEY` for a persistent admin key, or `TABLEFIRE_DB` to reuse an existing SQLite database.

For a test on restaurant Wi-Fi, set `TABLEFIRE_HOST` to `0.0.0.0` and start the server. The terminal prints phone-reachable addresses. Existing QR cards work as long as they point to the correct server and table path. For restaurant use deploy behind HTTPS and set `TABLEFIRE_PUBLIC_ORIGIN` to the guest-facing HTTPS origin.

## Payments

Cash and UPI remain available on the customer bill after staff complete the meal. UPI requires a configured restaurant merchant ID. The kitchen can record Cash, UPI, or Card as the payment method. Card payments are taken on the restaurant's terminal. The protected payment settings endpoint can configure the UPI ID.

Edit `web/menu.json` to customize the menu.

## House of Bamboo menu

Use the floating **Menu** button on a table page to jump to a category or subsection. House of Bamboo dish names come from the public [Zomato ordering listing](https://www.zomato.com/gangtok/house-of-bamboo-vishal-gaon/order). Prices are drawn from the supplied screenshots where visible and otherwise from the restaurant's published [District dine-in menu](https://www.district.in/dining/gangtok/house-of-bamboo-vishal-gaon). Listed prices may differ by channel. Dishes without a matched price show **Price pending** and are disabled until a price is added to `web/menu.json`.

Staff can open **Print and WhatsApp** on a completed order. Print the bill, download the PDF, or share the PDF with the device's share sheet when available. The WhatsApp link opens the saved guest number. On devices without file sharing, attach the downloaded PDF in WhatsApp.

## Fresh Vercel and Railway deployment

This folder contains source and migrations. The backend starts with an empty database when its database path points to a new file.

1. Deploy this directory as a Node.js service on Railway. Use npm start and mount a persistent volume at /data.
2. Set TABLEFIRE_HOST to 0.0.0.0 and TABLEFIRE_DB to /data/tablefire.sqlite3. Set TABLEFIRE_STAFF_KEY to a private staff key and TABLEFIRE_PUBLIC_ORIGIN to your public HTTPS frontend origin. Railway supplies PORT.
3. Generate a Railway public domain. In vercel.json, replace REPLACE-WITH-RAILWAY-HOST with that hostname. Import the same source in Vercel and select Other as the framework.
4. Open the Vercel domain and test /table/1, /staff, waiter calls, and bill payment. Generate production QR codes from the root page. Table-QR-Current-Site contains QR images for the previous hosted domain.

## Automated tests and continuous integration

From the repository root, use Node.js 22.x and run:

```sh
npm test
npm run build:frontend
```

The API integration suite (`tests/api.test.mjs`) launches the real Node backend on a loopback-only port, creates a fresh temporary SQLite database, runs the existing migrations, and uses a randomly generated staff access key and synthetic orders. It shuts down the server and removes its temporary data after testing.

The suite covers table/menu access, server-calculated order totals, input validation, checkout idempotency, quantity changes and revision conflicts, cancellation, staff authentication and logout, kitchen status transitions, bill access, waiter requests, and invalid cross-origin writes. It does not contact the production restaurant, initiate payments, or test browser rendering.

The HOB CI workflow runs the tests and frontend build on Node.js 22 when changes are pushed to main, when a pull request is opened or updated, and when manually triggered.
