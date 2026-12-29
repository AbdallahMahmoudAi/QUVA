
import _sequelizePkg from 'sequelize';
const { Sequelize, QueryTypes } = _sequelizePkg;
import mysql2 from 'mysql2';
import { env } from '../config/env.js';
import ProductModel from './product.model.js';
import UnitModel from './unit.model.js';
import CountryModel from './country.model.js';
import GovernateModel from './governate.model.js';
import CityModel from './city.model.js';
import warehouseModel from './warehouse.model.js';
import AccountModel from './account.model.js';
import PurchaseOrderModel from './purchaseOrder.model.js';
import PurchaseOrderItemModel from './purchaseOrderItem.model.js';
import PartyModel from './party.model.js';
import partyCategoryModel from './partyCategory.model.js';
import PurchaseInvoiceModel from './purchaseInvoice.model.js';
import PurchaseInvoiceItemModel from './purchaseInvoiceItem.model.js';
import InventoryTransactionModel from './inventoryTransaction.model.js';
import ReferenceTypeModel from './referenceType.model.js';
import JournalEntryModel from './journalEntry.model.js';
import WarehouseTransferModel from './warehouseTransfers.model.js';
import WarehouseTransferItemModel from "./warehouseTransferItems.model.js";
import ProductCostModel from './productCosts.model.js';
import ProcessModel from './processes.model.js';
import ExternalJobOrderModel from './externalJobOrders.model.js';
import ExternalJobOrderItemModel from './externalJobOrderItems.model.js';
import CurrentInventoryModel from "./currentInventory.model.js";
import DepartmentModel from "./departments.model.js";
import jobTitleModel from "./jobTitles.model.js";
import employeeModel from "./employees.model.js";
import IssueVoucherModel from './issueVouchers.model.js';
import IssueVoucherItemModel from './issueVoucherItems.model.js';
import PurchaseReturnModel from "./purchaseReturns.model.js";
import PurchaseReturnItemModel from "./purchaseReturnItems.model.js";
import SalesReturnModel from "./salesReturns.model.js";
import SalesReturnItemModel from "./salesReturnItems.model.js";
import SalesOrderModel from "./salesOrders.model.js";
import SalesOrderItemModel from "./salesOrderItems.model.js";
import SalesInvoiceModel from "./salesInvoices.model.js";
import SalesInvoiceItemModel from "./salesInvoiceItems.model.js";
import BatchesModel from "./batches.model.js";
import InventoryTransactionBatchesModel from "./inventoryTransactionBatches.model.js";
import BatchInventoryModel from "./batchInventory.model.js";
import SalesInvoicePaymentModel from "./salesInvoicePayments.model.js";
import EntryTypeModel from "./entryTypes.model.js";
import JobOrderCostModel from "./jobOrderCosts.model.js";
import JournalEntryLineModel from "./journalEntryLine.model.js";
import AccountingSettingModel from "./accountingSetting.model.js";
import PurchaseInvoicePaymentModel from "./purchaseInvoicePayment.model.js";
import SupplierChequeModel from "./supplierCheque.model.js";
import ExpenseModel from "./expenses.model.js";
import ReceiptModel from "./receipts.model.js";
import BillOfMaterialModel from './billOfMaterial.model.js';
import purchaseOrderHooks from '../hooks/purchaseOrderHooks.js';
import purchaseInvoiceHooks from "../hooks/purchaseInvoiceHooks.js";
import purchaseInvoicePaymentHooks from "../hooks/purchaseInvoicePaymentHooks.js";
import salesInvoicePaymentHooks from "../hooks/salesInvoicePaymentHooks.js";
import salesReturnsHooks from "../hooks/salesReturnsHooks.js";
import purchaseReturnsHooks from "../hooks/purchaseReturnsHooks.js";
import externalJobOrderHooks from "../hooks/externalJobOrderHooks.js";
import expensesHooks from "../hooks/expensesHooks.js";
import CompanyModel from "./company.model.js";
import ChequeModel from "./cheque.model.js";
import ServicePaymentModel from "./servicePayments.model.js";
import DoctorModel from "./doctors.model.js";
import ProductTypeModel from "./productTypes.model.js";
import ExternalJobOrderServiceModel from './externalJobOrderService.model.js';
import ServiceTypeModel from './serviceTypes.model.js';
import ExternalServiceInvoiceModel from './externalServiceInvoice.model.js';
import ExternalServiceInvoiceItemModel from './externalServiceInvoiceItem.model.js';
import ExternalServiceInvoiceItemTaxModel from './externalServiceInvoiceItemTax.model.js';
import JobOrderCostTransactionModel from './jobOrderCostTransaction.model.js';
import IssueVoucherReturnModel from './issueVoucherReturns.model.js';
import IssueVoucherReturnItemModel from './issueVoucherReturnItems.model.js';
import LeaveTypeModel from './leaveTypes.model.js';
import OfferKitModel from './offerKits.model.js';
import OfferKitItemModel from './offerKitItems.model.js';
import NoteModel from './note.model.js';

const sequelize = new Sequelize(env.db.name, env.db.user, env.db.pass, {
  host: env.db.host,
  port: env.db.port,
  dialect: 'mysql',
  dialectModule: mysql2,
  dialectOptions: env.db.ssl
    ? {
        ssl: {
          minVersion: 'TLSv1.2',
          rejectUnauthorized: true,
        },
        enableKeepAlive: true,
        keepAliveInitialDelay: 10000,
        connectTimeout: 20000,
      }
    : {},
  logging: false,
  pool: {
    max: env.isVercel ? 5 : 10,
    min: 0,
    acquire: 30000,
    idle: env.isVercel ? 5000 : 10000,
    evict: 1000,
  },
  retry: {
    max: 3,
    match: [
      /ECONNRESET/,
      /ETIMEDOUT/,
      /EPIPE/,
      /PROTOCOL_CONNECTION_LOST/,
      /Connection lost/i,
      /closed state/i,
      /SequelizeConnectionError/,
      /SequelizeConnectionTimedOutError/,
    ],
  },
});

