export type TransactionType = 'INCOME' | 'EXPENSE';

export type CaptureSource = 'QUICK_FORM' | 'VOICE_TEXT' | 'RECEIPT_SCAN';

export type CurrencyCode = 'PEN' | 'USD' | 'MXN' | 'COP' | 'ARS' | 'CLP' | 'EUR';

export type PaymentMethod = 'YAPE' | 'PLIN' | 'EFECTIVO' | 'TARJETA' | 'TRANSFERENCIA';

export type RecurrenceType = 'ONCE' | 'WEEKLY' | 'BIWEEKLY' | 'MONTHLY';

export const RECURRENCE_LABELS: Record<RecurrenceType, string> = {
  ONCE: 'Único',
  WEEKLY: 'Semanal',
  BIWEEKLY: 'Quincenal',
  MONTHLY: 'Mensual',
};

export interface CategoryOption {
  id: string;
  label: string;
  emoji: string;
  type: TransactionType;
  color: string;
  hex: string;
}

export interface PaymentMethodOption {
  id: PaymentMethod;
  label: string;
  emoji: string;
  badgeClass: string;
}

export interface QuickTemplate {
  id: string;
  label: string;
  emoji: string;
  type: TransactionType;
  amount: number;
  category: string;
  paymentMethod: PaymentMethod;
}

export interface TransactionItem {
  id: string;
  type: TransactionType;
  amount: number;
  currency: CurrencyCode;
  category: string;
  description: string;
  merchant?: string;
  paymentMethod?: PaymentMethod;
  date: string; // YYYY-MM-DD
  createdAt: string;
  source: CaptureSource;
  receiptPreview?: string; // Data URL local o URL firmada S3
  receiptKey?: string; // Key en Amazon S3
  syncedToAws?: boolean;
  /** true = compromiso futuro o ingreso esperado del Radar de Flujo (no afecta el saldo real hasta marcarlo como ejecutado) */
  isScheduled?: boolean;
  recurrence?: RecurrenceType;
}

export interface ParsedMovementDraft {
  type: TransactionType;
  amount: number;
  currency?: CurrencyCode;
  category: string;
  description: string;
  merchant?: string;
  paymentMethod?: PaymentMethod;
  date: string;
  confidenceNote?: string;
  usedAi: boolean;
}

export const PAYMENT_METHODS: PaymentMethodOption[] = [
  { id: 'YAPE', label: 'Yape', emoji: '💜', badgeClass: 'bg-purple-500/20 text-purple-300 border-purple-500/30' },
  { id: 'PLIN', label: 'Plin', emoji: '🩵', badgeClass: 'bg-cyan-500/20 text-cyan-300 border-cyan-500/30' },
  { id: 'EFECTIVO', label: 'Efectivo', emoji: '💵', badgeClass: 'bg-emerald-500/20 text-emerald-300 border-emerald-500/30' },
  { id: 'TARJETA', label: 'Tarjeta', emoji: '💳', badgeClass: 'bg-amber-500/20 text-amber-300 border-amber-500/30' },
  { id: 'TRANSFERENCIA', label: 'Banco', emoji: '🏦', badgeClass: 'bg-sky-500/20 text-sky-300 border-sky-500/30' },
];

