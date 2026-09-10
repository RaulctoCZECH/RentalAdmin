ALTER TYPE "public"."rental_status" ADD VALUE IF NOT EXISTS 'terminated';--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "uq_rentals_one_active_per_equipment" ON "rentals" USING btree ("equipment_id") WHERE "equipment_id" IS NOT NULL AND "status" = 'active';
