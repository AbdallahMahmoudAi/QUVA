import _sequelizePkg from 'sequelize';
const { DataTypes } = _sequelizePkg;




export default (sequelize) => {
    return sequelize.define('Product', {
        id: {
            type: DataTypes.INTEGER, primaryKey: true, autoIncrement: true
        },
        name: { type: DataTypes.STRING(150), allowNull: false },
        type_id: { type: DataTypes.INTEGER, allowNull: true, references: { model: 'product_types', key: 'id' } },
        price: { type: DataTypes.DECIMAL(10, 2), allowNull: false },


        cost_price: { type: DataTypes.DECIMAL(10, 2), defaultValue: 0.0 },
        unit_id: { type: DataTypes.INTEGER, allowNull: true, references: { model: 'units', key: 'id' } },
        storage_unit_id: { type: DataTypes.INTEGER, allowNull: true, references: { model: 'units', key: 'id' } },
        purchase_unit_id: { type: DataTypes.INTEGER, allowNull: true, references: { model: 'units', key: 'id' } },
        created_at: { type: DataTypes.DATE, defaultValue: DataTypes.NOW },
        crm_product_id: { type: DataTypes.INTEGER, allowNull: true },
    }, {
        tableName: 'products',
        timestamps: false
    });
}




