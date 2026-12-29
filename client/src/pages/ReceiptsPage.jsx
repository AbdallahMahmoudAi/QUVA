import { useEffect, useMemo, useState } from "react";
import {
  Alert,
  Box,
  Button,
  CircularProgress,
  Dialog,
  DialogActions,
  DialogContent,
  DialogTitle,
  FormControl,
  IconButton,
  InputLabel,
  MenuItem,
  Paper,
  Select,
  Snackbar,
  Stack,
  Table,
  TableBody,
  TableCell,
  TableContainer,
  TableHead,
  TableRow,
  TextField,
  Typography,
} from "@mui/material";
import {
  Add as AddIcon,
  DeleteOutline as DeleteIcon,
  Edit as EditIcon,
  ReceiptLong as ReceiptIcon,
} from "@mui/icons-material";
import receiptsApi from "../api/receiptsApi";
import accountsApi from "../api/accountsApi";
import partiesApi from "../api/partiesApi";
import employeesApi from "../api/employeesApi";
import citiesApi from "../api/citiesApi";

const emptyForm = {
  receipt_date: new Date().toISOString().split("T")[0],
  description: "",
  amount: "",
  debit_account_id: "",
  credit_account_id: "",
  party_id: "",
  employee_id: "",
  city_id: "",
};

