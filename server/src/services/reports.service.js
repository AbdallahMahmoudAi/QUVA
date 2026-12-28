import {
    SalesInvoice,
    SalesInvoiceItem,
    SalesInvoicePayment,
    SalesReturn,
    SalesReturnItem,
    PurchaseInvoice,
    PurchaseInvoiceItem,
    Expense,
    ExternalJobOrder,
    Product,
    Unit,
    CurrentInventory,
    InventoryTransaction,
    InventoryTransactionBatches,
    Party,
    Employee,
    Warehouse,
    City,
    Governate,
    IssueVoucher,
    IssueVoucherItem,
    IssueVoucherReturn,
    IssueVoucherReturnItem,
    Account,
    JournalEntry,
    JournalEntryLine,
    Doctor,
    sequelize
} from '../models/index.js';
import _sequelizePkg from 'sequelize';
const { Op } = _sequelizePkg;
import ENTRY_TYPES from '../constants/entryTypes.js';

const getDashboardSummary = async (startDate, endDate) => {
    const dateFilter = {};
    if (startDate && endDate) {
        dateFilter.date = { [Op.between]: [startDate, endDate] };
    } else if (startDate) {
        dateFilter.date = { [Op.gte]: startDate };
    } else if (endDate) {
        dateFilter.date = { [Op.lte]: endDate };
    }

    console.log('Service: getDashboardSummary', { startDate, endDate, dateFilter });

    // Sales Total
    const totalSales = await SalesInvoice.sum('total_amount', {
        where: {
            ...(startDate || endDate ? { invoice_date: dateFilter.date } : {}),
            invoice_type: 'normal',
            invoice_status: { [Op.notIn]: ['cancelled', 'draft'] }
        }
    }) || 0;

    // Purchases Total
    const totalPurchases = await PurchaseInvoice.sum('total_amount', {
        where: startDate || endDate ? { invoice_date: dateFilter.date } : {}
    }) || 0;

    // Expenses Total
    const totalExpenses = await Expense.sum('amount', {
        where: startDate || endDate ? { expense_date: dateFilter.date } : {}
    }) || 0;

    const netProfit = totalSales - totalPurchases - totalExpenses;

    return {
        totalSales,
        totalPurchases,
        totalExpenses,
        netProfit
    };
};

const getTopSellingProducts = async (startDate, endDate, limit = 5) => {
    const dateFilter = {};
    if (startDate && endDate) {
        dateFilter.invoice_date = { [Op.between]: [startDate, endDate] };
    }

    const topProducts = await SalesInvoiceItem.findAll({
        attributes: [
            'product_id',
            [sequelize.fn('SUM', sequelize.col('sales_invoice_items.quantity')), 'total_quantity'],
            [sequelize.literal('SUM((sales_invoice_items.quantity * sales_invoice_items.price) - sales_invoice_items.discount + sales_invoice_items.tax_amount + sales_invoice_items.vat_amount)'), 'total_revenue']
        ],
        include: [
            {
                model: SalesInvoice,
                as: 'sales_invoice',
                attributes: [],
                where: {
                    ...(startDate || endDate ? dateFilter : {}),
                    invoice_type: 'normal',
                    invoice_status: { [Op.notIn]: ['cancelled', 'draft'] }
                }
            },
            {
                model: Product,
                as: 'product',
                attributes: ['name']
            }
        ],
        group: ['product_id', sequelize.col('product.id'), sequelize.col('product.name')],
        order: [[sequelize.literal('total_revenue'), 'DESC']],
        limit
    });

    return topProducts;
};

const getLowStockItems = async (threshold = 10) => {
    const lowStockItems = await CurrentInventory.findAll({
        attributes: [
            'product_id',
            [sequelize.fn('SUM', sequelize.col('quantity')), 'total_balance']
        ],
        include: [
            {
                model: Product,
                as: 'product',
                attributes: ['name', 'price']
            }
        ],
        group: ['product_id', sequelize.col('product.id'), sequelize.col('product.name'), sequelize.col('product.price')],
        having: sequelize.where(sequelize.fn('SUM', sequelize.col('quantity')), '<', threshold),
        order: [[sequelize.literal('total_balance'), 'ASC']],
        limit: 20
    });

    return lowStockItems;
};

// ============ NEW REPORTS ============

/**
 * Sales Report - Detailed
 */
/**
 * Helper to get the top-most parent account name
 */
const getTopParentName = (account) => {
    if (!account) return '-';
    let current = account;
    // Follow the chain as deep as we've fetched (4 levels)
    while (current.parent) {
        current = current.parent;
    }
    return current.name;
};

const getSalesReport = async (startDate, endDate) => {
    const dateFilter = {};
    if (startDate && endDate) {
        dateFilter.invoice_date = { [Op.between]: [startDate, endDate] };
    } else if (startDate) {
        dateFilter.invoice_date = { [Op.gte]: startDate };
    } else if (endDate) {
        dateFilter.invoice_date = { [Op.lte]: endDate };
    }
    dateFilter.invoice_type = 'normal';
    dateFilter.invoice_status = { [Op.notIn]: ['cancelled', 'draft'] };

    const sales = await SalesInvoice.findAll({
        where: dateFilter,
        include: [
            {
                model: Party,
                as: 'party',
                attributes: ['id', 'name'],
                include: [{
                    model: City,
                    as: 'city',
                    attributes: ['name'],
                    include: [{
                        model: Governate,
                        as: 'governate',
                        attributes: ['name']
                    }]
                }]
            },
            {
                model: Employee,
                as: 'employee',
                attributes: ['id', 'name'],
                required: false
            },
            {
                model: Employee,
                as: 'distributor_employee',
                attributes: ['id', 'name'],
                required: false
            },
            {
                model: Warehouse,
                as: 'warehouse',
                attributes: ['id', 'name'],
                required: false
            },
            {
                model: SalesInvoiceItem,
                as: 'items',
                include: [
                    {
                        model: Product,
                        as: 'product',
                        attributes: ['name', 'cost_price']
                    },
                    {
                        model: InventoryTransaction,
                        as: 'inventory_transactions',
                        required: false,
                        include: [{
                            model: InventoryTransactionBatches,
                            as: 'transaction_batches',
                            required: false
                        }]
                    }
                ]
            }
        ],
        order: [['invoice_date', 'ASC']]
    });

    // --- Fetch Sales Returns ---
    const returnDateFilter = {};
    if (startDate && endDate) {
        returnDateFilter.return_date = { [Op.between]: [startDate, endDate] };
    } else if (startDate) {
        returnDateFilter.return_date = { [Op.gte]: startDate };
    } else if (endDate) {
        returnDateFilter.return_date = { [Op.lte]: endDate };
    }

    returnDateFilter.status = { [Op.ne]: 'cancelled' };
    
    const returns = await SalesReturn.findAll({
        where: returnDateFilter,
        include: [
            {
                model: SalesReturnItem,
                as: 'items',
                include: [
                    { model: Product, as: 'product', attributes: ['name', 'cost_price'] },
                    {
                        model: InventoryTransaction,
                        as: 'inventory_transactions',
                        required: false,
                        include: [{
                            model: InventoryTransactionBatches,
                            as: 'transaction_batches',
                            required: false
                        }]
                    }
                ]
            },
            {
                model: Employee,
                as: 'employee',
                attributes: ['id', 'name']
            },
            {
                model: Party,
                as: 'customer',
                attributes: ['id', 'name'],
                include: [{
                    model: City,
                    as: 'city',
                    attributes: ['name'],
                    include: [{
                        model: Governate,
                        as: 'governate',
                        attributes: ['name']
                    }]
                }]
            },
            {
                model: SalesInvoice,
                as: 'invoice',
                attributes: ['id', 'invoice_number', 'distributor_employee_id'],
                include: [
                    {
                        model: Employee,
                        as: 'distributor_employee',
                        attributes: ['id', 'name']
                    },
                    {
                        model: SalesInvoiceItem,
                        as: 'items'
                    }
                ]
            }
        ]
    });

    // Calculate Return Totals
    const totalReturnsCash = returns.filter(r => r.return_type === 'cash').reduce((sum, r) => sum + parseFloat(r.total_amount || 0), 0);
    const totalReturnsCredit = returns.filter(r => r.return_type !== 'cash').reduce((sum, r) => sum + parseFloat(r.total_amount || 0), 0);
    const totalReturns = totalReturnsCash + totalReturnsCredit;
    const totalReturnsTax = returns.reduce((sum, r) => sum + parseFloat(r.tax_amount || 0), 0);

    // Calculate summary
    const totalSales = sales.reduce((sum, inv) => sum + parseFloat(inv.total_amount || 0), 0);
    const totalTax = sales.reduce((sum, inv) => sum + parseFloat(inv.tax_amount || 0) + parseFloat(inv.vat_amount || 0), 0);
    const totalVat = sales.reduce((sum, inv) => sum + parseFloat(inv.vat_amount || 0), 0);
    const totalDiscount = sales.reduce((sum, inv) => sum + parseFloat(inv.discount_amount || 0), 0);

    const summary = {
        total_invoices: sales.length,
        total_sales: totalSales,
        total_returns: totalReturns,
        total_returns_cash: totalReturnsCash,
        total_returns_credit: totalReturnsCredit,
        net_sales: totalSales - totalReturns,
        total_tax: totalTax - totalReturnsTax,
        total_vat: totalVat,
        total_discount: totalDiscount
    };

    // Grouping stats
    const chartData = {};
    const employeeData = {};
    const employeeProductStats = {};
    const distributorData = {};
    const distributorProductStats = {};
    const customerProductStats = {};
    const regionData = {};
    const productStats = {};
    const regionProductStats = {};

    // Process Sales
    sales.forEach(sale => {
        const total = parseFloat(sale.total_amount || 0);
        const month = sale.invoice_date?.substring(0, 7) || 'Unknown';

        if (!chartData[month]) chartData[month] = 0;
        chartData[month] += total;

        const empName = sale.employee?.name || 'غير محدد';
        if (!employeeData[empName]) employeeData[empName] = 0;
        employeeData[empName] += total;

        const distName = sale.distributor_employee?.name || 'غير محدد';
        if (!distributorData[distName]) distributorData[distName] = 0;
        distributorData[distName] += total;

        let regionName = 'غير محدد';
        if (sale.party?.city?.governate?.name) regionName = sale.party.city.governate.name;
        else if (sale.party?.city?.name) regionName = sale.party.city.name;

        if (!regionData[regionName]) regionData[regionName] = 0;
        regionData[regionName] += total;

        // Additional Discount Ratio
        const invSubtotal = parseFloat(sale.subtotal || 0);
        const invAddDisc = parseFloat(sale.additional_discount || 0);
        const addDiscRatio = invSubtotal > 0 ? (invAddDisc / invSubtotal) : 0;

        if (sale.items && sale.items.length > 0) {
            sale.items.forEach(item => {
                const productId = item.product_id;
                const productName = item.product?.name || `Product ${productId}`;
                const qty = parseFloat(item.quantity || 0);
                const bonus = parseInt(item.bonus || 0);
                
                // Net Revenue = (Qty * Price) - Item Discount - Prorated Invoice Discount
                const itemBase = (qty * parseFloat(item.price || 0)) - parseFloat(item.discount || 0);
                const proratedDisc = itemBase * addDiscRatio;
                const netRevenue = itemBase - proratedDisc;

                if (!productStats[productId]) {
                    productStats[productId] = { product: productName, quantity: 0, bonus: 0, revenue: 0, cost: 0 };
                }
                productStats[productId].quantity += qty;
                productStats[productId].bonus += bonus;
                productStats[productId].revenue += netRevenue;

                // Cost logic
                let itemCost = 0;
                let hasBatches = false;
                if (item.inventory_transactions && item.inventory_transactions.length > 0) {
                    item.inventory_transactions.forEach(trx => {
                        if (trx.transaction_batches && trx.transaction_batches.length > 0) {
                            hasBatches = true;
                            trx.transaction_batches.forEach(batch => {
                                itemCost += parseFloat(batch.quantity || 0) * parseFloat(batch.cost_per_unit || 0);
                            });
                        }
                    });
                }
                if (!hasBatches) {
                    itemCost = qty * parseFloat(item.product?.cost_price || 0);
                }
                productStats[productId].cost += itemCost;

                // COGS by Region and Product
                const rpKey = `${regionName}_${productId}`;
                if (!regionProductStats[rpKey]) {
                    regionProductStats[rpKey] = { region: regionName, product: productName, quantity: 0, bonus: 0, revenue: 0, cost: 0 };
                }
                regionProductStats[rpKey].quantity += qty;
                regionProductStats[rpKey].bonus += bonus;
                regionProductStats[rpKey].revenue += netRevenue;
                regionProductStats[rpKey].cost += itemCost;

                // Salesman Analysis
                const epKey = `${empName}_${productId}`;
                if (!employeeProductStats[epKey]) {
                    employeeProductStats[epKey] = { employee: empName, product: productName, quantity: 0, revenue: 0 };
                }
                employeeProductStats[epKey].quantity += qty;
                employeeProductStats[epKey].revenue += netRevenue;

                // Distributor Analysis
                const dpKey = `${distName}_${productId}`;
                if (!distributorProductStats[dpKey]) {
                    distributorProductStats[dpKey] = { distributor: distName, product: productName, quantity: 0, revenue: 0 };
                }
                distributorProductStats[dpKey].quantity += qty;
                distributorProductStats[dpKey].revenue += netRevenue;

                // Customer Product Stats
                const customerName = sale.party?.name || 'غير محدد';
                const cpKey = `${customerName}_${productId}`;
                if (!customerProductStats[cpKey]) {
                    customerProductStats[cpKey] = { customer: customerName, product: productName, quantity: 0, revenue: 0 };
                }
                customerProductStats[cpKey].quantity += qty;
                customerProductStats[cpKey].revenue += netRevenue;
            });
        }
    });

    // Process Returns
    returns.forEach(ret => {
        const total = parseFloat(ret.total_amount || 0);
        const month = ret.return_date?.substring(0, 7) || 'Unknown';

        if (!chartData[month]) chartData[month] = 0;
        chartData[month] -= total;

        const empName = ret.employee?.name || 'غير محدد';
        if (!employeeData[empName]) employeeData[empName] = 0;
        employeeData[empName] -= total;

        const distName = ret.invoice?.distributor_employee?.name || 'غير محدد';
        if (!distributorData[distName]) distributorData[distName] = 0;
        distributorData[distName] -= total;

        let regionName = 'غير محدد';
        if (ret.customer?.city?.governate?.name) regionName = ret.customer.city.governate.name;
        else if (ret.customer?.city?.name) regionName = ret.customer.city.name;

        if (!regionData[regionName]) regionData[regionName] = 0;
        regionData[regionName] -= total;

        if (ret.items && ret.items.length > 0) {
            ret.items.forEach(item => {
                const productId = item.product_id;
                const productName = item.product?.name || `Product ${productId}`;
                let retQty = parseFloat(item.quantity || 0);
                let retBonus = parseFloat(item.bonus || 0);

                if (retBonus === 0 && ret.invoice && ret.invoice.items) {
                    const origItem = ret.invoice.items.find(i => i.product_id === productId);
                    if (origItem) {
                        const origQty = parseFloat(origItem.quantity || 0);
                        const origBonus = parseFloat(origItem.bonus || 0);
                        const origTotal = origQty + origBonus;
                        if (origTotal > 0 && origBonus > 0 && retQty === origTotal) {
                            retBonus = (retQty * origBonus) / origTotal;
                            retQty = retQty - retBonus;
                        }
                    }
                }
                
                // For returns, we'll assume net revenue is what was paid
                // Since returns table has total_amount and tax_amount, we can estimate net ratio
                const retTotal = parseFloat(ret.total_amount || 0);
                const retTax = parseFloat(ret.tax_amount || 0);
                const netRatio = retTotal > 0 ? ((retTotal - retTax) / retTotal) : 1;
                
                const itemGross = retQty * parseFloat(item.price || 0);
                const netRevenue = itemGross * netRatio;

                if (!productStats[productId]) {
                    productStats[productId] = { product: productName, quantity: 0, bonus: 0, revenue: 0, cost: 0 };
                }
                productStats[productId].quantity -= retQty;
                productStats[productId].bonus -= retBonus;
                productStats[productId].revenue -= netRevenue;

                // Cost deduction logic
                let returnItemCost = 0;
                let hasBatches = false;
                if (item.inventory_transactions && item.inventory_transactions.length > 0) {
                    item.inventory_transactions.forEach(trx => {
                        if (trx.transaction_batches && trx.transaction_batches.length > 0) {
                            hasBatches = true;
                            trx.transaction_batches.forEach(batch => {
                                returnItemCost += parseFloat(batch.quantity || 0) * parseFloat(batch.cost_per_unit || 0);
                            });
                        }
                    });
                }
                if (!hasBatches) {
                    returnItemCost = totalRetQty * parseFloat(item.product?.cost_price || 0);
                }
                productStats[productId].cost -= returnItemCost;

                // Deduct from COGS by Region and Product
                const rpKey = `${regionName}_${productId}`;
                if (!regionProductStats[rpKey]) {
                    regionProductStats[rpKey] = { region: regionName, product: productName, quantity: 0, bonus: 0, revenue: 0, cost: 0 };
                }
                regionProductStats[rpKey].quantity -= retQty;
                regionProductStats[rpKey].bonus -= retBonus;
                regionProductStats[rpKey].revenue -= netRevenue;
                regionProductStats[rpKey].cost -= returnItemCost;

                const epKey = `${empName}_${productId}`;
                if (!employeeProductStats[epKey]) {
                    employeeProductStats[epKey] = { employee: empName, product: productName, quantity: 0, revenue: 0 };
                }
                employeeProductStats[epKey].quantity -= retQty;
                employeeProductStats[epKey].revenue -= netRevenue;

                const dpKey = `${distName}_${productId}`;
                if (!distributorProductStats[dpKey]) {
                    distributorProductStats[dpKey] = { distributor: distName, product: productName, quantity: 0, revenue: 0 };
                }
                distributorProductStats[dpKey].quantity -= retQty;
                distributorProductStats[dpKey].revenue -= netRevenue;

                // Deduct from Customer Product Stats
                const customerName = ret.customer?.name || 'غير محدد';
                const cpKey = `${customerName}_${productId}`;
                if (!customerProductStats[cpKey]) {
                    customerProductStats[cpKey] = { customer: customerName, product: productName, quantity: 0, revenue: 0 };
                }
                customerProductStats[cpKey].quantity -= retQty;
                customerProductStats[cpKey].revenue -= netRevenue;
            });
        }
    });

    const chartArray = Object.keys(chartData).sort().map(month => ({
        month,
        amount: chartData[month]
    }));

    const salesByEmployee = Object.keys(employeeData).map(name => ({
        name,
        value: employeeData[name]
    })).sort((a, b) => b.value - a.value);

    const salesByRegion = Object.keys(regionData).map(name => ({
        name,
        value: regionData[name]
    })).sort((a, b) => b.value - a.value);

    const salesByProduct = Object.values(productStats).map(stat => ({
        ...stat,
        profit: stat.revenue - stat.cost,
        margin: stat.revenue > 0 ? ((stat.revenue - stat.cost) / stat.revenue) * 100 : 0
    })).sort((a, b) => b.revenue - a.revenue);

    const salesByEmployeeProduct = Object.values(employeeProductStats)
        .sort((a, b) => a.employee.localeCompare(b.employee) || b.revenue - a.revenue);

    const salesByDistributorProduct = Object.values(distributorProductStats)
        .sort((a, b) => a.distributor.localeCompare(b.distributor) || b.revenue - a.revenue);

    const salesByDistributor = Object.keys(distributorData).map(name => ({
        name,
        value: distributorData[name]
    })).sort((a, b) => b.value - a.value);

    const salesByCustomerProduct = Object.values(customerProductStats)
        .sort((a, b) => a.customer.localeCompare(b.customer) || b.revenue - a.revenue);

    const cogsByRegionProduct = Object.values(regionProductStats).map(stat => ({
        ...stat,
        profit: stat.revenue - stat.cost,
        margin: stat.revenue > 0 ? ((stat.revenue - stat.cost) / stat.revenue) * 100 : 0
    })).sort((a, b) => a.region.localeCompare(b.region) || b.cost - a.cost);

    return {
        data: sales,
        returns: returns,
        summary,
        chartData: chartArray,
        salesByEmployee,
        salesByDistributor,
        salesByRegion,
        salesByProduct,
        salesByEmployeeProduct,
        salesByDistributorProduct,
        salesByCustomerProduct,
        cogsByRegionProduct
    };
};


