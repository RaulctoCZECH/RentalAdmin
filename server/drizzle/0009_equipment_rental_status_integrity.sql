-- Jednorázová oprava osiřelých stavů „rented“.
UPDATE "equipment" AS e
SET "status" = 'available', "updated_at" = now()
WHERE e."status" = 'rented'
  AND NOT EXISTS (
    SELECT 1
    FROM "rentals" AS r
    JOIN "customers" AS c ON c."id" = r."customer_id"
    WHERE r."equipment_id" = e."id" AND r."status" = 'active'
  );--> statement-breakpoint

-- Přímý přechod zařízení na „rented“ je povolen jen s platným aktivním pronájmem.
CREATE OR REPLACE FUNCTION "guard_equipment_rented_status"()
RETURNS trigger AS $$
BEGIN
  IF NEW."status" = 'rented' AND NOT EXISTS (
    SELECT 1
    FROM "rentals" AS r
    JOIN "customers" AS c ON c."id" = r."customer_id"
    WHERE r."equipment_id" = NEW."id" AND r."status" = 'active'
  ) THEN
    RAISE EXCEPTION 'Equipment % cannot be rented without an active rental and customer', NEW."id";
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;--> statement-breakpoint

DROP TRIGGER IF EXISTS "trg_guard_equipment_rented_status" ON "equipment";--> statement-breakpoint
CREATE TRIGGER "trg_guard_equipment_rented_status"
BEFORE INSERT OR UPDATE OF "status" ON "equipment"
FOR EACH ROW EXECUTE FUNCTION "guard_equipment_rented_status"();--> statement-breakpoint

-- Rental je zdroj pravdy: změna pronájmu automaticky synchronizuje skladový stav.
CREATE OR REPLACE FUNCTION "sync_equipment_status_from_rentals"()
RETURNS trigger AS $$
DECLARE
  target_id uuid;
  target_ids uuid[];
BEGIN
  IF TG_OP = 'INSERT' THEN
    target_ids := ARRAY[NEW."equipment_id"];
  ELSIF TG_OP = 'DELETE' THEN
    target_ids := ARRAY[OLD."equipment_id"];
  ELSE
    target_ids := ARRAY[OLD."equipment_id", NEW."equipment_id"];
  END IF;

  FOREACH target_id IN ARRAY target_ids LOOP
    CONTINUE WHEN target_id IS NULL;
    IF EXISTS (
      SELECT 1 FROM "rentals" r
      JOIN "customers" c ON c."id" = r."customer_id"
      WHERE r."equipment_id" = target_id AND r."status" = 'active'
    ) THEN
      UPDATE "equipment" SET "status" = 'rented', "updated_at" = now()
      WHERE "id" = target_id AND "status" NOT IN ('archived', 'sold');
    ELSE
      UPDATE "equipment" SET "status" = 'available', "updated_at" = now()
      WHERE "id" = target_id AND "status" = 'rented';
    END IF;
  END LOOP;
  RETURN NULL;
END;
$$ LANGUAGE plpgsql;--> statement-breakpoint

DROP TRIGGER IF EXISTS "trg_sync_equipment_status_from_rentals" ON "rentals";--> statement-breakpoint
CREATE TRIGGER "trg_sync_equipment_status_from_rentals"
AFTER INSERT OR DELETE OR UPDATE OF "status", "equipment_id", "customer_id" ON "rentals"
FOR EACH ROW EXECUTE FUNCTION "sync_equipment_status_from_rentals"();
