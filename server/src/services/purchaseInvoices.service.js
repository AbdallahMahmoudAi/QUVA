import { PurchaseInvoice, Party, PurchaseOrder, PurchaseInvoiceItem, sequelize, Account, ReferenceType } from "../models/index.js";
import _sequelizePkg from 'sequelize';
const { Op } = _sequelizePkg;

class PurchaseInvoiceService {
  static async getAll(purchaseOrderId = null) {
    const where = {};
    if (purchaseOrderId) {
      where.purchase_order_id = purchaseOrderId;
    }

    return await PurchaseInvoice.findAll({
      where,
      include: [
        { model: Party, as: "supplier", attributes: ["id", "name"] },
        { model: PurchaseOrder, as: "purchase_order", attributes: ["id", "order_number"] },
      ],
      order: [["id", "DESC"]],
    });
  }

  static async getById(id) {
    return await PurchaseInvoice.findByPk(id, {
      include: [
        { model: Party, as: "supplier", attributes: ["id", "name"] },
        { model: PurchaseOrder, as: "purchase_order", attributes: ["id", "order_number"] },
      ],
    });
  }

  static async create(data, options = {}) {
    const transaction = options.transaction || await sequelize.transaction();
    try {
      const { items, ...invoiceData } = data;

      // Auto-generate invoice_number if not provided
      if (!invoiceData.invoice_number) {
        const year = new Date().getFullYear();
        const lastInvoice = await PurchaseInvoice.findOne({
          where: {
            invoice_number: {
              [Op.like]: `PI-${year}-%`
            }
          },
          order: [['id', 'DESC']],
          transaction
        });

        let nextNumber = 1;
        if (lastInvoice) {
          const lastNumber = parseInt(lastInvoice.invoice_number.split('-')[2]);
          nextNumber = lastNumber + 1;
        }

        invoiceData.invoice_number = `PI-${year}-${String(nextNumber).padStart(6, '0')}`;
      }

      // Check if invoice_type is 'opening' and items exist
      if (invoiceData.invoice_type === 'opening' && items && items.length > 0) {
        throw new Error('لا يمكن إضافة عناصر لفاتورة افتتاحية');
      }

      const invoice = await PurchaseInvoice.create(invoiceData, { transaction });

      // Create items if they exist (Skip for opening invoices)
      if (invoiceData.invoice_type !== 'opening' && items && items.length > 0) {
        const itemsWithInvoiceId = items.map(item => ({
          ...item,
          purchase_invoice_id: invoice.id,
          expiry_date: item.expiry_date === "" || item.expiry_date === "Invalid date" ? null : item.expiry_date
        }));

        await PurchaseInvoiceItem.bulkCreate(itemsWithInvoiceId, { transaction });

        // Create Inventory Transactions (IN)
        const InventoryTransactionService = (await import('./inventoryTransaction.service.js')).default;

        for (const item of itemsWithInvoiceId) {
          const conversionFactor = Number(item.conversion_factor) > 0 ? Number(item.conversion_factor) : 1;
          const storageQty = Number(item.quantity) * conversionFactor;
          const storageBonusQty = Number(item.bonus_quantity || 0) * conversionFactor;
          const storageCostPerUnit = Number(item.unit_price) / conversionFactor;

          // 1. Transaction for Main Quantity (stored in storage unit with divided cost)
          if (Number(item.quantity) > 0) {
            const batches = [];
            if (item.batch_number && item.expiry_date) {
              batches.push({
                batch_number: item.batch_number,
                expiry_date: item.expiry_date,
                quantity: storageQty,
                cost_per_unit: storageCostPerUnit
              });
            } else {
              batches.push({
                batch_number: null,
                expiry_date: null,
                quantity: storageQty,
                cost_per_unit: storageCostPerUnit
              });
            }

            await InventoryTransactionService.create({
              product_id: item.product_id,
              warehouse_id: item.warehouse_id || invoice.warehouse_id,
              transaction_type: 'in',
              transaction_date: invoice.invoice_date || new Date(),
              note: `Purchase Invoice #${invoice.invoice_number || invoice.id}`,
              source_type: 'purchase',
              source_id: item.id,
              batches: batches
            }, { transaction });
          }

          // 2. Transaction for Bonus (stored in storage unit)
          if (Number(item.bonus_quantity) > 0) {
            const bonusBatches = [];
            if (item.batch_number && item.expiry_date) {
              bonusBatches.push({
                batch_number: item.batch_number,
                expiry_date: item.expiry_date,
                quantity: storageBonusQty,
                cost_per_unit: 0
              });
            } else {
              bonusBatches.push({
                batch_number: null,
                expiry_date: null,
                quantity: storageBonusQty,
                cost_per_unit: 0
              });
            }

            await InventoryTransactionService.create({
              product_id: item.product_id,
              warehouse_id: item.warehouse_id || invoice.warehouse_id,
              transaction_type: 'in',
              transaction_date: invoice.invoice_date || new Date(),
              note: `Purchase Invoice #${invoice.invoice_number || invoice.id} (Bonus)`,
              source_type: 'purchase',
              source_id: item.id,
              batches: bonusBatches
            }, { transaction });
          }
        }
      }

      // --- Journal Entry Creation ---
      const { createJournalEntry } = await import('./journal.service.js');
      const { Product: ProductModel } = await import('../models/index.js');

      if (invoiceData.invoice_type === 'opening') {
        const OPENING_BALANCES_ACCOUNT_ID = 117; // ح/ الأرصدة الافتتاحية
        const SUPPLIERS_ACCOUNT_ID = 62; // ح/ الموردين (Default)

        const supplier = await Party.findByPk(invoice.supplier_id, { transaction });
        const supplierAccountId = supplier?.account_id || SUPPLIERS_ACCOUNT_ID;

        await createJournalEntry({
          refCode: 'purchase_invoice_opening',
          refId: invoice.id,
          entryDate: invoice.invoice_date,
          description: `رصيد أول المدة (مورد) - فاتورة #${invoice.invoice_number}`,
          lines: [
            {
              account_id: OPENING_BALANCES_ACCOUNT_ID,
              debit: invoice.total_amount,
              credit: 0,
              description: `إثبات رصيد افتتاحى للمورد - فاتورة #${invoice.invoice_number}`
            },
            {
              account_id: supplierAccountId,
              debit: 0,
              credit: invoice.total_amount,
              description: `مقابل رصيد افتتاحى - فاتورة #${invoice.invoice_number}`
            }
          ],
          entryTypeId: 1 // قيد افتتاحي
        }, { transaction });

        console.log('JE Success: PI Opening Balance Entry Created');
      } else {
        // Inventory Account IDs by Product Type
        const INVENTORY_ACCOUNTS = {
          FINISHED_GOODS: 110,    // مخزون تام الصنع (منتج تام - type_id: 1)
          RAW_MATERIALS: 111,     // مخزون أولي (مستلزم انتاج - type_id: 2)
          DEFAULT: 49             // المخزون (fallback)
        };

        const PRODUCT_TYPE_TO_ACCOUNT = {
          1: INVENTORY_ACCOUNTS.FINISHED_GOODS,
          2: INVENTORY_ACCOUNTS.RAW_MATERIALS
        };

        // VAT: Try specific "ضريبة القيمه المضافه" (ID 65 specific) or standard.
        let vatAccount = await Account.findOne({ where: { name: 'ضريبة القيمه المضافه' }, transaction });
        if (!vatAccount) vatAccount = await Account.findOne({ where: { name: 'ضريبة القيمة المضافة' }, transaction });

        const supplierAccount = await Account.findOne({ where: { name: 'الموردين' }, transaction });
        const discountAccount = await Account.findOne({ where: { name: 'خصم مكتسب' }, transaction });
        const taxAccount = await Account.findOne({ where: { name: 'خصم و اضافه ضرائب مشتريات' }, transaction });

        // Check for ReferenceType
        let refType = await ReferenceType.findOne({ where: { code: 'purchase_invoice' }, transaction });
        if (!refType) {
          refType = await ReferenceType.create({
            code: 'purchase_invoice',
            label: 'فاتورة شراء',
            name: 'فاتورة شراء',
            description: 'Journal Entry for Purchase Invoice'
          }, { transaction });
        }

        if (supplierAccount && items && items.length > 0) {
          const lines = [];

          // Get products with type_id
          const productIds = items.map(i => parseInt(i.product_id));

          const products = await ProductModel.findAll({
            where: { id: { [Op.in]: productIds } },
            transaction
          });

          const productMap = new Map(products.map(p => [p.id, p]));

          // Group subtotal by product type
          const subtotalByType = {};
          for (const item of items) {
            const productId = parseInt(item.product_id);
            const product = productMap.get(productId);
            const typeId = product?.type_id || null;
            const accountId = PRODUCT_TYPE_TO_ACCOUNT[typeId] || INVENTORY_ACCOUNTS.DEFAULT;

            // Calculate item total from quantity * unit_price
            const itemTotal = parseFloat(item.quantity || 0) * parseFloat(item.unit_price || 0);

            if (!subtotalByType[accountId]) {
              subtotalByType[accountId] = 0;
            }
            subtotalByType[accountId] += itemTotal;
          }

          // 1. Dr Inventory accounts by product type
          for (const [accountId, amount] of Object.entries(subtotalByType)) {
            if (amount > 0) {
              const account = await Account.findByPk(accountId, { transaction });
              lines.push({
                account_id: parseInt(accountId),
                debit: amount,
                credit: 0,
                description: `${account?.name || 'مخزون'} - PI #${invoice.invoice_number}`
              });
            }
          }

          // 2. Dr VAT
          if (Number(invoice.vat_amount) > 0) {
            if (vatAccount) {
              lines.push({
                account_id: vatAccount.id,
                debit: invoice.vat_amount,
                credit: 0,
                description: `VAT - PI #${invoice.invoice_number}`
              });
            }
          }

          // 3. Cr Discount (Additional Discount)
          if (Number(invoice.additional_discount) > 0) {
            if (discountAccount) {
              lines.push({
                account_id: discountAccount.id,
                debit: 0,
                credit: invoice.additional_discount,
                description: `Discount Received - PI #${invoice.invoice_number}`
              });
            }
          }

          // 4. Cr Withholding Tax
          if (Number(invoice.tax_amount) > 0) {
            if (taxAccount) {
              lines.push({
                account_id: taxAccount.id,
                debit: 0,
                credit: invoice.tax_amount,
                description: `WHT - PI #${invoice.invoice_number}`
              });
            }
          }

          // 5. Cr Supplier (Total Payable)
          if (Number(invoice.total_amount) > 0) {
            const supplier = await Party.findByPk(invoice.supplier_id, { transaction });
            const supplierAccountId = supplier?.account_id || supplierAccount.id;

            lines.push({
              account_id: supplierAccountId,
              debit: 0,
              credit: invoice.total_amount,
              description: `Supplier - PI #${invoice.invoice_number}`
            });
          }

          if (lines.length > 0) {
            try {
              await createJournalEntry({
                refCode: 'purchase_invoice',
                refId: invoice.id,
                entryDate: invoice.invoice_date,
                description: `Purchase Invoice #${invoice.invoice_number}`,
                lines: lines,
                entryTypeId: 5
              }, { transaction });
            } catch (err) {
              console.error('JE Error: PI Entry Failed', err);
            }
          }
        }
      }

      if (!options.transaction) await transaction.commit();
      return invoice;
    } catch (error) {
      if (!options.transaction) await transaction.rollback();
      throw error;
    }
  }

