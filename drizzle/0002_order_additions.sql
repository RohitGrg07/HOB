ALTER TABLE orders ADD COLUMN additions TEXT NOT NULL DEFAULT '[]';
--> statement-breakpoint
ALTER TABLE orders ADD COLUMN revision INTEGER NOT NULL DEFAULT 0;
