UPDATE "bank_transactions"
SET "message" = NULL,
    "updated_at" = NOW()
WHERE "message" IN (
  'Importováno z ABO/GPC výpisu',
  'Importováno z ABO/GPC výpisu – čeká na ruční přiřazení'
);