// Prevent TiDB Cloud Serverless from jumping AUTO_INCREMENT IDs by +4000 on node restarts
// AND never reuse a deleted row's ID (persisted via id_sequences table)
if (env.db.ssl) {
  let seqTableReady = false;
  const ensureSeqTable = async (transaction) => {
    if (seqTableReady) return;
    await sequelize.query(
      `CREATE TABLE IF NOT EXISTS \`id_sequences\` (
        \`table_name\` VARCHAR(100) NOT NULL PRIMARY KEY,
        \`last_id\` BIGINT NOT NULL DEFAULT 0
      )`,
      { transaction }
    );
    seqTableReady = true;
  };

  const reserveSequentialIds = async (model, pkAttr, count, transaction) => {
    await ensureSeqTable(transaction);
    const rawTable = model.getTableName();
    const tableName = typeof rawTable === 'string' ? rawTable : rawTable.tableName;
    const pkField = model.rawAttributes[pkAttr]?.field || pkAttr;

    const [maxRow] = await sequelize.query(
      `SELECT COALESCE(MAX(\`${pkField}\`), 0) AS maxId FROM \`${tableName}\``,
      { transaction, type: QueryTypes.SELECT }
    );
    const [seqRow] = await sequelize.query(
      `SELECT \`last_id\` AS lastId FROM \`id_sequences\` WHERE \`table_name\` = ? FOR UPDATE`,
      { replacements: [tableName], transaction, type: QueryTypes.SELECT }
    );

    const currentMax = Math.max(Number(maxRow?.maxId || 0), Number(seqRow?.lastId || 0));
    const startId = currentMax + 1;
    const endId = currentMax + count;

    await sequelize.query(
      `INSERT INTO \`id_sequences\` (\`table_name\`, \`last_id\`) VALUES (?, ?)
       ON DUPLICATE KEY UPDATE \`last_id\` = GREATEST(\`last_id\`, VALUES(\`last_id\`))`,
      { replacements: [tableName, endId], transaction }
    );

    return startId;
  };

  sequelize.addHook('beforeCreate', async (instance, options) => {
    const model = instance.constructor;
    const pkAttr = model.primaryKeyAttribute;
    if (!pkAttr || !model.rawAttributes[pkAttr]?.autoIncrement) return;
    if (instance.getDataValue(pkAttr) != null) return;

    const nextId = await reserveSequentialIds(model, pkAttr, 1, options.transaction);
    instance.setDataValue(pkAttr, nextId);
  });

  sequelize.addHook('beforeBulkCreate', async (instances, options) => {
    if (!instances || instances.length === 0) return;
    const model = instances[0].constructor;
    const pkAttr = model.primaryKeyAttribute;
    if (!pkAttr || !model.rawAttributes[pkAttr]?.autoIncrement) return;
    const missing = instances.filter((inst) => inst.getDataValue(pkAttr) == null);
    if (missing.length === 0) return;

    let nextId = await reserveSequentialIds(model, pkAttr, missing.length, options.transaction);
    for (const inst of missing) {
      inst.setDataValue(pkAttr, nextId++);
    }
  });
}

// تعريف الموديلات
const Product = ProductModel(sequelize);
const Unit = UnitModel(sequelize);
const Country = CountryModel(sequelize);
const Governate = GovernateModel(sequelize);
const City = CityModel(sequelize);
const Warehouse = warehouseModel(sequelize);
const Account = AccountModel(sequelize);
const Party = PartyModel(sequelize);
const PartyCategory = partyCategoryModel(sequelize);
const PurchaseOrder = PurchaseOrderModel(sequelize);
const PurchaseOrderItem = PurchaseOrderItemModel(sequelize);
const PurchaseInvoice = PurchaseInvoiceModel(sequelize);
const PurchaseInvoiceItem = PurchaseInvoiceItemModel(sequelize);
const InventoryTransaction = InventoryTransactionModel(sequelize);
const ReferenceType = ReferenceTypeModel(sequelize);
const JournalEntry = JournalEntryModel(sequelize);
const JournalEntryLine = JournalEntryLineModel(sequelize);
const AccountingSetting = AccountingSettingModel(sequelize);
const PurchaseInvoicePayment = PurchaseInvoicePaymentModel(sequelize);
const SupplierCheque = SupplierChequeModel(sequelize);
const Expense = ExpenseModel(sequelize);
const Receipt = ReceiptModel(sequelize);
const BillOfMaterial = BillOfMaterialModel(sequelize);
const WarehouseTransfer = WarehouseTransferModel(sequelize);
const WarehouseTransferItem = WarehouseTransferItemModel(sequelize);
const ProductCost = ProductCostModel(sequelize);
const Process = ProcessModel(sequelize);
const ExternalJobOrder = ExternalJobOrderModel(sequelize);
const ExternalJobOrderItem = ExternalJobOrderItemModel(sequelize);
const ExternalJobOrderService = ExternalJobOrderServiceModel(sequelize);
const CurrentInventory = CurrentInventoryModel(sequelize);
const Department = DepartmentModel(sequelize);
const JobTitle = jobTitleModel(sequelize);
const Employee = employeeModel(sequelize);
const IssueVoucher = IssueVoucherModel(sequelize);
const IssueVoucherItem = IssueVoucherItemModel(sequelize);
const PurchaseReturn = PurchaseReturnModel(sequelize);
const PurchaseReturnItem = PurchaseReturnItemModel(sequelize);
const SalesReturn = SalesReturnModel(sequelize);
const SalesReturnItem = SalesReturnItemModel(sequelize);
const SalesOrder = SalesOrderModel(sequelize);
const SalesOrderItem = SalesOrderItemModel(sequelize);
const SalesInvoice = SalesInvoiceModel(sequelize);
const SalesInvoiceItem = SalesInvoiceItemModel(sequelize);
const Batches = BatchesModel(sequelize);
const InventoryTransactionBatches = InventoryTransactionBatchesModel(sequelize);
const BatchInventory = BatchInventoryModel(sequelize);
const SalesInvoicePayment = SalesInvoicePaymentModel(sequelize);
const EntryType = EntryTypeModel(sequelize);
const JobOrderCost = JobOrderCostModel(sequelize);
const Company = CompanyModel(sequelize);
const Cheque = ChequeModel(sequelize);
const ServicePayment = ServicePaymentModel(sequelize);
const Doctor = DoctorModel(sequelize);
const ProductType = ProductTypeModel(sequelize);
const ServiceType = ServiceTypeModel(sequelize);
const ExternalServiceInvoice = ExternalServiceInvoiceModel(sequelize);
const ExternalServiceInvoiceItem = ExternalServiceInvoiceItemModel(sequelize);
const ExternalServiceInvoiceItemTax = ExternalServiceInvoiceItemTaxModel(sequelize);
const JobOrderCostTransaction = JobOrderCostTransactionModel(sequelize);
const IssueVoucherReturn = IssueVoucherReturnModel(sequelize);
const IssueVoucherReturnItem = IssueVoucherReturnItemModel(sequelize);
const LeaveType = LeaveTypeModel(sequelize);
const OfferKit = OfferKitModel(sequelize);
const OfferKitItem = OfferKitItemModel(sequelize);
const Note = NoteModel(sequelize);