  static async update(id, data) {
    const transaction = await sequelize.transaction();
    try {
      const invoice = await PurchaseInvoice.findByPk(id, { transaction });
      if (!invoice) {
        await transaction.rollback();
        throw new Error("PurchaseInvoice not found");
      }

      const { items, ...invoiceData } = data;

      // Check if invoice_type is 'opening' and items exist
      const invoiceType = invoiceData.invoice_type || invoice.invoice_type;
      if (invoiceType === 'opening' && items && items.length > 0) {
        await transaction.rollback();
        throw new Error('لا يمكن إضافة عناصر لفاتورة افتتاحية');
      }

      // Update invoice details
      await invoice.update(invoiceData, { transaction });

      // 1. Reverse old inventory transactions and delete old items
      const oldItems = await PurchaseInvoiceItem.findAll({ where: { purchase_invoice_id: id }, transaction });
      const InventoryTransactionService = (await import('./inventoryTransaction.service.js')).default;
      const { InventoryTransaction } = await import('../models/index.js');

      for (const oldItem of oldItems) {
        const oldTrx = await InventoryTransaction.findOne({
          where: { source_type: 'purchase', source_id: oldItem.id },
          transaction
        });
        if (oldTrx) {
          await InventoryTransactionService.remove(oldTrx.id, { transaction });
        }
      }
      await PurchaseInvoiceItem.destroy({ where: { purchase_invoice_id: id }, transaction });

      // 2. Remove old Journal Entries
      const { JournalEntry, ReferenceType } = await import('../models/index.js');
      const refTypes = await ReferenceType.findAll({
        where: { code: ['purchase_invoice', 'purchase_invoice_opening'] },
        transaction
      });
      const refTypeIds = refTypes.map(rt => rt.id);
      if (refTypeIds.length > 0) {
        await JournalEntry.destroy({
          where: {
            reference_type_id: { [Op.in]: refTypeIds },
            reference_id: id
          },
          transaction
        });
      }

      // 3. Recreate items and inventory transactions if not opening
      if (invoiceType !== 'opening' && items !== undefined && items.length > 0) {
        for (const itemData of items) {
          const conversionFactor = Number(itemData.conversion_factor) > 0 ? Number(itemData.conversion_factor) : 1;
          const storageQuantity = Number(itemData.quantity || 0) * conversionFactor;
          const newItem = await PurchaseInvoiceItem.create(
            {
              ...itemData,
              conversion_factor: conversionFactor,
              storage_quantity: storageQuantity,
              purchase_invoice_id: id
            },
            { transaction }
          );

          const storageQty = Number(newItem.quantity) * conversionFactor;
          const storageBonusQty = Number(newItem.bonus_quantity || 0) * conversionFactor;
          const storageCostPerUnit = Number(newItem.unit_price) / conversionFactor;

          if (Number(newItem.quantity) > 0) {
            const batches = newItem.batch_number && newItem.expiry_date ?
              [{ batch_number: newItem.batch_number, expiry_date: newItem.expiry_date, quantity: storageQty, cost_per_unit: storageCostPerUnit }] :
              [{ batch_number: null, expiry_date: null, quantity: storageQty, cost_per_unit: storageCostPerUnit }];

            await InventoryTransactionService.create({
              product_id: newItem.product_id,
              warehouse_id: newItem.warehouse_id || invoice.warehouse_id,
              transaction_type: 'in',
              transaction_date: invoice.invoice_date || new Date(),
              note: `Purchase Invoice #${invoice.invoice_number || invoice.id}`,
              source_type: 'purchase',
              source_id: newItem.id,
              batches: batches
            }, { transaction });
          }

          if (Number(newItem.bonus_quantity) > 0) {
            const bonusBatches = newItem.batch_number && newItem.expiry_date ?
              [{ batch_number: newItem.batch_number, expiry_date: newItem.expiry_date, quantity: storageBonusQty, cost_per_unit: 0 }] :
              [{ batch_number: null, expiry_date: null, quantity: storageBonusQty, cost_per_unit: 0 }];

            await InventoryTransactionService.create({
              product_id: newItem.product_id,
              warehouse_id: newItem.warehouse_id || invoice.warehouse_id,
              transaction_type: 'in',
              transaction_date: invoice.invoice_date || new Date(),
              note: `Purchase Invoice #${invoice.invoice_number || invoice.id} (Bonus)`,
              source_type: 'purchase',
              source_id: newItem.id,
              batches: bonusBatches
            }, { transaction });
          }
        }
      }

      // 4. Recreate Journal Entry
      const { createJournalEntry } = await import('./journal.service.js');
      if (invoiceType === 'opening') {
        const OPENING_BALANCES_ACCOUNT_ID = 117;
        const SUPPLIERS_ACCOUNT_ID = 62;
        const supplier = await Party.findByPk(invoice.supplier_id, { transaction });
        const supplierAccountId = supplier?.account_id || SUPPLIERS_ACCOUNT_ID;

        await createJournalEntry({
          refCode: 'purchase_invoice_opening',
          refId: invoice.id,
          entryDate: invoice.invoice_date,
          description: `رصيد أول المدة (مورد) - فاتورة #${invoice.invoice_number}`,
          lines: [
            { account_id: OPENING_BALANCES_ACCOUNT_ID, debit: invoice.total_amount, credit: 0, description: `إثبات رصيد افتتاحى للمورد - فاتورة #${invoice.invoice_number}` },
            { account_id: supplierAccountId, debit: 0, credit: invoice.total_amount, description: `مقابل رصيد افتتاحى - فاتورة #${invoice.invoice_number}` }
          ],
          entryTypeId: 1
        }, { transaction });
      } else {
        const { Account, Product: ProductModel } = await import('../models/index.js');
        const supplierAccount = await Account.findOne({ where: { name: 'الموردين' }, transaction });
        const vatAccount = await Account.findOne({ where: { [Op.or]: [{ name: 'ضريبة القيمه المضافه' }, { name: 'ضريبة القيمة المضافة' }] }, transaction });
        const discountAccount = await Account.findOne({ where: { name: 'خصم مكتسب' }, transaction });
        const taxAccount = await Account.findOne({ where: { name: 'خصم و اضافه ضرائب مشتريات' }, transaction });

        const currentItems = await PurchaseInvoiceItem.findAll({ where: { purchase_invoice_id: id }, transaction });
        if (supplierAccount && currentItems.length > 0) {
          const lines = [];
          const productIds = currentItems.map(i => i.product_id);
          const products = await ProductModel.findAll({ where: { id: { [Op.in]: productIds } }, transaction });
          const productMap = new Map(products.map(p => [p.id, p]));

          const INVENTORY_ACCOUNTS = { 1: 110, 2: 111, DEFAULT: 49 };
          const subtotalByType = {};
          for (const item of currentItems) {
            const product = productMap.get(item.product_id);
            const accountId = INVENTORY_ACCOUNTS[product?.type_id] || INVENTORY_ACCOUNTS.DEFAULT;
            const itemTotal = parseFloat(item.quantity || 0) * parseFloat(item.unit_price || 0);
            subtotalByType[accountId] = (subtotalByType[accountId] || 0) + itemTotal;
          }

          for (const [accountId, amount] of Object.entries(subtotalByType)) {
            if (amount > 0) lines.push({ account_id: parseInt(accountId), debit: amount, credit: 0, description: `مخزون - PI #${invoice.invoice_number}` });
          }
          if (Number(invoice.vat_amount) > 0 && vatAccount) lines.push({ account_id: vatAccount.id, debit: invoice.vat_amount, credit: 0, description: `VAT - PI #${invoice.invoice_number}` });
          if (Number(invoice.additional_discount) > 0 && discountAccount) lines.push({ account_id: discountAccount.id, debit: 0, credit: invoice.additional_discount, description: `Discount - PI #${invoice.invoice_number}` });
          if (Number(invoice.tax_amount) > 0 && taxAccount) lines.push({ account_id: taxAccount.id, debit: 0, credit: invoice.tax_amount, description: `WHT - PI #${invoice.invoice_number}` });

          const supplier = await Party.findByPk(invoice.supplier_id, { transaction });
          lines.push({ account_id: supplier?.account_id || supplierAccount.id, debit: 0, credit: invoice.total_amount, description: `Supplier - PI #${invoice.invoice_number}` });

          if (lines.length > 0) {
            await createJournalEntry({
              refCode: 'purchase_invoice',
              refId: invoice.id,
              entryDate: invoice.invoice_date,
              description: `Purchase Invoice #${invoice.invoice_number}`,
              lines,
              entryTypeId: 5
            }, { transaction });
          }
        }
      }

      await transaction.commit();
      return invoice;
    } catch (error) {
      await transaction.rollback();
      throw error;
    }
  }

  static async delete(id) {
    const invoice = await PurchaseInvoice.findByPk(id);
    if (!invoice) throw new Error("PurchaseInvoice not found");
    return await invoice.destroy();
  }
}

export default PurchaseInvoiceService;