/**
 * Purchases Report - Detailed
 */
const getPurchasesReport = async (startDate, endDate) => {
    const dateFilter = {};
    if (startDate && endDate) {
        dateFilter.invoice_date = { [Op.between]: [startDate, endDate] };
    } else if (startDate) {
        dateFilter.invoice_date = { [Op.gte]: startDate };
    } else if (endDate) {
        dateFilter.invoice_date = { [Op.lte]: endDate };
    }

    const purchases = await PurchaseInvoice.findAll({
        where: dateFilter,
        include: [
            {
                model: Party,
                as: 'supplier',
                attributes: ['id', 'name']
            },
            {
                model: PurchaseInvoiceItem,
                as: 'items',
                include: [{
                    model: Product,
                    as: 'product',
                    attributes: ['name']
                }]
            }
        ],
        order: [['invoice_date', 'DESC']]
    });

    const summary = {
        total_invoices: purchases.length,
        total_amount: purchases.reduce((sum, inv) => sum + parseFloat(inv.total_amount || 0), 0),
        total_tax: purchases.reduce((sum, inv) => sum + parseFloat(inv.tax_amount || 0), 0),
        total_discount: purchases.reduce((sum, inv) => sum + parseFloat(inv.discount_amount || 0), 0)
    };

    // Group by supplier for chart
    const chartData = {};
    purchases.forEach(purchase => {
        const supplier = purchase.supplier?.name || 'Unknown';
        if (!chartData[supplier]) {
            chartData[supplier] = 0;
        }
        chartData[supplier] += parseFloat(purchase.total_amount || 0);
    });

    const chartArray = Object.keys(chartData).map(supplier => ({
        supplier,
        amount: chartData[supplier]
    })).sort((a, b) => b.amount - a.amount).slice(0, 10); // Top 10 suppliers

    return {
        data: purchases,
        summary,
        chartData: chartArray
    };
};

/**
 * Expenses Report - Detailed
 */
const getExpensesReport = async (startDate, endDate) => {
    const dateFilter = {};
    if (startDate && endDate) {
        dateFilter.expense_date = { [Op.between]: [startDate, endDate] };
    } else if (startDate) {
        dateFilter.expense_date = { [Op.gte]: startDate };
    } else if (endDate) {
        dateFilter.expense_date = { [Op.lte]: endDate };
    }

    // Fetch expenses with names and accounts
    const expenses = await Expense.findAll({
        where: dateFilter,
        include: [
            {
                model: Account,
                as: 'debitAccount',
                attributes: ['id', 'name'],
                include: [{
                    association: 'parent',
                    attributes: ['id', 'name'],
                    include: [{
                        association: 'parent',
                        attributes: ['id', 'name'],
                        include: [{
                            association: 'parent',
                            attributes: ['id', 'name'],
                            include: [{
                                association: 'parent',
                                attributes: ['id', 'name']
                            }]
                        }]
                    }]
                }]
            },
            {
                model: Account,
                as: 'creditAccount',
                attributes: ['id', 'name'],
                include: [{
                    association: 'parent',
                    attributes: ['id', 'name'],
                    include: [{
                        association: 'parent',
                        attributes: ['id', 'name'],
                        include: [{
                            association: 'parent',
                            attributes: ['id', 'name'],
                            include: [{
                                association: 'parent',
                                attributes: ['id', 'name']
                            }]
                        }]
                    }]
                }]
            },
            {
                model: City,
                as: 'city',
                attributes: ['id', 'name']
            },
            {
                model: Employee,
                as: 'employee',
                attributes: ['id', 'name']
            },
            {
                model: Party,
                as: 'party',
                attributes: ['id', 'name']
            },
            {
                model: Doctor,
                as: 'doctor',
                attributes: ['id', 'name']
            }
        ],
        order: [['expense_date', 'DESC']]
    });

    const summary = {
        total_expenses: expenses.length,
        total_amount: expenses.reduce((sum, exp) => sum + parseFloat(exp.amount || 0), 0)
    };

    const mappedExpenses = expenses.map(exp => ({
        ...exp.toJSON(),
        top_parent_name: getTopParentName(exp.debitAccount)
    }));

    // Simplified summary since categories are removed
    const chartArray = [{
        category: 'مصروفات',
        amount: summary.total_amount
    }];

    return {
        data: mappedExpenses,
        summary,
        chartData: chartArray
    };
};

/**
 * Journal Expenses Report - Detailed (Check Ledger)
 */
const getJournalExpensesReport = async (startDate, endDate) => {
    const entryDateFilter = {};
    if (startDate && startDate.trim() !== '' && endDate && endDate.trim() !== '') {
        entryDateFilter.entry_date = { [Op.between]: [startDate, endDate] };
    } else if (startDate && startDate.trim() !== '') {
        entryDateFilter.entry_date = { [Op.gte]: startDate };
    } else if (endDate && endDate.trim() !== '') {
        entryDateFilter.entry_date = { [Op.lte]: endDate };
    }

    // Find all journal entry lines that belong to an expense account
    const expenseLines = await JournalEntryLine.findAll({
        where: {
            debit: { [Op.gt]: 0 }
        },
        include: [
            {
                model: Account,
                where: { account_type: 'expense' },
                attributes: ['id', 'name'],
                include: [{
                    association: 'parent',
                    attributes: ['id', 'name'],
                    include: [{
                        association: 'parent',
                        attributes: ['id', 'name'],
                        include: [{
                            association: 'parent',
                            attributes: ['id', 'name'],
                            include: [{
                                association: 'parent',
                                attributes: ['id', 'name']
                            }]
                        }]
                    }]
                }]
            },
            {
                model: JournalEntry,
                as: 'journal_entry',
                where: entryDateFilter,
                attributes: ['id', 'entry_date', 'description'],
                include: [
                    {
                        model: JournalEntryLine,
                        as: 'lines',
                        attributes: ['account_id', 'credit'],
                        include: [{
                            model: Account,
                            attributes: ['id', 'name'],
                            include: [{
                                association: 'parent',
                                attributes: ['id', 'name'],
                                include: [{
                                    association: 'parent',
                                    attributes: ['id', 'name'],
                                    include: [{
                                        association: 'parent',
                                        attributes: ['id', 'name'],
                                        include: [{
                                            association: 'parent',
                                            attributes: ['id', 'name']
                                        }]
                                    }]
                                }]
                            }]
                        }]
                    }
                ],
                required: true // Ensure we only get lines where the journal entry matches the filter
            }
        ],
        order: [[{ model: JournalEntry, as: 'journal_entry' }, 'entry_date', 'DESC'], ['id', 'DESC']]
    });

    const flatData = expenseLines.map(line => {
        const journal = line.journal_entry;
        // Find the credit line in the same journal entry (usually the payment source)
        const creditLine = journal.lines.find(l => parseFloat(l.credit || 0) > 0);

        return {
            id: journal.id,
            entry_date: journal.entry_date,
            description: journal.description,
            amount: line.debit,
            debit_account: line.Account?.name || 'Unknown Expense',
            parent_account: getTopParentName(line.Account),
            credit_account: creditLine?.Account?.name || 'Multiple/Unknown Payment',
        };
    });

    const summary = {
        total_entries: flatData.length,
        total_amount: flatData.reduce((sum, item) => sum + parseFloat(item.amount || 0), 0)
    };

    return {
        data: flatData,
        summary
    };
};

/**
 * Job Orders Report - Detailed
 */
const getJobOrdersReport = async (startDate, endDate) => {
    const dateFilter = {};
    if (startDate && endDate) {
        dateFilter.start_date = { [Op.between]: [startDate, endDate] };
    } else if (startDate) {
        dateFilter.start_date = { [Op.gte]: startDate };
    } else if (endDate) {
        dateFilter.start_date = { [Op.lte]: endDate };
    }

    const jobOrders = await ExternalJobOrder.findAll({
        where: dateFilter,
        include: [
            {
                model: Party,
                as: 'party',
                attributes: ['id', 'name']
            },
            {
                model: Product,
                as: 'product',
                attributes: ['id', 'name']
            }
        ],
        order: [['start_date', 'DESC']]
    });

    const summary = {
        total_orders: jobOrders.length,
        completed: jobOrders.filter(jo => jo.status === 'completed').length,
        in_progress: jobOrders.filter(jo => jo.status === 'in_progress').length,
        planned: jobOrders.filter(jo => jo.status === 'planned').length,
        cancelled: jobOrders.filter(jo => jo.status === 'cancelled').length,
        total_cost: jobOrders.reduce((sum, jo) => sum + parseFloat(jo.total_actual_cost || 0), 0)
    };

    // Group by status for chart
    const chartData = [
        { status: 'مخطط', count: summary.planned },
        { status: 'قيد التنفيذ', count: summary.in_progress },
        { status: 'مكتمل', count: summary.completed },
        { status: 'ملغي', count: summary.cancelled }
    ];

    return {
        data: jobOrders,
        summary,
        chartData
    };
};

/**
 * Issue Vouchers Report - Detailed
 */