purchaseOrderHooks(sequelize);
purchaseInvoiceHooks(sequelize);
purchaseInvoicePaymentHooks(sequelize);
salesInvoicePaymentHooks(sequelize);
salesReturnsHooks(sequelize);
purchaseReturnsHooks(sequelize);
externalJobOrderHooks(sequelize);
expensesHooks(sequelize);


// العلاقات
// ServicePayment ↔ ExternalServiceInvoice relationship
ServicePayment.belongsTo(ExternalServiceInvoice, { foreignKey: "external_service_invoice_id", as: "invoice" });
ExternalServiceInvoice.hasMany(ServicePayment, { foreignKey: "external_service_invoice_id", as: "service_payments" });

// ServicePayment ↔ Account relationship
ServicePayment.belongsTo(Account, { foreignKey: "account_id", as: "account" });

// ServicePayment ↔ Employee relationship
ServicePayment.belongsTo(Employee, { foreignKey: "employee_id", as: "employee" });

// ServicePayment ↔ SupplierCheque (optional, if using SupplierCheque model for service payments as well or Cheque model)
// If there's a Cheque model, we can associate it here.
ServicePayment.hasMany(Cheque, { foreignKey: "service_payment_id", as: "cheques" });
Cheque.belongsTo(ServicePayment, { foreignKey: "service_payment_id", as: "service_payment" });

// Product - Unit relationship
Unit.hasMany(Product, { foreignKey: 'unit_id', as: 'products' });
Product.belongsTo(Unit, { foreignKey: 'unit_id', as: 'unit' });
Unit.hasMany(Product, { foreignKey: 'storage_unit_id', as: 'storage_products' });
Product.belongsTo(Unit, { foreignKey: 'storage_unit_id', as: 'storage_unit' });
Unit.hasMany(Product, { foreignKey: 'purchase_unit_id', as: 'purchase_products' });
Product.belongsTo(Unit, { foreignKey: 'purchase_unit_id', as: 'purchase_unit' });

// Product - ProductType relationship
ProductType.hasMany(Product, { foreignKey: 'type_id', as: 'products' });
Product.belongsTo(ProductType, { foreignKey: 'type_id', as: 'type' });
// Country - Governate relationship
Country.hasMany(Governate, { foreignKey: "country_id", as: "governates" });
Governate.belongsTo(Country, { foreignKey: "country_id", as: "country" });

//Governate - City relationship
Governate.hasMany(City, { foreignKey: "governate_id", as: "cities" });
City.belongsTo(Governate, { foreignKey: "governate_id", as: "governate" });

// City - Warehouse relationship
City.hasMany(Warehouse, { foreignKey: "city_id", as: "warehouses" });
Warehouse.belongsTo(City, { foreignKey: "city_id", as: "city" });

// Account - self relationship
Account.belongsTo(Account, { as: "parent", foreignKey: "parent_account_id" });
Account.hasMany(Account, { as: "children", foreignKey: "parent_account_id" });

// PurchaseOrder  -party relationship
Party.hasMany(PurchaseOrder, { foreignKey: "supplier_id" });
PurchaseOrder.belongsTo(Party, { foreignKey: "supplier_id" });
// PurchaseOrder - PurchaseOrderItem  relationship
PurchaseOrder.hasMany(PurchaseOrderItem, { foreignKey: "purchase_order_id", as: "items" });
PurchaseOrderItem.belongsTo(PurchaseOrder, { foreignKey: "purchase_order_id" });
// PurchaseOrderItem - Product relationship
Product.hasMany(PurchaseOrderItem, { foreignKey: "product_id" });
PurchaseOrderItem.belongsTo(Product, { foreignKey: "product_id" });

// purchaseorderitem - warehouse relationship
Warehouse.hasMany(PurchaseOrderItem, { foreignKey: "warehouse_id" });
PurchaseOrderItem.belongsTo(Warehouse, { foreignKey: "warehouse_id" });
// purchaseInvoiceitem - warehouse relationship
Warehouse.hasMany(PurchaseInvoiceItem, { foreignKey: "warehouse_id" });
PurchaseInvoiceItem.belongsTo(Warehouse, { foreignKey: "warehouse_id" });

//party - party category relationship
PartyCategory.hasMany(Party, { foreignKey: "category_id" });
Party.belongsTo(PartyCategory, { foreignKey: "category_id" });

//party - account  relationship
Account.hasMany(Party, { foreignKey: "account_id" })
Party.belongsTo(Account, { foreignKey: "account_id" })
//party - city  relationship
City.hasMany(Party, { foreignKey: "city_id", as: "parties" })
Party.belongsTo(City, { foreignKey: "city_id", as: "city" })

// PurchaseInvoice ↔ Party (supplier)
Party.hasMany(PurchaseInvoice, {
  foreignKey: "supplier_id",
  as: "invoices",
});
PurchaseInvoice.belongsTo(Party, {
  foreignKey: "supplier_id",
  as: "supplier",
});

// PurchaseInvoice ↔ PurchaseOrder
PurchaseOrder.hasMany(PurchaseInvoice, {
  foreignKey: "purchase_order_id",
  as: "invoices",
});
PurchaseInvoice.belongsTo(PurchaseOrder, {
  foreignKey: "purchase_order_id",
  as: "purchase_order",
});

