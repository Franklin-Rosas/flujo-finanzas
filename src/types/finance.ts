export type TransactionType = 'INCOME' | 'EXPENSE';

export type CaptureSource = 'QUICK_FORM' | 'VOICE_TEXT' | 'RECEIPT_SCAN';

export type CurrencyCode = 'USD' | 'PEN' | 'MXN' | 'COP' | 'ARS' | 'CLP' | 'EUR';

export interface CategoryOption {
  id: string;
  label: string;
  emoji: string;
  type: TransactionType;
  color: string;
}

export interface TransactionItem {
  id: string;
  type: TransactionType;
  amount: number;
  currency: CurrencyCode;
  category: string;
  description: string;
  merchant?: string;
  date: string; // YYYY-MM-DD
  createdAt: string;
  source: CaptureSource;
  receiptPreview?: string; // Data URL local o URL firmada S3
  receiptKey?: string; // Key en Amazon S3
  syncedToAws?: boolean;
}

export interface ParsedMovementDraft {
  type: TransactionType;
  amount: number;
  currency?: CurrencyCode;
  category: string;
  description: string;
  merchant?: string;
  date: string;
  confidenceNote?: string;
  usedAi: boolean;
}

export const CURRENCIES: { code: CurrencyCode; symbol: string; label: string }[] = [
  { code: 'PEN', symbol: 'S/', label: 'Soles (PEN)' },
  { code: 'USD', symbol: '$', label: 'Dólares (USD)' },
  { code: 'MXN', symbol: '$', label: 'Pesos MX (MXN)' },
  { code: 'COP', symbol: '$', label: 'Pesos CO (COP)' },
  { code: 'CLP', symbol: '$', label: 'Pesos CL (CLP)' },
  { code: 'ARS', symbol: '$', label: 'Pesos AR (ARS)' },
  { code: 'EUR', symbol: '€', label: 'Euros (EUR)' },
];

export const CATEGORIES: CategoryOption[] = [
  // Gastos
  { id: 'Alimentación', label: 'Alimentación', emoji: '🍽️', type: 'EXPENSE', color: 'bg-orange-500/20 text-orange-300 border-orange-500/30' },
  { id: 'Transporte', label: 'Transporte', emoji: '🚕', type: 'EXPENSE', color: 'bg-sky-500/20 text-sky-300 border-sky-500/30' },
  { id: 'Supermercado', label: 'Supermercado', emoji: '🛒', type: 'EXPENSE', color: 'bg-amber-500/20 text-amber-300 border-amber-500/30' },
  { id: 'Vivienda', label: 'Vivienda', emoji: '🏠', type: 'EXPENSE', color: 'bg-indigo-500/20 text-indigo-300 border-indigo-500/30' },
  { id: 'Servicios', label: 'Servicios', emoji: '💡', type: 'EXPENSE', color: 'bg-yellow-500/20 text-yellow-300 border-yellow-500/30' },
  { id: 'Compras', label: 'Compras', emoji: '🛍️', type: 'EXPENSE', color: 'bg-pink-500/20 text-pink-300 border-pink-500/30' },
  { id: 'Salud', label: 'Salud', emoji: '💊', type: 'EXPENSE', color: 'bg-rose-500/20 text-rose-300 border-rose-500/30' },
  { id: 'Ocio', label: 'Ocio', emoji: '🎬', type: 'EXPENSE', color: 'bg-purple-500/20 text-purple-300 border-purple-500/30' },
  { id: 'Suscripciones', label: 'Suscripciones', emoji: '📱', type: 'EXPENSE', color: 'bg-cyan-500/20 text-cyan-300 border-cyan-500/30' },
  { id: 'Otros Gastos', label: 'Otros Gastos', emoji: '📦', type: 'EXPENSE', color: 'bg-slate-500/20 text-slate-300 border-slate-500/30' },

  // Ingresos
  { id: 'Sueldo', label: 'Sueldo', emoji: '💼', type: 'INCOME', color: 'bg-emerald-500/20 text-emerald-300 border-emerald-500/30' },
  { id: 'Freelance', label: 'Freelance', emoji: '💻', type: 'INCOME', color: 'bg-teal-500/20 text-teal-300 border-teal-500/30' },
  { id: 'Ventas', label: 'Ventas', emoji: '📈', type: 'INCOME', color: 'bg-green-500/20 text-green-300 border-green-500/30' },
  { id: 'Inversiones', label: 'Inversiones', emoji: '🏦', type: 'INCOME', color: 'bg-lime-500/20 text-lime-300 border-lime-500/30' },
  { id: 'Reembolso', label: 'Reembolso', emoji: '🔄', type: 'INCOME', color: 'bg-cyan-500/20 text-cyan-300 border-cyan-500/30' },
  { id: 'Regalo', label: 'Regalo', emoji: '🎁', type: 'INCOME', color: 'bg-fuchsia-500/20 text-fuchsia-300 border-fuchsia-500/30' },
  { id: 'Otros Ingresos', label: 'Otros Ingresos', emoji: '✨', type: 'INCOME', color: 'bg-emerald-500/20 text-emerald-300 border-emerald-500/30' },
];

export function getCategoryMeta(categoryName: string, type: TransactionType): CategoryOption {
  const match = CATEGORIES.find(
    (c) => c.id.toLowerCase() === categoryName.toLowerCase() || c.label.toLowerCase() === categoryName.toLowerCase()
  );
  if (match) return match;
  return type === 'INCOME'
    ? CATEGORIES.find((c) => c.id === 'Otros Ingresos')!
    : CATEGORIES.find((c) => c.id === 'Otros Gastos')!;
}

export function todayIso(): string {
  const now = new Date();
  const offsetMs = now.getTimezoneOffset() * 60_000;
  return new Date(now.getTime() - offsetMs).toISOString().slice(0, 10);
}
