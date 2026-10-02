-- Validations are repeatable and never repair historical records by guessing.
ALTER TABLE rentals VALIDATE CONSTRAINT ck_rental_dates;--> statement-breakpoint
ALTER TABLE rentals VALIDATE CONSTRAINT ck_rental_return;--> statement-breakpoint
ALTER TABLE rentals VALIDATE CONSTRAINT ck_rental_values;--> statement-breakpoint
ALTER TABLE equipment VALIDATE CONSTRAINT ck_equipment_price;--> statement-breakpoint
ALTER TABLE customers VALIDATE CONSTRAINT ck_customer_credit;
