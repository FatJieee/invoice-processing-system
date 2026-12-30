ALTER TABLE "invoices" ADD COLUMN "bank_accounts_read" text[] DEFAULT '{}'::text[] NOT NULL;--> statement-breakpoint
-- Invoices read before this column existed: what they hold now is the best record there is.
UPDATE invoices SET bank_accounts_read = bank_accounts;
