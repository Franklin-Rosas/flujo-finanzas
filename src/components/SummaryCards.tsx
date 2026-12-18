import { useState } from 'react';
import {
  ArrowDownLeft,
  ArrowUpRight,
  Calendar,
  Check,
  ChevronLeft,
  ChevronRight,
  Pencil,
  Sparkles,
  Target,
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

  // Distribución por categoría
  const expenseByCategory = transactions
    .filter((t) => t.type === 'EXPENSE')
    .reduce<Record<string, number>>((acc, t) => {
      acc[t.category] = (acc[t.category] || 0) + t.amount;
      return acc;
    }, {});

  const sortedCategories = Object.entries(expenseByCategory).sort((a, b) => b[1] - a[1]);
  const topCategories = sortedCategories.slice(0, 5);

  // Distribución por método de pago
  const expenseByPayment = transactions
    .filter((t) => t.type === 'EXPENSE' && t.paymentMethod)
    .reduce<Partial<Record<PaymentMethod, number>>>((acc, t) => {
      const pm = t.paymentMethod!;
      acc[pm] = (acc[pm] || 0) + t.amount;
      return acc;
    }, {});

  // Flujo últimos 7 días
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

  // Segmentos del Donut SVG
  const donutRadius = 38;
  const donutCircumference = 2 * Math.PI * donutRadius;
  let cumulativeFraction = 0;
  const donutSegments = topCategories.map(([cat, amt]) => {
    const meta = getCategoryMeta(cat, 'EXPENSE');
    const fraction = totalExpense > 0 ? amt / totalExpense : 0;
    const dashLength = Math.max(0, fraction * donutCircumference - 1.5);
    const dashOffset = -cumulativeFraction * donutCircumference;
    cumulativeFraction += fraction;
    return { cat, amt, meta, fraction, dashLength, dashOffset };
  });

  return (
    <section className="space-y-4">
      {/* Barra superior de Periodo estilo iOS Pill + Moneda */}
      <div className="flex items-center justify-between gap-2">
        <div className="ios-segmented inline-flex items-center gap-0.5">
          {periodMode === 'MONTH' ? (
            <>
              <button
                type="button"
                onClick={() => onSelectedMonthChange(shiftMonth(selectedMonth, -1))}
                title="Mes anterior"
                className="ios-press rounded-xl p-1.5 text-slate-400 hover:bg-white/[0.06] hover:text-white cursor-pointer"
              >
                <ChevronLeft className="h-4 w-4" />
              </button>
              <button
                type="button"
                onClick={() => onSelectedMonthChange(currentMonthIso)}
                className="ios-press flex items-center gap-1.5 px-2.5 py-1 text-[12px] font-semibold text-white rounded-xl bg-white/[0.08] shadow-sm cursor-pointer"
                title="Ir al mes actual"
              >
                <Calendar className="h-3.5 w-3.5 text-emerald-400" />
                <span>{formatMonthLabel(selectedMonth)}</span>
              </button>
              <button
                type="button"
                onClick={() => onSelectedMonthChange(shiftMonth(selectedMonth, 1))}
                title="Mes siguiente"
                className="ios-press rounded-xl p-1.5 text-slate-400 hover:bg-white/[0.06] hover:text-white cursor-pointer"
              >
                <ChevronRight className="h-4 w-4" />
              </button>
              <button
                type="button"
                onClick={() => onPeriodModeChange('ALL')}
                className="ios-press px-2.5 py-1 text-[12px] font-medium text-slate-400 hover:text-white rounded-xl cursor-pointer"
              >
                Todo
              </button>
            </>
          ) : (
            <>
              <button
                type="button"
                onClick={() => onPeriodModeChange('MONTH')}
                className="ios-press px-3 py-1 text-[12px] font-medium text-slate-400 hover:text-white rounded-xl cursor-pointer"
              >
                Mensual
              </button>
              <button
                type="button"
                className="px-3 py-1 text-[12px] font-semibold bg-white/[0.1] text-white rounded-xl shadow-sm"
              >
                Histórico
              </button>
            </>
          )}
        </div>

        <select
          aria-label="Moneda principal"
          value={currency}
          onChange={(e) => onCurrencyChange(e.target.value as CurrencyCode)}
          className="rounded-2xl bg-white/[0.05] border border-white/[0.08] px-3 py-2 text-[12px] font-semibold text-slate-200 focus:outline-none focus:border-emerald-400 cursor-pointer"
        >
          {CURRENCIES.map((c) => (
            <option key={c.code} value={c.code} className="bg-slate-900 text-white">
              {c.symbol} {c.code}
            </option>
          ))}
        </select>
      </div>

      {/* HERO APPLE CARD: Balance Neto + Ingresos y Gastos */}
      <div className="ios-card-hero p-6 relative overflow-hidden">
        <div className="flex items-start justify-between gap-3">
          <div>
            <p className="text-[11px] font-semibold uppercase tracking-[0.12em] text-slate-400">
              Balance Disponible
            </p>
            <h2
              className={`mt-1.5 text-[36px] sm:text-[40px] leading-none font-extrabold tracking-[-0.035em] tabular-nums ${
                balance >= 0 ? 'text-white' : 'text-rose-400'
              }`}
            >
              {balance < 0 ? '−' : ''}
              {formatMoney(Math.abs(balance), currency)}
            </h2>
          </div>

          {totalIncome > 0 && (
            <div className="inline-flex items-center gap-1 rounded-full bg-emerald-400/12 border border-emerald-400/25 px-3 py-1 text-[11px] font-bold text-emerald-300 tabular-nums">
              <Sparkles className="h-3 w-3" />
              <span>{savingsRate}% ahorro</span>
            </div>
          )}
        </div>

        {/* Cajas gemelas estilo Apple Wallet */}
        <div className="mt-6 grid grid-cols-2 gap-3">
          <div className="rounded-[22px] bg-white/[0.045] border border-white/[0.07] p-3.5 backdrop-blur-md">
            <div className="flex items-center gap-2">
              <span className="flex h-7 w-7 items-center justify-center rounded-full bg-emerald-400/15 text-emerald-400">
                <ArrowDownLeft className="h-4 w-4 stroke-[2.5]" />
              </span>
              <span className="text-[12px] font-semibold text-slate-300">Ingresos</span>
            </div>
            <p className="mt-2.5 text-[18px] sm:text-[20px] font-bold tracking-[-0.02em] text-emerald-400 tabular-nums">
              +{formatMoney(totalIncome, currency)}
            </p>
          </div>

          <div className="rounded-[22px] bg-white/[0.045] border border-white/[0.07] p-3.5 backdrop-blur-md">
            <div className="flex items-center gap-2">
              <span className="flex h-7 w-7 items-center justify-center rounded-full bg-rose-400/15 text-rose-400">
                <ArrowUpRight className="h-4 w-4 stroke-[2.5]" />
              </span>
              <span className="text-[12px] font-semibold text-slate-300">Gastos</span>
            </div>
            <p className="mt-2.5 text-[18px] sm:text-[20px] font-bold tracking-[-0.02em] text-rose-400 tabular-nums">
              −{formatMoney(totalExpense, currency)}
            </p>
          </div>
        </div>

        {/* Medios de pago usados en el mes */}
        {Object.keys(expenseByPayment).length > 0 && (
          <div className="mt-4 pt-3.5 border-t border-white/[0.07] flex gap-1.5 overflow-x-auto no-scrollbar">
            {PAYMENT_METHODS.map((pm) => {
              const val = expenseByPayment[pm.id];
              if (!val) return null;
              return (
                <span
                  key={pm.id}
                  className="shrink-0 inline-flex items-center gap-1.5 rounded-full bg-white/[0.05] border border-white/[0.08] px-2.5 py-1 text-[11px] font-medium text-slate-200 tabular-nums"
                >
                  <span>{pm.emoji}</span>
                  <span className="text-slate-400">{pm.label}</span>
                  <span className="font-bold text-white">{formatMoney(val, currency)}</span>
                </span>
              );
            })}
          </div>
        )}
      </div>

      {/* BENTO CARD: Tope / Presupuesto Mensual */}
      {periodMode === 'MONTH' && (
        <div className="ios-card p-5">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2">
              <div className="flex h-8 w-8 items-center justify-center rounded-xl bg-emerald-400/12 text-emerald-400">
                <Target className="h-4 w-4" />
              </div>
              <div>
                <h3 className="text-[13px] font-bold text-white leading-tight">
                  Presupuesto Mensual
                </h3>
                <p className="text-[11px] text-slate-400">Control de ritmo de gasto</p>
              </div>
            </div>
            <button
              type="button"
              onClick={() => {
                setBudgetDraft(monthlyBudget > 0 ? String(monthlyBudget) : '');
                setEditingBudget(!editingBudget);
              }}
              className="ios-press inline-flex items-center gap-1 rounded-full bg-white/[0.06] hover:bg-white/[0.1] px-3 py-1.5 text-[11px] font-semibold text-emerald-300 cursor-pointer"
            >
              <Pencil className="h-3 w-3" />
              <span>{monthlyBudget > 0 ? 'Ajustar' : 'Fijar meta'}</span>
            </button>
          </div>

          {editingBudget ? (
            <form onSubmit={handleSaveBudget} className="mt-3.5 flex gap-2">
              <input
                type="number"
                step="10"
                min="0"
                placeholder={`Meta mensual en ${currency} (ej. 1800)`}
                value={budgetDraft}
                onChange={(e) => setBudgetDraft(e.target.value)}
                className="flex-1 rounded-xl ios-input px-3.5 py-2.5 text-xs font-semibold text-white tabular-nums"
                autoFocus
              />
              <button
                type="submit"
                className="ios-press inline-flex items-center gap-1 rounded-xl bg-emerald-400 hover:bg-emerald-300 px-4 py-2.5 text-xs font-bold text-slate-950 cursor-pointer"
              >
                <Check className="h-3.5 w-3.5 stroke-[2.5]" />
                Listo
              </button>
            </form>
          ) : monthlyBudget > 0 ? (
            <div className="mt-4 space-y-2.5">
              <div className="flex items-baseline justify-between text-xs tabular-nums">
                <span className="text-slate-400">
                  <strong className="text-white font-bold">
                    {formatMoney(totalExpense, currency)}
                  </strong>{' '}
                  de {formatMoney(monthlyBudget, currency)}
                </span>
                <span
                  className={`font-extrabold ${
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

              <div className="h-2.5 w-full overflow-hidden rounded-full bg-white/[0.06]">
                <div
                  className={`h-full rounded-full transition-all duration-500 ${
                    budgetRemaining < 0
                      ? 'bg-gradient-to-r from-rose-500 to-rose-400'
                      : budgetPct >= 75
                      ? 'bg-gradient-to-r from-amber-500 to-amber-300'
                      : 'bg-gradient-to-r from-emerald-500 to-teal-300'
                  }`}
                  style={{ width: `${budgetPct}%` }}
                />
              </div>

              <div className="flex items-center justify-between text-[11px] text-slate-400 tabular-nums pt-0.5">
                {budgetRemaining >= 0 ? (
                  <span>
                    Disponible:{' '}
                    <strong className="text-emerald-300 font-bold">
                      {formatMoney(budgetRemaining, currency)}
                    </strong>
                  </span>
                ) : (
                  <span className="text-rose-300 font-semibold">
                    Excedido en {formatMoney(Math.abs(budgetRemaining), currency)}
                  </span>
                )}

                {isCurrentMonth && budgetRemaining > 0 && daysLeftInMonth > 0 && (
                  <span>
                    Ritmo ideal:{' '}
                    <strong className="text-white font-semibold">
                      {formatMoney(budgetRemaining / daysLeftInMonth, currency)}/día
                    </strong>
                  </span>
                )}
              </div>
            </div>
          ) : (
            <p className="mt-3 text-xs text-slate-400 leading-relaxed">
              Define un tope mensual para calcular cuánto puedes gastar por día sin salirte de tu meta.
            </p>
          )}
        </div>
      )}

      {/* BENTO CARD: Actividad de los últimos 7 días (siempre visible, limpia) */}
      <div className="ios-card p-5">
        <div className="flex items-center justify-between mb-4">
          <div>
            <h3 className="text-[13px] font-bold text-white">Actividad de 7 días</h3>
            <p className="text-[11px] text-slate-400">Pulso diario reciente</p>
          </div>
          <div className="flex items-center gap-3 text-[11px] font-medium text-slate-400">
            <span className="flex items-center gap-1.5">
              <span className="h-2 w-2 rounded-full bg-emerald-400" /> Ingreso
            </span>
            <span className="flex items-center gap-1.5">
              <span className="h-2 w-2 rounded-full bg-rose-400" /> Gasto
            </span>
          </div>
        </div>

        <div className="grid grid-cols-7 gap-2 items-end h-24">
          {last7Days.map((day) => {
            const incHeight = day.inc > 0 ? Math.max(10, Math.round((day.inc / maxDayVal) * 68)) : 4;
            const expHeight = day.exp > 0 ? Math.max(10, Math.round((day.exp / maxDayVal) * 68)) : 4;
            const isToday = day.iso === todayIso();
            return (
              <div key={day.iso} className="flex flex-col items-center gap-2">
                <div
                  className="flex items-end justify-center gap-1 h-[72px] w-full"
                  title={`${day.iso} • Ingresos: ${formatMoney(day.inc, currency)} | Gastos: ${formatMoney(day.exp, currency)}`}
                >
                  <div
                    className={`w-2.5 rounded-full transition-all duration-500 ${
                      day.inc > 0
                        ? 'bg-gradient-to-t from-emerald-500 to-emerald-300 shadow-sm shadow-emerald-500/30'
                        : 'bg-white/[0.05]'
                    }`}
                    style={{ height: `${incHeight}px` }}
                  />
                  <div
                    className={`w-2.5 rounded-full transition-all duration-500 ${
                      day.exp > 0
                        ? 'bg-gradient-to-t from-rose-500 to-rose-300 shadow-sm shadow-rose-500/30'
                        : 'bg-white/[0.05]'
                    }`}
                    style={{ height: `${expHeight}px` }}
                  />
                </div>
                <span
                  className={`text-[11px] ${
                    isToday
                      ? 'font-bold text-emerald-400'
                      : 'font-medium text-slate-500'
                  }`}
                >
                  {day.dayLabel}
                </span>
              </div>
            );
          })}
        </div>
      </div>

      {/* BENTO CARD: Anillo Apple Health / Categorías de Gasto */}
      {topCategories.length > 0 && (
        <div className="ios-card p-5">
          <div className="mb-4">
            <h3 className="text-[13px] font-bold text-white">Gastos por Categoría</h3>
            <p className="text-[11px] text-slate-400">Principales rubros del periodo</p>
          </div>

          <div className="flex flex-col sm:flex-row items-center gap-5">
            <div className="relative flex h-32 w-32 shrink-0 items-center justify-center">
              <svg viewBox="0 0 100 100" className="h-32 w-32 -rotate-90">
                <circle
                  cx="50"
                  cy="50"
                  r={donutRadius}
                  fill="transparent"
                  stroke="rgba(255,255,255,0.06)"
                  strokeWidth="11"
                />
                {donutSegments.map((seg) => (
                  <circle
                    key={seg.cat}
                    cx="50"
                    cy="50"
                    r={donutRadius}
                    fill="transparent"
                    stroke={seg.meta.hex}
                    strokeWidth="11"
                    strokeDasharray={`${seg.dashLength} ${donutCircumference}`}
                    strokeDashoffset={seg.dashOffset}
                    strokeLinecap="round"
                  />
                ))}
              </svg>
              <div className="absolute inset-0 flex flex-col items-center justify-center text-center">
                <span className="text-[10px] font-medium uppercase tracking-wider text-slate-400">
                  Rubros
                </span>
                <span className="text-base font-extrabold text-white tabular-nums">
                  {sortedCategories.length}
                </span>
              </div>
            </div>

            <div className="w-full space-y-3">
              {topCategories.map(([cat, amt]) => {
                const meta = getCategoryMeta(cat, 'EXPENSE');
                const pct = totalExpense > 0 ? Math.round((amt / totalExpense) * 100) : 0;
                return (
                  <div key={cat} className="space-y-1.5">
                    <div className="flex items-center justify-between text-xs tabular-nums">
                      <span className="flex items-center gap-2 font-semibold text-slate-200">
                        <span
                          className="h-2.5 w-2.5 rounded-full shrink-0"
                          style={{ backgroundColor: meta.hex }}
                        />
                        <span>{meta.emoji}</span>
                        <span>{meta.label}</span>
                      </span>
                      <span className="text-white font-bold">
                        {formatMoney(amt, currency)}{' '}
                        <span className="text-slate-500 font-medium">({pct}%)</span>
                      </span>
                    </div>
                    <div className="h-1.5 w-full overflow-hidden rounded-full bg-white/[0.06]">
                      <div
                        className="h-full rounded-full transition-all duration-500"
                        style={{
                          width: `${Math.max(5, pct)}%`,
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