const getIssueVouchersReport = async (startDate, endDate) => {
    const dateFilter = {};
    if (startDate && endDate) {
        dateFilter.issue_date = { [Op.between]: [startDate, endDate] };
    } else if (startDate) {
        dateFilter.issue_date = { [Op.gte]: startDate };
    } else if (endDate) {
        dateFilter.issue_date = { [Op.lte]: endDate };
    }

    const vouchers = await IssueVoucher.findAll({
        where: dateFilter,
        include: [
            {
                model: Party,
                as: 'party',
                attributes: ['id', 'name']
            },
            {
                model: Warehouse,
                as: 'warehouse',
                attributes: ['id', 'name']
            },
            {
                model: Employee,
                as: 'responsible_employee',
                attributes: ['id', 'name']
            },
            {
                model: Doctor,
                as: 'doctor',
                attributes: ['id', 'name']
            },
            {
                model: IssueVoucherItem,
                as: 'items',
                include: [
                    {
                        model: Product,
                        as: 'product',
                        attributes: ['id', 'name', 'cost_price']
                    },
                    {
                        model: InventoryTransaction,
                        as: 'inventory_transactions',
                        required: false,
                        include: [{
                            model: InventoryTransactionBatches,
                            as: 'transaction_batches',
                            required: false
                        }]
                    }
                ]
            }
        ],
        order: [['issue_date', 'DESC']]
    });

    let totalVouchers = 0;
    let totalItems = 0;
    let totalCost = 0;

    const chartData = {}; // By Warehouse

    // Enhance vouchers with calculated cost
    const enhancedVouchers = vouchers.map(voucher => {
        let voucherCost = 0;
        let voucherItemsQty = 0;

        const enhancedItems = voucher.items.map(item => {
            let itemCost = 0;
            const itemQty = parseFloat(item.quantity || 0);

            if (item.inventory_transactions && item.inventory_transactions.length > 0) {
                item.inventory_transactions.forEach(trx => {
                    if (trx.transaction_batches && trx.transaction_batches.length > 0) {
                        trx.transaction_batches.forEach(batch => {
                            itemCost += parseFloat(batch.quantity || 0) * parseFloat(batch.cost_per_unit || 0);
                        });
                    } else {
                        // Fallback if transaction exists but no batches
                        // Assuming trx.quantity matches contribution to this item
                        // This is tricky if multiple transactions per item (unlikely for issue voucher item source)
                        const qty = parseFloat(trx.quantity || 0);
                        const costRef = item.product?.cost_price || 0;
                        itemCost += qty * parseFloat(costRef);
                    }
                });
            } else {
                // Fallback if no transaction found
                const costRef = item.product?.cost_price || 0;
                itemCost += itemQty * parseFloat(costRef);
            }

            voucherCost += itemCost;
            voucherItemsQty += itemQty;

            return {
                ...item.toJSON(),
                total_cost: itemCost
            };
        });

        totalVouchers++;
        totalItems += voucherItemsQty;
        totalCost += voucherCost;

        // Chart Data (Warehouse)
        const warehouseName = voucher.warehouse?.name || 'Unknown';
        if (!chartData[warehouseName]) {
            chartData[warehouseName] = 0;
        }
        chartData[warehouseName] += voucherCost;

        return {
            ...voucher.toJSON(),
            items: enhancedItems,
            total_cost: voucherCost,
            total_items: voucherItemsQty
        };
    });

    // --- Fetch Issue Voucher Returns ---
    const returnDateFilter = {};
    if (startDate && endDate) {
        returnDateFilter.return_date = { [Op.between]: [startDate, endDate] };
    } else if (startDate) {
        returnDateFilter.return_date = { [Op.gte]: startDate };
    } else if (endDate) {
        returnDateFilter.return_date = { [Op.lte]: endDate };
    }
    returnDateFilter.status = 'posted';

    const returns = await IssueVoucherReturn.findAll({
        where: returnDateFilter,
        include: [
            {
                model: IssueVoucher,
                as: 'issue_voucher',
                attributes: ['id', 'doctor_id'],
                include: [{ model: Doctor, as: 'doctor', attributes: ['id', 'name'] }]
            },
            {
                model: Warehouse,
                as: 'warehouse',
                attributes: ['id', 'name']
            },
            {
                model: Employee,
                as: 'employee',
                attributes: ['id', 'name']
            },
            {
                model: IssueVoucherReturnItem,
                as: 'items',
                include: [
                    {
                        model: Product,
                        as: 'product',
                        attributes: ['id', 'name', 'cost_price']
                    }
                ]
            }
        ]
    });

    let totalReturnItems = 0;
    let totalReturnCost = 0;

    const enhancedReturns = returns.map(ret => {
        let returnCost = 0;
        let returnItemsQty = 0;

        const enhancedItems = (ret.items || []).map(item => {
            const itemQty = -parseFloat(item.quantity || 0); // negative
            const costRef = item.cost_per_unit || item.product?.cost_price || 0;
            const itemCost = itemQty * parseFloat(costRef);

            returnCost += itemCost;
            returnItemsQty += itemQty;

            return {
                ...item.toJSON(),
                quantity: itemQty,
                total_cost: itemCost
            };
        });

        totalReturnItems += returnItemsQty;
        totalReturnCost += returnCost;

        // Chart Data (Warehouse)
        const warehouseName = ret.warehouse?.name || 'Unknown';
        if (!chartData[warehouseName]) {
            chartData[warehouseName] = 0;
        }
        chartData[warehouseName] += returnCost;

        return {
            ...ret.toJSON(),
            id: `return_${ret.id}`, // Make ID unique to avoid grid key collision
            voucher_no: `مرتجع ${ret.return_no}`,
            issue_date: ret.return_date, // Map so frontend shows in same column
            warehouse: ret.warehouse,
            responsible_employee: ret.employee,
            doctor: ret.issue_voucher?.doctor || null,
            items: enhancedItems,
            total_cost: returnCost,
            total_items: returnItemsQty,
            status: ret.status,
            is_return: true
        };
    });

    const finalData = [...enhancedVouchers, ...enhancedReturns].sort((a, b) => new Date(b.issue_date) - new Date(a.issue_date));

    const summary = {
        total_vouchers: totalVouchers,
        total_items: totalItems + totalReturnItems,
        total_cost: totalCost + totalReturnCost
    };

    const chartArray = Object.keys(chartData).map(name => ({
        name,
        value: chartData[name]
    })).sort((a, b) => b.value - a.value);

    return {
        data: finalData,
        summary,
        chartData: chartArray
    };
};

/**
 * Issue Vouchers Employee Summary Report
 * يشمل: الموظف، الدكتور، الحساب، الجهة (مورد/عميل)، المنتج، الكمية، التكلفة
 */
const getIssueVouchersEmployeeSummary = async (startDate, endDate) => {
    const dateFilter = {};
    if (startDate && endDate) {
        dateFilter.issue_date = { [Op.between]: [startDate, endDate] };
    } else if (startDate) {
        dateFilter.issue_date = { [Op.gte]: startDate };
    } else if (endDate) {
        dateFilter.issue_date = { [Op.lte]: endDate };
    }

    const vouchers = await IssueVoucher.findAll({
        where: dateFilter,
        include: [
            {
                model: Employee,
                as: 'responsible_employee',
                attributes: ['id', 'name']
            },
            {
                model: Doctor,
                as: 'doctor',
                attributes: ['id', 'name']
            },
            {
                model: Account,
                as: 'account',
                attributes: ['id', 'name']
            },
            {
                model: Party,
                as: 'party',
                attributes: ['id', 'name', 'party_type']
            },
            {
                model: IssueVoucherItem,
                as: 'items',
                include: [
                    {
                        model: Product,
                        as: 'product',
                        attributes: ['id', 'name', 'cost_price']
                    },
                    {
                        model: InventoryTransaction,
                        as: 'inventory_transactions',
                        required: false,
                        include: [{
                            model: InventoryTransactionBatches,
                            as: 'transaction_batches',
                            required: false
                        }]
                    }
                ]
            }
        ]
    });

    console.log(`[DEBUG] Found ${vouchers.length} vouchers for summary between ${startDate} and ${endDate}`);

    const summaryMap = {}; // Key: employeeId-productId-doctorId-accountId-partyId

    vouchers.forEach(voucher => {
        const employeeId = voucher.responsible_employee?.id || 0;
        const employeeName = voucher.responsible_employee?.name || 'غير محدد';
        const doctorId = voucher.doctor?.id || 0;
        const doctorName = voucher.doctor?.name || '';
        const accountId = voucher.account?.id || 0;
        const accountName = voucher.account?.name || '';
        const partyId = voucher.party?.id || 0;
        const partyName = voucher.party?.name || '';
        const partyType = voucher.party?.party_type || '';

        if (!voucher.items || voucher.items.length === 0) {
            console.log(`[DEBUG] Voucher ${voucher.id} has no items`);
        }

        voucher.items.forEach(item => {
            const productId = item.product_id;
            const productName = item.product?.name || 'منتج غير معروف';
            const quantity = parseFloat(item.quantity || 0);

            let itemCost = 0;
            if (item.inventory_transactions && item.inventory_transactions.length > 0) {
                item.inventory_transactions.forEach(trx => {
                    if (trx.transaction_batches && trx.transaction_batches.length > 0) {
                        trx.transaction_batches.forEach(batch => {
                            itemCost += parseFloat(batch.quantity || 0) * parseFloat(batch.cost_per_unit || 0);
                        });
                    } else {
                        itemCost += parseFloat(trx.quantity || 0) * parseFloat(item.product?.cost_price || 0);
                    }
                });
            } else {
                itemCost += quantity * parseFloat(item.product?.cost_price || 0);
            }

            const key = `${employeeId}-${productId}-${doctorId}-${accountId}-${partyId}`;
            if (!summaryMap[key]) {
                summaryMap[key] = {
                    employee_id: employeeId,
                    employee_name: employeeName,
                    doctor_name: doctorName,
                    account_name: accountName,
                    party_name: partyName,
                    party_type: partyType,
                    product_id: productId,
                    product_name: productName,
                    total_quantity: 0,
                    total_cost: 0
                };
            }

            summaryMap[key].total_quantity += quantity;
            summaryMap[key].total_cost += itemCost;
        });
    });

    // --- Add IssueVoucherReturns ---
    const returnDateFilter = {};
    if (startDate && endDate) {
        returnDateFilter.return_date = { [Op.between]: [startDate, endDate] };
    } else if (startDate) {
        returnDateFilter.return_date = { [Op.gte]: startDate };
    } else if (endDate) {
        returnDateFilter.return_date = { [Op.lte]: endDate };
    }
    returnDateFilter.status = 'posted';

    const returns = await IssueVoucherReturn.findAll({
        where: returnDateFilter,
        include: [
            {
                model: Employee,
                as: 'employee',
                attributes: ['id', 'name']
            },
            {
                model: IssueVoucher,
                as: 'issue_voucher',
                attributes: ['id'],
                include: [{ model: Doctor, as: 'doctor', attributes: ['id', 'name'] }]
            },
            {
                model: IssueVoucherReturnItem,
                as: 'items',
                include: [
                    {
                        model: Product,
                        as: 'product',
                        attributes: ['id', 'name', 'cost_price']
                    }
                ]
            }
        ]
    });

    console.log(`[DEBUG] Found ${returns.length} returns for summary between ${startDate} and ${endDate}`);

    returns.forEach(ret => {
        const employeeId = ret.employee?.id || 0;
        const employeeName = ret.employee?.name || 'غير محدد';

        if (!ret.items || ret.items.length === 0) {
            console.log(`[DEBUG] Return ${ret.id} has no items`);
        }

        ret.items.forEach(item => {
            const productId = item.product_id;
            const productName = item.product?.name || 'منتج غير معروف';
            const quantity = -(parseFloat(item.quantity || 0)); // negative
            const itemCost = quantity * parseFloat(item.cost_per_unit || item.product?.cost_price || 0); // negative

            const doctorName = ret.issue_voucher?.doctor?.name || '';

            const key = `${employeeId}-${productId}`;
            if (!summaryMap[key]) {
                summaryMap[key] = {
                    employee_id: employeeId,
                    employee_name: employeeName,
                    doctor_name: doctorName,
                    product_id: productId,
                    product_name: productName,
                    total_quantity: 0,
                    total_cost: 0
                };
            }

            summaryMap[key].total_quantity += quantity;
            summaryMap[key].total_cost += itemCost;
        });
    });

    const data = Object.values(summaryMap).sort((a, b) => a.employee_name.localeCompare(b.employee_name));

    return {
        data,
        summary: {
            total_items: data.reduce((sum, item) => sum + item.total_quantity, 0),
            total_cost: data.reduce((sum, item) => sum + item.total_cost, 0)
        }
    };
};

/**
 * Customer Receivables Report
 */
const getCustomerReceivablesReport = async (startDate, endDate) => {
    const dateFilter = {};
    if (startDate && endDate) {
        dateFilter.date = { [Op.between]: [startDate, endDate] };
    } else if (startDate) {
        dateFilter.date = { [Op.gte]: startDate };
    } else if (endDate) {
        dateFilter.date = { [Op.lte]: endDate };
    }

    // 1. Get all customers with City
    const customers = await Party.findAll({
        where: { party_type: ['customer', 'both'] },
        attributes: ['id', 'name', 'phone', 'address', 'opening_balance', 'city_id'],
        include: [{
            model: City,
            as: 'city',
            attributes: ['id', 'name']
        }],
        raw: true,
        nest: true
    });

    // 2. Aggregate Data
    // We will fetch totals for each customer. 
    // Optimization: Instead of N+1 queries, we can use group by queries for each table.

    // Sales Totals (also get the most common employee for each customer)
    const sales = await SalesInvoice.findAll({
        attributes: [
            'party_id',
            [sequelize.fn('SUM', sequelize.col('total_amount')), 'total_sales'],
            // Get mode of employee_id (most common)
            [sequelize.fn('MAX', sequelize.col('employee_id')), 'employee_id']
        ],
        where: {
            invoice_status: 'approved',
            ...(startDate || endDate ? { invoice_date: dateFilter.date } : {})
        },
        group: ['party_id'],
        raw: true
    });

    // Get employee names
    const employeeIds = [...new Set(sales.map(s => s.employee_id).filter(id => id))];
    const employeeMap = {};
    if (employeeIds.length > 0) {
        const employeeRecords = await Employee.findAll({
            where: { id: employeeIds },
            attributes: ['id', 'name'],
            raw: true
        });
        employeeRecords.forEach(emp => employeeMap[emp.id] = emp.name);
    }

    // Payments Totals
    const payments = await SalesInvoicePayment.findAll({
        attributes: [
            [sequelize.col('sales_invoice.party_id'), 'party_id'],
            [sequelize.fn('SUM', sequelize.col('amount')), 'total_payments']
        ],
        include: [{
            model: SalesInvoice,
            as: 'sales_invoice',
            attributes: [],
            required: true
        }],
        where: startDate || endDate ? { payment_date: dateFilter.date } : {},
        group: [sequelize.col('sales_invoice.party_id')],
        raw: true
    });

    // Returns Totals (Only credit and exchange returns affect the customer balance)
    const returns = await SalesReturn.findAll({
        attributes: [
            'party_id',
            [sequelize.fn('SUM', sequelize.col('total_amount')), 'total_returns']
        ],
        where: {
            return_type: { [Op.in]: ['credit', 'exchange'] },
            ...(startDate || endDate ? { return_date: dateFilter.date } : {}),
            status: { [Op.ne]: 'cancelled' }
        },
        group: ['party_id'],
        raw: true
    });

    // Replacements (Issue Vouchers with type 'replacement')
    // Note: Replacements add to the customer's debt (Debit) just like a sale.
    // We need to calculate the value of replacements.
    // This is more complex because value is sum(qty * price).
    // For report speed, we might need to fetch them and sum in JS or complex query.
    // Let's do a fetch all for replacements in the date range.
    const replacements = await IssueVoucher.findAll({
        where: {
            issue_type: 'replacement',
            status: 'approved',
            ...(startDate || endDate ? { issue_date: dateFilter.date } : {})
        },
        include: [{
            model: IssueVoucherItem,
            as: 'items',
            include: [{
                model: Product,
                as: 'product',
                attributes: ['price']
            }]
        }]
    });

    const replacementMap = {};
    replacements.forEach(iv => {
        const partyId = iv.party_id;
        const voucherValue = iv.items.reduce((sum, item) => {
            const price = Number(item.product?.price) || 0;
            return sum + (Number(item.quantity) * price);
        }, 0);

        if (!replacementMap[partyId]) replacementMap[partyId] = 0;
        replacementMap[partyId] += voucherValue;
    });

    // 3. Merge Data
    const salesMap = {};
    const employeeByPartyMap = {};
    sales.forEach(s => {
        salesMap[s.party_id] = parseFloat(s.total_sales || 0);
        employeeByPartyMap[s.party_id] = s.employee_id;
    });

    const paymentsMap = {};
    payments.forEach(p => paymentsMap[p.party_id] = parseFloat(p.total_payments || 0));

    const returnsMap = {};
    returns.forEach(r => returnsMap[r.party_id] = parseFloat(r.total_returns || 0));

    let totalReceivables = 0;

    const reportData = customers.map(customer => {
        const totalSales = salesMap[customer.id] || 0;
        const totalReplacements = replacementMap[customer.id] || 0;
        const totalPayments = paymentsMap[customer.id] || 0;
        const totalReturns = returnsMap[customer.id] || 0;
        const openingBalance = parseFloat(customer.opening_balance || 0);

        // Balance = (Opening + Sales + Replacements) - (Payments + Returns)
        const netBalance = (openingBalance + totalSales + totalReplacements) - (totalPayments + totalReturns);

        if (netBalance !== 0 || totalSales !== 0 || totalPayments !== 0 || openingBalance !== 0) {
            totalReceivables += netBalance;
            const empId = employeeByPartyMap[customer.id];
            return {
                id: customer.id,
                name: customer.name,
                phone: customer.phone,
                address: customer.address,
                city_name: customer.city?.name || '',
                employee_name: empId ? (employeeMap[empId] || '') : '',
                opening_balance: openingBalance,
                total_sales: totalSales,
                total_replacements: totalReplacements,
                total_payments: totalPayments,
                total_returns: totalReturns,
                net_balance: netBalance
            };
        }
        return null;
    }).filter(item => item !== null);

    // Sort by balance descending (highest debt first)
    reportData.sort((a, b) => b.net_balance - a.net_balance);

    return {
        data: reportData,
        summary: {
            total_customers: reportData.length,
            total_receivables: totalReceivables
        }
    };
};

