import { useState } from 'react';
import {
  Camera,
  Cloud,
  Download,
  Mic,
  Search,
  Smartphone,
  Trash2,
  X,
  Zap,
} from 'lucide-react';
import {
  type CaptureSource,
  type CurrencyCode,
  type TransactionItem,
  getCategoryMeta,
} from '../types/finance';
import { formatMoney } from './SummaryCards';

interface TransactionListProps {
  transactions: TransactionItem[];
  currency: CurrencyCode;
  onDelete: (id: string) => Promise<void>;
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
        <Camera className="h-2.5 w-2.5" /> Ticket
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
  onDelete,
}: TransactionListProps) {
  const [filterType, setFilterType] = useState<'ALL' | 'INCOME' | 'EXPENSE'>('ALL');
  const [searchQuery, setSearchQuery] = useState('');
  const [previewImg, setPreviewImg] = useState<string | null>(null);

  const filtered = transactions.filter((t) => {
    if (filterType !== 'ALL' && t.type !== filterType) return false;
    if (searchQuery.trim()) {
      const q = searchQuery.toLowerCase();
      return (
        t.description.toLowerCase().includes(q) ||
        t.category.toLowerCase().includes(q) ||
        (t.merchant && t.merchant.toLowerCase().includes(q))
      );
    }
    return true;
  });

  function handleExportCsv() {
    if (filtered.length === 0) return;
    const headers = ['Fecha', 'Tipo', 'Categoria', 'Descripcion', 'Comercio', 'Monto', 'Moneda', 'Origen'];
    const rows = filtered.map((t) => [
      t.date,
      t.type === 'INCOME' ? 'Ingreso' : 'Gasto',
      t.category,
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
    a.download = `flujo_movimientos_${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  }

  return (
    <section className="rounded-3xl border border-slate-800/90 bg-slate-900/60 p-5 shadow-xl">
      <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
        <div>
          <h3 className="text-base font-bold text-white">Movimientos Recientes</h3>
          <p className="text-xs text-slate-400">
            {filtered.length} {filtered.length === 1 ? 'registro' : 'registros'}
          </p>
        </div>

        <div className="flex items-center gap-2">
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

      {/* Buscador */}
      <div className="relative mb-4">
        <Search className="absolute left-3.5 top-1/2 -translate-y-1/2 h-4 w-4 text-slate-500" />
        <input
          type="text"
          placeholder="Buscar por concepto, categoría o comercio..."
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
            Sube tu primer ingreso o gasto arriba en 2 toques, por voz o con foto.
          </p>
        </div>
      ) : (
        <div className="space-y-2.5">
          {filtered.map((item) => {
            const cat = getCategoryMeta(item.category, item.type);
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
                    <div className="flex items-center gap-2 flex-wrap">
                      <p className="text-sm font-semibold text-white truncate">
                        {item.description}
                      </p>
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
                          Ver ticket
                        </button>
                      )}
                    </div>
                  </div>
                </div>

                <div className="flex items-center gap-2.5 shrink-0">
                  <span
                    className={`text-sm sm:text-base font-bold ${
                      isIncome ? 'text-emerald-400' : 'text-rose-400'
                    }`}
                  >
                    {isIncome ? '+' : '−'} {formatMoney(item.amount, item.currency || currency)}
                  </span>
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
