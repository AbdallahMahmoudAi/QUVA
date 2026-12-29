import { Receipt, sequelize } from "../models/index.js";
import { createJournalEntry, createReverseJournalEntry } from "./journal.service.js";

const includeAssociations = [
    { association: "debitAccount" },
    { association: "creditAccount" },
    { association: "city" },
    { association: "employee" },
    { association: "party" },
];

export default {
    getAll: async () => {
        return await Receipt.findAll({
            include: includeAssociations,
            order: [['receipt_date', 'DESC'], ['id', 'DESC']]
        });
    },

    getById: async (id) => {
        return await Receipt.findByPk(id, {
            include: includeAssociations
        });
    },

    create: async (data) => {
        const t = await sequelize.transaction();
        try {
            const created = await Receipt.create(data, { transaction: t });

            try {
                await createJournalEntry({
                    refCode: 'receipt',
                    refId: created.id,
                    entryDate: created.receipt_date,
                    description: `سند قبض #${created.id} - ${created.description || ''}`,
                    lines: [
                        {
                            account_id: created.debit_account_id,
                            debit: Number(created.amount),
                            credit: 0,
                            description: created.description || `سند قبض #${created.id}`
                        },
                        {
                            account_id: created.credit_account_id,
                            debit: 0,
                            credit: Number(created.amount),
                            description: created.description || `سند قبض #${created.id}`
                        }
                    ]
                }, { transaction: t });
            } catch (jeErr) {
                console.warn('Receipt JE warning:', jeErr.message);
            }

            await t.commit();
            return await Receipt.findByPk(created.id, { include: includeAssociations });
        } catch (error) {
            await t.rollback();
            throw error;
        }
    },

    update: async (id, data) => {
        const row = await Receipt.findByPk(id);
        if (!row) return null;
        await row.update(data);
        return await Receipt.findByPk(row.id, { include: includeAssociations });
    },

    delete: async (id) => {
        const t = await sequelize.transaction();
        try {
            const row = await Receipt.findByPk(id, { transaction: t });
            if (!row) {
                await t.rollback();
                return null;
            }

            try {
                await createReverseJournalEntry({
                    originalRefCode: 'receipt',
                    originalRefId: row.id,
                    newRefCode: 'receipt_delete',
                    newRefId: row.id,
                    newDescription: `عكس قيد سند قبض #${row.id} - ${row.description || ''}`,
                    entryDate: new Date(),
                }, { transaction: t });
            } catch (jeErr) {
                console.warn('Receipt reverse JE warning:', jeErr.message);
            }

            await row.destroy({ transaction: t });
            await t.commit();
            return true;
        } catch (error) {
            await t.rollback();
            throw error;
        }
    }
};

