ALTER TABLE payment_schedules
  ALTER COLUMN rental_id DROP NOT NULL,
  ADD COLUMN sale_equipment_id uuid REFERENCES equipment(id) ON DELETE RESTRICT,
  ADD CONSTRAINT ck_schedule_source CHECK (
    (rental_id IS NOT NULL AND sale_equipment_id IS NULL)
    OR (rental_id IS NULL AND sale_equipment_id IS NOT NULL AND period = 'ODKUP')
  );

CREATE UNIQUE INDEX uq_schedule_sale_equipment
  ON payment_schedules (sale_equipment_id) WHERE sale_equipment_id IS NOT NULL;