// ✅ PurchaseInvoice ↔ Items
PurchaseInvoice.hasMany(PurchaseInvoiceItem, { foreignKey: "purchase_invoice_id", as: "items", });
PurchaseInvoiceItem.belongsTo(PurchaseInvoice, { foreignKey: "purchase_invoice_id", as: "invoice", });

// ✅ Product ↔ PurchaseInvoiceItem
Product.hasMany(PurchaseInvoiceItem, {
  foreignKey: "product_id",
  as: "invoice_items",
});
PurchaseInvoiceItem.belongsTo(Product, {
  foreignKey: "product_id",
  as: "product",
});

// PurchaseInvoiceItem ↔ InventoryTransaction (for batch info)
PurchaseInvoiceItem.hasMany(InventoryTransaction, {
  foreignKey: "source_id",
  constraints: false,
  scope: {
    source_type: "purchase"
  },
  as: "inventory_transactions"
});
InventoryTransaction.belongsTo(PurchaseInvoiceItem, {
  foreignKey: "source_id",
  constraints: false,
  as: "purchase_invoice_item"
});

InventoryTransaction.belongsTo(Product, {
  foreignKey: "product_id",
  as: "product",
});

InventoryTransaction.belongsTo(Warehouse, {
  foreignKey: "warehouse_id",
  as: "warehouse",
});

InventoryTransaction.belongsTo(Account, {
  foreignKey: "account_id",
  as: "account",
});
Account.hasMany(InventoryTransaction, {
  foreignKey: "account_id",
  as: "inventory_transactions",
});


JournalEntry.belongsTo(ReferenceType, {
  foreignKey: 'reference_type_id'
});
JournalEntry.belongsTo(EntryType, {
  foreignKey: 'entry_type_id',
  as: 'entry_type'
});
EntryType.hasMany(JournalEntry, {
  foreignKey: 'entry_type_id',
  as: 'journal_entries'
});
JournalEntry.hasMany(JournalEntryLine, {
  foreignKey: 'journal_entry_id',
  as: 'lines'
});

JournalEntryLine.belongsTo(Account, {
  foreignKey: 'account_id',
})
JournalEntryLine.belongsTo(JournalEntry, {
  foreignKey: 'journal_entry_id',
  as: 'journal_entry'
})


PurchaseInvoicePayment.belongsTo(PurchaseInvoice, {
  foreignKey: "purchase_invoice_id",
  as: "purchase_invoice",
});
PurchaseInvoice.hasMany(PurchaseInvoicePayment, {
  foreignKey: "purchase_invoice_id",
  as: "payments",
});
PurchaseInvoicePayment.belongsTo(Employee, { foreignKey: "employee_id", as: "employee" });
Employee.hasMany(PurchaseInvoicePayment, { foreignKey: "employee_id", as: "purchase_payments" });

PurchaseInvoicePayment.belongsTo(Account, { foreignKey: "account_id", as: "account" });
Account.hasMany(PurchaseInvoicePayment, { foreignKey: "account_id", as: "purchase_invoice_payments" });


PurchaseInvoicePayment.hasMany(SupplierCheque, {
  foreignKey: "purchase_payment_id",
  as: "cheques",
});
SupplierCheque.belongsTo(PurchaseInvoicePayment, {
  foreignKey: "purchase_payment_id",
  as: "payment",
});
// WarehouseTransfer ↔ Warehouse (من وإلى)
Warehouse.hasMany(WarehouseTransfer, {
  foreignKey: "from_warehouse_id",
  as: "transfers_from",
});
Warehouse.hasMany(WarehouseTransfer, {
  foreignKey: "to_warehouse_id",
  as: "transfers_to",
});

WarehouseTransfer.belongsTo(Warehouse, {
  foreignKey: "from_warehouse_id",
  as: "fromWarehouse",
});
WarehouseTransfer.belongsTo(Warehouse, {
  foreignKey: "to_warehouse_id",
  as: "toWarehouse",
});
WarehouseTransfer.hasMany(WarehouseTransferItem, {
  foreignKey: "transfer_id",
  as: "items",
});
WarehouseTransferItem.belongsTo(WarehouseTransfer, {
  foreignKey: "transfer_id",
  as: "transfer",
});

Product.hasMany(WarehouseTransferItem, {
  foreignKey: "product_id",
  as: "transfer_items",
});
WarehouseTransferItem.belongsTo(Product, {
  foreignKey: "product_id",
  as: "product",
});





Product.hasMany(ProductCost, {
  foreignKey: 'product_id',
  as: 'costs',
});

ProductCost.belongsTo(Product, {
  foreignKey: 'product_id',
  as: 'product',
});

ExternalJobOrder.belongsTo(Party, {
  foreignKey: 'party_id',
  as: 'party',
});

// ExternalJobOrder ↔ Product
ExternalJobOrder.belongsTo(Product, {
  foreignKey: 'product_id',
  as: 'product',
});



// ExternalJobOrder ↔ Process
ExternalJobOrder.belongsTo(Process, {
  foreignKey: 'process_id',
  as: 'process',
});

// ExternalJobOrder ↔ Warehouse
ExternalJobOrder.belongsTo(Warehouse, {
  foreignKey: 'warehouse_id',
  as: 'warehouse',
});

// ExternalJobOrder ↔ JobOrderCost
ExternalJobOrder.hasMany(JobOrderCost, {
  foreignKey: 'job_order_id',
  as: 'costs',
  onDelete: 'CASCADE',
});
JobOrderCost.belongsTo(ExternalJobOrder, {
  foreignKey: 'job_order_id',
  as: 'job_order',
});

// ExternalJobOrder ↔ ExternalJobOrderItem
ExternalJobOrder.hasMany(ExternalJobOrderItem, {
  foreignKey: 'job_order_id',
  as: 'items',
  onDelete: 'CASCADE',
});
ExternalJobOrderItem.belongsTo(ExternalJobOrder, {
  foreignKey: 'job_order_id',
  as: 'job_order',
});

ExternalJobOrderItem.belongsTo(Product, {
  foreignKey: 'product_id',
  as: 'product',
});

