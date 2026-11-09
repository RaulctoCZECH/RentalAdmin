-- A rental may be returned on its first day. Existing rows are preserved.
ALTER TABLE rentals DROP CONSTRAINT ck_rental_dates;
--> statement-breakpoint
ALTER TABLE rentals ADD CONSTRAINT ck_rental_dates CHECK (end_date IS NULL OR end_date >= start_date);
--> statement-breakpoint
ALTER TABLE rentals DROP CONSTRAINT ck_rental_return;
--> statement-breakpoint
ALTER TABLE rentals ADD CONSTRAINT ck_rental_return CHECK (returned_at IS NULL OR returned_at >= start_date);