function formatMoney(v) {
  return Number(v || 0).toLocaleString("en-US", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
}

export default function ReceiptsPage() {
  const [rows, setRows] = useState([]);
  const [accounts, setAccounts] = useState([]);
  const [parties, setParties] = useState([]);
  const [employees, setEmployees] = useState([]);
  const [cities, setCities] = useState([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);

  const [open, setOpen] = useState(false);
  const [editingId, setEditingId] = useState(null);
  const [form, setForm] = useState(emptyForm);
  const [search, setSearch] = useState("");
  const [snackbar, setSnackbar] = useState({ open: false, message: "", severity: "success" });

  async function loadAll() {
    setLoading(true);
    try {
      const [recRes, accRes, partyRes, empRes, cityRes] = await Promise.all([
        receiptsApi.getAll(),
        accountsApi.getAll(),
        partiesApi.getAll(),
        employeesApi.getAll(),
        citiesApi.getAll(),
      ]);
      setRows(Array.isArray(recRes.data) ? recRes.data : recRes.data?.data || []);
      setAccounts(Array.isArray(accRes.data) ? accRes.data : accRes.data?.data || []);
      setParties(Array.isArray(partyRes.data) ? partyRes.data : partyRes.data?.data || []);
      setEmployees(Array.isArray(empRes.data) ? empRes.data : empRes.data?.data || []);
      setCities(Array.isArray(cityRes.data) ? cityRes.data : cityRes.data?.data || []);
    } catch (err) {
      console.error("Load receipts error:", err);
      setSnackbar({ open: true, message: "حدث خطأ أثناء تحميل المقبوضات", severity: "error" });
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    loadAll();
  }, []);

  const filteredRows = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return rows;
    return rows.filter((r) => {
      return (
        String(r.description || "").toLowerCase().includes(q) ||
        String(r.debitAccount?.name || "").toLowerCase().includes(q) ||
        String(r.creditAccount?.name || "").toLowerCase().includes(q) ||
        String(r.party?.name || "").toLowerCase().includes(q)
      );
    });
  }, [rows, search]);

  const totalAmount = useMemo(
    () => filteredRows.reduce((sum, r) => sum + Number(r.amount || 0), 0),
    [filteredRows]
  );

  function handleOpenCreate() {
    setEditingId(null);
    setForm({ ...emptyForm, receipt_date: new Date().toISOString().split("T")[0] });
    setOpen(true);
  }

  function handleOpenEdit(row) {
    setEditingId(row.id);
    setForm({
      receipt_date: row.receipt_date || new Date().toISOString().split("T")[0],
      description: row.description || "",
      amount: row.amount ?? "",
      debit_account_id: row.debit_account_id || "",
      credit_account_id: row.credit_account_id || "",
      party_id: row.party_id || "",
      employee_id: row.employee_id || "",
      city_id: row.city_id || "",
    });
    setOpen(true);
  }

  async function handleSave() {
    if (!form.description || !form.amount || !form.debit_account_id || !form.credit_account_id) {
      setSnackbar({
        open: true,
        message: "يرجى إدخال البيان والمبلغ وحساب الصندوق/البنك والحساب المقابل",
        severity: "warning",
      });
      return;
    }

    setSaving(true);
    try {
      const payload = {
        ...form,
        amount: Number(form.amount),
        party_id: form.party_id || null,
        employee_id: form.employee_id || null,
        city_id: form.city_id || null,
      };
      if (editingId) {
        await receiptsApi.update(editingId, payload);
        setSnackbar({ open: true, message: "تم تعديل سند القبض بنجاح", severity: "success" });
      } else {
        await receiptsApi.create(payload);
        setSnackbar({ open: true, message: "تم إضافة سند القبض بنجاح", severity: "success" });
      }
      setOpen(false);
      await loadAll();
    } catch (err) {
      console.error("Save receipt error:", err);
      setSnackbar({
        open: true,
        message: err.response?.data?.message || "حدث خطأ أثناء الحفظ",
        severity: "error",
      });
    } finally {
      setSaving(false);
    }
  }

  async function handleDelete(id) {
    if (!window.confirm("هل أنت متأكد من حذف سند القبض؟ سيتم إنشاء قيد عكسي تلقائيًا.")) return;
    try {
      await receiptsApi.delete(id);
      setSnackbar({ open: true, message: "تم حذف سند القبض", severity: "success" });
      await loadAll();
    } catch (err) {
      console.error("Delete receipt error:", err);
      setSnackbar({
        open: true,
        message: err.response?.data?.message || "حدث خطأ أثناء الحذف",
        severity: "error",
      });
    }
  }

  return (
    <Box dir="rtl" sx={{ p: { xs: 1.5, md: 3 } }}>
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
          <ReceiptIcon color="success" fontSize="large" />
          <Box>
            <Typography variant="h6" sx={{ fontWeight: 800 }}>
              المقبوضات العامة (سندات القبض)
            </Typography>
            <Typography variant="caption" color="text.secondary">
              الإجمالي المعروض: <strong>{formatMoney(totalAmount)} ج.م</strong>
            </Typography>
          </Box>
        </Stack>

        <Stack direction="row" spacing={1.5} alignItems="center">
          <TextField
            size="small"
            placeholder="بحث بالبيان أو الحساب..."
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
          <Button variant="contained" color="success" startIcon={<AddIcon />} onClick={handleOpenCreate}>
            إضافة سند قبض
          </Button>
        </Stack>
      </Paper>

      <TableContainer component={Paper} elevation={0} sx={{ borderRadius: 3, border: "1px solid #e2e8f0" }}>
        {loading ? (
          <Box sx={{ p: 5, textAlign: "center" }}>
            <CircularProgress />
          </Box>
        ) : (
          <Table size="small">
            <TableHead sx={{ bgcolor: "#f8fafc" }}>
              <TableRow>
                <TableCell sx={{ fontWeight: 800 }}>#</TableCell>
                <TableCell sx={{ fontWeight: 800 }}>التاريخ</TableCell>
                <TableCell sx={{ fontWeight: 800 }}>البيان</TableCell>
                <TableCell sx={{ fontWeight: 800 }}>المبلغ</TableCell>
                <TableCell sx={{ fontWeight: 800 }}>حساب الاستلام (مدين)</TableCell>
                <TableCell sx={{ fontWeight: 800 }}>الحساب المقابل (دائن)</TableCell>
                <TableCell sx={{ fontWeight: 800 }}>الطرف</TableCell>
                <TableCell sx={{ fontWeight: 800 }} align="center">
                  إجراءات
                </TableCell>
              </TableRow>
            </TableHead>
            <TableBody>
              {filteredRows.map((row) => (
                <TableRow key={row.id} hover>
                  <TableCell>{row.id}</TableCell>
                  <TableCell>{row.receipt_date}</TableCell>
                  <TableCell>{row.description}</TableCell>
                  <TableCell sx={{ fontWeight: 800, color: "success.main" }}>
                    {formatMoney(row.amount)}
                  </TableCell>
                  <TableCell>{row.debitAccount?.name || "-"}</TableCell>
                  <TableCell>{row.creditAccount?.name || "-"}</TableCell>
                  <TableCell>{row.party?.name || "-"}</TableCell>
                  <TableCell align="center">
                    <IconButton size="small" color="primary" onClick={() => handleOpenEdit(row)}>
                      <EditIcon fontSize="small" />
                    </IconButton>
                    <IconButton size="small" color="error" onClick={() => handleDelete(row.id)}>
                      <DeleteIcon fontSize="small" />
                    </IconButton>
                  </TableCell>
                </TableRow>
              ))}
              {filteredRows.length === 0 && (
                <TableRow>
                  <TableCell colSpan={8} align="center" sx={{ py: 4, color: "text.secondary" }}>
                    لا توجد مقبوضات مسجلة
                  </TableCell>
                </TableRow>
              )}
            </TableBody>
          </Table>
        )}
      </TableContainer>

      <Dialog open={open} onClose={() => setOpen(false)} fullWidth maxWidth="sm" dir="rtl">
        <DialogTitle sx={{ fontWeight: 800 }}>
          {editingId ? "تعديل سند قبض" : "إضافة سند قبض جديد"}
        </DialogTitle>
        <DialogContent sx={{ display: "flex", flexDirection: "column", gap: 2, pt: "12px !important" }}>
          <TextField
            label="تاريخ القبض"
            type="date"
            size="small"
            value={form.receipt_date}
            onChange={(e) => setForm((f) => ({ ...f, receipt_date: e.target.value }))}
            InputLabelProps={{ shrink: true }}
            fullWidth
          />
          <TextField
            label="البيان / الوصف"
            size="small"
            value={form.description}
            onChange={(e) => setForm((f) => ({ ...f, description: e.target.value }))}
            fullWidth
            required
          />
          <TextField
            label="المبلغ (ج.م)"
            type="number"
            size="small"
            value={form.amount}
            onChange={(e) => setForm((f) => ({ ...f, amount: e.target.value }))}
            inputProps={{ min: 0.01, step: "any" }}
            fullWidth
            required
          />
          <FormControl fullWidth size="small" required>
            <InputLabel>حساب الاستلام (الصندوق / البنك - مدين)</InputLabel>
            <Select
              value={form.debit_account_id}
              label="حساب الاستلام (الصندوق / البنك - مدين)"
              onChange={(e) => setForm((f) => ({ ...f, debit_account_id: e.target.value }))}
            >
              {accounts.map((a) => (
                <MenuItem key={a.id} value={a.id}>
                  {a.name || a.account_name}
                </MenuItem>
              ))}
            </Select>
          </FormControl>
          <FormControl fullWidth size="small" required>
            <InputLabel>الحساب المقابل (الإيراد / الطرف - دائن)</InputLabel>
            <Select
              value={form.credit_account_id}
              label="الحساب المقابل (الإيراد / الطرف - دائن)"
              onChange={(e) => setForm((f) => ({ ...f, credit_account_id: e.target.value }))}
            >
              {accounts.map((a) => (
                <MenuItem key={a.id} value={a.id}>
                  {a.name || a.account_name}
                </MenuItem>
              ))}
            </Select>
          </FormControl>
          <FormControl fullWidth size="small">
            <InputLabel>العميل / المورد (اختياري)</InputLabel>
            <Select
              value={form.party_id}
              label="العميل / المورد (اختياري)"
              onChange={(e) => setForm((f) => ({ ...f, party_id: e.target.value }))}
            >
              <MenuItem value="">بدون</MenuItem>
              {parties.map((p) => (
                <MenuItem key={p.id} value={p.id}>
                  {p.name}
                </MenuItem>
              ))}
            </Select>
          </FormControl>
          <Stack direction="row" spacing={1.5}>
            <FormControl fullWidth size="small">
              <InputLabel>الموظف (اختياري)</InputLabel>
              <Select
                value={form.employee_id}
                label="الموظف (اختياري)"
                onChange={(e) => setForm((f) => ({ ...f, employee_id: e.target.value }))}
              >
                <MenuItem value="">بدون</MenuItem>
                {employees.map((emp) => (
                  <MenuItem key={emp.id} value={emp.id}>
                    {emp.name}
                  </MenuItem>
                ))}
              </Select>
            </FormControl>
            <FormControl fullWidth size="small">
              <InputLabel>المدينة (اختياري)</InputLabel>
              <Select
                value={form.city_id}
                label="المدينة (اختياري)"
                onChange={(e) => setForm((f) => ({ ...f, city_id: e.target.value }))}
              >
                <MenuItem value="">بدون</MenuItem>
                {cities.map((c) => (
                  <MenuItem key={c.id} value={c.id}>
                    {c.name}
                  </MenuItem>
                ))}
              </Select>
            </FormControl>
          </Stack>
        </DialogContent>
        <DialogActions>
          <Button onClick={() => setOpen(false)}>إلغاء</Button>
          <Button variant="contained" color="success" disabled={saving} onClick={handleSave}>
            {saving ? "جاري الحفظ..." : "حفظ"}
          </Button>
        </DialogActions>
      </Dialog>

      <Snackbar
        open={snackbar.open}
        autoHideDuration={4000}
        onClose={() => setSnackbar((s) => ({ ...s, open: false }))}
        anchorOrigin={{ vertical: "bottom", horizontal: "center" }}
      >
        <Alert severity={snackbar.severity} variant="filled">
          {snackbar.message}
        </Alert>
      </Snackbar>
    </Box>
  );
}

