-- Add storage_unit_id and purchase_unit_id to products table
ALTER TABLE products
  ADD COLUMN storage_unit_id INT NULL AFTER unit_id,
  ADD COLUMN purchase_unit_id INT NULL AFTER storage_unit_id;

-- Backfill existing products from unit_id
UPDATE products
SET storage_unit_id = unit_id
WHERE storage_unit_id IS NULL AND unit_id IS NOT NULL;

UPDATE products
SET purchase_unit_id = unit_id
WHERE purchase_unit_id IS NULL AND unit_id IS NOT NULL;

-- Add foreign key constraints
ALTER TABLE products
  ADD CONSTRAINT fk_products_storage_unit
    FOREIGN KEY (storage_unit_id) REFERENCES units(id)
    ON DELETE SET NULL ON UPDATE CASCADE,
  ADD CONSTRAINT fk_products_purchase_unit
    FOREIGN KEY (purchase_unit_id) REFERENCES units(id)
    ON DELETE SET NULL ON UPDATE CASCADE;
