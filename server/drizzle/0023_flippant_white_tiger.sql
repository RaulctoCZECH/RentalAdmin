-- Retire the unsupported device state while preserving records and audit history.
DO $$ BEGIN
  IF EXISTS (SELECT 1 FROM pg_enum e JOIN pg_type t ON t.oid = e.enumtypid WHERE t.typname = 'equipment_status' AND e.enumlabel = 'maintenance') THEN
    UPDATE equipment SET status = CASE WHEN is_archived THEN 'archived'::equipment_status ELSE 'available'::equipment_status END
      WHERE status::text = 'maintenance';
    DROP TRIGGER IF EXISTS trg_guard_equipment_rented_status ON equipment;
    ALTER TABLE equipment ALTER COLUMN status DROP DEFAULT;
    ALTER TABLE equipment ALTER COLUMN status TYPE text USING status::text;
    DROP TYPE public.equipment_status;
    CREATE TYPE public.equipment_status AS ENUM ('available', 'rented', 'sold', 'archived');
    ALTER TABLE equipment ALTER COLUMN status TYPE public.equipment_status USING status::public.equipment_status;
    ALTER TABLE equipment ALTER COLUMN status SET DEFAULT 'available'::public.equipment_status;
    CREATE TRIGGER trg_guard_equipment_rented_status BEFORE INSERT OR UPDATE OF status, is_archived ON equipment FOR EACH ROW EXECUTE FUNCTION guard_equipment_rented_status();
  END IF;
END $$;
