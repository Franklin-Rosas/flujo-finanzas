import { ArrowDownRight, ArrowUpRight, Wallet } from 'lucide-react';
import {
  CURRENCIES,
  type CurrencyCode,
  type TransactionItem,
  getCategoryMeta,
} from '../types/finance';

interface SummaryCardsProps {
  transactions: TransactionItem[];
  currency: CurrencyCode;
  onCurrencyChange: (currency: CurrencyCode) => void;
  periodFilter: 'MONTH' | 'ALL';
  onPeriodFilterChange: (period: 'MONTH' | 'ALL') => void;
}

export function formatMoney(amount: number, currency: CurrencyCode): string {
  const meta = CURRENCIES.find((c) => c.code === currency) || CURRENCIES[0];
  return `${meta.symbol} ${amount.toLocaleString('es-ES', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`;
}

export function SummaryCards({
  transactions,
  currency,
  onCurrencyChange,
  periodFilter,
  onPeriodFilterChange,
}: SummaryCardsProps) {
  const totalIncome = transactions
    .filter((t) => t.type === 'INCOME')
    .reduce((acc, t) => acc + t.amount, 0);

  const totalExpense = transactions
    .filter((t) => t.type === 'EXPENSE')
    .reduce((acc, t) => acc + t.amount, 0);

  const balance = totalIncome - totalExpense;
  const savingsRate =
    totalIncome > 0 ? Math.max(0, Math.min(100, Math.round(((totalIncome - totalExpense) / totalIncome) * 100))) : 0;

  // Top 4 categorías de gasto para barra visual rápida
  const expenseByCategory = transactions
    .filter((t) => t.type === 'EXPENSE')
    .reduce<Record<string, number>>((acc, t) => {
      acc[t.category] = (acc[t.category] || 0) + t.amount;
      return acc;
    }, {});

  const topCategories = Object.entries(expenseByCategory)
    .sort((a, b) => b[1] - a[1])
    .slice(0, 4);

  return (
    <section className="space-y-4">
      {/* Controles de periodo y moneda */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="inline-flex rounded-xl bg-slate-900/90 p-1 border border-slate-800">
          <button
            type="button"
            onClick={() => onPeriodFilterChange('MONTH')}
            className={`px-3 py-1.5 text-xs font-medium rounded-lg transition cursor-pointer ${
              periodFilter === 'MONTH'
                ? 'bg-slate-800 text-white shadow-sm'
                : 'text-slate-400 hover:text-slate-200'
            }`}
          >
            Este mes
          </button>
          <button
            type="button"
            onClick={() => onPeriodFilterChange('ALL')}
            className={`px-3 py-1.5 text-xs font-medium rounded-lg transition cursor-pointer ${
              periodFilter === 'ALL'
                ? 'bg-slate-800 text-white shadow-sm'
                : 'text-slate-400 hover:text-slate-200'
            }`}
          >
            Todo el historial
          </button>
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
              Balance Disponible
            </p>
            <h2
              className={`mt-1 text-3xl sm:text-4xl font-bold tracking-tight ${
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
              <span>Margen ahorrado</span>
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
      </div>

      {/* Distribución rápida de gastos si existen */}
      {topCategories.length > 0 && (
        <div className="rounded-2xl border border-slate-800/80 bg-slate-900/60 p-4">
          <p className="text-xs font-semibold uppercase tracking-wider text-slate-400 mb-3">
            Principales gastos
          </p>
          <div className="space-y-2.5">
            {topCategories.map(([cat, amt]) => {
              const meta = getCategoryMeta(cat, 'EXPENSE');
              const pct = totalExpense > 0 ? Math.round((amt / totalExpense) * 100) : 0;
              return (
                <div key={cat} className="space-y-1">
                  <div className="flex items-center justify-between text-xs">
                    <span className="flex items-center gap-1.5 font-medium text-slate-200">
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
                      className="h-full rounded-full bg-rose-400/80 transition-all duration-500"
                      style={{ width: `${Math.max(4, pct)}%` }}
                    />
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}
    </section>
  );
}
