import _sequelizePkg from 'sequelize';
const { DataTypes } = _sequelizePkg;

export default (sequelize) => {
    return sequelize.define(
        "Receipt",
        {
            id: { type: DataTypes.INTEGER, autoIncrement: true, primaryKey: true },
            receipt_date: {
                type: DataTypes.DATEONLY,
                allowNull: false,
                defaultValue: sequelize.literal("CURDATE()")
            },
            description: {
                type: DataTypes.STRING(255),
                allowNull: false
            },
            amount: {
                type: DataTypes.DECIMAL(10, 2),
                allowNull: false,
                validate: {
                    min: 0.01
                }
            },
            debit_account_id: { type: DataTypes.INTEGER, allowNull: false }, // الصندوق / البنك
            credit_account_id: { type: DataTypes.INTEGER, allowNull: false }, // الحساب المقابل / الإيراد
            city_id: { type: DataTypes.INTEGER, allowNull: true },
            employee_id: { type: DataTypes.INTEGER, allowNull: true },
            party_id: { type: DataTypes.INTEGER, allowNull: true },
            created_at: {
                type: DataTypes.DATE,
                defaultValue: sequelize.literal("CURRENT_TIMESTAMP")
            },
        },
        {
            timestamps: false,
            tableName: "receipts",
            indexes: [
                { fields: ["debit_account_id"] },
                { fields: ["credit_account_id"] },
                { fields: ["city_id"] },
                { fields: ["employee_id"] },
                { fields: ["party_id"] },
            ]
        }
    );
};