export const DEFAULT_QUICK_TEMPLATES: QuickTemplate[] = [
  { id: 'tpl-menu', label: 'Menú / Almuerzo', emoji: '🍽️', type: 'EXPENSE', amount: 15, category: 'Alimentación', paymentMethod: 'YAPE' },
  { id: 'tpl-taxi', label: 'Taxi / Movilidad', emoji: '🚕', type: 'EXPENSE', amount: 12, category: 'Transporte', paymentMethod: 'PLIN' },
  { id: 'tpl-cafe', label: 'Café / Snack', emoji: '☕', type: 'EXPENSE', amount: 8, category: 'Alimentación', paymentMethod: 'YAPE' },
  { id: 'tpl-bodega', label: 'Bodega / Compras', emoji: '🛒', type: 'EXPENSE', amount: 25, category: 'Supermercado', paymentMethod: 'EFECTIVO' },
  { id: 'tpl-venta', label: 'Cobro rápido', emoji: '💜', type: 'INCOME', amount: 50, category: 'Ventas', paymentMethod: 'YAPE' },
];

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
  { id: 'Alimentación', label: 'Alimentación', emoji: '🍽️', type: 'EXPENSE', color: 'bg-orange-500/20 text-orange-300 border-orange-500/30', hex: '#fb923c' },
  { id: 'Transporte', label: 'Transporte', emoji: '🚕', type: 'EXPENSE', color: 'bg-sky-500/20 text-sky-300 border-sky-500/30', hex: '#38bdf8' },
  { id: 'Supermercado', label: 'Supermercado', emoji: '🛒', type: 'EXPENSE', color: 'bg-amber-500/20 text-amber-300 border-amber-500/30', hex: '#fbbf24' },
  { id: 'Vivienda', label: 'Vivienda', emoji: '🏠', type: 'EXPENSE', color: 'bg-indigo-500/20 text-indigo-300 border-indigo-500/30', hex: '#818cf8' },
  { id: 'Servicios', label: 'Servicios', emoji: '💡', type: 'EXPENSE', color: 'bg-yellow-500/20 text-yellow-300 border-yellow-500/30', hex: '#facc15' },
  { id: 'Compras', label: 'Compras', emoji: '🛍️', type: 'EXPENSE', color: 'bg-pink-500/20 text-pink-300 border-pink-500/30', hex: '#f472b6' },
  { id: 'Salud', label: 'Salud', emoji: '💊', type: 'EXPENSE', color: 'bg-rose-500/20 text-rose-300 border-rose-500/30', hex: '#fb7185' },
  { id: 'Ocio', label: 'Ocio', emoji: '🎬', type: 'EXPENSE', color: 'bg-purple-500/20 text-purple-300 border-purple-500/30', hex: '#c084fc' },
  { id: 'Suscripciones', label: 'Suscripciones', emoji: '📱', type: 'EXPENSE', color: 'bg-cyan-500/20 text-cyan-300 border-cyan-500/30', hex: '#22d3ee' },
  { id: 'Deudas', label: 'Deudas', emoji: '🧾', type: 'EXPENSE', color: 'bg-red-500/20 text-red-300 border-red-500/30', hex: '#f87171' },
  { id: 'Otros Gastos', label: 'Otros Gastos', emoji: '📦', type: 'EXPENSE', color: 'bg-slate-500/20 text-slate-300 border-slate-500/30', hex: '#94a3b8' },

  // Ingresos
  { id: 'Sueldo', label: 'Sueldo', emoji: '💼', type: 'INCOME', color: 'bg-emerald-500/20 text-emerald-300 border-emerald-500/30', hex: '#34d399' },
  { id: 'Freelance', label: 'Freelance', emoji: '💻', type: 'INCOME', color: 'bg-teal-500/20 text-teal-300 border-teal-500/30', hex: '#2dd4bf' },
  { id: 'Ventas', label: 'Ventas', emoji: '📈', type: 'INCOME', color: 'bg-green-500/20 text-green-300 border-green-500/30', hex: '#4ade80' },
  { id: 'Inversiones', label: 'Inversiones', emoji: '🏦', type: 'INCOME', color: 'bg-lime-500/20 text-lime-300 border-lime-500/30', hex: '#a3e635' },
  { id: 'Reembolso', label: 'Reembolso', emoji: '🔄', type: 'INCOME', color: 'bg-cyan-500/20 text-cyan-300 border-cyan-500/30', hex: '#22d3ee' },
  { id: 'Regalo', label: 'Regalo', emoji: '🎁', type: 'INCOME', color: 'bg-fuchsia-500/20 text-fuchsia-300 border-fuchsia-500/30', hex: '#e879f9' },
  { id: 'Otros Ingresos', label: 'Otros Ingresos', emoji: '✨', type: 'INCOME', color: 'bg-emerald-500/20 text-emerald-300 border-emerald-500/30', hex: '#10b981' },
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

export function getPaymentMethodMeta(method?: PaymentMethod): PaymentMethodOption | undefined {
  if (!method) return undefined;
  return PAYMENT_METHODS.find((m) => m.id === method);
}

export function todayIso(): string {
  const now = new Date();
  const offsetMs = now.getTimezoneOffset() * 60_000;
  return new Date(now.getTime() - offsetMs).toISOString().slice(0, 10);
}

export function formatMonthLabel(yyyyMm: string): string {
  const [y, m] = yyyyMm.split('-').map(Number);
  if (!y || !m) return yyyyMm;
  const d = new Date(y, m - 1, 1);
  const formatted = d.toLocaleDateString('es-PE', { month: 'long', year: 'numeric' });
  return formatted.charAt(0).toUpperCase() + formatted.slice(1);
}

export function shiftMonth(yyyyMm: string, delta: number): string {
  const [y, m] = yyyyMm.split('-').map(Number);
  const d = new Date(y, m - 1 + delta, 1);
  const ny = d.getFullYear();
  const nm = String(d.getMonth() + 1).padStart(2, '0');
  return `${ny}-${nm}`;
}

export function parseIsoLocal(iso: string): Date {
  const [y, m, d] = iso.split('-').map(Number);
  return new Date(y, (m || 1) - 1, d || 1, 12, 0, 0, 0);
}

export function toIsoLocal(date: Date): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function addDaysIso(baseIso: string, days: number): string {
  const d = parseIsoLocal(baseIso);
  d.setDate(d.getDate() + days);
  return toIsoLocal(d);
}

export function addMonthsIso(baseIso: string, months: number): string {
  const d = parseIsoLocal(baseIso);
  const targetDay = d.getDate();
  d.setDate(1);
  d.setMonth(d.getMonth() + months);
  const maxDay = new Date(d.getFullYear(), d.getMonth() + 1, 0).getDate();
  d.setDate(Math.min(targetDay, maxDay));
  return toIsoLocal(d);
}

export function diffDaysIso(fromIso: string, toIso: string): number {
  const a = parseIsoLocal(fromIso);
  const b = parseIsoLocal(toIso);
  return Math.round((b.getTime() - a.getTime()) / 86_400_000);
}

export function formatShortDateEs(iso: string): string {
  const d = parseIsoLocal(iso);
  return d.toLocaleDateString('es-PE', { day: 'numeric', month: 'short' });
}

export function formatLongDateEs(iso: string): string {
  const d = parseIsoLocal(iso);
  return d.toLocaleDateString('es-PE', {
    weekday: 'short',
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  });
}