// ... (existing code)

/**
 * Warehouse Report (Inventory Valuation)
 */
const getWarehouseReport = async (date = null) => {
    let inventory = [];

    if (date) {
        // --- Historical Mode: Replay Transactions ---
        // Fetch all transactions up to the date
        const transactions = await InventoryTransaction.findAll({
            where: {
                transaction_date: { [Op.lte]: new Date(date) } // End of the selected day? Usually date input is YYYY-MM-DD
            },
            include: [
                {
                    model: InventoryTransactionBatches,
                    as: 'transaction_batches',
                    attributes: ['quantity', 'cost_per_unit']
                },
                {
                    model: Product,
                    as: 'product',
                    attributes: ['id', 'name', 'cost_price', 'price', 'unit_id', 'storage_unit_id', 'purchase_unit_id'],
                    include: [
                        { model: Unit, as: 'unit', attributes: ['id', 'name'] },
                        { model: Unit, as: 'storage_unit', attributes: ['id', 'name'] },
                        { model: Unit, as: 'purchase_unit', attributes: ['id', 'name'] }
                    ]
                },
                {
                    model: Warehouse,
                    as: 'warehouse',
                    attributes: ['id', 'name']
                }
            ],
            order: [['transaction_date', 'ASC']]
        });

        // Aggregate in memory
        const stockMap = {}; // Key: warehouseId_productId

        transactions.forEach(trx => {
            const key = `${trx.warehouse_id}_${trx.product_id}`;
            if (!stockMap[key]) {
                const product = trx.product;
                const warehouse = trx.warehouse;
                stockMap[key] = {
                    id: key, // Dummy ID
                    product: product,
                    warehouse: warehouse,
                    quantity: 0,
                    value: 0
                };
            }

            const sign = trx.transaction_type === 'in' ? 1 : -1;

            if (trx.transaction_batches && trx.transaction_batches.length > 0) {
                trx.transaction_batches.forEach(batch => {
                    const qty = parseFloat(batch.quantity || 0);
                    const cost = parseFloat(batch.cost_per_unit || 0); // Historical Cost

                    stockMap[key].quantity += qty * sign;
                    // For value, we ideally track FIFO layers, but for a simple report, 
                    // using the batch cost at transaction time is a good approximation for 'in', 
                    // but for 'out' it removes value.
                    // A simple approximation: Value += Qty * Cost * Sign
                    stockMap[key].value += qty * cost * sign;
                });
            } else {
                // Fallback if no batches (shouldn't happen in batch system, but for safety)
                const qty = parseFloat(trx.quantity || 0);
                const cost = parseFloat(trx.product?.cost_price || 0); // Current cost fallback
                stockMap[key].quantity += qty * sign;
                stockMap[key].value += qty * cost * sign;
            }
        });

        // Convert map to list and filter out zero quantities
        inventory = Object.values(stockMap).filter(item => item.quantity > 0.001); // Filter near-zero floating points

    } else {
        // --- Current Snapshot Mode (Fast) ---
        const currentInv = await CurrentInventory.findAll({
            include: [
                {
                    model: Product,
                    as: 'product',
                    attributes: ['name', 'cost_price', 'price', 'unit_id', 'storage_unit_id', 'purchase_unit_id'],
                    include: [
                        { model: Unit, as: 'unit', attributes: ['id', 'name'] },
                        { model: Unit, as: 'storage_unit', attributes: ['id', 'name'] },
                        { model: Unit, as: 'purchase_unit', attributes: ['id', 'name'] }
                    ]
                },
                {
                    model: Warehouse,
                    as: 'warehouse',
                    attributes: ['name']
                }
            ]
        });

        // Map to standard format
        inventory = currentInv.map(item => ({
            id: item.id,
            product: item.product,
            warehouse: item.warehouse,
            quantity: parseFloat(item.quantity || 0),
            // For current inventory, value = Qty * Current Standard Cost
            value: parseFloat(item.quantity || 0) * parseFloat(item.product?.cost_price || 0)
        }));
    }

    // --- Common Aggregation Logic ---
    let totalStockValue = 0;
    let totalItems = 0;
    const warehouseStats = {};
    const lowStockItems = [];

    inventory.forEach(item => {
        const qty = item.quantity;
        const value = item.value; // Pre-calculated above

        totalStockValue += value;
        totalItems += qty;

        // Warehouse stats
        const warehouseName = item.warehouse?.name || 'Unknown';
        if (!warehouseStats[warehouseName]) {
            warehouseStats[warehouseName] = 0;
        }
        warehouseStats[warehouseName] += value;

        // Low stock check
        if (qty < 10) {
            lowStockItems.push({
                product: item.product?.name,
                warehouse: warehouseName,
                quantity: qty,
                unit: item.product?.unit?.name || null,
                storage_unit: item.product?.storage_unit?.name || item.product?.unit?.name || null,
                purchase_unit: item.product?.purchase_unit?.name || item.product?.unit?.name || null
            });
        }
    });

    // Chart Data (Warehouse Values)
    const warehouseChart = Object.keys(warehouseStats).map(name => ({
        name,
        value: warehouseStats[name]
    })).sort((a, b) => b.value - a.value);

    // Detailed list for table
    const detailedList = inventory.map(item => ({
        id: item.id || `${item.warehouse?.id}_${item.product?.id}`,
        product: item.product?.name,
        warehouse: item.warehouse?.name,
        quantity: item.quantity.toFixed(2),
        unit: item.product?.unit?.name || null,
        storage_unit: item.product?.storage_unit?.name || item.product?.unit?.name || null,
        purchase_unit: item.product?.purchase_unit?.name || item.product?.unit?.name || null,
        cost_price: item.product?.cost_price, // Display current cost reference
        total_value: item.value.toFixed(2)
    }));

    return {
        summary: {
            totalStockValue,
            totalItems,
            lowStockCount: lowStockItems.length
        },
        warehouseChart,
        lowStockItems,
        detailedList
    };
};

/**
 * Opening Sales Invoices Report
 */
const getOpeningSalesInvoicesReport = async (startDate, endDate) => {
    const dateFilter = { invoice_type: 'opening' };
    if (startDate && endDate) {
        dateFilter.invoice_date = { [Op.between]: [startDate, endDate] };
    } else if (startDate) {
        dateFilter.invoice_date = { [Op.gte]: startDate };
    } else if (endDate) {
        dateFilter.invoice_date = { [Op.lte]: endDate };
    }

    const openingInvoices = await SalesInvoice.findAll({
        where: dateFilter,
        include: [
            {
                model: Party,
                as: 'party',
                attributes: ['id', 'name']
            }
        ],
        order: [['invoice_date', 'DESC']]
    });

    const summary = {
        total_invoices: openingInvoices.length,
        total_amount: openingInvoices.reduce((sum, inv) => sum + parseFloat(inv.total_amount || 0), 0)
    };

    return {
        data: openingInvoices,
        summary
    };
};

/**
 * Profit Calculation Report
 * Revenue = Account 5 (ايرادات)
 * Direct Expenses = Account 3 (مصروفات مباشره)
 * Gross Profit = Revenue - Direct Expenses
 * Indirect Expenses = Account 4 (مصروفات غير مباشره)
 * Net Profit = Gross Profit - Indirect Expenses
 */
const getProfitReport = async (startDate, endDate) => {
    const { Account, JournalEntryLine, JournalEntry } = await import('../models/index.js');

    const dateFilter = {};
    if (startDate && endDate) {
        dateFilter.entry_date = { [Op.between]: [startDate, endDate] };
    } else if (startDate) {
        dateFilter.entry_date = { [Op.gte]: startDate };
    } else if (endDate) {
        dateFilter.entry_date = { [Op.lte]: endDate };
    }

    // Helper function to get account balance with children within date range
    const getAccountBalance = async (accountId) => {
        const getAllChildIds = async (parentId) => {
            const children = await Account.findAll({
                where: { parent_account_id: parentId },
                attributes: ['id']
            });
            let ids = [parentId];
            for (const child of children) {
                const childIds = await getAllChildIds(child.id);
                ids = ids.concat(childIds);
            }
            return ids;
        };

        const accountIds = await getAllChildIds(accountId);

        const result = await JournalEntryLine.findOne({
            attributes: [
                [sequelize.fn('SUM', sequelize.col('debit')), 'total_debit'],
                [sequelize.fn('SUM', sequelize.col('credit')), 'total_credit']
            ],
            where: {
                account_id: { [Op.in]: accountIds }
            },
            include: [{
                model: JournalEntry,
                as: 'journal_entry',
                attributes: [],
                where: dateFilter
            }],
            raw: true
        });

        const totalDebit = parseFloat(result?.total_debit || 0);
        const totalCredit = parseFloat(result?.total_credit || 0);

        // For Revenue and Liabilities, balance is Credit - Debit
        // For Expenses and Assets, balance is Debit - Credit
        const account = await Account.findByPk(accountId);
        if (account.normal_balance === 'credit') {
            return totalCredit - totalDebit;
        } else {
            return totalDebit - totalCredit;
        }
    };

    // Get detailed breakdown
    const getAccountDetails = async (parentAccountId) => {
        const children = await Account.findAll({
            where: { parent_account_id: parentAccountId },
            attributes: ['id', 'name', 'normal_balance']
        });

        const details = [];
        for (const child of children) {
            const balance = await getAccountBalance(child.id);
            if (Math.abs(balance) > 0.01) {
                details.push({
                    id: child.id,
                    name: child.name,
                    balance: balance
                });
            }
        }
        return details;
    };

    const REVENUE_ID = 5;
    const DIRECT_EXPENSES_ID = 3;
    const INDIRECT_EXPENSES_ID = 4;

    const revenueBalance = await getAccountBalance(REVENUE_ID);
    const directExpensesBalance = await getAccountBalance(DIRECT_EXPENSES_ID);
    const indirectExpensesBalance = await getAccountBalance(INDIRECT_EXPENSES_ID);

    const revenueDetails = await getAccountDetails(REVENUE_ID);
    const directExpensesDetails = await getAccountDetails(DIRECT_EXPENSES_ID);
    const indirectExpensesDetails = await getAccountDetails(INDIRECT_EXPENSES_ID);

    const grossProfit = revenueBalance - directExpensesBalance;
    const netProfit = grossProfit - indirectExpensesBalance;

    return {
        startDate,
        endDate,
        summary: {
            total_revenue: revenueBalance,
            total_direct_expenses: directExpensesBalance,
            gross_profit: grossProfit,
            total_indirect_expenses: indirectExpensesBalance,
            net_profit: netProfit
        },
        details: {
            revenue: revenueDetails,
            direct_expenses: directExpensesDetails,
            indirect_expenses: indirectExpensesDetails
        }
    };
};

/**
 * Zakat Calculation Report
 * Zakat Base = Current Assets (Account 9) - Current Liabilities (Account 12)
 * Zakat Due = Base × 2.5%
 */
const getZakatReport = async (date = null) => {
    const { Account, JournalEntryLine, JournalEntry } = await import('../models/index.js');

    const targetDate = date ? new Date(date) : new Date();

    // Helper function to get account balance with children
    const getAccountBalance = async (accountId) => {
        // Get all child accounts recursively
        const getAllChildIds = async (parentId) => {
            const children = await Account.findAll({
                where: { parent_account_id: parentId },
                attributes: ['id']
            });
            let ids = [parentId];
            for (const child of children) {
                const childIds = await getAllChildIds(child.id);
                ids = ids.concat(childIds);
            }
            return ids;
        };

        const accountIds = await getAllChildIds(accountId);

        // Sum all journal entry lines for these accounts up to the target date
        const result = await JournalEntryLine.findOne({
            attributes: [
                [sequelize.fn('SUM', sequelize.col('debit')), 'total_debit'],
                [sequelize.fn('SUM', sequelize.col('credit')), 'total_credit']
            ],
            where: {
                account_id: { [Op.in]: accountIds }
            },
            include: [{
                model: JournalEntry,
                as: 'journal_entry',
                attributes: [],
                where: {
                    entry_date: { [Op.lte]: targetDate }
                }
            }],
            raw: true
        });

        const totalDebit = parseFloat(result?.total_debit || 0);
        const totalCredit = parseFloat(result?.total_credit || 0);

        return totalDebit - totalCredit;
    };

    // Get detailed breakdown
    const getAccountDetails = async (parentAccountId) => {
        const children = await Account.findAll({
            where: { parent_account_id: parentAccountId },
            attributes: ['id', 'name']
        });

        const details = [];
        for (const child of children) {
            const balance = await getAccountBalance(child.id);
            if (Math.abs(balance) > 0.01) {
                details.push({
                    id: child.id,
                    name: child.name,
                    balance: balance
                });
            }
        }
        return details;
    };

    // Account IDs from the chart of accounts
    const CURRENT_ASSETS_ID = 9;    // أصول متداولة
    const CURRENT_LIABILITIES_ID = 12; // خصوم متداولة
    const ZAKAT_RATE = 0.025; // 2.5%

    // Calculate totals
    const currentAssetsBalance = await getAccountBalance(CURRENT_ASSETS_ID);
    const currentLiabilitiesBalance = await getAccountBalance(CURRENT_LIABILITIES_ID);

    // For liabilities, the balance is typically credit - debit, so we negate
    const adjustedLiabilities = -currentLiabilitiesBalance;

    // Get detailed breakdowns
    const currentAssetsDetails = await getAccountDetails(CURRENT_ASSETS_ID);
    const currentLiabilitiesDetails = await getAccountDetails(CURRENT_LIABILITIES_ID);

    // Calculate Zakat
    const zakatBase = currentAssetsBalance - adjustedLiabilities;
    const zakatDue = zakatBase > 0 ? zakatBase * ZAKAT_RATE : 0;

    return {
        date: targetDate.toISOString().split('T')[0],
        summary: {
            current_assets: currentAssetsBalance,
            current_liabilities: adjustedLiabilities,
            zakat_base: zakatBase,
            zakat_rate: ZAKAT_RATE * 100,
            zakat_due: zakatDue
        },
        details: {
            current_assets: currentAssetsDetails,
            current_liabilities: currentLiabilitiesDetails.map(item => ({
                ...item,
                balance: -item.balance // Show positive values for display
            }))
        }
    };
};

/**
 * Bank and Cash Balances Report
 * Returns balances for all accounts under Root ID 40 (صندوق وبنوك)
 */
