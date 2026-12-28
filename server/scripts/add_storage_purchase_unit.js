import { sequelize } from '../src/models/index.js';

async function run() {
  try {
    const [cols] = await sequelize.query("SHOW COLUMNS FROM products LIKE 'storage_unit_id'");
    if (cols.length === 0) {
      await sequelize.query(
        'ALTER TABLE products ADD COLUMN storage_unit_id INT NULL AFTER unit_id, ADD COLUMN purchase_unit_id INT NULL AFTER storage_unit_id'
      );
      console.log('Added storage_unit_id and purchase_unit_id columns.');
    } else {
      console.log('Columns already exist.');
    }

    await sequelize.query(
      'UPDATE products SET storage_unit_id = unit_id WHERE storage_unit_id IS NULL AND unit_id IS NOT NULL'
    );
    await sequelize.query(
      'UPDATE products SET purchase_unit_id = unit_id WHERE purchase_unit_id IS NULL AND unit_id IS NOT NULL'
    );
    console.log('Backfilled existing products from unit_id.');

    const [fks] = await sequelize.query(
      "SELECT CONSTRAINT_NAME FROM information_schema.KEY_COLUMN_USAGE WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'products' AND CONSTRAINT_NAME IN ('fk_products_storage_unit','fk_products_purchase_unit')"
    );
    const existingFks = new Set(fks.map((f) => f.CONSTRAINT_NAME));

    if (!existingFks.has('fk_products_storage_unit')) {
      await sequelize.query(
        'ALTER TABLE products ADD CONSTRAINT fk_products_storage_unit FOREIGN KEY (storage_unit_id) REFERENCES units(id) ON DELETE SET NULL ON UPDATE CASCADE'
      );
      console.log('Added fk_products_storage_unit.');
    } else {
      console.log('fk_products_storage_unit already exists.');
    }

    if (!existingFks.has('fk_products_purchase_unit')) {
      await sequelize.query(
        'ALTER TABLE products ADD CONSTRAINT fk_products_purchase_unit FOREIGN KEY (purchase_unit_id) REFERENCES units(id) ON DELETE SET NULL ON UPDATE CASCADE'
      );
      console.log('Added fk_products_purchase_unit.');
    } else {
      console.log('fk_products_purchase_unit already exists.');
    }

    console.log('Migration completed successfully!');
    process.exit(0);
  } catch (err) {
    console.error('Migration failed:', err);
    process.exit(1);
  }
}

run();
