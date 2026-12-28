// purchaseOrderItem.js
import _sequelizePkg from 'sequelize';
const { DataTypes } = _sequelizePkg;

export default (sequelize) => {
    return sequelize.define('PurchaseOrderItem', {
        id: { type: DataTypes.INTEGER, autoIncrement: true, primaryKey: true },
        purchase_order_id: { type: DataTypes.INTEGER, allowNull: false },
        product_id: { type: DataTypes.INTEGER, allowNull: false },
        warehouse_id: { type: DataTypes.INTEGER, allowNull: false },
        batch_number: { type: DataTypes.STRING(100) },
        expiry_date: { type: DataTypes.DATE },
        quantity: { type: DataTypes.DECIMAL(18, 2), defaultValue: 0.0 },
        purchase_unit_id: { type: DataTypes.INTEGER, allowNull: true, references: { model: 'units', key: 'id' } },
        storage_unit_id: { type: DataTypes.INTEGER, allowNull: true, references: { model: 'units', key: 'id' } },
        conversion_factor: { type: DataTypes.DECIMAL(18, 4), allowNull: false, defaultValue: 1.0 },
        storage_quantity: { type: DataTypes.DECIMAL(18, 4), allowNull: true },
        unit_price: { type: DataTypes.DECIMAL(18, 2), defaultValue: 0.0 },
        discount: { type: DataTypes.DECIMAL(18, 2), defaultValue: 0.0 },
        bonus_quantity: { type: DataTypes.DECIMAL(18, 2), defaultValue: 0.0 },
        total_price: { type: DataTypes.DECIMAL(18, 2) },
        expected_date: { type: DataTypes.DATE },
    }, {
        tableName: 'purchase_order_items',
        timestamps: true,
        createdAt: 'created_at',
        updatedAt: 'updated_at'
    });
}

// server/src/models/purchaseOrderItem.model.js
