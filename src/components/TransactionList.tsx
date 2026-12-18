import { useRef, useState } from 'react';
import {
  Camera,
  Check,
  Cloud,
  Download,
  FileUp,
  Loader2,
  Mic,
  Pencil,
  Search,
  Smartphone,
  Trash2,
  X,
  Zap,
} from 'lucide-react';
import {
  CATEGORIES,
  PAYMENT_METHODS,
  type CaptureSource,
  type CurrencyCode,
  type PaymentMethod,
  type TransactionItem,
  type TransactionType,
  getCategoryMeta,
  getPaymentMethodMeta,
  todayIso,
} from '../types/finance';
import { formatMoney } from './SummaryCards';

interface TransactionListProps {
  transactions: TransactionItem[];
  currency: CurrencyCode;
  onUpdate: (updated: TransactionItem) => Promise<void>;
  onDelete: (id: string) => Promise<void>;
  onImportBatch: (items: Omit<TransactionItem, 'id' | 'createdAt' | 'syncedToAws'>[]) => Promise<void>;
}

function sourceBadge(source: CaptureSource) {
  if (source === 'VOICE_TEXT') {
    return (
      <span className="inline-flex items-center gap-1 rounded-md bg-purple-500/15 px-1.5 py-0.5 text-[10px] font-medium text-purple-300">
        <Mic className="h-2.5 w-2.5" /> Voz/IA
      </span>
    );
  }
  if (source === 'RECEIPT_SCAN') {
    return (
      <span className="inline-flex items-center gap-1 rounded-md bg-sky-500/15 px-1.5 py-0.5 text-[10px] font-medium text-sky-300">
        <Camera className="h-2.5 w-2.5" /> Boleta
      </span>
    );
  }
  return (
    <span className="inline-flex items-center gap-1 rounded-md bg-slate-800 px-1.5 py-0.5 text-[10px] font-medium text-slate-400">
      <Zap className="h-2.5 w-2.5" /> Rápido
    </span>
  );
}