const getBankAndCashReport = async (date = null) => {
    const { Account, JournalEntryLine, JournalEntry } = await import('../models/index.js');
    const targetDate = date ? new Date(date) : new Date();

    // Helper function to get account balances recursively
    const getAccountBalances = async (accountId) => {
        const getAllChildIds = async (parentId) => {
            const children = await Account.findAll({
                where: { parent_account_id: parentId },
                attributes: ['id']
            });
            let ids = [parentId];
            for (const child of children) {
                const childIds = await getAllChildIds(child.id);
                ids = ids.concat(childIds);
            }
            return ids;
        };

        const accountIds = await getAllChildIds(accountId);

        // Fetch balances grouped by entry type (Opening vs Others)
        const entries = await JournalEntryLine.findAll({
            attributes: [
                [sequelize.fn('SUM', sequelize.col('debit')), 'total_debit'],
                [sequelize.fn('SUM', sequelize.col('credit')), 'total_credit'],
                [sequelize.col('journal_entry.entry_type_id'), 'entry_type_id']
            ],
            where: {
                account_id: { [Op.in]: accountIds }
            },
            include: [{
                model: JournalEntry,
                as: 'journal_entry',
                attributes: [],
                where: {
                    entry_date: { [Op.lte]: targetDate }
                }
            }],
            group: [sequelize.col('journal_entry.entry_type_id')],
            raw: true
        });

        let openingBalance = 0;
        let periodTransactions = 0;

        entries.forEach(entry => {
            const balance = parseFloat(entry.total_debit || 0) - parseFloat(entry.total_credit || 0);
            if (parseInt(entry.entry_type_id) === 1) { // 1 = OPENING
                openingBalance += balance;
            } else {
                periodTransactions += balance;
            }
        });

        return {
            opening_balance: openingBalance,
            period_transactions: periodTransactions,
            net_balance: openingBalance + periodTransactions
        };
    };

    const rootAccountId = 40; // صندوق وبنوك
    const accounts = await Account.findAll({
        where: { parent_account_id: rootAccountId },
        attributes: ['id', 'name']
    });

    const reportData = [];
    let grandTotalOpening = 0;
    let grandTotalTransactions = 0;
    let grandTotalNet = 0;

    for (const acc of accounts) {
        const balances = await getAccountBalances(acc.id);
        if (Math.abs(balances.net_balance) > 0.01 || Math.abs(balances.opening_balance) > 0.01) {
            reportData.push({
                id: acc.id,
                name: acc.name,
                ...balances
            });
            grandTotalOpening += balances.opening_balance;
            grandTotalTransactions += balances.period_transactions;
            grandTotalNet += balances.net_balance;
        }
    }

    return {
        date: targetDate.toISOString().split('T')[0],
        data: reportData,
        summary: {
            total_opening: grandTotalOpening,
            total_transactions: grandTotalTransactions,
            total_net_balance: grandTotalNet,
            total_accounts: reportData.length
        }
    };
};

/**
 * Detailed Movement Report for Safe/Fund
 */
const getSafeMovementsReport = async (accountId, startDate, endDate) => {
    const {
        Account,
        JournalEntryLine,
        JournalEntry,
        ReferenceType,
        SalesInvoicePayment,
        SalesInvoice,
        PurchaseInvoicePayment,
        PurchaseInvoice,
        Party,
        Expense
    } = await import('../models/index.js');

    const account = await Account.findByPk(accountId, { attributes: ['id', 'name', 'account_type', 'normal_balance'] });
    if (!account) throw new Error('Account not found');

    const refTypes = await ReferenceType.findAll();
    const refTypeMap = refTypes.reduce((map, rt) => {
        map[rt.id] = rt.code;
        return map;
    }, {});

    // 1. Calculate Opening Balance
    const openingResult = await JournalEntryLine.findOne({
        attributes: [
            [sequelize.fn('SUM', sequelize.col('debit')), 'total_debit'],
            [sequelize.fn('SUM', sequelize.col('credit')), 'total_credit']
        ],
        where: { account_id: accountId },
        include: [{
            model: JournalEntry,
            as: 'journal_entry',
            attributes: [],
            where: {
                entry_date: { [Op.lt]: startDate }
            }
        }],
        raw: true
    });

    const openingDebit = parseFloat(openingResult?.total_debit || 0);
    const openingCredit = parseFloat(openingResult?.total_credit || 0);
    let openingBalance = account.normal_balance === 'debit'
        ? openingDebit - openingCredit
        : openingCredit - openingDebit;

    // 2. Fetch Movements within period
    const movements = await JournalEntryLine.findAll({
        where: { account_id: accountId },
        include: [
            {
                model: JournalEntry,
                as: 'journal_entry',
                where: {
                    entry_date: { [Op.between]: [startDate, endDate] },
                    description: {
                        [Op.and]: [
                            { [Op.notLike]: '%(تم العكس للحذف)%' },
                            { [Op.notLike]: 'قيد عكسي لحذف المرتجع %' }
                        ]
                    }
                },
                include: [{
                    model: JournalEntryLine,
                    as: 'lines',
                    include: [{ model: Account, attributes: ['id', 'name'] }]
                }]
            }
        ],
        order: [[{ model: JournalEntry, as: 'journal_entry' }, 'entry_date', 'ASC'], ['id', 'ASC']]
    });

    let currentBalance = openingBalance;
    const baseMovementData = await Promise.all(movements.map(async line => {
        const journal = line.journal_entry;
        const debit = parseFloat(line.debit || 0);
        const credit = parseFloat(line.credit || 0);

        // Find contra account name
        let contraAccountName = '';
        const refType = refTypeMap[journal.reference_type_id];

        if (refType === 'sales_payment' && journal.reference_id) {
            const payment = await SalesInvoicePayment.findByPk(journal.reference_id, {
                include: [{ model: SalesInvoice, as: 'sales_invoice', include: [{ model: Party, as: 'party' }] }]
            });
            contraAccountName = payment?.sales_invoice?.party?.name || 'تحصيل مبيعات';
        } else if (refType === 'purchase_payment' && journal.reference_id) {
            const payment = await PurchaseInvoicePayment.findByPk(journal.reference_id, {
                include: [{ model: PurchaseInvoice, as: 'purchase_invoice', include: [{ model: Party, as: 'supplier' }] }]
            });
            contraAccountName = payment?.purchase_invoice?.supplier?.name || 'سداد مشتريات';
        } else if (refType === 'expense' && journal.reference_id) {
            const expense = await Expense.findByPk(journal.reference_id);
            contraAccountName = expense?.beneficiary || 'مصروفات';
        }

        // Fallback to traditional contra-account if not identified by reference
        if (!contraAccountName) {
            const contraLines = journal.lines.filter(l => l.account_id !== accountId);
            contraAccountName = contraLines.length === 1
                ? contraLines[0].Account?.name
                : contraLines.length > 1
                    ? 'مذكورين'
                    : 'غير محدد';
        }

        return {
            id: line.id,
            date: journal.entry_date,
            description: journal.description,
            reference_no: journal.id,
            debit: debit,
            credit: credit,
            contra_account: contraAccountName
        };
    }));

    // Sequential balance calculation to avoid race conditions
    const movementData = baseMovementData.map(m => {
        if (account.normal_balance === 'debit') {
            currentBalance += m.debit - m.credit;
        } else {
            currentBalance += m.credit - m.debit;
        }
        return { ...m, balance: currentBalance };
    });

    const totalDebit = movementData.reduce((sum, m) => sum + m.debit, 0);
    const totalCredit = movementData.reduce((sum, m) => sum + m.credit, 0);

    return {
        account: {
            id: account.id,
            name: account.name
        },
        period: { startDate, endDate },
        openingBalance,
        movements: movementData,
        summary: {
            totalDebit,
            totalCredit,
            closingBalance: currentBalance
        }
    };
};

/**
 * Consolidated Movement Report for all Safes/Banks
 */
const getConsolidatedSafeMovementsReport = async (startDate, endDate) => {
    const {
        Account,
        JournalEntryLine,
        JournalEntry,
        ReferenceType,
        SalesInvoicePayment,
        SalesInvoice,
        PurchaseInvoicePayment,
        PurchaseInvoice,
        Party,
        Expense
    } = await import('../models/index.js');

    // 1. Get all accounts under root 40
    const rootAccountId = 40;
    const accounts = await Account.findAll({
        where: { parent_account_id: rootAccountId },
        attributes: ['id', 'name']
    });
    const accountIds = accounts.map(a => a.id);
    const accountMap = accounts.reduce((map, acc) => {
        map[acc.id] = acc.name;
        return map;
    }, {});

    const refTypes = await ReferenceType.findAll();
    const refTypeMap = refTypes.reduce((map, rt) => {
        map[rt.id] = rt.code;
        return map;
    }, {});

    // 2. Calculate Aggregate Opening Balance
    const openingResult = await JournalEntryLine.findOne({
        attributes: [
            [sequelize.fn('SUM', sequelize.col('debit')), 'total_debit'],
            [sequelize.fn('SUM', sequelize.col('credit')), 'total_credit']
        ],
        where: { account_id: { [Op.in]: accountIds } },
        include: [{
            model: JournalEntry,
            as: 'journal_entry',
            attributes: [],
            where: {
                entry_date: { [Op.lt]: startDate }
            }
        }],
        raw: true
    });

    const openingBalance = parseFloat(openingResult?.total_debit || 0) - parseFloat(openingResult?.total_credit || 0);

    // 3. Fetch Movements within period
    const movements = await JournalEntryLine.findAll({
        where: { account_id: { [Op.in]: accountIds } },
        include: [
            {
                model: JournalEntry,
                as: 'journal_entry',
                where: {
                    entry_date: { [Op.between]: [startDate, endDate] },
                    description: {
                        [Op.and]: [
                            { [Op.notLike]: '%(تم العكس للحذف)%' },
                            { [Op.notLike]: 'قيد عكسي لحذف المرتجع %' }
                        ]
                    }
                },
                include: [{
                    model: JournalEntryLine,
                    as: 'lines',
                    include: [{ model: Account, attributes: ['id', 'name'] }]
                }]
            }
        ],
        order: [[{ model: JournalEntry, as: 'journal_entry' }, 'entry_date', 'ASC'], ['id', 'ASC']]
    });

    let currentBalance = openingBalance;
    const baseMovementData = await Promise.all(movements.map(async line => {
        const journal = line.journal_entry;
        const debit = parseFloat(line.debit || 0);
        const credit = parseFloat(line.credit || 0);

        let contraAccountName = '';
        const refType = refTypeMap[journal.reference_type_id];

        if (refType === 'sales_payment' && journal.reference_id) {
            const payment = await SalesInvoicePayment.findByPk(journal.reference_id, {
                include: [{ model: SalesInvoice, as: 'sales_invoice', include: [{ model: Party, as: 'party' }] }]
            });
            contraAccountName = payment?.sales_invoice?.party?.name || 'تحصيل مبيعات';
        } else if (refType === 'purchase_payment' && journal.reference_id) {
            const payment = await PurchaseInvoicePayment.findByPk(journal.reference_id, {
                include: [{ model: PurchaseInvoice, as: 'purchase_invoice', include: [{ model: Party, as: 'supplier' }] }]
            });
            contraAccountName = payment?.purchase_invoice?.supplier?.name || 'سداد مشتريات';
        } else if (refType === 'expense' && journal.reference_id) {
            const expense = await Expense.findByPk(journal.reference_id);
            contraAccountName = expense?.beneficiary || 'مصروفات';
        }

        if (!contraAccountName) {
            const contraLines = journal.lines.filter(l => !accountIds.includes(l.account_id));
            contraAccountName = contraLines.length === 1
                ? contraLines[0].Account?.name
                : contraLines.length > 1
                    ? 'مذكورين'
                    : 'غير محدد';
        }

        return {
            id: line.id,
            date: journal.entry_date,
            description: journal.description,
            account_name: accountMap[line.account_id],
            reference_no: journal.id,
            debit: debit,
            credit: credit,
            contra_account: contraAccountName
        };
    }));

    // Sequential balance calculation for consolidated
    const movementData = baseMovementData.map(m => {
        currentBalance += m.debit - m.credit;
        return { ...m, balance: currentBalance };
    });

    const totalDebit = movementData.reduce((sum, m) => sum + m.debit, 0);
    const totalCredit = movementData.reduce((sum, m) => sum + m.credit, 0);

    return {
        account: { id: 'all', name: 'تقرير مجمع لكافة الصناديق والبنوك' },
        period: { startDate, endDate },
        openingBalance,
        movements: movementData,
        summary: {
            totalDebit,
            totalCredit,
            closingBalance: currentBalance
        }
    };
};

/**
 * Sales Analysis and Purchasing Recommendation Report
 */
const getSalesAnalysisReport = async (startDate, endDate) => {
    const { Product, CurrentInventory, SalesInvoiceItem, SalesInvoice, sequelize } = await import('../models/index.js');

    // 1. Get all products with their current inventory
    const products = await Product.findAll({
        attributes: ['id', 'name'],
        include: [{
            model: CurrentInventory,
            as: 'current_inventory',
            attributes: ['quantity']
        }]
    });

    // 2. Get total sales for each product in the period
    const sales = await SalesInvoiceItem.findAll({
        attributes: [
            'product_id',
            [sequelize.fn('SUM', sequelize.col('quantity')), 'total_sold']
        ],
        include: [{
            model: SalesInvoice,
            as: 'sales_invoice',
            attributes: [],
            where: {
                invoice_date: { [Op.between]: [startDate, endDate] }
            }
        }],
        group: ['product_id'],
        raw: true
    });

    const salesMap = sales.reduce((acc, item) => {
        acc[item.product_id] = parseFloat(item.total_sold || 0);
        return acc;
    }, {});

    const start = new Date(startDate);
    const end = new Date(endDate);
    const daysCount = Math.max(1, Math.ceil((end - start) / (1000 * 60 * 60 * 24)) + 1);

    // 3. Combine data and calculate recommendation
    const reportData = products.map(product => {
        const currentStock = product.current_inventory?.reduce((sum, inv) => sum + parseFloat(inv.quantity), 0) || 0;
        const totalSold = salesMap[product.id] || 0;
        const dailyAvg = parseFloat((totalSold / daysCount).toFixed(2));
        const daysToStockout = dailyAvg > 0 ? Math.floor(currentStock / dailyAvg) : (currentStock > 0 ? 'غير محدد' : 0);

        let status = 'Adequate Stock';
        let suggestedQty = 0;

        if (currentStock <= 0) {
            status = 'Need to Order';
            suggestedQty = totalSold > 0 ? totalSold : 10;
        } else if (currentStock < totalSold) {
            status = 'Need to Order';
            suggestedQty = totalSold - currentStock;
        }

        return {
            id: product.id,
            name: product.name,
            current_stock: currentStock,
            total_sold: totalSold,
            daily_avg: dailyAvg,
            days_to_stockout: daysToStockout,
            status,
            suggested_qty: suggestedQty
        };
    });

    return {
        period: { startDate, endDate },
        data: reportData,
        summary: {
            total_products: reportData.length,
            items_to_order: reportData.filter(item => item.status === 'Need to Order').length
        }
    };
};

const getAssetsReport = async (startDate, endDate) => {
    const allAssets = await Account.findAll({
        where: { account_type: 'asset' },
        raw: true
    });

    const accountsMap = {};
    allAssets.forEach(acc => {
        accountsMap[acc.id] = acc;
    });

    const getDescendants = (accountId) => {
        let ids = [accountId];
        const children = allAssets.filter(acc => acc.parent_account_id === accountId);
        for (const child of children) {
            ids = ids.concat(getDescendants(child.id));
        }
        return ids;
    };

    const isDescendantOf = (accountId, targetParentId) => {
        let current = accountsMap[accountId];
        while (current) {
            if (current.parent_account_id === targetParentId) {
                return true;
            }
            current = accountsMap[current.parent_account_id];
        }
        return false;
    };

    const reportData = [];

    for (const acc of allAssets) {
        const childIds = getDescendants(acc.id);

        const openingResult = await JournalEntryLine.findOne({
            attributes: [
                [sequelize.fn('SUM', sequelize.col('debit')), 'total_debit'],
                [sequelize.fn('SUM', sequelize.col('credit')), 'total_credit']
            ],
            where: { account_id: { [Op.in]: childIds } },
            include: [{
                model: JournalEntry,
                as: 'journal_entry',
                attributes: [],
                where: {
                    entry_date: { [Op.lt]: startDate }
                }
            }],
            raw: true
        });

        const openingDebit = parseFloat(openingResult?.total_debit || 0);
        const openingCredit = parseFloat(openingResult?.total_credit || 0);
        const openingBalance = openingDebit - openingCredit;

        const periodResult = await JournalEntryLine.findOne({
            attributes: [
                [sequelize.fn('SUM', sequelize.col('debit')), 'total_debit'],
                [sequelize.fn('SUM', sequelize.col('credit')), 'total_credit']
            ],
            where: { account_id: { [Op.in]: childIds } },
            include: [{
                model: JournalEntry,
                as: 'journal_entry',
                attributes: [],
                where: {
                    entry_date: { [Op.between]: [startDate, endDate] }
                }
            }],
            raw: true
        });

        const debit = parseFloat(periodResult?.total_debit || 0);
        const credit = parseFloat(periodResult?.total_credit || 0);
        const netMovement = debit - credit;
        const closingBalance = openingBalance + netMovement;

        const hasChildren = allAssets.some(a => a.parent_account_id === acc.id);

        let classification = 'أخرى';
        if (acc.id === 8 || isDescendantOf(acc.id, 8)) {
            classification = 'أصول ثابتة';
        } else if (acc.id === 9 || isDescendantOf(acc.id, 9)) {
            classification = 'أصول متداولة';
        } else if (acc.id === 1) {
            classification = 'إجمالي الأصول';
        }

        const parentName = acc.parent_account_id ? (accountsMap[acc.parent_account_id]?.name || '-') : '-';

        reportData.push({
            id: acc.id,
            name: acc.name,
            parent_id: acc.parent_account_id,
            parent_name: parentName,
            classification,
            is_parent: hasChildren,
            opening_balance: openingBalance,
            debit,
            credit,
            net_movement: netMovement,
            closing_balance: closingBalance
        });
    }

    const activeReport = reportData.filter(acc => 
        [1, 8, 9, 40].includes(acc.id) ||
        Math.abs(acc.opening_balance) > 0.01 || 
        Math.abs(acc.debit) > 0.01 || 
        Math.abs(acc.credit) > 0.01 || 
        Math.abs(acc.closing_balance) > 0.01
    );

    activeReport.sort((a, b) => a.id - b.id);

    const fixedAssetsTotal = reportData.find(a => a.id === 8)?.closing_balance || 0;
    const currentAssetsTotal = reportData.find(a => a.id === 9)?.closing_balance || 0;
    const totalAssets = reportData.find(a => a.id === 1)?.closing_balance || 0;

    return {
        period: { startDate, endDate },
        data: activeReport,
        summary: {
            total_fixed: fixedAssetsTotal,
            total_current: currentAssetsTotal,
            total_assets: totalAssets
        }
    };
};

