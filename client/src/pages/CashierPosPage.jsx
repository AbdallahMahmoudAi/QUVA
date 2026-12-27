import { useEffect, useMemo, useState } from "react";
import {
  Alert,
  Badge,
  Box,
  Button,
  Card,
  CardActionArea,
  CardContent,
  Chip,
  CircularProgress,
  Dialog,
  DialogActions,
  DialogContent,
  DialogTitle,
  Divider,
  FormControl,
  Grid,
  IconButton,
  InputAdornment,
  InputLabel,
  MenuItem,
  Paper,
  Select,
  Snackbar,
  Stack,
  TextField,
  Typography,
} from "@mui/material";
import {
  Add as AddIcon,
  CreditCard as CreditCardIcon,
  DeleteOutline as DeleteIcon,
  LocalCafe as CafeIcon,
  Payments as CashIcon,
  Print as PrintIcon,
  Remove as RemoveIcon,
  Search as SearchIcon,
  Settings as SettingsIcon,
  ShoppingCart as CartIcon,
} from "@mui/icons-material";
import productsApi from "../api/productsApi";
import warehousesApi from "../api/warehousesApi";
import partiesApi from "../api/partiesApi";
import accountsApi from "../api/accountsApi";
import salesInvoicesApi from "../api/salesInvoicesApi";
import salesInvoicePaymentsApi from "../api/salesInvoicePaymentsApi";

