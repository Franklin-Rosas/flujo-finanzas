import { useState } from 'react';
import {
  ArrowDownRight,
  ArrowUpRight,
  Calendar,
  Check,
  ChevronLeft,
  ChevronRight,
  Pencil,
  Target,
  Wallet,
} from 'lucide-react';
import {
  CURRENCIES,
  PAYMENT_METHODS,
  type CurrencyCode,
  type PaymentMethod,
  type TransactionItem,
  formatMonthLabel,
  getCategoryMeta,
  shiftMonth,
  todayIso,
} from '../types/finance';

const BUDGET_STORAGE_KEY = 'flujo_finanzas_monthly_budget_v1';

interface SummaryCardsProps {
  transactions: TransactionItem[];
  allTransactions: TransactionItem[];
  currency: CurrencyCode;
  onCurrencyChange: (currency: CurrencyCode) => void;
  periodMode: 'MONTH' | 'ALL';
  onPeriodModeChange: (mode: 'MONTH' | 'ALL') => void;
  selectedMonth: string; // YYYY-MM
  onSelectedMonthChange: (yyyyMm: string) => void;
}

export function formatMoney(amount: number, currency: CurrencyCode): string {
  const meta = CURRENCIES.find((c) => c.code === currency) || CURRENCIES[0];
  return `${meta.symbol} ${amount.toLocaleString('es-PE', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`;
}