/**
 * Product Average Unit Cost Report (تقرير متوسط تكلفة الوحدة من كل منتج)
 * Utilizes inventory_transaction_batches, batch_inventory, batches, products, and warehouses.
 */
const getProductAverageCostReport = async ({ warehouseId = null, startDate = null, endDate = null, onlyInStock = false, search = null } = {}) => {
    const replacements = {};

    let warehouseFilterBatch = '';
    let warehouseFilterInflow = '';
    let warehouseFilterInflowSub = '';

    if (warehouseId && warehouseId !== 'all') {
        replacements.warehouseId = Number(warehouseId);
        warehouseFilterBatch = 'AND bi.warehouse_id = :warehouseId';
        warehouseFilterInflow = 'AND it.warehouse_id = :warehouseId';
        warehouseFilterInflowSub = 'AND it_sub.warehouse_id = :warehouseId';
    }

    let dateFilterInflow = '';
    let dateFilterInflowSub = '';
    if (startDate && endDate) {
        replacements.startDate = `${startDate} 00:00:00`;
        replacements.endDate = `${endDate} 23:59:59`;
        dateFilterInflow = 'AND it.transaction_date BETWEEN :startDate AND :endDate';
        dateFilterInflowSub = 'AND it_sub.transaction_date BETWEEN :startDate AND :endDate';
    } else if (startDate) {
        replacements.startDate = `${startDate} 00:00:00`;
        dateFilterInflow = 'AND it.transaction_date >= :startDate';
        dateFilterInflowSub = 'AND it_sub.transaction_date >= :startDate';
    } else if (endDate) {
        replacements.endDate = `${endDate} 23:59:59`;
        dateFilterInflow = 'AND it.transaction_date <= :endDate';
        dateFilterInflowSub = 'AND it_sub.transaction_date <= :endDate';
    }

    let searchCondition = '';
    if (search && search.trim()) {
        replacements.searchPattern = `%${search.trim()}%`;
        searchCondition = 'WHERE p.name LIKE :searchPattern';
    }

    // 1. Fetch all products
    const products = await sequelize.query(`
        SELECT p.id, p.name, p.cost_price, p.price, u.name as unit_name
        FROM products p
        LEFT JOIN units u ON p.unit_id = u.id
        ${searchCondition}
        ORDER BY p.name ASC
    `, {
        replacements,
        type: sequelize.QueryTypes.SELECT
    });

    // 2. Fetch available batch stock with unit costs from inventory_transaction_batches
    const batchStockQuery = `
        SELECT 
            bi.warehouse_id,
            w.name as warehouse_name,
            b.product_id,
            bi.batch_id,
            b.batch_number,
            b.expiry_date,
            bi.quantity as available_quantity,
            COALESCE(
                (
                    SELECT itb.cost_per_unit 
                    FROM inventory_transaction_batches itb
                    JOIN inventory_transactions it ON itb.inventory_transaction_id = it.id
                    WHERE itb.batch_id = b.id AND it.transaction_type = 'in'
                    ORDER BY it.transaction_date ASC, itb.id ASC
                    LIMIT 1
                ),
                p.cost_price,
                0
            ) as batch_unit_cost
        FROM batch_inventory bi
        JOIN batches b ON bi.batch_id = b.id
        JOIN products p ON b.product_id = p.id
        JOIN warehouses w ON bi.warehouse_id = w.id
        WHERE bi.quantity > 0 ${warehouseFilterBatch}
        ORDER BY b.expiry_date ASC, bi.batch_id ASC
    `;
    const batchRows = await sequelize.query(batchStockQuery, {
        replacements,
        type: sequelize.QueryTypes.SELECT
    });

    // 3. Inflow summary from inventory_transaction_batches
    const inflowSummaryQuery = `
        SELECT 
            it.product_id,
            SUM(itb.quantity) as total_inflow_quantity,
            SUM(itb.quantity * itb.cost_per_unit) as total_inflow_value,
            MIN(itb.cost_per_unit) as min_inflow_cost,
            MAX(itb.cost_per_unit) as max_inflow_cost,
            COUNT(itb.id) as inflow_trx_count
        FROM inventory_transaction_batches itb
        JOIN inventory_transactions it ON itb.inventory_transaction_id = it.id
        WHERE it.transaction_type = 'in' ${warehouseFilterInflow} ${dateFilterInflow}
        GROUP BY it.product_id
    `;
    const inflowRows = await sequelize.query(inflowSummaryQuery, {
        replacements,
        type: sequelize.QueryTypes.SELECT
    });

    // 4. Last inflow cost per product
    const lastInflowQuery = `
        SELECT it.product_id, itb.cost_per_unit as last_inflow_cost
        FROM inventory_transaction_batches itb
        JOIN inventory_transactions it ON itb.inventory_transaction_id = it.id
        INNER JOIN (
            SELECT it_sub.product_id, MAX(itb_sub.id) as max_itb_id
            FROM inventory_transaction_batches itb_sub
            JOIN inventory_transactions it_sub ON itb_sub.inventory_transaction_id = it_sub.id
            WHERE it_sub.transaction_type = 'in' ${warehouseFilterInflowSub} ${dateFilterInflowSub}
            GROUP BY it_sub.product_id
        ) latest ON it.product_id = latest.product_id AND itb.id = latest.max_itb_id
    `;
    const lastInflowRows = await sequelize.query(lastInflowQuery, {
        replacements,
        type: sequelize.QueryTypes.SELECT
    });

    // Index mappings
    const batchMap = {};
    batchRows.forEach(row => {
        if (!batchMap[row.product_id]) batchMap[row.product_id] = [];
        const qty = Number(row.available_quantity || 0);
        const unitCost = Number(row.batch_unit_cost || 0);
        batchMap[row.product_id].push({
            batch_id: row.batch_id,
            batch_number: row.batch_number || 'بدون تشغيلة',
            expiry_date: row.expiry_date,
            warehouse_id: row.warehouse_id,
            warehouse_name: row.warehouse_name,
            quantity: qty,
            unit_cost: unitCost,
            total_value: Math.round(qty * unitCost * 100) / 100
        });
    });

    const inflowMap = {};
    inflowRows.forEach(r => {
        inflowMap[r.product_id] = {
            total_inflow_quantity: Number(r.total_inflow_quantity || 0),
            total_inflow_value: Number(r.total_inflow_value || 0),
            min_inflow_cost: Number(r.min_inflow_cost || 0),
            max_inflow_cost: Number(r.max_inflow_cost || 0),
            inflow_trx_count: Number(r.inflow_trx_count || 0)
        };
    });

    const lastInflowMap = {};
    lastInflowRows.forEach(r => {
        lastInflowMap[r.product_id] = Number(r.last_inflow_cost || 0);
    });

    const warehouseStats = {};

    let items = products.map(p => {
        const pBatches = batchMap[p.id] || [];
        const pInflow = inflowMap[p.id] || {
            total_inflow_quantity: 0,
            total_inflow_value: 0,
            min_inflow_cost: 0,
            max_inflow_cost: 0,
            inflow_trx_count: 0
        };

        const currentQty = pBatches.reduce((s, b) => s + b.quantity, 0);
        const currentStockValue = pBatches.reduce((s, b) => s + b.total_value, 0);
        const catalogCost = Number(p.cost_price || 0);
        const sellingPrice = Number(p.price || 0);

        const currentAvgUnitCost = currentQty > 0
            ? currentStockValue / currentQty
            : (pInflow.total_inflow_quantity > 0 ? pInflow.total_inflow_value / pInflow.total_inflow_quantity : catalogCost);

        const inflowAvgCost = pInflow.total_inflow_quantity > 0
            ? pInflow.total_inflow_value / pInflow.total_inflow_quantity
            : 0;

        const costVariance = currentAvgUnitCost - catalogCost;
        const profitMarginPct = sellingPrice > 0
            ? ((sellingPrice - currentAvgUnitCost) / sellingPrice) * 100
            : 0;

        // Warehouse stats
        pBatches.forEach(b => {
            if (!warehouseStats[b.warehouse_name]) {
                warehouseStats[b.warehouse_name] = { name: b.warehouse_name, quantity: 0, value: 0 };
            }
            warehouseStats[b.warehouse_name].quantity += b.quantity;
            warehouseStats[b.warehouse_name].value += b.total_value;
        });

        return {
            product_id: p.id,
            product_name: p.name,
            unit_name: p.unit_name || 'قطعة',
            catalog_cost_price: catalogCost,
            selling_price: sellingPrice,
            current_quantity: currentQty,
            current_stock_value: Math.round(currentStockValue * 100) / 100,
            current_avg_unit_cost: Math.round(currentAvgUnitCost * 100) / 100,
            cost_variance: Math.round(costVariance * 100) / 100,
            profit_margin_pct: Math.round(profitMarginPct * 10) / 10,
            total_inflow_quantity: pInflow.total_inflow_quantity,
            total_inflow_value: Math.round(pInflow.total_inflow_value * 100) / 100,
            inflow_avg_unit_cost: Math.round(inflowAvgCost * 100) / 100,
            min_inflow_cost: pInflow.min_inflow_cost,
            max_inflow_cost: pInflow.max_inflow_cost,
            last_inflow_cost: lastInflowMap[p.id] || pInflow.max_inflow_cost || catalogCost,
            inflow_transactions_count: pInflow.inflow_trx_count,
            batches: pBatches
        };
    });

    const isOnlyInStock = onlyInStock === true || onlyInStock === 'true';
    if (isOnlyInStock) {
        items = items.filter(i => i.current_quantity > 0);
    }

    const totalStockQty = items.reduce((s, i) => s + i.current_quantity, 0);
    const totalStockVal = items.reduce((s, i) => s + i.current_stock_value, 0);
    const totalInflowQty = items.reduce((s, i) => s + i.total_inflow_quantity, 0);
    const totalInflowVal = items.reduce((s, i) => s + i.total_inflow_value, 0);

    const summary = {
        total_products_count: items.length,
        in_stock_products_count: items.filter(i => i.current_quantity > 0).length,
        total_stock_quantity: totalStockQty,
        total_stock_value: Math.round(totalStockVal * 100) / 100,
        overall_weighted_avg_cost: totalStockQty > 0 ? Math.round((totalStockVal / totalStockQty) * 100) / 100 : 0,
        total_inflow_quantity: totalInflowQty,
        total_inflow_value: Math.round(totalInflowVal * 100) / 100,
        overall_inflow_avg_cost: totalInflowQty > 0 ? Math.round((totalInflowVal / totalInflowQty) * 100) / 100 : 0
    };

    // Charts
    const topValueProducts = [...items]
        .sort((a, b) => b.current_stock_value - a.current_stock_value)
        .slice(0, 10)
        .map(i => ({
            name: i.product_name,
            value: i.current_stock_value,
            quantity: i.current_quantity,
            avgCost: i.current_avg_unit_cost
        }));

    const costComparisonChart = [...items]
        .filter(i => i.current_avg_unit_cost > 0 || i.catalog_cost_price > 0 || i.selling_price > 0)
        .sort((a, b) => b.current_stock_value - a.current_stock_value)
        .slice(0, 8)
        .map(i => ({
            name: i.product_name,
            avgCost: i.current_avg_unit_cost,
            catalogCost: i.catalog_cost_price,
            sellingPrice: i.selling_price
        }));

    const warehouseDistribution = Object.values(warehouseStats)
        .sort((a, b) => b.value - a.value)
        .map(w => ({
            name: w.name,
            quantity: w.quantity,
            value: Math.round(w.value * 100) / 100
        }));

    return {
        summary,
        items,
        charts: {
            topValueProducts,
            costComparisonChart,
            warehouseDistribution
        }
    };
};

/**
 * Smart Financial Analysis Report
 * Designed to be professional, executive, yet simple enough for non-accountants to understand immediately.
 */
