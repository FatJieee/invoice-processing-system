CREATE TABLE "invoice_anomalies" (
	"id" bigint PRIMARY KEY GENERATED ALWAYS AS IDENTITY (sequence name "invoice_anomalies_id_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 9223372036854775807 START WITH 1 CACHE 1),
	"invoice_id" bigint NOT NULL,
	"code" text NOT NULL,
	"line_no" integer,
	"expected" text,
	"actual" text,
	"diff_value" bigint,
	"diff_unit" text
);
--> statement-breakpoint
CREATE TABLE "invoice_lines" (
	"id" bigint PRIMARY KEY GENERATED ALWAYS AS IDENTITY (sequence name "invoice_lines_id_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 9223372036854775807 START WITH 1 CACHE 1),
	"invoice_id" bigint NOT NULL,
	"line_no" integer NOT NULL,
	"item_code" text,
	"description" text,
	"quantity_milli" bigint,
	"unit_price_sen" bigint,
	"line_total_sen" bigint,
	"po_line_id" bigint,
	"po_line_manual" integer DEFAULT 0 NOT NULL,
	CONSTRAINT "invoice_lines_invoice_id_line_no_unique" UNIQUE("invoice_id","line_no")
);
--> statement-breakpoint
CREATE TABLE "invoices" (
	"id" bigint PRIMARY KEY GENERATED ALWAYS AS IDENTITY (sequence name "invoices_id_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 9223372036854775807 START WITH 1 CACHE 1),
	"status" text NOT NULL,
	"version" integer DEFAULT 1 NOT NULL,
	"checks" jsonb,
	"checks_hash" text,
	"source" text NOT NULL,
	"source_key" text,
	"original_filename" text NOT NULL,
	"file_key" text NOT NULL,
	"file_sha256" text NOT NULL,
	"file_size" integer NOT NULL,
	"supplier_name_raw" text,
	"supplier_id" bigint,
	"invoice_number" text,
	"invoice_number_normalized" text,
	"po_number" text,
	"po_id" bigint,
	"invoice_date" date,
	"due_date" date,
	"currency" text,
	"tax_sen" bigint,
	"total_sen" bigint,
	"bank_accounts" text[] DEFAULT '{}'::text[] NOT NULL,
	"attempt_token" uuid,
	"lease_until" timestamp with time zone,
	"extraction_attempts" integer DEFAULT 0 NOT NULL,
	"failure_reason" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "invoices_source_key_unique" UNIQUE("source_key"),
	CONSTRAINT "invoices_status" CHECK (status in ('received', 'extracting', 'needs_review', 'ready', 'pending_approval', 'approved', 'rejected')),
	CONSTRAINT "invoices_approved_complete" CHECK ("invoices"."status" <> 'approved' or ("invoices"."supplier_id" is not null and "invoices"."invoice_number_normalized" is not null and "invoices"."total_sen" is not null))
);
--> statement-breakpoint
CREATE TABLE "llm_calls" (
	"id" bigint PRIMARY KEY GENERATED ALWAYS AS IDENTITY (sequence name "llm_calls_id_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 9223372036854775807 START WITH 1 CACHE 1),
	"invoice_id" bigint NOT NULL,
	"purpose" text NOT NULL,
	"model" text NOT NULL,
	"cache_hit_tokens" integer NOT NULL,
	"cache_miss_tokens" integer NOT NULL,
	"output_tokens" integer NOT NULL,
	"cost_micro_usd" bigint NOT NULL,
	"outcome" text NOT NULL,
	"latency_ms" integer NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "po_lines" (
	"id" bigint PRIMARY KEY GENERATED ALWAYS AS IDENTITY (sequence name "po_lines_id_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 9223372036854775807 START WITH 1 CACHE 1),
	"po_id" bigint NOT NULL,
	"line_no" integer NOT NULL,
	"item_code" text NOT NULL,
	"description" text NOT NULL,
	"quantity_milli" bigint NOT NULL,
	"unit_price_sen" bigint NOT NULL,
	CONSTRAINT "po_lines_po_id_line_no_unique" UNIQUE("po_id","line_no"),
	CONSTRAINT "po_lines_po_id_item_code_unique" UNIQUE("po_id","item_code"),
	CONSTRAINT "po_lines_positive" CHECK ("po_lines"."quantity_milli" > 0 and "po_lines"."unit_price_sen" > 0)
);
--> statement-breakpoint
CREATE TABLE "purchase_orders" (
	"id" bigint PRIMARY KEY GENERATED ALWAYS AS IDENTITY (sequence name "purchase_orders_id_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 9223372036854775807 START WITH 1 CACHE 1),
	"po_number" text NOT NULL,
	"supplier_id" bigint NOT NULL,
	"subtotal_sen" bigint NOT NULL,
	CONSTRAINT "purchase_orders_po_number_unique" UNIQUE("po_number"),
	CONSTRAINT "purchase_orders_subtotal_positive" CHECK ("purchase_orders"."subtotal_sen" > 0)
);
--> statement-breakpoint
CREATE TABLE "supplier_aliases" (
	"id" bigint PRIMARY KEY GENERATED ALWAYS AS IDENTITY (sequence name "supplier_aliases_id_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 9223372036854775807 START WITH 1 CACHE 1),
	"supplier_id" bigint NOT NULL,
	"alias_normalized" text NOT NULL,
	CONSTRAINT "supplier_aliases_alias_normalized_unique" UNIQUE("alias_normalized")
);
--> statement-breakpoint
CREATE TABLE "supplier_bank_accounts" (
	"id" bigint PRIMARY KEY GENERATED ALWAYS AS IDENTITY (sequence name "supplier_bank_accounts_id_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 9223372036854775807 START WITH 1 CACHE 1),
	"supplier_id" bigint NOT NULL,
	"account_normalized" text NOT NULL,
	CONSTRAINT "supplier_bank_accounts_supplier_id_account_normalized_unique" UNIQUE("supplier_id","account_normalized")
);
--> statement-breakpoint
CREATE TABLE "suppliers" (
	"id" bigint PRIMARY KEY GENERATED ALWAYS AS IDENTITY (sequence name "suppliers_id_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 9223372036854775807 START WITH 1 CACHE 1),
	"code" text NOT NULL,
	"name" text NOT NULL,
	"name_normalized" text NOT NULL,
	CONSTRAINT "suppliers_code_unique" UNIQUE("code"),
	CONSTRAINT "suppliers_name_normalized_unique" UNIQUE("name_normalized")
);
--> statement-breakpoint
ALTER TABLE "invoice_anomalies" ADD CONSTRAINT "invoice_anomalies_invoice_id_invoices_id_fk" FOREIGN KEY ("invoice_id") REFERENCES "public"."invoices"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "invoice_lines" ADD CONSTRAINT "invoice_lines_invoice_id_invoices_id_fk" FOREIGN KEY ("invoice_id") REFERENCES "public"."invoices"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "invoice_lines" ADD CONSTRAINT "invoice_lines_po_line_id_po_lines_id_fk" FOREIGN KEY ("po_line_id") REFERENCES "public"."po_lines"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "invoices" ADD CONSTRAINT "invoices_supplier_id_suppliers_id_fk" FOREIGN KEY ("supplier_id") REFERENCES "public"."suppliers"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "invoices" ADD CONSTRAINT "invoices_po_id_purchase_orders_id_fk" FOREIGN KEY ("po_id") REFERENCES "public"."purchase_orders"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "llm_calls" ADD CONSTRAINT "llm_calls_invoice_id_invoices_id_fk" FOREIGN KEY ("invoice_id") REFERENCES "public"."invoices"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "po_lines" ADD CONSTRAINT "po_lines_po_id_purchase_orders_id_fk" FOREIGN KEY ("po_id") REFERENCES "public"."purchase_orders"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "purchase_orders" ADD CONSTRAINT "purchase_orders_supplier_id_suppliers_id_fk" FOREIGN KEY ("supplier_id") REFERENCES "public"."suppliers"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "supplier_aliases" ADD CONSTRAINT "supplier_aliases_supplier_id_suppliers_id_fk" FOREIGN KEY ("supplier_id") REFERENCES "public"."suppliers"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "supplier_bank_accounts" ADD CONSTRAINT "supplier_bank_accounts_supplier_id_suppliers_id_fk" FOREIGN KEY ("supplier_id") REFERENCES "public"."suppliers"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "invoice_anomalies_invoice" ON "invoice_anomalies" USING btree ("invoice_id");--> statement-breakpoint
CREATE INDEX "invoice_anomalies_code" ON "invoice_anomalies" USING btree ("code");--> statement-breakpoint
CREATE UNIQUE INDEX "invoices_approved_once" ON "invoices" USING btree ("supplier_id","invoice_number_normalized") WHERE "invoices"."status" = 'approved';--> statement-breakpoint
CREATE INDEX "invoices_identity" ON "invoices" USING btree ("supplier_id","invoice_number_normalized");--> statement-breakpoint
CREATE INDEX "invoices_queue" ON "invoices" USING btree ("status","lease_until") WHERE "invoices"."status" in ('received', 'extracting');--> statement-breakpoint
CREATE INDEX "invoices_status_id" ON "invoices" USING btree ("status","id" DESC NULLS LAST);--> statement-breakpoint
CREATE INDEX "invoices_invoice_date" ON "invoices" USING btree ("invoice_date");--> statement-breakpoint
CREATE INDEX "invoices_po" ON "invoices" USING btree ("po_id");--> statement-breakpoint
CREATE INDEX "llm_calls_invoice" ON "llm_calls" USING btree ("invoice_id");--> statement-breakpoint
CREATE INDEX "llm_calls_created" ON "llm_calls" USING btree ("created_at");