ExternalJobOrderItem.belongsTo(Warehouse, {
  foreignKey: 'warehouse_id',
  as: 'warehouse',
});

ExternalJobOrderItem.belongsTo(Batches, {
  foreignKey: 'batch_id',
  as: 'batch',
});

Batches.hasMany(ExternalJobOrderItem, {
  foreignKey: 'batch_id',
  as: 'job_order_items',
});
Employee.belongsTo(JobTitle, {
  foreignKey: "job_title_id",
  as: "job_title",
});

Employee.belongsTo(Department, {
  foreignKey: "department_id",
  as: "department",
});

Employee.belongsTo(Employee, { foreignKey: "parent_id", as: "parent_employee", });
Employee.hasMany(Employee, { foreignKey: "parent_id", as: "children", });

// IssueVoucher ↔ Party
Party.hasMany(IssueVoucher, {
  foreignKey: "party_id",
  as: "issue_vouchers"
});
IssueVoucher.belongsTo(Party, {
  foreignKey: "party_id",
  as: "party"
});

// IssueVoucher ↔ Employee (موظف مسؤول عن الإصدار)
Employee.hasMany(IssueVoucher, {
  foreignKey: "employee_id",
  as: "responsible_vouchers"
});
IssueVoucher.belongsTo(Employee, {
  foreignKey: "employee_id",
  as: "responsible_employee"
});

// IssueVoucher ↔ Warehouse
Warehouse.hasMany(IssueVoucher, {
  foreignKey: "warehouse_id",
  as: "issue_vouchers"
});
IssueVoucher.belongsTo(Warehouse, {
  foreignKey: "warehouse_id",
  as: "warehouse"
});

// IssueVoucher ↔ Employee (issued_by - الذي أصدر السند)
Employee.hasMany(IssueVoucher, {
  foreignKey: "issued_by",
  as: "issued_vouchers"
});
IssueVoucher.belongsTo(Employee, {
  foreignKey: "issued_by",
  as: "issuer"
});

// IssueVoucher ↔ Employee (approved_by - الذي وافق على السند)
Employee.hasMany(IssueVoucher, {
  foreignKey: "approved_by",
  as: "approved_vouchers"
});
IssueVoucher.belongsTo(Employee, {
  foreignKey: "approved_by",
  as: "approver"
});

// IssueVoucher ↔ Account
Account.hasMany(IssueVoucher, {
  foreignKey: "account_id",
  as: "issue_vouchers"
});
IssueVoucher.belongsTo(Account, {
  foreignKey: "account_id",
  as: "account"
});

// العلاقات الجديدة
// IssueVoucher ↔ IssueVoucherItem
IssueVoucher.hasMany(IssueVoucherItem, {
  foreignKey: "voucher_id",
  as: "items",
  onDelete: "CASCADE"
});
IssueVoucherItem.belongsTo(IssueVoucher, {
  foreignKey: "voucher_id",
  as: "voucher"
});

// IssueVoucherItem ↔ Product
Product.hasMany(IssueVoucherItem, {
  foreignKey: "product_id",
  as: "issue_voucher_items"
});
IssueVoucherItem.belongsTo(Product, {
  foreignKey: "product_id",
  as: "product"
});

// IssueVoucherItem ↔ InventoryTransaction (for batch info)
IssueVoucherItem.hasMany(InventoryTransaction, {
  foreignKey: "source_id",
  constraints: false,
  scope: {
    source_type: "issue_voucher"
  },
  as: "inventory_transactions"
});
InventoryTransaction.belongsTo(IssueVoucherItem, {
  foreignKey: "source_id",
  constraints: false,
  as: "issue_voucher_item"
});



// === PurchaseInvoice ↔ PurchaseReturn ===
PurchaseInvoice.hasMany(PurchaseReturn, {
  foreignKey: "purchase_invoice_id",
  as: "returns",
  onDelete: "RESTRICT"
});
PurchaseReturn.belongsTo(PurchaseInvoice, {
  foreignKey: "purchase_invoice_id",
  as: "invoice",
  onDelete: "RESTRICT"
});

PurchaseReturn.belongsTo(Party, {
  foreignKey: "supplier_id",
  as: "supplier"
});

PurchaseReturn.belongsTo(Warehouse, {
  foreignKey: "warehouse_id",
  as: "warehouse"
});

// === PurchaseReturn ↔ PurchaseReturnItem ===
PurchaseReturn.hasMany(PurchaseReturnItem, {
  foreignKey: "purchase_return_id",
  as: "items",
  onDelete: "CASCADE"
});
PurchaseReturnItem.belongsTo(PurchaseReturn, {
  foreignKey: "purchase_return_id",
  as: "purchase_return"
});

// === PurchaseReturnItem ↔ PurchaseInvoiceItem ===
PurchaseInvoiceItem.hasMany(PurchaseReturnItem, {
  foreignKey: "purchase_invoice_item_id",
  as: "return_items"
});
PurchaseReturnItem.belongsTo(PurchaseInvoiceItem, {
  foreignKey: "purchase_invoice_item_id",
  as: "invoice_item",
  onDelete: "SET NULL",
  onUpdate: "CASCADE"
});

// === PurchaseReturnItem ↔ Product ===
Product.hasMany(PurchaseReturnItem, {
  foreignKey: "product_id",
  as: "return_items"
});
PurchaseReturnItem.belongsTo(Product, {
  foreignKey: "product_id",
  as: "product"
});

// === SalesInvoice ↔ SalesReturn ===
SalesInvoice.hasMany(SalesReturn, {
  foreignKey: "sales_invoice_id",
  as: "returns",
  onDelete: "RESTRICT"
});
SalesReturn.belongsTo(SalesInvoice, {
  foreignKey: "sales_invoice_id",
  as: "invoice",
  onDelete: "RESTRICT"
});

SalesReturn.belongsTo(Party, {
  foreignKey: "party_id",
  as: "customer",
});

SalesReturn.belongsTo(Account, {
  foreignKey: "account_id",
  as: "account"
});

SalesReturn.belongsTo(Warehouse, {
  foreignKey: "warehouse_id",
  as: "warehouse"
});