export function SummaryCards({
  transactions,
  allTransactions,
  currency,
  onCurrencyChange,
  periodMode,
  onPeriodModeChange,
  selectedMonth,
  onSelectedMonthChange,
}: SummaryCardsProps) {
  const [monthlyBudget, setMonthlyBudget] = useState<number>(() => {
    const raw = localStorage.getItem(BUDGET_STORAGE_KEY);
    const num = raw ? parseFloat(raw) : 0;
    return Number.isFinite(num) && num > 0 ? num : 0;
  });
  const [editingBudget, setEditingBudget] = useState(false);
  const [budgetDraft, setBudgetDraft] = useState('');

  const totalIncome = transactions
    .filter((t) => t.type === 'INCOME')
    .reduce((acc, t) => acc + t.amount, 0);

  const totalExpense = transactions
    .filter((t) => t.type === 'EXPENSE')
    .reduce((acc, t) => acc + t.amount, 0);

  const balance = totalIncome - totalExpense;
  const savingsRate =
    totalIncome > 0
      ? Math.max(0, Math.min(100, Math.round(((totalIncome - totalExpense) / totalIncome) * 100)))
      : 0;

  // Presupuesto mensual
  const budgetPct =
    monthlyBudget > 0 ? Math.min(100, Math.round((totalExpense / monthlyBudget) * 100)) : 0;
  const budgetRemaining = monthlyBudget - totalExpense;
  const currentMonthIso = todayIso().slice(0, 7);
  const isCurrentMonth = periodMode === 'MONTH' && selectedMonth === currentMonthIso;

  let daysLeftInMonth = 0;
  if (isCurrentMonth) {
    const now = new Date();
    const lastDay = new Date(now.getFullYear(), now.getMonth() + 1, 0).getDate();
    daysLeftInMonth = Math.max(1, lastDay - now.getDate() + 1);
  }

  function handleSaveBudget(e: React.FormEvent) {
    e.preventDefault();
    const parsed = parseFloat(budgetDraft.replace(',', '.'));
    if (Number.isFinite(parsed) && parsed > 0) {
      setMonthlyBudget(parsed);
      localStorage.setItem(BUDGET_STORAGE_KEY, String(parsed));
    } else {
      setMonthlyBudget(0);
      localStorage.removeItem(BUDGET_STORAGE_KEY);
    }
    setEditingBudget(false);
  }

  // Distribución de gastos por categoría (para Donut SVG + barras)
  const expenseByCategory = transactions
    .filter((t) => t.type === 'EXPENSE')
    .reduce<Record<string, number>>((acc, t) => {
      acc[t.category] = (acc[t.category] || 0) + t.amount;
      return acc;
    }, {});

  const sortedCategories = Object.entries(expenseByCategory).sort((a, b) => b[1] - a[1]);
  const topCategories = sortedCategories.slice(0, 5);

  // Distribución por método de pago (Yape, Plin, Efectivo, etc.)
  const expenseByPayment = transactions
    .filter((t) => t.type === 'EXPENSE' && t.paymentMethod)
    .reduce<Partial<Record<PaymentMethod, number>>>((acc, t) => {
      const pm = t.paymentMethod!;
      acc[pm] = (acc[pm] || 0) + t.amount;
      return acc;
    }, {});

  // Flujo últimos 7 días (siempre respecto a hoy para pulso rápido)
  const last7Days = Array.from({ length: 7 }, (_, idx) => {
    const d = new Date();
    d.setDate(d.getDate() - (6 - idx));
    const offsetMs = d.getTimezoneOffset() * 60_000;
    const iso = new Date(d.getTime() - offsetMs).toISOString().slice(0, 10);
    const dayLabel = d
      .toLocaleDateString('es-PE', { weekday: 'short' })
      .replace('.', '')
      .slice(0, 2);
    const inc = allTransactions
      .filter((t) => t.date === iso && t.type === 'INCOME')
      .reduce((s, t) => s + t.amount, 0);
    const exp = allTransactions
      .filter((t) => t.date === iso && t.type === 'EXPENSE')
      .reduce((s, t) => s + t.amount, 0);
    return { iso, dayLabel: dayLabel.charAt(0).toUpperCase() + dayLabel.slice(1), inc, exp };
  });

  const maxDayVal = Math.max(1, ...last7Days.map((d) => Math.max(d.inc, d.exp)));
  const hasAny7DayActivity = last7Days.some((d) => d.inc > 0 || d.exp > 0);

  // Segmentos del Donut SVG
  const donutRadius = 36;
  const donutCircumference = 2 * Math.PI * donutRadius;
  let cumulativeFraction = 0;
  const donutSegments = topCategories.map(([cat, amt]) => {
    const meta = getCategoryMeta(cat, 'EXPENSE');
    const fraction = totalExpense > 0 ? amt / totalExpense : 0;
    const dashLength = fraction * donutCircumference;
    const dashOffset = -cumulativeFraction * donutCircumference;
    cumulativeFraction += fraction;
    return { cat, amt, meta, fraction, dashLength, dashOffset };
  });

  return (
    <section className="space-y-4">
      {/* Navegador de Mes + Moneda */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-1 rounded-xl bg-slate-900/90 p-1 border border-slate-800">
          {periodMode === 'MONTH' ? (
            <>
              <button
                type="button"
                onClick={() => onSelectedMonthChange(shiftMonth(selectedMonth, -1))}
                title="Mes anterior"
                className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-800 hover:text-white transition cursor-pointer"
              >
                <ChevronLeft className="h-3.5 w-3.5" />
              </button>
              <button
                type="button"
                onClick={() => onSelectedMonthChange(currentMonthIso)}
                className="flex items-center gap-1.5 px-2 py-1 text-xs font-semibold text-white rounded-lg hover:bg-slate-800/70 transition cursor-pointer"
                title="Volver al mes actual"
              >
                <Calendar className="h-3.5 w-3.5 text-emerald-400" />
                <span>{formatMonthLabel(selectedMonth)}</span>
              </button>
              <button
                type="button"
                onClick={() => onSelectedMonthChange(shiftMonth(selectedMonth, 1))}
                title="Mes siguiente"
                className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-800 hover:text-white transition cursor-pointer"
              >
                <ChevronRight className="h-3.5 w-3.5" />
              </button>
              <div className="h-4 w-px bg-slate-800 mx-0.5" />
              <button
                type="button"
                onClick={() => onPeriodModeChange('ALL')}
                className="px-2.5 py-1 text-xs font-medium text-slate-400 hover:text-slate-200 rounded-lg transition cursor-pointer"
              >
                Todo
              </button>
            </>
          ) : (
            <>
              <button
                type="button"
                onClick={() => onPeriodModeChange('MONTH')}
                className="px-3 py-1.5 text-xs font-medium text-slate-400 hover:text-slate-200 rounded-lg transition cursor-pointer"
              >
                Por mes
              </button>
              <button
                type="button"
                className="px-3 py-1.5 text-xs font-semibold bg-slate-800 text-white rounded-lg shadow-sm"
              >
                Todo el historial
              </button>
            </>
          )}
        </div>

        <select
          aria-label="Moneda principal"
          value={currency}
          onChange={(e) => onCurrencyChange(e.target.value as CurrencyCode)}
          className="rounded-xl bg-slate-900 border border-slate-800 px-3 py-1.5 text-xs font-medium text-slate-200 focus:outline-none focus:border-emerald-500 cursor-pointer"
        >
          {CURRENCIES.map((c) => (
            <option key={c.code} value={c.code}>
              {c.code} ({c.symbol})
            </option>
          ))}
        </select>
      </div>

      {/* Tarjeta principal de Balance + Ingresos + Gastos */}
      <div className="relative overflow-hidden rounded-3xl border border-slate-800/90 bg-gradient-to-br from-slate-900 via-slate-900 to-slate-950 p-5 shadow-xl">
        <div className="absolute -right-10 -top-10 h-36 w-36 rounded-full bg-emerald-500/10 blur-3xl pointer-events-none" />

        <div className="flex items-center justify-between">
          <div>
            <p className="text-xs font-medium uppercase tracking-wider text-slate-400">
              {periodMode === 'MONTH' ? `Balance • ${formatMonthLabel(selectedMonth)}` : 'Balance Total'}
            </p>
            <h2
              className={`mt-1 text-3xl sm:text-4xl font-extrabold tracking-tight ${
                balance >= 0 ? 'text-white' : 'text-rose-400'
              }`}
            >
              {balance < 0 ? '- ' : ''}
              {formatMoney(Math.abs(balance), currency)}
            </h2>
          </div>
          <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-emerald-500/15 border border-emerald-500/30 text-emerald-400">
            <Wallet className="h-6 w-6" />
          </div>
        </div>

        <div className="mt-5 grid grid-cols-2 gap-3">
          <div className="rounded-2xl bg-emerald-500/10 border border-emerald-500/20 p-3.5">
            <div className="flex items-center gap-1.5 text-xs font-medium text-emerald-300">
              <span className="flex h-5 w-5 items-center justify-center rounded-full bg-emerald-500/20">
                <ArrowUpRight className="h-3.5 w-3.5" />
              </span>
              Ingresos
            </div>
            <p className="mt-1.5 text-lg sm:text-xl font-bold text-emerald-400">
              + {formatMoney(totalIncome, currency)}
            </p>
          </div>

          <div className="rounded-2xl bg-rose-500/10 border border-rose-500/20 p-3.5">
            <div className="flex items-center gap-1.5 text-xs font-medium text-rose-300">
              <span className="flex h-5 w-5 items-center justify-center rounded-full bg-rose-500/20">
                <ArrowDownRight className="h-3.5 w-3.5" />
              </span>
              Gastos
            </div>
            <p className="mt-1.5 text-lg sm:text-xl font-bold text-rose-400">
              - {formatMoney(totalExpense, currency)}
            </p>
          </div>
        </div>

        {totalIncome > 0 && (
          <div className="mt-4">
            <div className="flex items-center justify-between text-xs text-slate-400 mb-1.5">
              <span>Tasa de ahorro del periodo</span>
              <span className="font-semibold text-emerald-400">{savingsRate}%</span>
            </div>
            <div className="h-2 w-full overflow-hidden rounded-full bg-slate-800">
              <div
                className="h-full rounded-full bg-gradient-to-r from-emerald-500 to-teal-400 transition-all duration-500"
                style={{ width: `${savingsRate}%` }}
              />
            </div>
          </div>
        )}

        {/* Chips resumen de medios de pago usados */}
        {Object.keys(expenseByPayment).length > 0 && (
          <div className="mt-4 pt-3.5 border-t border-slate-800/80 flex flex-wrap gap-1.5">
            {PAYMENT_METHODS.map((pm) => {
              const val = expenseByPayment[pm.id];
              if (!val) return null;
              return (
                <span
                  key={pm.id}
                  className={`inline-flex items-center gap-1 rounded-lg border px-2 py-0.5 text-[11px] font-medium ${pm.badgeClass}`}
                >
                  <span>{pm.emoji}</span>
                  <span>{pm.label}:</span>
                  <span className="font-bold">{formatMoney(val, currency)}</span>
                </span>
              );
            })}
          </div>
        )}
      </div>

      {/* Tarjeta de Meta / Tope de Gasto Mensual */}
      {periodMode === 'MONTH' && (
        <div className="rounded-2xl border border-slate-800/80 bg-slate-900/65 p-4">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-slate-300">
              <Target className="h-4 w-4 text-emerald-400" />
              <span>Meta de Gasto Mensual</span>
            </div>
            <button
              type="button"
              onClick={() => {
                setBudgetDraft(monthlyBudget > 0 ? String(monthlyBudget) : '');
                setEditingBudget(!editingBudget);
              }}
              className="inline-flex items-center gap-1 text-xs font-medium text-emerald-400 hover:text-emerald-300 cursor-pointer"
            >
              <Pencil className="h-3 w-3" />
              <span>{monthlyBudget > 0 ? 'Editar tope' : 'Definir tope'}</span>
            </button>
          </div>

          {editingBudget ? (
            <form onSubmit={handleSaveBudget} className="mt-3 flex gap-2">
              <input
                type="number"
                step="10"
                min="0"
                placeholder={`Ej. 1800 (${currency})`}
                value={budgetDraft}
                onChange={(e) => setBudgetDraft(e.target.value)}
                className="flex-1 rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-xs font-semibold text-white focus:border-emerald-500 focus:outline-none"
                autoFocus
              />
              <button
                type="submit"
                className="inline-flex items-center gap-1 rounded-xl bg-emerald-500 hover:bg-emerald-400 px-3.5 py-2 text-xs font-bold text-slate-950 cursor-pointer"
              >
                <Check className="h-3.5 w-3.5" />
                Guardar
              </button>
            </form>
          ) : monthlyBudget > 0 ? (
            <div className="mt-3 space-y-2">
              <div className="flex items-baseline justify-between text-xs">
                <span className="text-slate-400">
                  Usado:{' '}
                  <strong className="text-white">{formatMoney(totalExpense, currency)}</strong>{' '}
                  de {formatMoney(monthlyBudget, currency)}
                </span>
                <span
                  className={`font-bold ${
                    budgetRemaining < 0
                      ? 'text-rose-400'
                      : budgetPct >= 75
                      ? 'text-amber-300'
                      : 'text-emerald-400'
                  }`}
                >
                  {Math.round((totalExpense / monthlyBudget) * 100)}%
                </span>
              </div>

              <div className="h-2.5 w-full overflow-hidden rounded-full bg-slate-800">
                <div
                  className={`h-full rounded-full transition-all duration-500 ${
                    budgetRemaining < 0
                      ? 'bg-rose-500'
                      : budgetPct >= 75
                      ? 'bg-amber-400'
                      : 'bg-emerald-500'
                  }`}
                  style={{ width: `${budgetPct}%` }}
                />
              </div>

              <div className="flex items-center justify-between text-[11px] text-slate-400 pt-0.5">
                {budgetRemaining >= 0 ? (
                  <span>
                    Te quedan{' '}
                    <strong className="text-emerald-300">
                      {formatMoney(budgetRemaining, currency)}
                    </strong>
                  </span>
                ) : (
                  <span className="text-rose-300 font-medium">
                    Excedido por {formatMoney(Math.abs(budgetRemaining), currency)}
                  </span>
                )}

                {isCurrentMonth && budgetRemaining > 0 && daysLeftInMonth > 0 && (
                  <span>
                    Sugerido:{' '}
                    <strong className="text-slate-200">
                      {formatMoney(budgetRemaining / daysLeftInMonth, currency)}/día
                    </strong>
                  </span>
                )}
              </div>
            </div>
          ) : (
            <p className="mt-2 text-xs text-slate-400">
              Fija un tope mensual en Soles para ver cuánto puedes gastar por día sin excederte.
            </p>
          )}
        </div>
      )}

      {/* Gráfico de Barras: Pulso de los últimos 7 días */}
      {hasAny7DayActivity && (
        <div className="rounded-2xl border border-slate-800/80 bg-slate-900/60 p-4">
          <div className="flex items-center justify-between mb-3">
            <p className="text-xs font-semibold uppercase tracking-wider text-slate-400">
              Pulso últimos 7 días
            </p>
            <div className="flex items-center gap-3 text-[10px] text-slate-400">
              <span className="flex items-center gap-1">
                <span className="h-2 w-2 rounded-full bg-emerald-400" /> Ingresos
              </span>
              <span className="flex items-center gap-1">
                <span className="h-2 w-2 rounded-full bg-rose-400" /> Gastos
              </span>
            </div>
          </div>

          <div className="grid grid-cols-7 gap-2 items-end h-24 pt-2">
            {last7Days.map((day) => {
              const incHeight = day.inc > 0 ? Math.max(10, Math.round((day.inc / maxDayVal) * 72)) : 3;
              const expHeight = day.exp > 0 ? Math.max(10, Math.round((day.exp / maxDayVal) * 72)) : 3;
              const isToday = day.iso === todayIso();
              return (
                <div key={day.iso} className="flex flex-col items-center gap-1.5">
                  <div
                    className="flex items-end justify-center gap-1 h-20 w-full"
                    title={`${day.iso} • Ingresos: ${formatMoney(day.inc, currency)} | Gastos: ${formatMoney(day.exp, currency)}`}
                  >
                    <div
                      className={`w-2.5 rounded-t-md transition-all duration-500 ${
                        day.inc > 0 ? 'bg-emerald-400' : 'bg-slate-800/70'
                      }`}
                      style={{ height: `${incHeight}px` }}
                    />
                    <div
                      className={`w-2.5 rounded-t-md transition-all duration-500 ${
                        day.exp > 0 ? 'bg-rose-400' : 'bg-slate-800/70'
                      }`}
                      style={{ height: `${expHeight}px` }}
                    />
                  </div>
                  <span
                    className={`text-[10px] font-medium ${
                      isToday ? 'text-emerald-400 font-bold' : 'text-slate-400'
                    }`}
                  >
                    {day.dayLabel}
                  </span>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* Donut SVG + Distribución de gastos por categoría */}
      {topCategories.length > 0 && (
        <div className="rounded-2xl border border-slate-800/80 bg-slate-900/60 p-4">
          <p className="text-xs font-semibold uppercase tracking-wider text-slate-400 mb-3">
            Distribución de gastos
          </p>

          <div className="flex flex-col sm:flex-row items-center gap-4">
            {/* Donut SVG */}
            <div className="relative flex h-28 w-28 shrink-0 items-center justify-center">
              <svg viewBox="0 0 100 100" className="h-28 w-28 -rotate-90">
                <circle
                  cx="50"
                  cy="50"
                  r={donutRadius}
                  fill="transparent"
                  stroke="#1e293b"
                  strokeWidth="12"
                />
                {donutSegments.map((seg) => (
                  <circle
                    key={seg.cat}
                    cx="50"
                    cy="50"
                    r={donutRadius}
                    fill="transparent"
                    stroke={seg.meta.hex}
                    strokeWidth="12"
                    strokeDasharray={`${seg.dashLength} ${donutCircumference}`}
                    strokeDashoffset={seg.dashOffset}
                    strokeLinecap="butt"
                  />
                ))}
              </svg>
              <div className="absolute inset-0 flex flex-col items-center justify-center text-center">
                <span className="text-[10px] text-slate-400">Total</span>
                <span className="text-xs font-bold text-white">
                  { sortedCategories.length } cat.
                </span>
              </div>
            </div>

            {/* Barras de detalle */}
            <div className="w-full space-y-2.5">
              {topCategories.map(([cat, amt]) => {
                const meta = getCategoryMeta(cat, 'EXPENSE');
                const pct = totalExpense > 0 ? Math.round((amt / totalExpense) * 100) : 0;
                return (
                  <div key={cat} className="space-y-1">
                    <div className="flex items-center justify-between text-xs">
                      <span className="flex items-center gap-1.5 font-medium text-slate-200">
                        <span
                          className="h-2.5 w-2.5 rounded-full shrink-0"
                          style={{ backgroundColor: meta.hex }}
                        />
                        <span>{meta.emoji}</span>
                        <span>{meta.label}</span>
                      </span>
                      <span className="text-slate-300 font-medium">
                        {formatMoney(amt, currency)}{' '}
                        <span className="text-slate-500">({pct}%)</span>
                      </span>
                    </div>
                    <div className="h-1.5 w-full overflow-hidden rounded-full bg-slate-800">
                      <div
                        className="h-full rounded-full transition-all duration-500"
                        style={{
                          width: `${Math.max(4, pct)}%`,
                          backgroundColor: meta.hex,
                        }}
                      />
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      )}
    </section>
  );
}
