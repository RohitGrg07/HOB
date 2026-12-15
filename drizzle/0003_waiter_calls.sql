CREATE TABLE waiter_calls (
    id INTEGER PRIMARY KEY,
    table_no INTEGER NOT NULL CHECK (table_no BETWEEN 1 AND 6),
    reason TEXT NOT NULL,
    status TEXT NOT NULL DEFAULT 'Waiting' CHECK (status IN ('Waiting','On the way','Handled')),
    created_at INTEGER NOT NULL DEFAULT (unixepoch())
);
--> statement-breakpoint
CREATE UNIQUE INDEX waiter_calls_open_table ON waiter_calls(table_no) WHERE status <> 'Handled';