const getFinancialAnalysis = async (startDate, endDate) => {
    const {
        Account,
        JournalEntryLine,
        JournalEntry,
        SalesInvoice,
        SalesInvoicePayment,
        PurchaseInvoice,
        Expense,
        sequelize
    } = await import('../models/index.js');
    const { Op } = await import('sequelize');

    const todayStr = new Date().toISOString().split('T')[0];
    const currentYear = new Date().getFullYear();
    const effectiveStart = startDate || `${currentYear}-01-01`;
    const effectiveEnd = endDate || todayStr;

    // 1. Load all accounts once in-memory
    const allAccounts = await Account.findAll({ raw: true });
    const accMap = {};
    allAccounts.forEach(a => accMap[a.id] = a);

    const getChildIds = (parentId) => {
        let ids = [parentId];
        const children = allAccounts.filter(a => a.parent_account_id === parentId);
        for (const c of children) {
            ids = ids.concat(getChildIds(c.id));
        }
        return ids;
    };

    // Category Root IDs
    const REVENUE_ROOT_ID = 5;
    const DIRECT_EXPENSES_ID = 3;
    const INDIRECT_EXPENSES_ID = 4;
    const ASSETS_ROOT_ID = 1;
    const FIXED_ASSETS_ID = 8;
    const CURRENT_ASSETS_ID = 9;
    const CASH_BANKS_ID = 40;
    const CUSTOMERS_ID = 47;
    const INVENTORY_ID = 49;
    const LIABILITIES_ROOT_ID = 2;
    const CURRENT_LIABILITIES_ID = 12;
    const SUPPLIERS_ID = 62;
    const EQUITY_ROOT_ID = 7;

    const periodWhere = {
        entry_date: { [Op.between]: [effectiveStart, effectiveEnd] }
    };
    const cumulativeWhere = {
        entry_date: { [Op.lte]: effectiveEnd }
    };

    const getPeriodBalance = async (accountIds, normalBalance = 'debit') => {
        if (!accountIds || accountIds.length === 0) return 0;
        const res = await JournalEntryLine.findOne({
            attributes: [
                [sequelize.fn('SUM', sequelize.col('debit')), 'total_debit'],
                [sequelize.fn('SUM', sequelize.col('credit')), 'total_credit']
            ],
            where: { account_id: { [Op.in]: accountIds } },
            include: [{
                model: JournalEntry,
                as: 'journal_entry',
                attributes: [],
                where: periodWhere
            }],
            raw: true
        });
        const deb = parseFloat(res?.total_debit || 0);
        const cred = parseFloat(res?.total_credit || 0);
        return normalBalance === 'credit' ? cred - deb : deb - cred;
    };

    const getCumulativeBalance = async (accountIds, normalBalance = 'debit') => {
        if (!accountIds || accountIds.length === 0) return 0;
        const res = await JournalEntryLine.findOne({
            attributes: [
                [sequelize.fn('SUM', sequelize.col('debit')), 'total_debit'],
                [sequelize.fn('SUM', sequelize.col('credit')), 'total_credit']
            ],
            where: { account_id: { [Op.in]: accountIds } },
            include: [{
                model: JournalEntry,
                as: 'journal_entry',
                attributes: [],
                where: cumulativeWhere
            }],
            raw: true
        });
        const deb = parseFloat(res?.total_debit || 0);
        const cred = parseFloat(res?.total_credit || 0);
        return normalBalance === 'credit' ? cred - deb : deb - cred;
    };

    const getChildBreakdown = async (parentId, isCumulative = false, normalBalance = 'debit') => {
        const directChildren = allAccounts.filter(a => a.parent_account_id === parentId);
        const list = [];
        for (const child of directChildren) {
            const ids = getChildIds(child.id);
            const bal = isCumulative
                ? await getCumulativeBalance(ids, normalBalance)
                : await getPeriodBalance(ids, normalBalance);
            if (Math.abs(bal) > 0.01) {
                list.push({
                    id: child.id,
                    name: child.name,
                    amount: Math.round(bal * 100) / 100,
                    balance: Math.round(bal * 100) / 100
                });
            }
        }
        return list.sort((a, b) => Math.abs(b.amount) - Math.abs(a.amount));
    };

    // 2. Perform Income Statement queries
    const revChildIds = getChildIds(REVENUE_ROOT_ID);
    const directExpChildIds = getChildIds(DIRECT_EXPENSES_ID);
    const indirectExpChildIds = getChildIds(INDIRECT_EXPENSES_ID);

    const [totalRevenue, directExpenses, indirectExpenses] = await Promise.all([
        getPeriodBalance(revChildIds, 'credit'),
        getPeriodBalance(directExpChildIds, 'debit'),
        getPeriodBalance(indirectExpChildIds, 'debit')
    ]);

    const grossProfit = totalRevenue - directExpenses;
    const netProfit = grossProfit - indirectExpenses;
    const totalExpenses = directExpenses + indirectExpenses;

    const grossMarginPct = totalRevenue > 0 ? Math.round((grossProfit / totalRevenue) * 1000) / 10 : 0;
    const netMarginPct = totalRevenue > 0 ? Math.round((netProfit / totalRevenue) * 1000) / 10 : 0;
    const operatingExpenseRatio = totalRevenue > 0 ? Math.round((indirectExpenses / totalRevenue) * 1000) / 10 : 0;
    const costOfGoodsSoldRatio = totalRevenue > 0 ? Math.round((directExpenses / totalRevenue) * 1000) / 10 : 0;
    const roiOnExpenses = totalExpenses > 0 ? Math.round((netProfit / totalExpenses) * 1000) / 10 : 0;

    // 3. Perform Balance Sheet queries (Cumulative as of effectiveEnd)
    const curAssetChildIds = getChildIds(CURRENT_ASSETS_ID);
    const fixedAssetChildIds = getChildIds(FIXED_ASSETS_ID);
    const allAssetChildIds = getChildIds(ASSETS_ROOT_ID);
    const curLiabChildIds = getChildIds(CURRENT_LIABILITIES_ID);
    const allLiabChildIds = getChildIds(LIABILITIES_ROOT_ID);
    const equityChildIds = getChildIds(EQUITY_ROOT_ID);

    const cashChildIds = getChildIds(CASH_BANKS_ID);
    const receivablesChildIds = getChildIds(CUSTOMERS_ID);
    const inventoryChildIds = getChildIds(INVENTORY_ID);
    const suppliersChildIds = getChildIds(SUPPLIERS_ID);

    const [
        totalAssets,
        fixedAssets,
        currentAssets,
        cashAndBanks,
        receivables,
        inventory,
        totalLiabilities,
        currentLiabilities,
        suppliersPayable,
        equity
    ] = await Promise.all([
        getCumulativeBalance(allAssetChildIds, 'debit'),
        getCumulativeBalance(fixedAssetChildIds, 'debit'),
        getCumulativeBalance(curAssetChildIds, 'debit'),
        getCumulativeBalance(cashChildIds, 'debit'),
        getCumulativeBalance(receivablesChildIds, 'debit'),
        getCumulativeBalance(inventoryChildIds, 'debit'),
        getCumulativeBalance(allLiabChildIds, 'credit'),
        getCumulativeBalance(curLiabChildIds, 'credit'),
        getCumulativeBalance(suppliersChildIds, 'credit'),
        getCumulativeBalance(equityChildIds, 'credit')
    ]);

    const otherCurrentAssets = Math.max(0, currentAssets - (cashAndBanks + receivables + inventory));
    const workingCapital = currentAssets - currentLiabilities;

    // Financial Ratios
    const currentRatio = currentLiabilities > 0 ? Math.round((currentAssets / currentLiabilities) * 100) / 100 : (currentAssets > 0 ? 99 : 0);
    const quickRatio = currentLiabilities > 0 ? Math.round(((cashAndBanks + receivables) / currentLiabilities) * 100) / 100 : ((cashAndBanks + receivables) > 0 ? 99 : 0);
    const cashRatio = currentLiabilities > 0 ? Math.round((cashAndBanks / currentLiabilities) * 100) / 100 : (cashAndBanks > 0 ? 99 : 0);
    const debtToAssetsPct = totalAssets > 0 ? Math.round((totalLiabilities / totalAssets) * 1000) / 10 : 0;
    const debtToEquityPct = equity > 0 ? Math.round((totalLiabilities / equity) * 1000) / 10 : 0;

    // 4. Sales & Operations Data in period
    const [salesInvoiceStats, paymentsStats] = await Promise.all([
        SalesInvoice.findOne({
            attributes: [
                [sequelize.fn('COUNT', sequelize.col('id')), 'invoices_count'],
                [sequelize.fn('SUM', sequelize.col('total_amount')), 'invoices_sum']
            ],
            where: {
                invoice_date: { [Op.between]: [effectiveStart, effectiveEnd] },
                invoice_type: 'normal',
                invoice_status: { [Op.notIn]: ['cancelled', 'draft'] }
            },
            raw: true
        }),
        SalesInvoicePayment.findOne({
            attributes: [
                [sequelize.fn('COUNT', sequelize.col('id')), 'payments_count'],
                [sequelize.fn('SUM', sequelize.col('amount')), 'payments_sum']
            ],
            where: {
                payment_date: { [Op.between]: [effectiveStart, effectiveEnd] }
            },
            raw: true
        })
    ]);

    const invoicesCount = parseInt(salesInvoiceStats?.invoices_count || 0);
    const invoicesTotal = parseFloat(salesInvoiceStats?.invoices_sum || 0);
    const avgInvoiceAmount = invoicesCount > 0 ? Math.round((invoicesTotal / invoicesCount) * 100) / 100 : 0;
    const collectionsTotal = parseFloat(paymentsStats?.payments_sum || 0);
    const collectionEfficiencyPct = invoicesTotal > 0 ? Math.round((collectionsTotal / invoicesTotal) * 1000) / 10 : 0;

    // 5. Monthly Evolution Trend (Revenues vs Costs vs Net Profit)
    const allExpChildIds = directExpChildIds.concat(indirectExpChildIds);
    const trendRows = await JournalEntryLine.findAll({
        attributes: [
            [sequelize.fn('DATE_FORMAT', sequelize.col('journal_entry.entry_date'), '%Y-%m'), 'month'],
            [sequelize.fn('SUM', sequelize.literal('CASE WHEN account_id IN (' + revChildIds.join(',') + ') THEN (credit - debit) ELSE 0 END')), 'revenue'],
            [sequelize.fn('SUM', sequelize.literal('CASE WHEN account_id IN (' + directExpChildIds.join(',') + ') THEN (debit - credit) ELSE 0 END')), 'direct_expenses'],
            [sequelize.fn('SUM', sequelize.literal('CASE WHEN account_id IN (' + indirectExpChildIds.join(',') + ') THEN (debit - credit) ELSE 0 END')), 'indirect_expenses']
        ],
        include: [{
            model: JournalEntry,
            as: 'journal_entry',
            attributes: [],
            where: periodWhere
        }],
        where: { account_id: { [Op.in]: revChildIds.concat(allExpChildIds) } },
        group: [sequelize.fn('DATE_FORMAT', sequelize.col('journal_entry.entry_date'), '%Y-%m')],
        order: [[sequelize.fn('DATE_FORMAT', sequelize.col('journal_entry.entry_date'), '%Y-%m'), 'ASC']],
        raw: true
    });

    const arabicMonths = {
        '01': 'يناير', '02': 'فبراير', '03': 'مارس', '04': 'أبريل',
        '05': 'مايو', '06': 'يونيو', '07': 'يوليو', '08': 'أغسطس',
        '09': 'سبتمبر', '10': 'أكتوبر', '11': 'نوفمبر', '12': 'ديسمبر'
    };

    const monthlyTrend = trendRows.map(r => {
        const rev = Math.round(parseFloat(r.revenue || 0) * 100) / 100;
        const dir = Math.round(parseFloat(r.direct_expenses || 0) * 100) / 100;
        const ind = Math.round(parseFloat(r.indirect_expenses || 0) * 100) / 100;
        const net = Math.round((rev - dir - ind) * 100) / 100;
        const parts = (r.month || '').split('-');
        const monthLabel = parts.length === 2 ? `${arabicMonths[parts[1]] || parts[1]} ${parts[0]}` : r.month;
        return {
            month: r.month,
            monthLabel,
            revenue: rev,
            direct_expenses: dir,
            indirect_expenses: ind,
            total_expenses: Math.round((dir + ind) * 100) / 100,
            net_profit: net,
            profit_margin: rev > 0 ? Math.round((net / rev) * 1000) / 10 : 0
        };
    });

    // 6. Detailed breakdowns for drill down
    const [revenueDetails, directExpensesDetails, indirectExpensesDetails, currentAssetsDetails, currentLiabilitiesDetails] = await Promise.all([
        getChildBreakdown(REVENUE_ROOT_ID, false, 'credit'),
        getChildBreakdown(DIRECT_EXPENSES_ID, false, 'debit'),
        getChildBreakdown(INDIRECT_EXPENSES_ID, false, 'debit'),
        getChildBreakdown(CURRENT_ASSETS_ID, true, 'debit'),
        getChildBreakdown(CURRENT_LIABILITIES_ID, true, 'credit')
    ]);

    // 7. Calculate Health Score (0 - 100)
    let score = 0;
    // Profitability component (Max 35)
    if (netMarginPct >= 20) score += 35;
    else if (netMarginPct >= 12) score += 28;
    else if (netMarginPct >= 5) score += 20;
    else if (netMarginPct > 0) score += 12;
    else score += 0;

    // Liquidity component (Max 35)
    if (currentRatio >= 1.5 && currentRatio <= 3.5) score += 35;
    else if (currentRatio > 3.5) score += 30;
    else if (currentRatio >= 1.2) score += 25;
    else if (currentRatio >= 1.0) score += 18;
    else score += 5;

    // Collections & Efficiency component (Max 20)
    if (collectionEfficiencyPct >= 75) score += 20;
    else if (collectionEfficiencyPct >= 50) score += 15;
    else if (collectionEfficiencyPct >= 30) score += 10;
    else score += 5;

    // Debt/Solvency component (Max 10)
    if (debtToAssetsPct <= 20) score += 10;
    else if (debtToAssetsPct <= 45) score += 7;
    else if (debtToAssetsPct <= 70) score += 4;
    else score += 1;

    let healthStatus = 'ممتاز';
    let healthColor = '#2e7d32'; // green
    let healthBg = '#e8f5e9';
    let healthBadge = 'أداء مالي استثنائي وقوي';

    if (score < 50) {
        healthStatus = 'يحتاج انتباه وتدخل';
        healthColor = '#d32f2f'; // red
        healthBg = '#ffebee';
        healthBadge = 'مخاطر سيولة أو ربحية تتطلب تصحيحاً';
    } else if (score < 70) {
        healthStatus = 'مستقر ومتوازن';
        healthColor = '#ed6c02'; // orange
        healthBg = '#fff3e0';
        healthBadge = 'وضع آمن مع فرص واضحة للتحسين';
    } else if (score < 85) {
        healthStatus = 'جيد جداً';
        healthColor = '#1976d2'; // blue
        healthBg = '#e3f2fd';
        healthBadge = 'صحة مالية ممتازة ومستقرة';
    }

    // 8. Plain Arabic Executive Summary (ملخص تنفيذي يفهمه أي شخص)
    const summaryText = `خلال الفترة المحددة، حققت الشركة إجمالي إيرادات بقيمة ${new Intl.NumberFormat('ar-EG').format(Math.round(totalRevenue))} جنيه، وحققت صافي ربح فعلي بعد خصم جميع التكاليف والمصاريف قدره ${new Intl.NumberFormat('ar-EG').format(Math.round(netProfit))} جنيه بهامش ربح صافي ${netMarginPct}%. يبلغ رصيد النقدية والسيولة الجاهزة بالخزائن والبنوك ${new Intl.NumberFormat('ar-EG').format(Math.round(cashAndBanks))} جنيه، بينما تمتلك الشركة أصولاً متداولة تغطي ديونها والتزاماتها العاجلة بنسبة ${currentRatio} مرة، مما يمنحها وضعاً مالياً بتقدير "${healthStatus}".`;

    // 9. Smart Insights & Recommendations (التشخيص والتوصيات الذكية)
    const insights = [];

    // Profitability insight
    if (netMarginPct >= 15) {
        insights.push({
            type: 'positive',
            category: 'profitability',
            title: 'ربحية قوية وممتازة',
            description: `هامش صافي الربح يبلغ ${netMarginPct}%، وهو مؤشر قوي على أن النشاط يدر عائداً ممتازاً بعد تغطية تكلفة البضاعة وكافة المصروفات.`,
            simpleExplanation: `من كل 100 جنيه مبيعات، يتبقى في جيب الشركة ${netMarginPct} جنيه ربح خالص.`
        });
    } else if (netMarginPct > 0) {
        insights.push({
            type: 'tip',
            category: 'profitability',
            title: 'الربحية مقبولة مع فرصة للتحسين',
            description: `هامش صافي الربح عند ${netMarginPct}%. يمكن تعزيز الربحية عن طريق تقليل المصروفات التشغيلية أو زيادة هامش ربح الأصناف الأكثر طلباً.`,
            simpleExplanation: `الشركة تحقق أرباحاً ولكن المصروفات تقتطع جزءاً كبيراً من المكسب.`
        });
    } else {
        insights.push({
            type: 'warning',
            category: 'profitability',
            title: 'صافي خسارة في الفترة',
            description: `المصروفات الإجمالية تفوق الإيرادات المحققة في هذه الفترة بمقدار ${Math.abs(Math.round(netProfit))} جنيه. يُرجى مراجعة تسعير المنتجات وحجم الإنفاق.`,
            simpleExplanation: `المصاريف حالياً أعلى من الدخل.`
        });
    }

    // Liquidity & Solvency insight
    if (currentRatio >= 1.5) {
        insights.push({
            type: 'positive',
            category: 'liquidity',
            title: 'قدرة فائقة على سداد الالتزامات والديون',
            description: `نسبة التداول تبلغ ${currentRatio} مرة، ولديك كاش متوفر يبلغ ${new Intl.NumberFormat('ar-EG').format(Math.round(cashAndBanks))} جنيه، مما يضمن أماناً مالياً تاماً ضد أي تعثر.`,
            simpleExplanation: `لكل جنيه دين عليك، تمتلك الشركة ${currentRatio} جنيه أصولاً لتسديده فوراً.`
        });
    } else if (currentRatio >= 1.0) {
        insights.push({
            type: 'tip',
            category: 'liquidity',
            title: 'السيولة كافية لسداد الديون القريبة',
            description: `نسبة التداول تبلغ ${currentRatio} مرة. السيولة تغطي الالتزامات ولكن ينصح بتعزيز الرصيد النقدي للحالات الطارئة.`,
            simpleExplanation: `الأصول تغطي الديون بالظبط، ويفضل الحفاظ على فائض نقدي أكبر.`
        });
    } else {
        insights.push({
            type: 'warning',
            category: 'liquidity',
            title: 'تنبيه: عجز في السيولة المتداولة',
            description: `الخصوم المتداولة أعلى من الأصول المتداولة. يجب جدولة الديون وتكثيف التحصيل لتحسين السيولة النقدية.`,
            simpleExplanation: `الديون القريبة أعلى من الأموال السريعة المتاحة.`
        });
    }

    // Receivables insight
    const receivablesPctOfAssets = currentAssets > 0 ? Math.round((receivables / currentAssets) * 100) : 0;
    if (receivablesPctOfAssets > 35) {
        insights.push({
            type: 'warning',
            category: 'receivables',
            title: 'تركز مالي كبير في مديونيات العملاء (فلوسك في السوق)',
            description: `مديونيات العملاء تبلغ ${new Intl.NumberFormat('ar-EG').format(Math.round(receivables))} جنيه وتمثل ${receivablesPctOfAssets}% من أصولك المتداولة. يُوصى بوضع حوافز للسداد النقدي وتقليل البيع الآجل غير المضمون.`,
            simpleExplanation: `جزء كبير من أموالك مجمد عند العملاء ويجب تحصيله ليدخل الخزينة كاش.`
        });
    } else {
        insights.push({
            type: 'positive',
            category: 'receivables',
            title: 'توازن جيد في مديونيات العملاء',
            description: `مديونيات العملاء تحت السيطرة وتمثل ${receivablesPctOfAssets}% فقط من الأصول المتداولة، مع معدل تحصيل كاش جيد.`,
            simpleExplanation: `أموالك في السوق متوازنة والتحصيل منتظم.`
        });
    }

    // Operating Cost Insight
    if (operatingExpenseRatio > 35) {
        const topExpense = indirectExpensesDetails[0];
        insights.push({
            type: 'tip',
            category: 'expenses',
            title: 'المصروفات التشغيلية مرتفعة نسبياً',
            description: `المصروفات غير المباشرة تستهلك ${operatingExpenseRatio}% من الإيرادات. أعلى بند إنفاق هو "${topExpense?.name || 'مصروفات أخرى'}" بقيمة ${new Intl.NumberFormat('ar-EG').format(topExpense?.amount || 0)} جنيه.`,
            simpleExplanation: `مراجعة بنود الإنفاق الأعلى قد توفر آلاف الجنيهات وتزيد صافي الربح فوراً.`
        });
    }

    // Inventory Insight
    const inventoryPctOfAssets = currentAssets > 0 ? Math.round((inventory / currentAssets) * 100) : 0;
    insights.push({
        type: 'tip',
        category: 'inventory',
        title: 'حجم المخزون المتاح للبيع والتشغيل',
        description: `قيمة المخزون الحالي تبلغ ${new Intl.NumberFormat('ar-EG').format(Math.round(inventory))} جنيه (${inventoryPctOfAssets}% من الأصول المتداولة). تأكد من سرعة دوران البضاعة الراكدة لعدم تجميد السيولة.`,
        simpleExplanation: `لديك بضاعة بالمخازن كافية لتلبية الطلبيات ودعم المبيعات المستمرة.`
    });

    // 10. Chart-ready formatted packages
    const poundBreakdown = [
        {
            name: 'تكلفة البضاعة المباشرة',
            value: Math.round(directExpenses * 100) / 100,
            percentage: costOfGoodsSoldRatio,
            color: '#ef5350'
        },
        {
            name: 'المصروفات التشغيلية والعمومية',
            value: Math.round(indirectExpenses * 100) / 100,
            percentage: operatingExpenseRatio,
            color: '#ffa726'
        },
        {
            name: 'صافي الربح المتبقي',
            value: Math.max(0, Math.round(netProfit * 100) / 100),
            percentage: Math.max(0, netMarginPct),
            color: '#66bb6a'
        }
    ];

    const currentAssetsStructure = [
        { name: 'نقدية وبنوك', value: Math.round(cashAndBanks * 100) / 100, color: '#4caf50' },
        { name: 'مديونيات عملاء', value: Math.round(receivables * 100) / 100, color: '#2196f3' },
        { name: 'مخزون بضاعة', value: Math.round(inventory * 100) / 100, color: '#ff9800' },
        { name: 'أصول متداولة أخرى', value: Math.round(otherCurrentAssets * 100) / 100, color: '#9c27b0' }
    ].filter(item => item.value > 0);

    const obligationsVsLiquidity = [
        { name: 'كاش جاهز بالبنوك والخزن', amount: Math.round(cashAndBanks * 100) / 100, type: 'liquid' },
        { name: 'فلوس لك عند العملاء', amount: Math.round(receivables * 100) / 100, type: 'liquid' },
        { name: 'مستحقات الموردين والديون', amount: Math.round(currentLiabilities * 100) / 100, type: 'debt' }
    ];

    // Fetch full receivables / market breakdown
    let customerDebtsData = [];
    try {
        const receivablesReport = await getCustomerReceivablesReport(effectiveStart, effectiveEnd);
        customerDebtsData = receivablesReport?.data || [];
    } catch (e) {
        console.error('Error fetching customer receivables in financial analysis:', e);
    }

    const marketAndDebts = {
        totalReceivables: Math.round(receivables * 100) / 100,
        totalLiabilities: Math.round(currentLiabilities * 100) / 100,
        netMarketBalance: Math.round((receivables - currentLiabilities) * 100) / 100,
        totalCustomersWithDebt: customerDebtsData.length,
        avgDebtPerCustomer: customerDebtsData.length > 0 ? Math.round(receivables / customerDebtsData.length) : 0,
        topDebtors: customerDebtsData.slice(0, 10),
        allDebtors: customerDebtsData,
        liabilityAccounts: currentLiabilitiesDetails,
        receivableAccounts: currentAssetsDetails.filter(a => [47, 48, 116].includes(a.id))
    };

    return {
        period: {
            startDate: effectiveStart,
            endDate: effectiveEnd
        },
        marketAndDebts,
        healthIndex: {
            score,
            status: healthStatus,
            badge: healthBadge,
            color: healthColor,
            bgColor: healthBg,
            summaryText
        },
        incomeStatement: {
            totalRevenue: Math.round(totalRevenue * 100) / 100,
            directExpenses: Math.round(directExpenses * 100) / 100,
            grossProfit: Math.round(grossProfit * 100) / 100,
            indirectExpenses: Math.round(indirectExpenses * 100) / 100,
            netProfit: Math.round(netProfit * 100) / 100,
            totalExpenses: Math.round(totalExpenses * 100) / 100,
            grossMarginPct,
            netMarginPct,
            operatingExpenseRatio,
            costOfGoodsSoldRatio,
            roiOnExpenses
        },
        balanceSheet: {
            totalAssets: Math.round(totalAssets * 100) / 100,
            fixedAssets: Math.round(fixedAssets * 100) / 100,
            currentAssets: Math.round(currentAssets * 100) / 100,
            cashAndBanks: Math.round(cashAndBanks * 100) / 100,
            receivables: Math.round(receivables * 100) / 100,
            inventory: Math.round(inventory * 100) / 100,
            otherCurrentAssets: Math.round(otherCurrentAssets * 100) / 100,
            totalLiabilities: Math.round(totalLiabilities * 100) / 100,
            currentLiabilities: Math.round(currentLiabilities * 100) / 100,
            suppliersPayable: Math.round(suppliersPayable * 100) / 100,
            equity: Math.round(equity * 100) / 100,
            workingCapital: Math.round(workingCapital * 100) / 100
        },
        ratios: {
            currentRatio,
            quickRatio,
            cashRatio,
            debtToAssetsPct,
            debtToEquityPct,
            collectionEfficiencyPct
        },
        operations: {
            invoicesCount,
            invoicesTotal: Math.round(invoicesTotal * 100) / 100,
            avgInvoiceAmount,
            collectionsTotal: Math.round(collectionsTotal * 100) / 100
        },
        charts: {
            monthlyTrend,
            poundBreakdown,
            currentAssetsStructure,
            obligationsVsLiquidity
        },
        details: {
            revenue: revenueDetails,
            directExpenses: directExpensesDetails,
            indirectExpenses: indirectExpensesDetails,
            currentAssets: currentAssetsDetails,
            currentLiabilities: currentLiabilitiesDetails
        },
        insights
    };
};