SalesReturn.belongsTo(Employee, {
  foreignKey: "employee_id",
  as: "employee"
});
Employee.hasMany(SalesReturn, {
  foreignKey: "employee_id",
  as: "sales_returns"
});

// === SalesReturn ↔ SalesReturnItem ===
SalesReturn.hasMany(SalesReturnItem, {
  foreignKey: "sales_return_id",
  as: "items",
  onDelete: "CASCADE"
});
SalesReturnItem.belongsTo(SalesReturn, {
  foreignKey: "sales_return_id",
  as: "sales_return"
});

// === SalesReturnItem ↔ Product ===
Product.hasMany(SalesReturnItem, {
  foreignKey: "product_id",
  as: "sales_return_items"
});
SalesReturnItem.belongsTo(Product, {
  foreignKey: "product_id",
  as: "product"
});

// SalesReturnItem ↔ InventoryTransaction (for batch info)
SalesReturnItem.hasMany(InventoryTransaction, {
  foreignKey: "source_id",
  constraints: false,
  scope: {
    source_type: "sales_return"
  },
  as: "inventory_transactions"
});
InventoryTransaction.belongsTo(SalesReturnItem, {
  foreignKey: "source_id",
  constraints: false,
  as: "sales_return_item"
});


// === Sales Order Associations ===
SalesOrder.belongsTo(Party, { foreignKey: "party_id", as: "party" });
Party.hasMany(SalesOrder, { foreignKey: "party_id", as: "sales_orders" });

SalesOrder.belongsTo(Warehouse, { foreignKey: "warehouse_id", as: "warehouse" });
Warehouse.hasMany(SalesOrder, { foreignKey: "warehouse_id", as: "sales_orders" });

SalesOrder.belongsTo(Employee, { foreignKey: "employee_id", as: "employee" });
Employee.hasMany(SalesOrder, { foreignKey: "employee_id", as: "sales_orders" });

SalesOrder.hasMany(SalesOrderItem, { foreignKey: "sales_order_id", as: "items", onDelete: "CASCADE" });
SalesOrderItem.belongsTo(SalesOrder, { foreignKey: "sales_order_id", as: "sales_order" });

SalesOrderItem.belongsTo(Product, { foreignKey: "product_id", as: "product" });
Product.hasMany(SalesOrderItem, { foreignKey: "product_id", as: "sales_order_items" });

SalesOrderItem.belongsTo(Warehouse, { foreignKey: "warehouse_id", as: "warehouse" });
Warehouse.hasMany(SalesOrderItem, { foreignKey: "warehouse_id", as: "sales_order_items" });

// === Sales Invoice Associations ===
SalesInvoice.belongsTo(Party, { foreignKey: "party_id", as: "party" });
Party.hasMany(SalesInvoice, { foreignKey: "party_id", as: "sales_invoices" });

SalesInvoice.belongsTo(Warehouse, { foreignKey: "warehouse_id", as: "warehouse" });
Warehouse.hasMany(SalesInvoice, { foreignKey: "warehouse_id", as: "sales_invoices" });

SalesInvoice.belongsTo(Employee, { foreignKey: "employee_id", as: "employee" });
Employee.hasMany(SalesInvoice, { foreignKey: "employee_id", as: "sales_invoices" });

SalesInvoice.belongsTo(Employee, { foreignKey: "distributor_employee_id", as: "distributor_employee" });
Employee.hasMany(SalesInvoice, { foreignKey: "distributor_employee_id", as: "distributed_sales_invoices" });

SalesInvoice.belongsTo(SalesOrder, { foreignKey: "sales_order_id", as: "sales_order" });
SalesOrder.hasMany(SalesInvoice, { foreignKey: "sales_order_id", as: "invoices" });

SalesInvoice.belongsTo(Account, { foreignKey: "account_id", as: "account" });
Account.hasMany(SalesInvoice, { foreignKey: "account_id", as: "sales_invoices" });

SalesInvoice.hasMany(SalesInvoiceItem, { foreignKey: "sales_invoice_id", as: "items", onDelete: "CASCADE" });
SalesInvoiceItem.belongsTo(SalesInvoice, { foreignKey: "sales_invoice_id", as: "sales_invoice" });

SalesInvoiceItem.belongsTo(Product, { foreignKey: "product_id", as: "product" });
Product.hasMany(SalesInvoiceItem, { foreignKey: "product_id", as: "sales_invoice_items" });

// SalesInvoiceItem ↔ Warehouse
SalesInvoiceItem.belongsTo(Warehouse, { foreignKey: "warehouse_id", as: "warehouse" });
Warehouse.hasMany(SalesInvoiceItem, { foreignKey: "warehouse_id", as: "sales_invoice_items" });

// SalesInvoiceItem ↔ InventoryTransaction (for batch info)
SalesInvoiceItem.hasMany(InventoryTransaction, {
  foreignKey: "source_id",
  constraints: false,
  scope: {
    source_type: "sales_invoice"
  },
  as: "inventory_transactions"
});
InventoryTransaction.belongsTo(SalesInvoiceItem, {
  foreignKey: "source_id",
  constraints: false,
  as: "sales_invoice_item"
});

// SalesInvoicePayment Associations
SalesInvoicePayment.belongsTo(SalesInvoice, { foreignKey: "sales_invoice_id", as: "sales_invoice" });
SalesInvoice.hasMany(SalesInvoicePayment, { foreignKey: "sales_invoice_id", as: "payments" });

SalesInvoicePayment.belongsTo(Account, { foreignKey: "account_id", as: "account" });
Account.hasMany(SalesInvoicePayment, { foreignKey: "account_id", as: "sales_invoice_payments" });
SalesInvoicePayment.belongsTo(Employee, { foreignKey: "employee_id", as: "employee" });
Employee.hasMany(SalesInvoicePayment, { foreignKey: "employee_id", as: "sales_payments" });

// Batches Associations
Product.hasMany(Batches, { foreignKey: "product_id", as: "batches" });
Batches.belongsTo(Product, { foreignKey: "product_id", as: "product" });

