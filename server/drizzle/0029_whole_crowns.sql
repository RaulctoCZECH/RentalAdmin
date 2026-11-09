-- Monetary values are whole CZK. Existing records are preserved; violations fail closed.
ALTER TABLE customers ADD CONSTRAINT customers_whole_crowns CHECK (credit_balance = round(credit_balance));
--> statement-breakpoint
ALTER TABLE equipment ADD CONSTRAINT equipment_whole_crowns CHECK (monthly_price = round(monthly_price) AND credit_balance = round(credit_balance) AND (sale_price IS NULL OR sale_price = round(sale_price)));
--> statement-breakpoint
ALTER TABLE rentals ADD CONSTRAINT rentals_whole_crowns CHECK (monthly_price = round(monthly_price));
--> statement-breakpoint
ALTER TABLE payment_schedules ADD CONSTRAINT schedules_whole_crowns CHECK (scheduled_amount = round(scheduled_amount) AND paid_amount = round(paid_amount) AND remaining_amount = round(remaining_amount));
--> statement-breakpoint
ALTER TABLE bank_transactions ADD CONSTRAINT payments_whole_crowns CHECK (amount = round(amount));
--> statement-breakpoint
ALTER TABLE payment_allocations ADD CONSTRAINT allocations_whole_crowns CHECK (amount = round(amount) AND (original_amount IS NULL OR original_amount = round(original_amount)));
--> statement-breakpoint
ALTER TABLE customer_credit_ledger ADD CONSTRAINT credit_ledger_whole_crowns CHECK (amount = round(amount));