export function TransactionList({
  transactions,
  currency,
  onUpdate,
  onDelete,
  onImportBatch,
}: TransactionListProps) {
  const [filterType, setFilterType] = useState<'ALL' | 'INCOME' | 'EXPENSE'>('ALL');
  const [filterPayment, setFilterPayment] = useState<'ALL' | PaymentMethod>('ALL');
  const [searchQuery, setSearchQuery] = useState('');
  const [previewImg, setPreviewImg] = useState<string | null>(null);
  const [editingTx, setEditingTx] = useState<TransactionItem | null>(null);
  const [savingEdit, setSavingEdit] = useState(false);
  const csvInputRef = useRef<HTMLInputElement | null>(null);

  const filtered = transactions.filter((t) => {
    if (filterType !== 'ALL' && t.type !== filterType) return false;
    if (filterPayment !== 'ALL' && t.paymentMethod !== filterPayment) return false;
    if (searchQuery.trim()) {
      const q = searchQuery.toLowerCase();
      return (
        t.description.toLowerCase().includes(q) ||
        t.category.toLowerCase().includes(q) ||
        (t.merchant && t.merchant.toLowerCase().includes(q)) ||
        (t.paymentMethod && t.paymentMethod.toLowerCase().includes(q))
      );
    }
    return true;
  });

  function handleExportCsv() {
    if (filtered.length === 0) return;
    const headers = [
      'Fecha',
      'Tipo',
      'Categoria',
      'MedioPago',
      'Descripcion',
      'Comercio',
      'Monto',
      'Moneda',
      'Origen',
    ];
    const rows = filtered.map((t) => [
      t.date,
      t.type === 'INCOME' ? 'Ingreso' : 'Gasto',
      t.category,
      t.paymentMethod || '',
      `"${t.description.replace(/"/g, '""')}"`,
      `"${(t.merchant || '').replace(/"/g, '""')}"`,
      t.amount.toFixed(2),
      t.currency,
      t.source,
    ]);
    const csv = [headers.join(','), ...rows.map((r) => r.join(','))].join('\n');
    const blob = new Blob(['\uFEFF' + csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `flujo_movimientos_${todayIso()}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  }

  async function handleCsvFileSelected(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    const text = await file.text();
    e.target.value = '';

    const lines = text
      .split(/\r?\n/)
      .map((l) => l.trim())
      .filter(Boolean);
    if (lines.length < 2) return;

    const imported: Omit<TransactionItem, 'id' | 'createdAt' | 'syncedToAws'>[] = [];
    for (let i = 1; i < lines.length; i++) {
      // Soportar comas respetando comillas básicas
      const cols = lines[i].match(/(".*?"|[^",]+)(?=\s*,|\s*$)/g)?.map((c) =>
        c.replace(/^"|"$/g, '').replace(/""/g, '"').trim()
      );
      if (!cols || cols.length < 5) continue;

      const date = /^\d{4}-\d{2}-\d{2}$/.test(cols[0]) ? cols[0] : todayIso();
      const isIncome = /ingreso|income/i.test(cols[1]);
      const type: TransactionType = isIncome ? 'INCOME' : 'EXPENSE';
      const category = cols[2] || (isIncome ? 'Otros Ingresos' : 'Otros Gastos');

      // Detectar si tiene columna MedioPago (9 columnas) o formato anterior (8 columnas)
      const hasPmCol = cols.length >= 8 && !Number.isFinite(parseFloat(cols[5]));
      const rawPm = hasPmCol ? cols[3].toUpperCase() : '';
      const validPms = ['YAPE', 'PLIN', 'EFECTIVO', 'TARJETA', 'TRANSFERENCIA'];
      const paymentMethod = validPms.includes(rawPm) ? (rawPm as PaymentMethod) : undefined;

      const description = hasPmCol ? cols[4] : cols[3];
      const merchant = hasPmCol ? cols[5] : cols[4];
      const amountVal = parseFloat(hasPmCol ? cols[6] : cols[5]);
      const currVal = ((hasPmCol ? cols[7] : cols[6]) || currency) as CurrencyCode;

      if (Number.isFinite(amountVal) && amountVal > 0) {
        imported.push({
          date,
          type,
          category,
          paymentMethod,
          description: description || category,
          merchant: merchant || undefined,
          amount: amountVal,
          currency: currVal,
          source: 'QUICK_FORM',
        });
      }
    }

    if (imported.length > 0) {
      await onImportBatch(imported);
    }
  }

  async function handleSaveEdit(e: React.FormEvent) {
    e.preventDefault();
    if (!editingTx || editingTx.amount <= 0) return;
    setSavingEdit(true);
    try {
      await onUpdate(editingTx);
      setEditingTx(null);
    } finally {
      setSavingEdit(false);
    }
  }

  return (
    <section className="rounded-3xl border border-slate-800/90 bg-slate-900/60 p-5 shadow-xl">
      <input
        ref={csvInputRef}
        type="file"
        accept=".csv,text/csv"
        onChange={handleCsvFileSelected}
        className="hidden"
      />

      <div className="flex flex-wrap items-center justify-between gap-3 mb-3">
        <div>
          <h3 className="text-base font-bold text-white">Movimientos</h3>
          <p className="text-xs text-slate-400">
            {filtered.length} {filtered.length === 1 ? 'registro' : 'registros'}
          </p>
        </div>

        <div className="flex items-center gap-1.5">
          <div className="inline-flex rounded-xl bg-slate-950 p-1 border border-slate-800">
            {(['ALL', 'INCOME', 'EXPENSE'] as const).map((f) => (
              <button
                key={f}
                type="button"
                onClick={() => setFilterType(f)}
                className={`px-2.5 py-1 text-xs font-medium rounded-lg transition cursor-pointer ${
                  filterType === f
                    ? 'bg-slate-800 text-white'
                    : 'text-slate-400 hover:text-slate-200'
                }`}
              >
                {f === 'ALL' ? 'Todos' : f === 'INCOME' ? 'Ingresos' : 'Gastos'}
              </button>
            ))}
          </div>

          <button
            type="button"
            onClick={() => csvInputRef.current?.click()}
            title="Importar desde archivo CSV"
            className="flex h-8 w-8 items-center justify-center rounded-xl border border-slate-800 bg-slate-950 text-slate-300 hover:border-slate-700 hover:text-white cursor-pointer"
          >
            <FileUp className="h-4 w-4" />
          </button>

          {filtered.length > 0 && (
            <button
              type="button"
              onClick={handleExportCsv}
              title="Exportar a CSV / Excel"
              className="flex h-8 w-8 items-center justify-center rounded-xl border border-slate-800 bg-slate-950 text-slate-300 hover:border-slate-700 hover:text-white cursor-pointer"
            >
              <Download className="h-4 w-4" />
            </button>
          )}
        </div>
      </div>

      {/* Filtro rápido por Medio de Pago */}
      <div className="flex gap-1.5 overflow-x-auto pb-2 mb-3">
        <button
          type="button"
          onClick={() => setFilterPayment('ALL')}
          className={`shrink-0 rounded-lg border px-2.5 py-1 text-[11px] font-medium transition cursor-pointer ${
            filterPayment === 'ALL'
              ? 'border-emerald-500/40 bg-emerald-500/15 text-emerald-300'
              : 'border-slate-800 bg-slate-950/60 text-slate-400 hover:text-slate-200'
          }`}
        >
          Todos los medios
        </button>
        {PAYMENT_METHODS.map((pm) => (
          <button
            key={pm.id}
            type="button"
            onClick={() => setFilterPayment(filterPayment === pm.id ? 'ALL' : pm.id)}
            className={`shrink-0 inline-flex items-center gap-1 rounded-lg border px-2.5 py-1 text-[11px] font-medium transition cursor-pointer ${
              filterPayment === pm.id
                ? pm.badgeClass
                : 'border-slate-800 bg-slate-950/60 text-slate-400 hover:text-slate-200'
            }`}
          >
            <span>{pm.emoji}</span>
            <span>{pm.label}</span>
          </button>
        ))}
      </div>

      {/* Buscador */}
      <div className="relative mb-4">
        <Search className="absolute left-3.5 top-1/2 -translate-y-1/2 h-4 w-4 text-slate-500" />
        <input
          type="text"
          placeholder="Buscar por concepto, categoría, comercio o Yape/Plin..."
          value={searchQuery}
          onChange={(e) => setSearchQuery(e.target.value)}
          className="w-full rounded-xl border border-slate-800 bg-slate-950/80 py-2.5 pl-10 pr-4 text-xs text-white placeholder:text-slate-500 focus:border-emerald-500 focus:outline-none"
        />
      </div>

      {/* Lista */}
      {filtered.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-slate-800 py-10 text-center">
          <p className="text-sm font-medium text-slate-400">
            Aún no hay movimientos en esta vista
          </p>
          <p className="mt-1 text-xs text-slate-500">
            Registra un ingreso o gasto arriba con 1 toque, por voz o subiendo tu captura de Yape/boleta.
          </p>
        </div>
      ) : (
        <div className="space-y-2.5">
          {filtered.map((item) => {
            const cat = getCategoryMeta(item.category, item.type);
            const pmMeta = getPaymentMethodMeta(item.paymentMethod);
            const isIncome = item.type === 'INCOME';
            return (
              <div
                key={item.id}
                className="group flex items-center justify-between gap-3 rounded-2xl border border-slate-800/80 bg-slate-950/70 p-3.5 hover:border-slate-700/80 transition"
              >
                <div className="flex items-center gap-3 min-w-0">
                  <div
                    className={`flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl border text-lg ${cat.color}`}
                  >
                    {cat.emoji}
                  </div>
                  <div className="min-w-0">
                    <div className="flex items-center gap-1.5 flex-wrap">
                      <p className="text-sm font-semibold text-white truncate">
                        {item.description}
                      </p>
                      {pmMeta && (
                        <span
                          className={`inline-flex items-center gap-0.5 rounded-md border px-1.5 py-0.5 text-[10px] font-medium ${pmMeta.badgeClass}`}
                        >
                          {pmMeta.emoji} {pmMeta.label}
                        </span>
                      )}
                      {sourceBadge(item.source)}
                    </div>
                    <div className="mt-0.5 flex items-center gap-2 text-[11px] text-slate-400 flex-wrap">
                      <span>{cat.label}</span>
                      <span>•</span>
                      <span>{item.date}</span>
                      {item.syncedToAws ? (
                        <span className="inline-flex items-center gap-1 text-emerald-400" title="Sincronizado en AWS DynamoDB">
                          <Cloud className="h-3 w-3" /> AWS
                        </span>
                      ) : (
                        <span className="inline-flex items-center gap-1 text-slate-500" title="Guardado en dispositivo">
                          <Smartphone className="h-3 w-3" /> Local
                        </span>
                      )}
                      {item.receiptPreview && (
                        <button
                          type="button"
                          onClick={() => setPreviewImg(item.receiptPreview!)}
                          className="text-sky-400 hover:underline font-medium cursor-pointer"
                        >
                          Ver comprobante
                        </button>
                      )}
                    </div>
                  </div>
                </div>

                <div className="flex items-center gap-1.5 shrink-0">
                  <span
                    className={`text-sm sm:text-base font-bold mr-1 ${
                      isIncome ? 'text-emerald-400' : 'text-rose-400'
                    }`}
                  >
                    {isIncome ? '+' : '−'} {formatMoney(item.amount, item.currency || currency)}
                  </span>
                  <button
                    type="button"
                    onClick={() => setEditingTx({ ...item })}
                    title="Editar movimiento"
                    className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-800 hover:text-emerald-400 transition cursor-pointer"
                  >
                    <Pencil className="h-3.5 w-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={() => onDelete(item.id)}
                    title="Eliminar movimiento"
                    className="rounded-lg p-1.5 text-slate-500 hover:bg-rose-500/15 hover:text-rose-400 transition cursor-pointer"
                  >
                    <Trash2 className="h-4 w-4" />
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Modal para Editar Movimiento */}
      {editingTx && (
        <div
          onClick={() => setEditingTx(null)}
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-4 backdrop-blur-sm"
        >
          <form
            onClick={(e) => e.stopPropagation()}
            onSubmit={handleSaveEdit}
            className="w-full max-w-md rounded-3xl border border-slate-800 bg-slate-900 p-5 shadow-2xl space-y-4"
          >
            <div className="flex items-center justify-between">
              <h4 className="text-sm font-bold text-white">Editar Movimiento</h4>
              <button
                type="button"
                onClick={() => setEditingTx(null)}
                className="rounded-lg p-1 text-slate-400 hover:bg-slate-800 hover:text-white cursor-pointer"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="grid grid-cols-2 gap-2.5">
              <div>
                <label className="block text-[11px] text-slate-400 mb-1">Tipo</label>
                <select
                  value={editingTx.type}
                  onChange={(e) => {
                    const nextType = e.target.value as TransactionType;
                    const firstCat = CATEGORIES.find((c) => c.type === nextType)!;
                    setEditingTx({ ...editingTx, type: nextType, category: firstCat.id });
                  }}
                  className="w-full rounded-xl border border-slate-800 bg-slate-950 px-3 py-2 text-xs font-semibold text-white"
                >
                  <option value="EXPENSE">− Gasto</option>
                  <option value="INCOME">+ Ingreso</option>
                </select>
              </div>

              <div>
                <label className="block text-[11px] text-slate-400 mb-1">
                  Monto ({editingTx.currency})
                </label>
                <input
                  type="number"
                  step="0.01"
                  min="0.01"
                  required
                  value={editingTx.amount || ''}
                  onChange={(e) =>
                    setEditingTx({ ...editingTx, amount: parseFloat(e.target.value) || 0 })
                  }
                  className="w-full rounded-xl border border-slate-800 bg-slate-950 px-3 py-2 text-xs font-bold text-white"
                />
              </div>
            </div>

            <div className="grid grid-cols-3 gap-2">
              <div>
                <label className="block text-[11px] text-slate-400 mb-1">Categoría</label>
                <select
                  value={editingTx.category}
                  onChange={(e) => setEditingTx({ ...editingTx, category: e.target.value })}
                  className="w-full rounded-xl border border-slate-800 bg-slate-950 px-2.5 py-2 text-xs text-white"
                >
                  {CATEGORIES.filter((c) => c.type === editingTx.type).map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.emoji} {c.label}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block text-[11px] text-slate-400 mb-1">Medio</label>
                <select
                  value={editingTx.paymentMethod || ''}
                  onChange={(e) =>
                    setEditingTx({
                      ...editingTx,
                      paymentMethod: (e.target.value || undefined) as PaymentMethod | undefined,
                    })
                  }
                  className="w-full rounded-xl border border-slate-800 bg-slate-950 px-2.5 py-2 text-xs text-white"
                >
                  <option value="">Sin especificar</option>
                  {PAYMENT_METHODS.map((pm) => (
                    <option key={pm.id} value={pm.id}>
                      {pm.emoji} {pm.label}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block text-[11px] text-slate-400 mb-1">Fecha</label>
                <input
                  type="date"
                  required
                  value={editingTx.date}
                  onChange={(e) => setEditingTx({ ...editingTx, date: e.target.value })}
                  className="w-full rounded-xl border border-slate-800 bg-slate-950 px-2.5 py-2 text-xs text-white"
                />
              </div>
            </div>

            <div>
              <label className="block text-[11px] text-slate-400 mb-1">Descripción</label>
              <input
                type="text"
                required
                value={editingTx.description}
                onChange={(e) => setEditingTx({ ...editingTx, description: e.target.value })}
                className="w-full rounded-xl border border-slate-800 bg-slate-950 px-3 py-2 text-xs text-white"
              />
            </div>

            <div className="flex justify-end gap-2 pt-1">
              <button
                type="button"
                onClick={() => setEditingTx(null)}
                className="rounded-xl border border-slate-800 px-4 py-2 text-xs font-medium text-slate-300 hover:bg-slate-800 cursor-pointer"
              >
                Cancelar
              </button>
              <button
                type="submit"
                disabled={savingEdit}
                className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-500 hover:bg-emerald-400 px-4 py-2 text-xs font-bold text-slate-950 cursor-pointer"
              >
                {savingEdit ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Check className="h-3.5 w-3.5" />}
                Guardar cambios
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Modal vista previa de foto de ticket */}
      {previewImg && (
        <div
          onClick={() => setPreviewImg(null)}
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-4 backdrop-blur-sm"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="relative max-w-md w-full rounded-3xl border border-slate-800 bg-slate-900 p-4"
          >
            <div className="flex items-center justify-between mb-3">
              <span className="text-xs font-semibold text-slate-300">
                Comprobante adjunto
              </span>
              <button
                type="button"
                onClick={() => setPreviewImg(null)}
                className="rounded-lg p-1 text-slate-400 hover:bg-slate-800 hover:text-white cursor-pointer"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <img
              src={previewImg}
              alt="Ticket completo"
              className="max-h-[70vh] w-full rounded-2xl object-contain"
            />
          </div>
        </div>
      )}
    </section>
  );
}
