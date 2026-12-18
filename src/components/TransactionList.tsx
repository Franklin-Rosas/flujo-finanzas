import { useMemo, useRef, useState } from 'react';
import {
  Check,
  Cloud,
  Download,
  FileUp,
  Image as ImageIcon,
  Loader2,
  Pencil,
  Search,
  Smartphone,
  Trash2,
  X,
} from 'lucide-react';
import {
  CATEGORIES,
  PAYMENT_METHODS,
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

function formatDayGroupHeader(isoDate: string): string {
  const today = todayIso();
  if (isoDate === today) return 'Hoy';

  const yest = new Date();
  yest.setDate(yest.getDate() - 1);
  const yestIso = new Date(yest.getTime() - yest.getTimezoneOffset() * 60_000)
    .toISOString()
    .slice(0, 10);
  if (isoDate === yestIso) return 'Ayer';

  const [y, m, d] = isoDate.split('-').map(Number);
  if (!y || !m || !d) return isoDate;
  const dateObj = new Date(y, m - 1, d);
  const label = dateObj.toLocaleDateString('es-PE', {
    weekday: 'short',
    day: 'numeric',
    month: 'short',
  });
  return label.charAt(0).toUpperCase() + label.slice(1);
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

  const filtered = useMemo(() => {
    return transactions.filter((t) => {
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
  }, [transactions, filterType, filterPayment, searchQuery]);

  // Agrupar movimientos por fecha estilo Apple Wallet / Revolut
  const groupedByDate = useMemo(() => {
    const groups: { date: string; items: TransactionItem[]; netDay: number }[] = [];
    const map = new Map<string, TransactionItem[]>();
    for (const item of filtered) {
      const list = map.get(item.date) || [];
      list.push(item);
      map.set(item.date, list);
    }
    for (const [date, items] of map.entries()) {
      const netDay = items.reduce(
        (acc, t) => acc + (t.type === 'INCOME' ? t.amount : -t.amount),
        0
      );
      groups.push({ date, items, netDay });
    }
    return groups.sort((a, b) => b.date.localeCompare(a.date));
  }, [filtered]);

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
    a.download = `tufinanza_movimientos_${todayIso()}.csv`;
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
      const cols = lines[i].match(/(".*?"|[^",]+)(?=\s*,|\s*$)/g)?.map((c) =>
        c.replace(/^"|"$/g, '').replace(/""/g, '"').trim()
      );
      if (!cols || cols.length < 5) continue;

      const date = /^\d{4}-\d{2}-\d{2}$/.test(cols[0]) ? cols[0] : todayIso();
      const isIncome = /ingreso|income/i.test(cols[1]);
      const type: TransactionType = isIncome ? 'INCOME' : 'EXPENSE';
      const category = cols[2] || (isIncome ? 'Otros Ingresos' : 'Otros Gastos');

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
    <section className="ios-card p-5 sm:p-6">
      <input
        ref={csvInputRef}
        type="file"
        accept=".csv,text/csv"
        onChange={handleCsvFileSelected}
        className="hidden"
      />

      {/* Cabecera de Historial */}
      <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
        <div>
          <h3 className="text-[16px] font-extrabold tracking-[-0.02em] text-white">
            Actividad
          </h3>
          <p className="text-xs text-slate-400 tabular-nums">
            {filtered.length} {filtered.length === 1 ? 'movimiento' : 'movimientos'}
          </p>
        </div>

        <div className="flex items-center gap-1.5">
          <div className="ios-segmented inline-flex">
            {(['ALL', 'INCOME', 'EXPENSE'] as const).map((f) => (
              <button
                key={f}
                type="button"
                onClick={() => setFilterType(f)}
                className={`ios-press px-2.5 py-1 text-xs font-semibold rounded-xl cursor-pointer ${
                  filterType === f
                    ? 'bg-white/[0.12] text-white shadow-sm'
                    : 'text-slate-400 hover:text-white'
                }`}
              >
                {f === 'ALL' ? 'Todos' : f === 'INCOME' ? 'Ingresos' : 'Gastos'}
              </button>
            ))}
          </div>

          <button
            type="button"
            onClick={() => csvInputRef.current?.click()}
            title="Importar CSV"
            className="ios-press flex h-8 w-8 items-center justify-center rounded-xl border border-white/[0.08] bg-white/[0.04] text-slate-300 hover:bg-white/[0.09] hover:text-white cursor-pointer"
          >
            <FileUp className="h-4 w-4" />
          </button>

          {filtered.length > 0 && (
            <button
              type="button"
              onClick={handleExportCsv}
              title="Exportar a Excel / CSV"
              className="ios-press flex h-8 w-8 items-center justify-center rounded-xl border border-white/[0.08] bg-white/[0.04] text-slate-300 hover:bg-white/[0.09] hover:text-white cursor-pointer"
            >
              <Download className="h-4 w-4" />
            </button>
          )}
        </div>
      </div>

      {/* Píldoras de filtro por Medio de Pago */}
      <div className="flex gap-1.5 overflow-x-auto no-scrollbar pb-2 mb-3">
        <button
          type="button"
          onClick={() => setFilterPayment('ALL')}
          className={`ios-press shrink-0 rounded-full border px-3 py-1 text-[11px] font-semibold cursor-pointer ${
            filterPayment === 'ALL'
              ? 'border-white/20 bg-white text-slate-950'
              : 'border-white/[0.07] bg-white/[0.03] text-slate-400 hover:text-white'
          }`}
        >
          Todos
        </button>
        {PAYMENT_METHODS.map((pm) => (
          <button
            key={pm.id}
            type="button"
            onClick={() => setFilterPayment(filterPayment === pm.id ? 'ALL' : pm.id)}
            className={`ios-press shrink-0 inline-flex items-center gap-1 rounded-full border px-3 py-1 text-[11px] font-semibold cursor-pointer ${
              filterPayment === pm.id
                ? pm.badgeClass
                : 'border-white/[0.07] bg-white/[0.03] text-slate-400 hover:text-white'
            }`}
          >
            <span>{pm.emoji}</span>
            <span>{pm.label}</span>
          </button>
        ))}
      </div>

      {/* Barra de búsqueda estilo Spotlight iOS */}
      <div className="relative mb-5">
        <Search className="absolute left-3.5 top-1/2 -translate-y-1/2 h-4 w-4 text-slate-500" />
        <input
          type="text"
          placeholder="Buscar concepto, comercio o Yape..."
          value={searchQuery}
          onChange={(e) => setSearchQuery(e.target.value)}
          className="w-full rounded-2xl ios-input py-2.5 pl-10 pr-4 text-[13px] text-white placeholder:text-slate-500"
        />
      </div>

      {/* Lista Agrupada por Día estilo iOS Inset Grouped */}
      {groupedByDate.length === 0 ? (
        <div className="rounded-[22px] border border-dashed border-white/[0.08] bg-white/[0.015] py-12 text-center px-4">
          <p className="text-sm font-semibold text-slate-300">
            Sin movimientos registrados
          </p>
          <p className="mt-1 text-xs text-slate-500">
            Usa un atajo de 1 toque, dicta por voz o sube tu captura de Yape/boleta.
          </p>
        </div>
      ) : (
        <div className="space-y-5">
          {groupedByDate.map((group) => (
            <div key={group.date} className="space-y-2">
              {/* Encabezado de Fecha + Subtotal neto del día */}
              <div className="flex items-center justify-between px-1.5">
                <span className="text-[11px] font-bold uppercase tracking-[0.08em] text-slate-400">
                  {formatDayGroupHeader(group.date)}
                </span>
                <span
                  className={`text-[11px] font-bold tabular-nums ${
                    group.netDay >= 0 ? 'text-emerald-400/90' : 'text-slate-400'
                  }`}
                >
                  {group.netDay >= 0 ? '+' : '−'}
                  {formatMoney(Math.abs(group.netDay), currency)}
                </span>
              </div>

              {/* Bloque agrupado iOS */}
              <div className="overflow-hidden rounded-[22px] border border-white/[0.07] bg-black/30 divide-y divide-white/[0.05]">
                {group.items.map((item) => {
                  const cat = getCategoryMeta(item.category, item.type);
                  const pmMeta = getPaymentMethodMeta(item.paymentMethod);
                  const isIncome = item.type === 'INCOME';
                  return (
                    <div
                      key={item.id}
                      className="flex items-center justify-between gap-3 px-4 py-3.5 hover:bg-white/[0.03] transition"
                    >
                      <div className="flex items-center gap-3.5 min-w-0">
                        <div
                          className={`flex h-11 w-11 shrink-0 items-center justify-center rounded-[15px] border text-lg shadow-inner ${cat.color}`}
                        >
                          {cat.emoji}
                        </div>

                        <div className="min-w-0">
                          <p className="text-[14px] font-semibold text-white truncate leading-snug">
                            {item.description}
                          </p>
                          <div className="mt-0.5 flex items-center gap-1.5 text-[11px] text-slate-400 flex-wrap">
                            <span>{cat.label}</span>
                            {pmMeta && (
                              <>
                                <span className="text-slate-600">•</span>
                                <span className="inline-flex items-center gap-0.5 font-medium text-slate-300">
                                  {pmMeta.emoji} {pmMeta.label}
                                </span>
                              </>
                            )}
                            <span className="text-slate-600">•</span>
                            {item.syncedToAws ? (
                              <span
                                className="inline-flex items-center gap-0.5 text-emerald-400 font-medium"
                                title="Sincronizado en AWS DynamoDB"
                              >
                                <Cloud className="h-3 w-3" /> Nube
                              </span>
                            ) : (
                              <span
                                className="inline-flex items-center gap-0.5 text-amber-300/80 font-medium"
                                title="Pendiente de sincronizar con AWS"
                              >
                                <Smartphone className="h-3 w-3" /> Local
                              </span>
                            )}

                            {item.receiptPreview && (
                              <button
                                type="button"
                                onClick={() => setPreviewImg(item.receiptPreview!)}
                                className="inline-flex items-center gap-0.5 text-sky-400 hover:underline font-semibold ml-1 cursor-pointer"
                              >
                                <ImageIcon className="h-3 w-3" /> Boleta
                              </button>
                            )}
                          </div>
                        </div>
                      </div>

                      <div className="flex items-center gap-1 shrink-0">
                        <span
                          className={`text-[15px] font-bold tracking-[-0.02em] tabular-nums mr-1.5 ${
                            isIncome ? 'text-emerald-400' : 'text-white'
                          }`}
                        >
                          {isIncome ? '+' : '−'}
                          {formatMoney(item.amount, item.currency || currency)}
                        </span>
                        <button
                          type="button"
                          onClick={() => setEditingTx({ ...item })}
                          title="Editar"
                          className="ios-press rounded-xl p-1.5 text-slate-500 hover:bg-white/[0.07] hover:text-white cursor-pointer"
                        >
                          <Pencil className="h-3.5 w-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => onDelete(item.id)}
                          title="Eliminar"
                          className="ios-press rounded-xl p-1.5 text-slate-500 hover:bg-rose-500/15 hover:text-rose-400 cursor-pointer"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          ))}
        </div>
      )}

      {/* Modal iOS Sheet para Editar Movimiento */}
      {editingTx && (
        <div
          onClick={() => setEditingTx(null)}
          className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/75 p-3 sm:p-4 backdrop-blur-md"
        >
          <form
            onClick={(e) => e.stopPropagation()}
            onSubmit={handleSaveEdit}
            className="w-full max-w-md ios-card-hero p-6 space-y-4"
          >
            <div className="flex items-center justify-between">
              <h4 className="text-base font-extrabold text-white">Editar Movimiento</h4>
              <button
                type="button"
                onClick={() => setEditingTx(null)}
                className="rounded-full bg-white/[0.08] p-1.5 text-slate-300 hover:text-white cursor-pointer"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="grid grid-cols-2 gap-2.5">
              <div>
                <label className="block text-[11px] font-semibold text-slate-400 mb-1">Tipo</label>
                <select
                  value={editingTx.type}
                  onChange={(e) => {
                    const nextType = e.target.value as TransactionType;
                    const firstCat = CATEGORIES.find((c) => c.type === nextType)!;
                    setEditingTx({ ...editingTx, type: nextType, category: firstCat.id });
                  }}
                  className="w-full rounded-xl ios-input px-3 py-2.5 text-xs font-semibold text-white"
                >
                  <option value="EXPENSE" className="bg-slate-900">− Gasto</option>
                  <option value="INCOME" className="bg-slate-900">+ Ingreso</option>
                </select>
              </div>

              <div>
                <label className="block text-[11px] font-semibold text-slate-400 mb-1">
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
                  className="w-full rounded-xl ios-input px-3 py-2.5 text-xs font-bold text-white tabular-nums"
                />
              </div>
            </div>

            <div className="grid grid-cols-3 gap-2">
              <div>
                <label className="block text-[11px] font-semibold text-slate-400 mb-1">Categoría</label>
                <select
                  value={editingTx.category}
                  onChange={(e) => setEditingTx({ ...editingTx, category: e.target.value })}
                  className="w-full rounded-xl ios-input px-2.5 py-2.5 text-xs text-white"
                >
                  {CATEGORIES.filter((c) => c.type === editingTx.type).map((c) => (
                    <option key={c.id} value={c.id} className="bg-slate-900">
                      {c.emoji} {c.label}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block text-[11px] font-semibold text-slate-400 mb-1">Medio</label>
                <select
                  value={editingTx.paymentMethod || ''}
                  onChange={(e) =>
                    setEditingTx({
                      ...editingTx,
                      paymentMethod: (e.target.value || undefined) as PaymentMethod | undefined,
                    })
                  }
                  className="w-full rounded-xl ios-input px-2.5 py-2.5 text-xs text-white"
                >
                  <option value="" className="bg-slate-900">Sin especificar</option>
                  {PAYMENT_METHODS.map((pm) => (
                    <option key={pm.id} value={pm.id} className="bg-slate-900">
                      {pm.emoji} {pm.label}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block text-[11px] font-semibold text-slate-400 mb-1">Fecha</label>
                <input
                  type="date"
                  required
                  value={editingTx.date}
                  onChange={(e) => setEditingTx({ ...editingTx, date: e.target.value })}
                  className="w-full rounded-xl ios-input px-2.5 py-2.5 text-xs text-white tabular-nums"
                />
              </div>
            </div>

            <div>
              <label className="block text-[11px] font-semibold text-slate-400 mb-1">Descripción</label>
              <input
                type="text"
                required
                value={editingTx.description}
                onChange={(e) => setEditingTx({ ...editingTx, description: e.target.value })}
                className="w-full rounded-xl ios-input px-3.5 py-2.5 text-xs text-white"
              />
            </div>

            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setEditingTx(null)}
                className="ios-press rounded-xl bg-white/[0.06] px-4 py-2.5 text-xs font-semibold text-slate-300 hover:text-white cursor-pointer"
              >
                Cancelar
              </button>
              <button
                type="submit"
                disabled={savingEdit}
                className="ios-press inline-flex items-center gap-1.5 rounded-xl bg-emerald-400 hover:bg-emerald-300 px-5 py-2.5 text-xs font-bold text-slate-950 cursor-pointer"
              >
                {savingEdit ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Check className="h-3.5 w-3.5 stroke-[2.5]" />}
                Guardar
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Visor de comprobante */}
      {previewImg && (
        <div
          onClick={() => setPreviewImg(null)}
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/85 p-4 backdrop-blur-md"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="relative max-w-md w-full ios-card-hero p-4"
          >
            <div className="flex items-center justify-between mb-3">
              <span className="text-xs font-bold text-slate-200">
                Comprobante guardado
              </span>
              <button
                type="button"
                onClick={() => setPreviewImg(null)}
                className="rounded-full bg-white/10 p-1.5 text-slate-300 hover:text-white cursor-pointer"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <img
              src={previewImg}
              alt="Comprobante"
              className="max-h-[72vh] w-full rounded-2xl object-contain"
            />
          </div>
        </div>
      )}
    </section>
  );
}
