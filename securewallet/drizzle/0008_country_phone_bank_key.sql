ALTER TABLE users ADD COLUMN country TEXT NOT NULL DEFAULT 'PK';
--> statement-breakpoint
ALTER TABLE users ADD COLUMN phone TEXT NOT NULL DEFAULT '';
--> statement-breakpoint
ALTER TABLE payment_methods ADD COLUMN bank_key TEXT NOT NULL DEFAULT '';