export default {
    getFinancialAnalysis,
    getProductAverageCostReport,
    getAssetsReport,
    getDashboardSummary,
    getTopSellingProducts,
    getLowStockItems,
    getSalesReport,
    getPurchasesReport,
    getExpensesReport,
    getJobOrdersReport,
    getWarehouseReport,
    getIssueVouchersReport,
    getIssueVouchersEmployeeSummary,
    getOpeningSalesInvoicesReport,
    getZakatReport,
    getProfitReport,
    getCustomerReceivablesReport,
    getJournalExpensesReport,
    getBankAndCashReport,
    getSafeMovementsReport,
    getConsolidatedSafeMovementsReport,
    getSalesAnalysisReport,
    getGeneralLedgerReport: async (accountId, startDate, endDate) => {
        const {
            Account,
            JournalEntryLine,
            JournalEntry,
            ReferenceType,
            SalesInvoicePayment,
            SalesInvoice,
            PurchaseInvoicePayment,
            PurchaseInvoice,
            Party,
            Expense
        } = await import('../models/index.js');

        const account = await Account.findByPk(accountId, { attributes: ['id', 'name', 'account_type', 'normal_balance'] });
        if (!account) throw new Error('Account not found');

        const refTypes = await ReferenceType.findAll();
        const refTypeMap = refTypes.reduce((map, rt) => {
            map[rt.id] = rt.code;
            return map;
        }, {});

        // 1. Calculate Opening Balance (Sum all before startDate)
        const openingResult = await JournalEntryLine.findOne({
            attributes: [
                [sequelize.fn('SUM', sequelize.col('debit')), 'total_debit'],
                [sequelize.fn('SUM', sequelize.col('credit')), 'total_credit']
            ],
            where: { account_id: accountId },
            include: [{
                model: JournalEntry,
                as: 'journal_entry',
                attributes: [],
                where: {
                    entry_date: { [Op.lt]: startDate }
                }
            }],
            raw: true
        });

        const openingDebit = parseFloat(openingResult?.total_debit || 0);
        const openingCredit = parseFloat(openingResult?.total_credit || 0);

        // Balance = Debit - Credit for normal debit accounts, Credit - Debit for others
        let openingBalance = account.normal_balance === 'debit'
            ? openingDebit - openingCredit
            : openingCredit - openingDebit;

        // 2. Fetch Movements within period
        const movements = await JournalEntryLine.findAll({
            where: { account_id: accountId },
            include: [
                {
                    model: JournalEntry,
                    as: 'journal_entry',
                    where: {
                        entry_date: { [Op.between]: [startDate, endDate] },
                        description: {
                            [Op.and]: [
                                { [Op.notLike]: '%(تم العكس للحذف)%' },
                                { [Op.notLike]: 'قيد عكسي لحذف المرتجع %' }
                            ]
                        }
                    },
                    include: [{
                        model: JournalEntryLine,
                        as: 'lines',
                        include: [{ model: Account, attributes: ['id', 'name'] }]
                    }]
                }
            ],
            order: [[{ model: JournalEntry, as: 'journal_entry' }, 'entry_date', 'ASC'], ['id', 'ASC']]
        });

        let currentBalance = openingBalance;
        const movementData = [];

        for (const line of movements) {
            const journal = line.journal_entry;
            const originalDebit = parseFloat(line.debit || 0);
            const originalCredit = parseFloat(line.credit || 0);
            const isDebitSide = originalDebit > 0;

            // Get all lines of this journal entry to find contra-accounts
            const allLines = journal.lines;
            const contraSideLines = allLines.filter(l => isDebitSide ? parseFloat(l.credit || 0) > 0 : parseFloat(l.debit || 0) > 0);
            const totalContraAmount = contraSideLines.reduce((sum, l) => sum + parseFloat(isDebitSide ? l.credit : l.debit), 0);

            // Determine if we should split
            // If we have multiple contra-accounts, we split this line into multiple report rows
            if (contraSideLines.length > 0) {
                for (const contraLine of contraSideLines) {
                    const contraAmount = parseFloat(isDebitSide ? contraLine.credit : contraLine.debit);
                    const ratio = totalContraAmount > 0 ? (contraAmount / totalContraAmount) : (1 / contraSideLines.length);

                    const decomposedDebit = isDebitSide ? (originalDebit * ratio) : 0;
                    const decomposedCredit = !isDebitSide ? (originalCredit * ratio) : 0;

                    // Calculate running balance per decomposed row
                    if (account.normal_balance === 'debit') {
                        currentBalance += decomposedDebit - decomposedCredit;
                    } else {
                        currentBalance += decomposedCredit - decomposedDebit;
                    }

                    // Identify Contra Account Name (Priority: Party Name if exists, then Account Name)
                    let contraAccountName = '';
                    const refType = refTypeMap[journal.reference_type_id];

                    // Check if there's a specific party linked to this journal entry
                    if (refType === 'sales_payment' && journal.reference_id) {
                        const payment = await SalesInvoicePayment.findByPk(journal.reference_id, {
                            include: [{ model: SalesInvoice, as: 'sales_invoice', include: [{ model: Party, as: 'party' }] }]
                        });
                        contraAccountName = payment?.sales_invoice?.party?.name;
                    } else if (refType === 'purchase_payment' && journal.reference_id) {
                        const payment = await PurchaseInvoicePayment.findByPk(journal.reference_id, {
                            include: [{ model: PurchaseInvoice, as: 'purchase_invoice', include: [{ model: Party, as: 'supplier' }] }]
                        });
                        contraAccountName = payment?.purchase_invoice?.supplier?.name;
                    } else if (refType === 'expense' && journal.reference_id) {
                        const expense = await Expense.findByPk(journal.reference_id);
                        contraAccountName = expense?.beneficiary;
                    }

                    // Fallback to the specific account name in the contra line
                    if (!contraAccountName) {
                        contraAccountName = contraLine.Account?.name || 'غير محدد';
                    }

                    movementData.push({
                        id: `${line.id}_${contraLine.id}`,
                        date: journal.entry_date,
                        description: journal.description,
                        reference_no: journal.id,
                        debit: decomposedDebit,
                        credit: decomposedCredit,
                        balance: currentBalance,
                        contra_account: contraAccountName
                    });
                }
            } else {
                // No contra lines (should not happen in balanced accounting, but for safety)
                if (account.normal_balance === 'debit') {
                    currentBalance += originalDebit - originalCredit;
                } else {
                    currentBalance += originalCredit - originalDebit;
                }

                movementData.push({
                    id: line.id,
                    date: journal.entry_date,
                    description: journal.description,
                    reference_no: journal.id,
                    debit: originalDebit,
                    credit: originalCredit,
                    balance: currentBalance,
                    contra_account: 'بدون طرف مقابل'
                });
            }
        }

        const totalDebit = movementData.reduce((sum, m) => sum + m.debit, 0);
        const totalCredit = movementData.reduce((sum, m) => sum + m.credit, 0);

        return {
            account: {
                id: account.id,
                name: account.name,
                normal_balance: account.normal_balance
            },
            period: { startDate, endDate },
            openingBalance,
            movements: movementData,
            summary: {
                totalDebit,
                totalCredit,
                closingBalance: currentBalance
            }
        };
    }
};