// Inventory Transaction Batches Associations
InventoryTransaction.hasMany(InventoryTransactionBatches, { foreignKey: "inventory_transaction_id", as: "transaction_batches" });
InventoryTransactionBatches.belongsTo(InventoryTransaction, { foreignKey: "inventory_transaction_id", as: "transaction" });

Batches.hasMany(InventoryTransactionBatches, { foreignKey: "batch_id", as: "transaction_batches" });
InventoryTransactionBatches.belongsTo(Batches, { foreignKey: "batch_id", as: "batch" });

// Current Inventory Associations
CurrentInventory.belongsTo(Product, { foreignKey: "product_id", as: "product" });
Product.hasMany(CurrentInventory, { foreignKey: "product_id", as: "current_inventory" });
CurrentInventory.belongsTo(Warehouse, { foreignKey: "warehouse_id", as: "warehouse" });

// Batch Inventory Associations
BatchInventory.belongsTo(Batches, { foreignKey: "batch_id", as: "batch" });
BatchInventory.belongsTo(Warehouse, { foreignKey: "warehouse_id", as: "warehouse" });
Batches.hasMany(BatchInventory, { foreignKey: "batch_id", as: "batch_inventories" });
Warehouse.hasMany(BatchInventory, { foreignKey: "warehouse_id", as: "batch_inventories" });

// BillOfMaterial Associations
BillOfMaterial.belongsTo(Product, { foreignKey: "product_id", as: "product" });
BillOfMaterial.belongsTo(Product, { foreignKey: "material_id", as: "material" });
Product.hasMany(BillOfMaterial, { foreignKey: "product_id", as: "bill_of_materials" });
Product.hasMany(BillOfMaterial, { foreignKey: "material_id", as: "material_usages" });



// Expense Associations
Expense.belongsTo(Account, { as: 'debitAccount', foreignKey: 'debit_account_id' });
Expense.belongsTo(Account, { as: 'creditAccount', foreignKey: 'credit_account_id' });
Expense.belongsTo(City, { foreignKey: 'city_id', as: 'city' });
Expense.belongsTo(Employee, { foreignKey: 'employee_id', as: 'employee' });
Expense.belongsTo(Party, { foreignKey: 'party_id', as: 'party' });
Expense.belongsTo(Doctor, { foreignKey: 'doctor_id', as: 'doctor' });

Account.hasMany(Expense, { foreignKey: 'debit_account_id', as: 'debitExpenses' });
Account.hasMany(Expense, { foreignKey: 'credit_account_id', as: 'creditExpenses' });
City.hasMany(Expense, { foreignKey: 'city_id', as: 'expenses' });
Employee.hasMany(Expense, { foreignKey: 'employee_id', as: 'expenses' });
Party.hasMany(Expense, { foreignKey: 'party_id', as: 'partyExpenses' });
Doctor.hasMany(Expense, { foreignKey: 'doctor_id', as: 'expenses' });

// Receipt Associations
Receipt.belongsTo(Account, { as: 'debitAccount', foreignKey: 'debit_account_id' });
Receipt.belongsTo(Account, { as: 'creditAccount', foreignKey: 'credit_account_id' });
Receipt.belongsTo(City, { foreignKey: 'city_id', as: 'city' });
Receipt.belongsTo(Employee, { foreignKey: 'employee_id', as: 'employee' });
Receipt.belongsTo(Party, { foreignKey: 'party_id', as: 'party' });

Account.hasMany(Receipt, { foreignKey: 'debit_account_id', as: 'debitReceipts' });
Account.hasMany(Receipt, { foreignKey: 'credit_account_id', as: 'creditReceipts' });
City.hasMany(Receipt, { foreignKey: 'city_id', as: 'receipts' });
Employee.hasMany(Receipt, { foreignKey: 'employee_id', as: 'receipts' });
Party.hasMany(Receipt, { foreignKey: 'party_id', as: 'partyReceipts' });

// Company Associations
City.hasMany(Company, { foreignKey: "city_id", as: "companies" });
Company.belongsTo(City, { foreignKey: "city_id", as: "city" });

// Cheque Associations
Cheque.belongsTo(Account, { foreignKey: "account_id", as: "account" });
Cheque.belongsTo(SalesInvoicePayment, { foreignKey: "sales_payment_id", as: "sales_payment" });
Cheque.belongsTo(PurchaseInvoicePayment, { foreignKey: "purchase_payment_id", as: "purchase_payment" });

SalesInvoicePayment.hasOne(Cheque, { foreignKey: "sales_payment_id", as: "cheque" });
PurchaseInvoicePayment.hasOne(Cheque, { foreignKey: "purchase_payment_id", as: "cheque" });

// Service Payment Associations (moved to top of file, lines ~163-176)

// External Job Order Service Associations
ExternalJobOrderService.belongsTo(ExternalJobOrder, { foreignKey: "job_order_id", as: "job_order" });
ExternalJobOrder.hasMany(ExternalJobOrderService, { foreignKey: "job_order_id", as: "services" });

ExternalJobOrderService.belongsTo(Party, { foreignKey: "party_id", as: "party" });
Party.hasMany(ExternalJobOrderService, { foreignKey: "party_id", as: "job_order_services" });

// Doctor Associations
Doctor.belongsTo(City, { foreignKey: "city_id", as: "city" });
City.hasMany(Doctor, { foreignKey: "city_id", as: "doctors" });

IssueVoucher.belongsTo(Doctor, { foreignKey: 'doctor_id', as: 'doctor' });
Doctor.hasMany(IssueVoucher, { foreignKey: 'doctor_id', as: 'issue_vouchers' });

// === Service Type Associations ===
ServiceType.belongsTo(Account, { foreignKey: 'account_id', as: 'account' });
Account.hasMany(ServiceType, { foreignKey: 'account_id', as: 'service_types' });

// === External Service Invoice Associations ===
ExternalServiceInvoice.belongsTo(ExternalJobOrder, { foreignKey: 'job_order_id', as: 'job_order' });
ExternalJobOrder.hasMany(ExternalServiceInvoice, { foreignKey: 'job_order_id', as: 'service_invoices' });

ExternalServiceInvoice.belongsTo(Party, { foreignKey: 'party_id', as: 'party' });
Party.hasMany(ExternalServiceInvoice, { foreignKey: 'party_id', as: 'service_invoices' });