function formatMoney(value) {
  return Number(value || 0).toLocaleString("en-US", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
}

function getProductPrice(product) {
  return Number(
    product.selling_price ??
      product.sale_price ??
      product.price ??
      product.unit_price ??
      0
  );
}

function getCashAndBankAccounts(accounts) {
  if (!Array.isArray(accounts) || accounts.length === 0) return [];

  const norm = (s) =>
    String(s || "")
      .toLowerCase()
      .replace(/[أإآ]/g, "ا")
      .replace(/ة/g, "ه")
      .replace(/ى/g, "ي")
      .trim();

  // Find the parent "صندوق وبنوك" account (root ID 40 in reports.service.js)
  const parent =
    accounts.find((acc) => Number(acc.id) === 40) ||
    accounts.find((acc) => {
      const n = norm(acc.name || acc.account_name);
      return (
        ((n.includes("صندوق") || n.includes("صناديق") || n.includes("خزين")) && n.includes("بنوك")) ||
        (n.includes("cash") && n.includes("bank"))
      );
    });

  if (!parent) return [];

  // Build parent -> children map
  const childrenMap = new Map();
  for (const acc of accounts) {
    const pid = acc.parent_account_id;
    if (pid == null) continue;
    if (!childrenMap.has(pid)) childrenMap.set(pid, []);
    childrenMap.get(pid).push(acc);
  }

  // BFS to collect all descendants
  const descendants = [];
  const queue = [...(childrenMap.get(parent.id) || [])];
  const visited = new Set([parent.id]);

  while (queue.length > 0) {
    const curr = queue.shift();
    if (visited.has(curr.id)) continue;
    visited.add(curr.id);
    const kids = childrenMap.get(curr.id) || [];
    if (kids.length === 0) {
      descendants.push(curr);
    } else {
      queue.push(...kids);
    }
  }

  return descendants;
}

function isCashAccount(account) {
  const n = String(account?.name || account?.account_name || "").toLowerCase();
  return ["صندوق", "خزين", "نقد", "كاش", "cash", "safe"].some((kw) => n.includes(kw));
}

export default function CashierPosPage() {
  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);

  const [products, setProducts] = useState([]);
  const [warehouses, setWarehouses] = useState([]);
  const [customers, setCustomers] = useState([]);
  const [accounts, setAccounts] = useState([]);

  const [search, setSearch] = useState("");
  const [selectedType, setSelectedType] = useState("all");
  const [cart, setCart] = useState([]); // [{ product, quantity }]
  const [discount, setDiscount] = useState("");
  const [note, setNote] = useState("");

  // POS defaults
  const [warehouseId, setWarehouseId] = useState("");
  const [customerId, setCustomerId] = useState("");
  const [settingsOpen, setSettingsOpen] = useState(false);

  // Feedback & receipt
  const [snackbar, setSnackbar] = useState({ open: false, message: "", severity: "success" });
  const [lastReceipt, setLastReceipt] = useState(null);

  useEffect(() => {
    let active = true;
    async function loadData() {
      setLoading(true);
      try {
        const [prodRes, whRes, custRes, accRes] = await Promise.all([
          productsApi.getAll(),
          warehousesApi.getAll(),
          partiesApi.getCustomers(),
          accountsApi.getAll(),
        ]);

        if (!active) return;

        const prodList = Array.isArray(prodRes.data) ? prodRes.data : prodRes.data?.data || [];
        const whList = Array.isArray(whRes.data) ? whRes.data : whRes.data?.data || [];
        const custList = Array.isArray(custRes.data) ? custRes.data : custRes.data?.data || [];
        const accList = Array.isArray(accRes.data) ? accRes.data : accRes.data?.data || [];

        setProducts(prodList);
        setWarehouses(whList);
        setCustomers(custList);
        setAccounts(getCashAndBankAccounts(accList));

        setWarehouseId(whList[0]?.id || "");
        const walkIn = custList.find((c) => {
          const n = String(c.name || "").toLowerCase();
          return n.includes("نقد") || n.includes("كاشير") || n.includes("walk") || n.includes("cash");
        });
        setCustomerId(walkIn?.id || custList[0]?.id || "");
      } catch (err) {
        console.error("POS load error:", err);
        if (active) {
          setSnackbar({
            open: true,
            message: "حدث خطأ أثناء تحميل بيانات الكاشير",
            severity: "error",
          });
        }
      } finally {
        if (active) setLoading(false);
      }
    }
    loadData();
    return () => {
      active = false;
    };
  }, []);

  const productTypes = useMemo(() => {
    const map = new Map();
    for (const p of products) {
      const typeName = p.type?.name || p.product_type?.name || p.type_name;
      const typeId = p.type_id ?? typeName;
      if (typeId != null && typeName && !map.has(String(typeId))) {
        map.set(String(typeId), typeName);
      }
    }
    return Array.from(map.entries()).map(([id, name]) => ({ id, name }));
  }, [products]);

  const filteredProducts = useMemo(() => {
    const q = search.trim().toLowerCase();
    return products.filter((p) => {
      const typeId = String(p.type_id ?? p.type?.name ?? "");
      if (selectedType !== "all" && typeId !== selectedType) return false;
      if (!q) return true;
      const name = String(p.name || "").toLowerCase();
      const code = String(p.code || p.barcode || "").toLowerCase();
      return name.includes(q) || code.includes(q);
    });
  }, [products, search, selectedType]);

  const cartQtyMap = useMemo(() => {
    const m = new Map();
    for (const row of cart) {
      m.set(row.product.id, row.quantity);
    }
    return m;
  }, [cart]);

  const subtotal = useMemo(
    () => cart.reduce((sum, row) => sum + getProductPrice(row.product) * row.quantity, 0),
    [cart]
  );

  const discountAmount = Math.max(0, Number(discount) || 0);
  const totalAmount = Math.max(0, subtotal - discountAmount);

  function addToCart(product) {
    setCart((prev) => {
      const idx = prev.findIndex((r) => r.product.id === product.id);
      if (idx === -1) return [...prev, { product, quantity: 1 }];
      const next = [...prev];
      next[idx] = { ...next[idx], quantity: next[idx].quantity + 1 };
      return next;
    });
  }

  function updateQty(productId, delta) {
    setCart((prev) =>
      prev
        .map((row) =>
          row.product.id === productId
            ? { ...row, quantity: row.quantity + delta }
            : row
        )
        .filter((row) => row.quantity > 0)
    );
  }

  function clearCart() {
    setCart([]);
    setDiscount("");
    setNote("");
  }

  async function handleCheckout(paymentAccount) {
    if (cart.length === 0) {
      setSnackbar({ open: true, message: "السلة فارغة، اختر مشروب أو منتج أولاً", severity: "warning" });
      return;
    }
    if (!warehouseId || !customerId) {
      setSettingsOpen(true);
      setSnackbar({
        open: true,
        message: "يرجى اختيار المخزن والعميل الافتراضي من الإعدادات",
        severity: "warning",
      });
      return;
    }

    const paymentAccountId = paymentAccount?.id;
    const accountLabel = paymentAccount?.name || paymentAccount?.account_name || "حساب";
    const paymentMethod = isCashAccount(paymentAccount) ? "cash" : "bank_transfer";

    if (!paymentAccountId) {
      setSnackbar({
        open: true,
        message: "لا توجد حسابات متاحة تحت (صناديق وبنوك)",
        severity: "warning",
      });
      return;
    }

    setSubmitting(true);
    try {
      const today = new Date().toISOString().split("T")[0];
      const itemsPayload = cart.map((row) => {
        const price = getProductPrice(row.product);
        return {
          product_id: row.product.id,
          warehouse_id: warehouseId,
          quantity: row.quantity,
          bonus: 0,
          price,
          discount: 0,
          vat_rate: 0,
          total: price * row.quantity,
        };
      });

      const invoicePayload = {
        party_id: customerId,
        warehouse_id: warehouseId,
        account_id: paymentAccountId,
        invoice_date: today,
        invoice_status: "approved",
        invoice_type: "normal",
        subtotal,
        additional_discount: discountAmount,
        vat_amount: 0,
        tax_amount: 0,
        shipping_amount: 0,
        total_amount: totalAmount,
        note: note || `POS - ${accountLabel}`,
        items: itemsPayload,
      };

      const invRes = await salesInvoicesApi.create(invoicePayload);
      const createdInvoice = invRes.data?.data || invRes.data;

      if (createdInvoice?.id && totalAmount > 0) {
        try {
          await salesInvoicePaymentsApi.create({
            sales_invoice_id: createdInvoice.id,
            account_id: paymentAccountId,
            payment_date: today,
            amount: totalAmount,
            payment_method: paymentMethod,
            note: `دفع فوري (${accountLabel}) - شاشة الكاشير`,
          });
        } catch (payErr) {
          console.warn("Invoice created, payment record warning:", payErr);
        }
      }

      setLastReceipt({
        invoiceNumber: createdInvoice?.invoice_number || createdInvoice?.id || "-",
        date: new Date().toLocaleString("ar-EG"),
        method: accountLabel,
        items: cart.map((r) => ({
          name: r.product.name,
          qty: r.quantity,
          price: getProductPrice(r.product),
        })),
        subtotal,
        discount: discountAmount,
        total: totalAmount,
      });

      clearCart();
      setSnackbar({
        open: true,
        message: `تم حفظ الطلب #${createdInvoice?.invoice_number || createdInvoice?.id || ""} بنجاح وخصم المكونات`,
        severity: "success",
      });
    } catch (err) {
      console.error("POS checkout error:", err);
      const msg =
        err.response?.data?.message ||
        err.response?.data?.error ||
        err.message ||
        "حدث خطأ أثناء حفظ الفاتورة";
      setSnackbar({ open: true, message: msg, severity: "error" });
    } finally {
      setSubmitting(false);
    }
  }

  if (loading) {
    return (
      <Box sx={{ display: "flex", justifyContent: "center", alignItems: "center", minHeight: "70vh" }}>
        <CircularProgress size={48} />
      </Box>
    );
  }

  return (
    <Box dir="rtl" sx={{ p: { xs: 1.5, md: 2.5 }, bgcolor: "#f8fafc", minHeight: "calc(100vh - 20px)" }}>
      {/* Header */}
      <Paper
        elevation={0}
        sx={{
          p: 2,
          mb: 2,
          borderRadius: 3,
          border: "1px solid #e2e8f0",
          display: "flex",
          flexWrap: "wrap",
          gap: 2,
          alignItems: "center",
          justifyContent: "space-between",
        }}
      >
        <Stack direction="row" spacing={1.5} alignItems="center">
          <Box
            sx={{
              width: 44,
              height: 44,
              borderRadius: 2.5,
              background: "linear-gradient(135deg, #7c2d12 0%, #c2410c 100%)",
              display: "flex",
              alignItems: "center",
              justifyContent: "center",
              color: "#fff",
            }}
          >
            <CafeIcon />
          </Box>
          <Box>
            <Typography variant="h6" sx={{ fontWeight: 800, lineHeight: 1.2 }}>
              شاشة الكاشير (POS)
            </Typography>
            <Typography variant="caption" color="text.secondary">
              اضغط على المشروب لإضافته فورًا — يتم خصم مكونات الوصفة تلقائيًا
            </Typography>
          </Box>
        </Stack>

        <Stack direction="row" spacing={1} alignItems="center" sx={{ flexGrow: { xs: 1, sm: 0 } }}>
          <TextField
            size="small"
            placeholder="بحث سريع عن مشروب..."
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            sx={{ minWidth: { xs: 160, sm: 260 }, bgcolor: "#fff" }}
            InputProps={{
              startAdornment: (
                <InputAdornment position="start">
                  <SearchIcon fontSize="small" />
                </InputAdornment>
              ),
            }}
          />
          <IconButton
            color="primary"
            onClick={() => setSettingsOpen(true)}
            title="إعدادات الكاشير الافتراضية"
            sx={{ border: "1px solid #cbd5e1", borderRadius: 2, bgcolor: "#fff" }}
          >
            <SettingsIcon />
          </IconButton>
        </Stack>
      </Paper>

      <Grid container spacing={2}>
        {/* Products Grid */}
        <Grid item xs={12} md={8}>
          {productTypes.length > 0 && (
            <Stack direction="row" spacing={1} sx={{ mb: 2, flexWrap: "wrap", gap: 1 }}>
              <Chip
                label="الكل"
                color={selectedType === "all" ? "primary" : "default"}
                onClick={() => setSelectedType("all")}
                sx={{ fontWeight: 700, px: 1 }}
              />
              {productTypes.map((t) => (
                <Chip
                  key={t.id}
                  label={t.name}
                  color={selectedType === t.id ? "primary" : "default"}
                  onClick={() => setSelectedType(t.id)}
                  sx={{ fontWeight: 700, px: 1 }}
                />
              ))}
            </Stack>
          )}

          <Grid container spacing={1.5}>
            {filteredProducts.map((product) => {
              const price = getProductPrice(product);
              const qtyInCart = cartQtyMap.get(product.id) || 0;
              return (
                <Grid item xs={6} sm={4} lg={3} key={product.id}>
                  <Badge
                    badgeContent={qtyInCart}
                    color="error"
                    invisible={qtyInCart === 0}
                    sx={{ width: "100%", "& .MuiBadge-badge": { fontSize: 13, fontWeight: 800, minWidth: 24, height: 24 } }}
                  >
                    <Card
                      elevation={0}
                      sx={{
                        width: "100%",
                        borderRadius: 3,
                        border: qtyInCart > 0 ? "2px solid #c2410c" : "1px solid #e2e8f0",
                        transition: "transform 0.1s, box-shadow 0.1s",
                        "&:hover": {
                          boxShadow: "0 8px 20px rgba(15, 23, 42, 0.08)",
                          transform: "translateY(-2px)",
                        },
                      }}
                    >
                      <CardActionArea
                        onClick={() => addToCart(product)}
                        sx={{ p: 1.5, minHeight: 112, display: "flex", flexDirection: "column", justifyContent: "space-between", alignItems: "stretch" }}
                      >
                        <CardContent sx={{ p: "0 !important" }}>
                          <Typography
                            variant="subtitle1"
                            sx={{ fontWeight: 800, fontSize: "1rem", lineHeight: 1.3, mb: 1, color: "#0f172a" }}
                          >
                            {product.name}
                          </Typography>
                          <Chip
                            label={`${formatMoney(price)} ج.م`}
                            size="small"
                            sx={{
                              bgcolor: qtyInCart > 0 ? "#ffedd5" : "#f1f5f9",
                              color: qtyInCart > 0 ? "#9a3412" : "#334155",
                              fontWeight: 800,
                            }}
                          />
                        </CardContent>
                      </CardActionArea>
                    </Card>
                  </Badge>
                </Grid>
              );
            })}
            {filteredProducts.length === 0 && (
              <Grid item xs={12}>
                <Paper sx={{ p: 4, textAlign: "center", borderRadius: 3 }}>
                  <Typography color="text.secondary">لا توجد مشروبات أو منتجات مطابقة للبحث</Typography>
                </Paper>
              </Grid>
            )}
          </Grid>
        </Grid>

        {/* Cart & Quick Payment Panel */}
        <Grid item xs={12} md={4}>
          <Paper
            elevation={0}
            sx={{
              p: 2,
              borderRadius: 3,
              border: "1px solid #cbd5e1",
              position: { md: "sticky" },
              top: { md: 16 },
              display: "flex",
              flexDirection: "column",
              gap: 1.5,
            }}
          >
            <Stack direction="row" justifyContent="space-between" alignItems="center">
              <Stack direction="row" spacing={1} alignItems="center">
                <CartIcon color="primary" />
                <Typography variant="h6" sx={{ fontWeight: 800 }}>
                  الطلب الحالي
                </Typography>
              </Stack>
              {cart.length > 0 && (
                <Button size="small" color="error" onClick={clearCart}>
                  مسح الكل
                </Button>
              )}
            </Stack>

            <Divider />

            {cart.length === 0 ? (
              <Box sx={{ py: 5, textAlign: "center", color: "text.secondary" }}>
                <CafeIcon sx={{ fontSize: 42, opacity: 0.3, mb: 1 }} />
                <Typography variant="body2">اضغط على أي مشروب لإضافته للطلب</Typography>
              </Box>
            ) : (
              <Stack spacing={1} sx={{ maxHeight: 340, overflowY: "auto", pr: 0.5 }}>
                {cart.map((row) => {
                  const price = getProductPrice(row.product);
                  return (
                    <Box
                      key={row.product.id}
                      sx={{
                        p: 1.25,
                        borderRadius: 2,
                        bgcolor: "#f8fafc",
                        border: "1px solid #e2e8f0",
                        display: "flex",
                        alignItems: "center",
                        justifyContent: "space-between",
                        gap: 1,
                      }}
                    >
                      <Box sx={{ flex: 1, minWidth: 0 }}>
                        <Typography variant="body2" sx={{ fontWeight: 800 }} noWrap>
                          {row.product.name}
                        </Typography>
                        <Typography variant="caption" color="text.secondary">
                          {formatMoney(price)} × {row.quantity} ={" "}
                          <strong>{formatMoney(price * row.quantity)}</strong>
                        </Typography>
                      </Box>

                      <Stack direction="row" spacing={0.5} alignItems="center">
                        <IconButton
                          size="small"
                          onClick={() => updateQty(row.product.id, -1)}
                          sx={{ bgcolor: "#fff", border: "1px solid #cbd5e1" }}
                        >
                          <RemoveIcon fontSize="small" />
                        </IconButton>
                        <Typography sx={{ minWidth: 22, textAlign: "center", fontWeight: 800 }}>
                          {row.quantity}
                        </Typography>
                        <IconButton
                          size="small"
                          onClick={() => updateQty(row.product.id, 1)}
                          sx={{ bgcolor: "#fff", border: "1px solid #cbd5e1" }}
                        >
                          <AddIcon fontSize="small" />
                        </IconButton>
                        <IconButton
                          size="small"
                          color="error"
                          onClick={() => updateQty(row.product.id, -row.quantity)}
                        >
                          <DeleteIcon fontSize="small" />
                        </IconButton>
                      </Stack>
                    </Box>
                  );
                })}
              </Stack>
            )}

            <Divider />

            <Stack direction="row" spacing={1}>
              <TextField
                size="small"
                label="خصم (ج.م)"
                type="number"
                value={discount}
                onChange={(e) => setDiscount(e.target.value)}
                inputProps={{ min: 0, step: "any" }}
                sx={{ width: 120 }}
              />
              <TextField
                size="small"
                label="ملاحظة (اختياري)"
                value={note}
                onChange={(e) => setNote(e.target.value)}
                fullWidth
              />
            </Stack>

            <Box
              sx={{
                p: 1.5,
                borderRadius: 2,
                bgcolor: "#0f172a",
                color: "#fff",
                display: "flex",
                justifyContent: "space-between",
                alignItems: "center",
              }}
            >
              <Typography variant="subtitle1" sx={{ fontWeight: 700 }}>
                الإجمالي
              </Typography>
              <Typography variant="h5" sx={{ fontWeight: 900 }}>
                {formatMoney(totalAmount)} ج.م
              </Typography>
            </Box>

            <Typography variant="caption" color="text.secondary" sx={{ fontWeight: 700 }}>
              اختر طريقة الدفع (صناديق وبنوك):
            </Typography>
            <Grid container spacing={1}>
              {accounts.map((acc) => {
                const cash = isCashAccount(acc);
                const label = acc.name || acc.account_name;
                return (
                  <Grid item xs={accounts.length === 1 ? 12 : 6} key={acc.id}>
                    <Button
                      fullWidth
                      variant="contained"
                      size="large"
                      color={cash ? "success" : "primary"}
                      disabled={submitting || cart.length === 0}
                      startIcon={
                        submitting ? (
                          <CircularProgress size={16} color="inherit" />
                        ) : cash ? (
                          <CashIcon />
                        ) : (
                          <CreditCardIcon />
                        )
                      }
                      onClick={() => handleCheckout(acc)}
                      sx={{ py: 1.4, fontWeight: 800, fontSize: "0.9rem", borderRadius: 2.5 }}
                    >
                      {label}
                    </Button>
                  </Grid>
                );
              })}
              {accounts.length === 0 && (
                <Grid item xs={12}>
                  <Alert severity="warning">لا توجد حسابات فرعية تحت حساب (صناديق وبنوك)</Alert>
                </Grid>
              )}
            </Grid>

            {lastReceipt && (
              <Button
                variant="outlined"
                startIcon={<PrintIcon />}
                onClick={() => window.print()}
                sx={{ borderRadius: 2 }}
              >
                طباعة آخر إيصال (#{lastReceipt.invoiceNumber})
              </Button>
            )}
          </Paper>
        </Grid>
      </Grid>

      {/* Defaults Settings Dialog */}
      <Dialog open={settingsOpen} onClose={() => setSettingsOpen(false)} fullWidth maxWidth="xs" dir="rtl">
        <DialogTitle sx={{ fontWeight: 800 }}>إعدادات الكاشير الافتراضية</DialogTitle>
        <DialogContent sx={{ display: "flex", flexDirection: "column", gap: 2, pt: "12px !important" }}>
          <FormControl fullWidth size="small">
            <InputLabel>المخزن (البار)</InputLabel>
            <Select
              value={warehouseId}
              label="المخزن (البار)"
              onChange={(e) => setWarehouseId(e.target.value)}
            >
              {warehouses.map((w) => (
                <MenuItem key={w.id} value={w.id}>
                  {w.name}
                </MenuItem>
              ))}
            </Select>
          </FormControl>

          <FormControl fullWidth size="small">
            <InputLabel>العميل الافتراضي</InputLabel>
            <Select
              value={customerId}
              label="العميل الافتراضي"
              onChange={(e) => setCustomerId(e.target.value)}
            >
              {customers.map((c) => (
                <MenuItem key={c.id} value={c.id}>
                  {c.name}
                </MenuItem>
              ))}
            </Select>
          </FormControl>

          <Typography variant="caption" color="text.secondary">
            طرق الدفع تُجلب تلقائيًا من الحسابات الفرعية تحت حساب (صناديق وبنوك).
          </Typography>
        </DialogContent>
        <DialogActions>
          <Button onClick={() => setSettingsOpen(false)} variant="contained">
            تم
          </Button>
        </DialogActions>
      </Dialog>

      <Snackbar
        open={snackbar.open}
        autoHideDuration={4000}
        onClose={() => setSnackbar((s) => ({ ...s, open: false }))}
        anchorOrigin={{ vertical: "bottom", horizontal: "center" }}
      >
        <Alert severity={snackbar.severity} variant="filled" sx={{ fontWeight: 700 }}>
          {snackbar.message}
        </Alert>
      </Snackbar>
    </Box>
  );
}

