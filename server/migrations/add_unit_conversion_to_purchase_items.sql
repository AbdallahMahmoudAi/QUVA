-- Run one statement at a time in TiDB Cloud SQL Editor
USE quva_erp;

-- purchase_invoice_items
ALTER TABLE purchase_invoice_items ADD COLUMN purchase_unit_id INT NULL AFTER bonus_quantity;
ALTER TABLE purchase_invoice_items ADD COLUMN storage_unit_id INT NULL AFTER purchase_unit_id;
ALTER TABLE purchase_invoice_items ADD COLUMN conversion_factor DECIMAL(18, 4) NOT NULL DEFAULT 1.0000 AFTER storage_unit_id;
ALTER TABLE purchase_invoice_items ADD COLUMN storage_quantity DECIMAL(18, 4) NULL AFTER conversion_factor;

-- purchase_order_items
ALTER TABLE purchase_order_items ADD COLUMN purchase_unit_id INT NULL AFTER quantity;
ALTER TABLE purchase_order_items ADD COLUMN storage_unit_id INT NULL AFTER purchase_unit_id;
ALTER TABLE purchase_order_items ADD COLUMN conversion_factor DECIMAL(18, 4) NOT NULL DEFAULT 1.0000 AFTER storage_unit_id;
ALTER TABLE purchase_order_items ADD COLUMN storage_quantity DECIMAL(18, 4) NULL AFTER conversion_factor;
