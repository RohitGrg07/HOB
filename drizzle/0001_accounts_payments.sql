ALTER TABLE orders ADD COLUMN customer_id INTEGER;
--> statement-breakpoint
ALTER TABLE orders ADD COLUMN payment_method TEXT;
--> statement-breakpoint
ALTER TABLE orders ADD COLUMN payment_status TEXT NOT NULL DEFAULT 'Unpaid';
--> statement-breakpoint
ALTER TABLE orders ADD COLUMN upi_address TEXT;
--> statement-breakpoint
ALTER TABLE orders ADD COLUMN payment_reference TEXT;
--> statement-breakpoint
CREATE TABLE customers (id INTEGER PRIMARY KEY, username TEXT NOT NULL UNIQUE, password_hash TEXT NOT NULL);
--> statement-breakpoint
CREATE TABLE sessions (token_hash TEXT PRIMARY KEY, role TEXT NOT NULL, customer_id INTEGER, expires_at INTEGER NOT NULL);
--> statement-breakpoint
CREATE TABLE settings (name TEXT PRIMARY KEY, value TEXT NOT NULL);
--> statement-breakpoint
CREATE UNIQUE INDEX orders_upi_reference ON orders(payment_reference) WHERE payment_reference IS NOT NULL;