ExternalServiceInvoice.belongsTo(JournalEntry, { foreignKey: 'journal_entry_id', as: 'journal_entry' });
JournalEntry.hasMany(ExternalServiceInvoice, { foreignKey: 'journal_entry_id', as: 'service_invoices' });

ExternalServiceInvoice.hasMany(ExternalServiceInvoiceItem, { foreignKey: 'invoice_id', as: 'items', onDelete: 'CASCADE' });
ExternalServiceInvoiceItem.belongsTo(ExternalServiceInvoice, { foreignKey: 'invoice_id', as: 'invoice' });

// === External Service Invoice Item Associations ===
ExternalServiceInvoiceItem.belongsTo(ServiceType, { foreignKey: 'service_type_id', as: 'service_type' });
ServiceType.hasMany(ExternalServiceInvoiceItem, { foreignKey: 'service_type_id', as: 'invoice_items' });

ExternalServiceInvoiceItem.hasMany(ExternalServiceInvoiceItemTax, { foreignKey: 'invoice_item_id', as: 'taxes', onDelete: 'CASCADE' });
ExternalServiceInvoiceItemTax.belongsTo(ExternalServiceInvoiceItem, { foreignKey: 'invoice_item_id', as: 'invoice_item' });

// === Job Order Cost Transaction Associations ===
JobOrderCostTransaction.belongsTo(ExternalJobOrder, { foreignKey: 'job_order_id', as: 'job_order' });
ExternalJobOrder.hasMany(JobOrderCostTransaction, { foreignKey: 'job_order_id', as: 'cost_transactions' });

JobOrderCostTransaction.belongsTo(ExternalServiceInvoice, { foreignKey: 'invoice_id', as: 'invoice' });
ExternalServiceInvoice.hasMany(JobOrderCostTransaction, { foreignKey: 'invoice_id', as: 'cost_transactions' });

// === IssueVoucherReturn Associations ===
// IssueVoucherReturn ↔ IssueVoucher
IssueVoucher.hasMany(IssueVoucherReturn, {
  foreignKey: "issue_voucher_id",
  as: "returns",
  onDelete: "RESTRICT"
});
IssueVoucherReturn.belongsTo(IssueVoucher, {
  foreignKey: "issue_voucher_id",
  as: "issue_voucher"
});

// IssueVoucherReturn ↔ Warehouse
Warehouse.hasMany(IssueVoucherReturn, {
  foreignKey: "warehouse_id",
  as: "issue_voucher_returns"
});
IssueVoucherReturn.belongsTo(Warehouse, {
  foreignKey: "warehouse_id",
  as: "warehouse"
});

// IssueVoucherReturn ↔ Employee
Employee.hasMany(IssueVoucherReturn, {
  foreignKey: "employee_id",
  as: "voucher_returns"
});
IssueVoucherReturn.belongsTo(Employee, {
  foreignKey: "employee_id",
  as: "employee"
});

// IssueVoucherReturn ↔ Employee (approved_by)
Employee.hasMany(IssueVoucherReturn, {
  foreignKey: "approved_by",
  as: "approved_voucher_returns"
});
IssueVoucherReturn.belongsTo(Employee, {
  foreignKey: "approved_by",
  as: "approver"
});

// === IssueVoucherReturnItem Associations ===
// IssueVoucherReturn ↔ IssueVoucherReturnItem
IssueVoucherReturn.hasMany(IssueVoucherReturnItem, {
  foreignKey: "return_id",
  as: "items",
  onDelete: "CASCADE"
});
IssueVoucherReturnItem.belongsTo(IssueVoucherReturn, {
  foreignKey: "return_id",
  as: "return"
});

// IssueVoucherReturnItem ↔ Product
Product.hasMany(IssueVoucherReturnItem, {
  foreignKey: "product_id",
  as: "issue_voucher_return_items"
});
IssueVoucherReturnItem.belongsTo(Product, {
  foreignKey: "product_id",
  as: "product"
});

// === Offer Kit Associations ===
OfferKit.hasMany(OfferKitItem, { foreignKey: 'offer_kit_id', as: 'items', onDelete: 'CASCADE' });
OfferKitItem.belongsTo(OfferKit, { foreignKey: 'offer_kit_id', as: 'offer_kit' });

OfferKitItem.belongsTo(Product, { foreignKey: 'product_id', as: 'product' });
Product.hasMany(OfferKitItem, { foreignKey: 'product_id', as: 'offer_kit_items' });

export {
  sequelize,
  Company,
  Product,
  Unit,
  Country,
  Governate,
  City,
  Warehouse,
  Account,
  PurchaseOrder,
  PurchaseOrderItem,
  Party,
  PartyCategory,
  PurchaseInvoice,
  PurchaseInvoiceItem,
  InventoryTransaction,
  JournalEntry,
  JournalEntryLine,
  ReferenceType,
  AccountingSetting,
  PurchaseInvoicePayment,
  SupplierCheque,
  Expense,
  Receipt,
  BillOfMaterial,
  WarehouseTransfer,
  WarehouseTransferItem,
  ProductCost,
  Process,
  ExternalJobOrder,
  ExternalJobOrderItem,
  CurrentInventory,
  Department,
  JobTitle,
  Employee,
  IssueVoucher,
  IssueVoucherItem,
  PurchaseReturn,
  PurchaseReturnItem,
  SalesReturn,
  SalesReturnItem,
  SalesOrder,
  SalesOrderItem,
  SalesInvoice,
  SalesInvoiceItem,
  Batches,
  InventoryTransactionBatches,
  BatchInventory,
  SalesInvoicePayment,
  EntryType,
  JobOrderCost,
  Cheque,
  ServicePayment,
  Doctor,
  ProductType,
  ExternalJobOrderService,
  ServiceType,
  ExternalServiceInvoice,
  ExternalServiceInvoiceItem,
  ExternalServiceInvoiceItemTax,
  JobOrderCostTransaction,



  IssueVoucherReturn,
  IssueVoucherReturnItem,
  LeaveType,
  OfferKit,
  OfferKitItem,
  Note,
};
