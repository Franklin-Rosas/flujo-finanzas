import { useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowDownRight,
  ArrowUpRight,
  Calendar,
  Check,
  Clock,
  FlaskConical,
  Plus,
  Radar,
  Repeat,
  ShieldCheck,
  SlidersHorizontal,
  Sparkles,
  Trash2,
  X,
} from 'lucide-react';
import {
  CATEGORIES,
  type CurrencyCode,
  PAYMENT_METHODS,
  type PaymentMethod,
  RECURRENCE_LABELS,
  type RecurrenceType,
  type TransactionItem,
  type TransactionType,
  addDaysIso,
  addMonthsIso,
  diffDaysIso,
  formatLongDateEs,
  formatShortDateEs,
  getCategoryMeta,
  getPaymentMethodMeta,
  todayIso,
} from '../types/finance';
import {
  type WhatIfScenario,
  buildCashflowForecast,
} from '../services/cashflowEngine';
import { formatMoney } from './SummaryCards';

const RADAR_PREFS_KEY = 'flujo_finanzas_radar_prefs_v1';

interface RadarPrefs {
  useManualBalance: boolean;
  manualBalance: number;
  safetyBuffer: number;
}

function loadRadarPrefs(): RadarPrefs {
  try {
    const raw = localStorage.getItem(RADAR_PREFS_KEY);
    if (!raw) return { useManualBalance: false, manualBalance: 0, safetyBuffer: 0 };
    const parsed = JSON.parse(raw) as Partial<RadarPrefs>;
    return {
      useManualBalance: Boolean(parsed.useManualBalance),
      manualBalance: Number.isFinite(parsed.manualBalance) ? Number(parsed.manualBalance) : 0,
      safetyBuffer: Number.isFinite(parsed.safetyBuffer) ? Math.max(0, Number(parsed.safetyBuffer)) : 0,
    };
  } catch {
    return { useManualBalance: false, manualBalance: 0, safetyBuffer: 0 };
  }
}

export interface NewScheduledPayload {
  type: TransactionType;
  amount: number;
  currency: CurrencyCode;
  category: string;
  description: string;
  merchant?: string;
  paymentMethod?: PaymentMethod;
  date: string;
  recurrence: RecurrenceType;
}

interface Props {
  realBalance: number;
  scheduledItems: TransactionItem[];
  currency: CurrencyCode;
  onAddScheduledBatch: (items: NewScheduledPayload[]) => Promise<void>;
  onSettleScheduled: (item: TransactionItem) => Promise<void>;
  onDeleteScheduled: (id: string) => Promise<void>;
}

const HORIZON_OPTIONS = [30, 60, 90, 180] as const;
const QUICK_DAY_CHIPS = [7, 15, 30, 35, 45, 60] as const;

export function CashflowRadar({
  realBalance,
  scheduledItems,
  currency,
  onAddScheduledBatch,
  onSettleScheduled,
  onDeleteScheduled,
}: Props) {
  const today = useMemo(() => todayIso(), []);
  const [prefs, setPrefs] = useState<RadarPrefs>(() => loadRadarPrefs());
  const [editingBase, setEditingBase] = useState(false);
  const [manualBalanceInput, setManualBalanceInput] = useState(() =>
    String(prefs.useManualBalance ? prefs.manualBalance : Math.round(realBalance * 100) / 100)
  );
  const [bufferInput, setBufferInput] = useState(() => String(prefs.safetyBuffer || ''));

  const [horizonDays, setHorizonDays] = useState<number>(60);
  const [inspectOffset, setInspectOffset] = useState<number>(35);

  // Formulario de nuevo compromiso / ingreso futuro
  const [showAddForm, setShowAddForm] = useState(scheduledItems.length === 0);
  const [formType, setFormType] = useState<TransactionType>('EXPENSE');
  const [amountInput, setAmountInput] = useState('');
  const [description, setDescription] = useState('');
  const [category, setCategory] = useState('Deudas');
  const [paymentMethod, setPaymentMethod] = useState<PaymentMethod>('YAPE');
  const [dateMode, setDateMode] = useState<'DAYS' | 'DATE'>('DAYS');
  const [daysAheadInput, setDaysAheadInput] = useState('35');
  const [exactDateInput, setExactDateInput] = useState(() => addDaysIso(todayIso(), 35));
  const [planMode, setPlanMode] = useState<RecurrenceType | 'INSTALLMENTS'>('ONCE');
  const [installmentCount, setInstallmentCount] = useState(3);
  const [savingForm, setSavingForm] = useState(false);

  // Simulador What-If ("¿Me alcanza si...?")
  const [whatIfOpen, setWhatIfOpen] = useState(false);
  const [whatIfType, setWhatIfType] = useState<TransactionType>('EXPENSE');
  const [whatIfAmount, setWhatIfAmount] = useState('');
  const [whatIfDays, setWhatIfDays] = useState('35');
  const [whatIfDesc, setWhatIfDesc] = useState('');

  const [settlingId, setSettlingId] = useState<string | null>(null);

  const startingBalance = prefs.useManualBalance ? prefs.manualBalance : realBalance;

  const activeWhatIf: WhatIfScenario | null = useMemo(() => {
    if (!whatIfOpen) return null;
    const amt = parseFloat(whatIfAmount.replace(',', '.'));
    if (!Number.isFinite(amt) || amt <= 0) return null;
    const days = Math.max(0, Math.min(365, parseInt(whatIfDays || '0', 10) || 0));
    return {
      type: whatIfType,
      amount: amt,
      date: addDaysIso(today, days),
      description: whatIfDesc.trim() || (whatIfType === 'EXPENSE' ? 'Gasto simulado' : 'Ingreso simulado'),
    };
  }, [whatIfOpen, whatIfType, whatIfAmount, whatIfDays, whatIfDesc, today]);

  const effectiveHorizon = useMemo(() => {
    let h = horizonDays;
    if (inspectOffset > h) h = Math.min(365, inspectOffset);
    if (activeWhatIf) {
      const diff = diffDaysIso(today, activeWhatIf.date);
      if (diff > h) h = Math.min(365, diff + 5);
    }
    return h;
  }, [horizonDays, inspectOffset, activeWhatIf, today]);

  const forecast = useMemo(
    () =>
      buildCashflowForecast({
        startingBalance,
        scheduledItems,
        horizonDays: effectiveHorizon,
        safetyBuffer: prefs.safetyBuffer,
        whatIf: activeWhatIf,
      }),
    [startingBalance, scheduledItems, effectiveHorizon, prefs.safetyBuffer, activeWhatIf]
  );

  const clampedOffset = Math.max(0, Math.min(forecast.points.length - 1, inspectOffset));
  const selectedPoint = forecast.points[clampedOffset] || forecast.points[0];

  const cumulativeUntilSelected = useMemo(() => {
    let income = 0;
    let expense = 0;
    for (let i = 0; i <= clampedOffset; i++) {
      income += forecast.points[i].dayIncome;
      expense += forecast.points[i].dayExpense;
    }
    return { income, expense };
  }, [forecast.points, clampedOffset]);

  const computedTargetDate = useMemo(() => {
    if (dateMode === 'DATE') return exactDateInput || today;
    const days = Math.max(0, Math.min(3650, parseInt(daysAheadInput || '0', 10) || 0));
    return addDaysIso(today, days);
  }, [dateMode, daysAheadInput, exactDateInput, today]);

  const computedDaysFromToday = useMemo(
    () => diffDaysIso(today, computedTargetDate),
    [today, computedTargetDate]
  );

  const filteredCategories = useMemo(
    () => CATEGORIES.filter((c) => c.type === formType),
    [formType]
  );

  const savePrefs = (next: RadarPrefs) => {
    setPrefs(next);
    localStorage.setItem(RADAR_PREFS_KEY, JSON.stringify(next));
  };

  const handleSaveBasePrefs = (e: React.FormEvent) => {
    e.preventDefault();
    const parsedBal = parseFloat(manualBalanceInput.replace(',', '.'));
    const parsedBuf = parseFloat(bufferInput.replace(',', '.'));
    savePrefs({
      useManualBalance: prefs.useManualBalance,
      manualBalance: Number.isFinite(parsedBal) ? parsedBal : 0,
      safetyBuffer: Number.isFinite(parsedBuf) && parsedBuf > 0 ? parsedBuf : 0,
    });
    setEditingBase(false);
  };

  const handleSwitchFormType = (nextType: TransactionType) => {
    setFormType(nextType);
    setCategory(nextType === 'EXPENSE' ? 'Deudas' : 'Sueldo');
  };

  const handleCreateScheduled = async (e: React.FormEvent) => {
    e.preventDefault();
    const amt = parseFloat(amountInput.replace(',', '.'));
    if (!Number.isFinite(amt) || amt <= 0) return;

    const cleanDesc =
      description.trim() ||
      (formType === 'EXPENSE' ? `Pago ${category}` : `Ingreso ${category}`);

    setSavingForm(true);
    try {
      const batch: NewScheduledPayload[] = [];
      if (planMode === 'INSTALLMENTS') {
        const count = Math.max(2, Math.min(24, installmentCount));
        for (let i = 0; i < count; i++) {
          batch.push({
            type: formType,
            amount: amt,
            currency,
            category,
            description: `${cleanDesc} (Cuota ${i + 1}/${count})`,
            paymentMethod,
            date: i === 0 ? computedTargetDate : addMonthsIso(computedTargetDate, i),
            recurrence: 'ONCE',
          });
        }
      } else {
        batch.push({
          type: formType,
          amount: amt,
          currency,
          category,
          description: cleanDesc,
          paymentMethod,
          date: computedTargetDate,
          recurrence: planMode,
        });
      }

      await onAddScheduledBatch(batch);

      // Si el compromiso queda más allá del horizonte visible, ampliamos y saltamos a esa fecha
      const targetDiff = Math.max(0, diffDaysIso(today, computedTargetDate));
      if (targetDiff > horizonDays) {
        setHorizonDays(targetDiff <= 90 ? 90 : 180);
      }
      setInspectOffset(Math.min(180, targetDiff));

      setAmountInput('');
      setDescription('');
      setShowAddForm(false);
    } finally {
      setSavingForm(false);
    }
  };

  const handleCommitWhatIf = async () => {
    if (!activeWhatIf) return;
    await onAddScheduledBatch([
      {
        type: activeWhatIf.type,
        amount: activeWhatIf.amount,
        currency,
        category: activeWhatIf.type === 'EXPENSE' ? 'Deudas' : 'Otros Ingresos',
        description: activeWhatIf.description,
        paymentMethod: 'YAPE',
        date: activeWhatIf.date,
        recurrence: 'ONCE',
      },
    ]);
    setWhatIfAmount('');
    setWhatIfDesc('');
    setWhatIfOpen(false);
  };

  // --- Geometría del gráfico SVG de curva de saldo ---
  const chartData = useMemo(() => {
    const W = 560;
    const H = 175;
    const padX = 12;
    const padTop = 18;
    const padBottom = 22;

    const allVals = forecast.points.flatMap((p) => [p.balance, p.baselineBalance]);
    allVals.push(0);
    if (prefs.safetyBuffer > 0) allVals.push(prefs.safetyBuffer);

    let minV = Math.min(...allVals);
    let maxV = Math.max(...allVals);
    if (Math.abs(maxV - minV) < 10) {
      minV -= 100;
      maxV += 100;
    }
    const span = maxV - minV;
    minV -= span * 0.08;
    maxV += span * 0.1;

    const toX = (idx: number) =>
      padX + (idx / Math.max(1, forecast.points.length - 1)) * (W - padX * 2);
    const toY = (val: number) =>
      padTop + ((maxV - val) / Math.max(1, maxV - minV)) * (H - padTop - padBottom);

    const linePath = forecast.points
      .map((p, idx) => `${idx === 0 ? 'M' : 'L'} ${toX(idx).toFixed(1)} ${toY(p.balance).toFixed(1)}`)
      .join(' ');

    const baselinePath = activeWhatIf
      ? forecast.points
          .map(
            (p, idx) =>
              `${idx === 0 ? 'M' : 'L'} ${toX(idx).toFixed(1)} ${toY(p.baselineBalance).toFixed(1)}`
          )
          .join(' ')
      : '';

    const zeroY = toY(0);
    const bufferY = prefs.safetyBuffer > 0 ? toY(prefs.safetyBuffer) : null;
    const areaBaseY = Math.min(H - padBottom, Math.max(padTop, zeroY));
    const areaPath = `${linePath} L ${toX(forecast.points.length - 1).toFixed(1)} ${areaBaseY.toFixed(1)} L ${toX(0).toFixed(1)} ${areaBaseY.toFixed(1)} Z`;

    const selX = toX(clampedOffset);
    const selY = toY(selectedPoint.balance);

    // Puntos donde hay eventos importantes
    const eventMarkers = forecast.points
      .filter((p) => p.events.length > 0)
      .map((p) => ({
        dayOffset: p.dayOffset,
        x: toX(p.dayOffset),
        y: toY(p.balance),
        hasExpense: p.dayExpense > 0,
        hasIncome: p.dayIncome > 0,
      }));

    return {
      W,
      H,
      padX,
      linePath,
      baselinePath,
      areaPath,
      zeroY,
      bufferY,
      selX,
      selY,
      eventMarkers,
      hasNegative: forecast.minPoint.balance < 0,
    };
  }, [forecast, clampedOffset, selectedPoint, prefs.safetyBuffer, activeWhatIf]);

  const handleChartPointer = (e: React.MouseEvent<SVGSVGElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    const ratio = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
    const nextIdx = Math.round(ratio * (forecast.points.length - 1));
    setInspectOffset(nextIdx);
  };

  const sortedScheduled = useMemo(
    () => [...scheduledItems].sort((a, b) => a.date.localeCompare(b.date)),
    [scheduledItems]
  );

  return (
    <div className="space-y-4">
      {/* Tarjeta Hero del Radar de Flujo */}
      <section className="ios-card-hero p-5 sm:p-6">
        <div className="flex flex-wrap items-center justify-between gap-2 mb-4">
          <div className="flex items-center gap-2.5">
            <div className="flex h-9 w-9 items-center justify-center rounded-2xl bg-sky-500/15 border border-sky-400/25 text-sky-300">
              <Radar className="h-4.5 w-4.5" />
            </div>
            <div>
              <h2 className="text-[15px] font-extrabold tracking-[-0.02em] text-white leading-tight">
                Radar de Flujo
              </h2>
              <p className="text-[11px] text-slate-400">
                Proyección día a día de deudas e ingresos
              </p>
            </div>
          </div>

          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => {
                setManualBalanceInput(
                  String(Math.round(startingBalance * 100) / 100)
                );
                setBufferInput(prefs.safetyBuffer > 0 ? String(prefs.safetyBuffer) : '');
                setEditingBase((v) => !v);
              }}
              className="ios-press inline-flex items-center gap-1.5 rounded-full border border-white/[0.09] bg-white/[0.05] hover:bg-white/[0.1] px-3 py-1.5 text-[11px] font-semibold text-slate-200 cursor-pointer"
            >
              <SlidersHorizontal className="h-3 w-3 text-sky-300" />
              <span>Base: {formatMoney(startingBalance, currency)}</span>
            </button>

            <button
              type="button"
              onClick={() => setShowAddForm((v) => !v)}
              className="ios-press inline-flex items-center gap-1 rounded-full bg-emerald-400 hover:bg-emerald-300 text-slate-950 px-3 py-1.5 text-[11px] font-extrabold shadow-lg shadow-emerald-500/20 cursor-pointer"
            >
              {showAddForm ? <X className="h-3.5 w-3.5" /> : <Plus className="h-3.5 w-3.5" />}
              <span>{showAddForm ? 'Cerrar' : 'Agendar'}</span>
            </button>
          </div>
        </div>

        {/* Ajuste opcional de Saldo Base y Colchón de Seguridad */}
        {editingBase && (
          <form
            onSubmit={handleSaveBasePrefs}
            className="mb-4 rounded-2xl border border-sky-400/20 bg-slate-950/70 p-3.5 space-y-3"
          >
            <div className="flex items-center justify-between gap-2">
              <span className="text-[11px] font-bold uppercase tracking-wider text-sky-300">
                Configuración del Radar
              </span>
              <div className="ios-segmented flex text-[11px] font-semibold">
                <button
                  type="button"
                  onClick={() => savePrefs({ ...prefs, useManualBalance: false })}
                  className={`px-2.5 py-1 rounded-xl cursor-pointer transition ${
                    !prefs.useManualBalance
                      ? 'bg-white/15 text-white'
                      : 'text-slate-400 hover:text-slate-200'
                  }`}
                >
                  Auto ({formatMoney(realBalance, currency)})
                </button>
                <button
                  type="button"
                  onClick={() => savePrefs({ ...prefs, useManualBalance: true })}
                  className={`px-2.5 py-1 rounded-xl cursor-pointer transition ${
                    prefs.useManualBalance
                      ? 'bg-sky-500/30 text-sky-200'
                      : 'text-slate-400 hover:text-slate-200'
                  }`}
                >
                  Manual
                </button>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              <div>
                <label className="block text-[11px] text-slate-400 mb-1">
                  {prefs.useManualBalance
                    ? 'Tu dinero disponible hoy'
                    : 'Saldo actual de la app (automático)'}
                </label>
                <input
                  type="number"
                  step="0.01"
                  disabled={!prefs.useManualBalance}
                  value={prefs.useManualBalance ? manualBalanceInput : String(realBalance)}
                  onChange={(e) => setManualBalanceInput(e.target.value)}
                  className="ios-input w-full rounded-xl px-3 py-2 text-xs font-bold text-white tabular-nums disabled:opacity-50"
                />
              </div>
              <div>
                <label className="block text-[11px] text-slate-400 mb-1">
                  Colchón mínimo de alerta (opcional)
                </label>
                <input
                  type="number"
                  step="10"
                  min="0"
                  placeholder="Ej. 200"
                  value={bufferInput}
                  onChange={(e) => setBufferInput(e.target.value)}
                  className="ios-input w-full rounded-xl px-3 py-2 text-xs font-bold text-white tabular-nums"
                />
              </div>
            </div>

            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setEditingBase(false)}
                className="rounded-xl px-3 py-1.5 text-xs font-semibold text-slate-400 hover:text-white cursor-pointer"
              >
                Cancelar
              </button>
              <button
                type="submit"
                className="ios-press rounded-xl bg-sky-400 text-slate-950 px-3.5 py-1.5 text-xs font-extrabold cursor-pointer"
              >
                Guardar ajuste
              </button>
            </div>
          </form>
        )}

        {/* Alerta de Zona Roja / Día Crítico */}
        {forecast.firstDeficitPoint && (
          <div className="mb-4 rounded-2xl border border-rose-500/35 bg-rose-500/12 px-3.5 py-3 flex items-start justify-between gap-3">
            <div className="flex items-start gap-2.5">
              <AlertTriangle className="h-4 w-4 text-rose-400 shrink-0 mt-0.5" />
              <div className="text-xs leading-relaxed">
                <p className="font-bold text-rose-200">
                  Alerta de saldo negativo el {formatShortDateEs(forecast.firstDeficitPoint.date)}
                </p>
                <p className="text-rose-300/85 tabular-nums">
                  Caerías a <strong>{formatMoney(forecast.firstDeficitPoint.balance, currency)}</strong>.
                  Necesitas cubrir{' '}
                  <strong>{formatMoney(Math.abs(forecast.firstDeficitPoint.balance), currency)}</strong>{' '}
                  antes de esa fecha.
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={() => setInspectOffset(forecast.firstDeficitPoint!.dayOffset)}
              className="ios-press shrink-0 rounded-full bg-rose-500/25 hover:bg-rose-500/35 border border-rose-400/30 px-2.5 py-1 text-[10px] font-bold text-rose-100 cursor-pointer"
            >
              Ver día
            </button>
          </div>
        )}

        {!forecast.firstDeficitPoint && forecast.firstBufferBreachPoint && (
          <div className="mb-4 rounded-2xl border border-amber-500/30 bg-amber-500/10 px-3.5 py-2.5 flex items-center justify-between gap-2">
            <div className="flex items-center gap-2 text-xs text-amber-200">
              <AlertTriangle className="h-4 w-4 text-amber-400 shrink-0" />
              <span>
                El <strong>{formatShortDateEs(forecast.firstBufferBreachPoint.date)}</strong> bajarás de
                tu colchón de {formatMoney(prefs.safetyBuffer, currency)} (quedarías en{' '}
                <strong className="tabular-nums">
                  {formatMoney(forecast.firstBufferBreachPoint.balance, currency)}
                </strong>
                ).
              </span>
            </div>
            <button
              type="button"
              onClick={() => setInspectOffset(forecast.firstBufferBreachPoint!.dayOffset)}
              className="ios-press shrink-0 rounded-full bg-amber-500/20 px-2.5 py-1 text-[10px] font-bold text-amber-200 cursor-pointer"
            >
              Ir
            </button>
          </div>
        )}

        {/* 3 KPIs clave: Safe-to-Spend | Saldo en Día Elegido | Mínimo del Horizonte */}
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 mb-4">
          <div className="rounded-2xl border border-emerald-400/20 bg-emerald-500/[0.08] p-3">
            <div className="flex items-center gap-1.5 text-[10px] font-bold uppercase tracking-wider text-emerald-300">
              <ShieldCheck className="h-3.5 w-3.5" />
              <span>Libre Real</span>
            </div>
            <p className="mt-1 text-xl font-extrabold tracking-[-0.02em] text-white tabular-nums">
              {formatMoney(forecast.safeToSpend, currency)}
            </p>
            <p className="text-[10px] text-emerald-200/75 mt-0.5">
              Gastable hoy sin quedar en rojo
            </p>
          </div>

          <div className="rounded-2xl border border-sky-400/25 bg-sky-500/[0.09] p-3">
            <div className="flex items-center gap-1.5 text-[10px] font-bold uppercase tracking-wider text-sky-300">
              <Clock className="h-3.5 w-3.5" />
              <span>
                {clampedOffset === 0
                  ? 'Saldo Hoy'
                  : `En ${clampedOffset}d (${formatShortDateEs(selectedPoint.date)})`}
              </span>
            </div>
            <p
              className={`mt-1 text-xl font-extrabold tracking-[-0.02em] tabular-nums ${
                selectedPoint.balance < 0 ? 'text-rose-400' : 'text-white'
              }`}
            >
              {formatMoney(selectedPoint.balance, currency)}
            </p>
            <p className="text-[10px] text-sky-200/75 mt-0.5 tabular-nums">
              +{formatMoney(cumulativeUntilSelected.income, currency)} / −
              {formatMoney(cumulativeUntilSelected.expense, currency)}
            </p>
          </div>

          <div className="rounded-2xl border border-white/[0.08] bg-white/[0.03] p-3">
            <div className="flex items-center gap-1.5 text-[10px] font-bold uppercase tracking-wider text-slate-400">
              <Calendar className="h-3.5 w-3.5" />
              <span>Mínimo ({effectiveHorizon}d)</span>
            </div>
            <p
              className={`mt-1 text-xl font-extrabold tracking-[-0.02em] tabular-nums ${
                forecast.minPoint.balance < 0
                  ? 'text-rose-400'
                  : forecast.minPoint.balance < prefs.safetyBuffer
                  ? 'text-amber-300'
                  : 'text-slate-100'
              }`}
            >
              {formatMoney(forecast.minPoint.balance, currency)}
            </p>
            <p className="text-[10px] text-slate-400 mt-0.5">
              El {formatShortDateEs(forecast.minPoint.date)}
            </p>
          </div>
        </div>

        {/* Selector de Horizonte + Curva Interactiva SVG */}
        <div className="rounded-2xl border border-white/[0.07] bg-[#080c14]/75 p-3.5">
          <div className="flex flex-wrap items-center justify-between gap-2 mb-2">
            <span className="text-[11px] font-bold text-slate-300">
              Máquina del Tiempo — toca la curva o desliza
            </span>
            <div className="ios-segmented flex text-[10px] font-bold">
              {HORIZON_OPTIONS.map((days) => (
                <button
                  key={days}
                  type="button"
                  onClick={() => {
                    setHorizonDays(days);
                    if (inspectOffset > days) setInspectOffset(days);
                  }}
                  className={`px-2 py-0.5 rounded-xl cursor-pointer transition ${
                    horizonDays === days
                      ? 'bg-white/15 text-white'
                      : 'text-slate-400 hover:text-slate-200'
                  }`}
                >
                  {days}d
                </button>
              ))}
            </div>
          </div>

          {/* Gráfico SVG */}
          <svg
            viewBox={`0 0 ${chartData.W} ${chartData.H}`}
            onClick={handleChartPointer}
            className="w-full h-40 sm:h-44 cursor-crosshair select-none overflow-visible"
            role="img"
            aria-label="Curva de proyección de saldo futuro"
          >
            <defs>
              <linearGradient id="radarAreaGrad" x1="0" y1="0" x2="0" y2="1">
                <stop
                  offset="0%"
                  stopColor={chartData.hasNegative ? '#f43f5e' : '#34d399'}
                  stopOpacity="0.32"
                />
                <stop
                  offset="100%"
                  stopColor={chartData.hasNegative ? '#f43f5e' : '#38bdf8'}
                  stopOpacity="0.01"
                />
              </linearGradient>
            </defs>

            {/* Línea de S/ 0 */}
            <line
              x1={chartData.padX}
              x2={chartData.W - chartData.padX}
              y1={chartData.zeroY}
              y2={chartData.zeroY}
              stroke="rgba(255,255,255,0.16)"
              strokeDasharray="4 4"
              strokeWidth="1"
            />
            <text
              x={chartData.padX + 2}
              y={Math.max(12, chartData.zeroY - 4)}
              fill="rgba(148,163,184,0.75)"
              fontSize="9"
              fontWeight="600"
            >
              S/ 0
            </text>

            {/* Línea de colchón si existe */}
            {chartData.bufferY !== null && (
              <line
                x1={chartData.padX}
                x2={chartData.W - chartData.padX}
                y1={chartData.bufferY}
                y2={chartData.bufferY}
                stroke="rgba(251,191,36,0.38)"
                strokeDasharray="3 3"
                strokeWidth="1"
              />
            )}

            {/* Área y curva */}
            <path d={chartData.areaPath} fill="url(#radarAreaGrad)" />

            {/* Curva base punteada cuando hay simulación What-If activa */}
            {activeWhatIf && chartData.baselinePath && (
              <path
                d={chartData.baselinePath}
                fill="none"
                stroke="rgba(148,163,184,0.45)"
                strokeWidth="1.75"
                strokeDasharray="4 4"
              />
            )}

            <path
              d={chartData.linePath}
              fill="none"
              stroke={chartData.hasNegative ? '#fb7185' : '#34d399'}
              strokeWidth="2.5"
              strokeLinecap="round"
              strokeLinejoin="round"
            />

            {/* Marcadores de días con eventos */}
            {chartData.eventMarkers.map((m) => (
              <circle
                key={m.dayOffset}
                cx={m.x}
                cy={m.y}
                r={m.dayOffset === clampedOffset ? 5 : 3.2}
                fill={m.hasExpense && !m.hasIncome ? '#fb7185' : '#34d399'}
                stroke="#06080e"
                strokeWidth="1.5"
              />
            ))}

            {/* Cursor vertical del día inspeccionado */}
            <line
              x1={chartData.selX}
              x2={chartData.selX}
              y1={10}
              y2={chartData.H - 18}
              stroke="rgba(56,189,248,0.55)"
              strokeWidth="1.5"
              strokeDasharray="3 3"
            />
            <circle
              cx={chartData.selX}
              cy={chartData.selY}
              r="6"
              fill={selectedPoint.balance < 0 ? '#f43f5e' : '#38bdf8'}
              stroke="#ffffff"
              strokeWidth="2"
            />

            {/* Etiquetas de inicio y fin */}
            <text
              x={chartData.padX}
              y={chartData.H - 4}
              fill="rgba(148,163,184,0.75)"
              fontSize="10"
              fontWeight="600"
            >
              Hoy
            </text>
            <text
              x={chartData.W - chartData.padX}
              y={chartData.H - 4}
              textAnchor="end"
              fill="rgba(148,163,184,0.75)"
              fontSize="10"
              fontWeight="600"
            >
              +{effectiveHorizon}d ({formatShortDateEs(addDaysIso(today, effectiveHorizon))})
            </text>
          </svg>

          {/* Slider + Fecha exacta de inspección */}
          <div className="mt-2 space-y-2.5">
            <input
              type="range"
              min={0}
              max={forecast.points.length - 1}
              value={clampedOffset}
              onChange={(e) => setInspectOffset(Number(e.target.value))}
              className="w-full accent-sky-400 cursor-pointer"
            />

            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar">
                {[0, 7, 15, 30, 35, 60].map((d) => (
                  <button
                    key={d}
                    type="button"
                    onClick={() => {
                      if (d > horizonDays) setHorizonDays(d <= 60 ? 60 : 90);
                      setInspectOffset(d);
                    }}
                    className={`ios-press rounded-full px-2.5 py-1 text-[10px] font-bold cursor-pointer transition ${
                      clampedOffset === d
                        ? 'bg-sky-400 text-slate-950'
                        : 'bg-white/[0.06] text-slate-300 hover:bg-white/[0.12]'
                    }`}
                  >
                    {d === 0 ? 'Hoy' : `+${d}d`}
                  </button>
                ))}
              </div>

              <input
                type="date"
                value={selectedPoint.date}
                min={today}
                max={addDaysIso(today, 365)}
                onChange={(e) => {
                  if (!e.target.value) return;
                  const diff = Math.max(0, Math.min(365, diffDaysIso(today, e.target.value)));
                  if (diff > horizonDays) setHorizonDays(diff <= 90 ? 90 : 180);
                  setInspectOffset(diff);
                }}
                className="ios-input rounded-xl px-2.5 py-1 text-[11px] font-semibold text-slate-200 cursor-pointer"
              />
            </div>

            {/* Detalle del día seleccionado */}
            <div className="rounded-xl bg-white/[0.035] border border-white/[0.06] px-3 py-2.5 flex flex-wrap items-center justify-between gap-2">
              <div>
                <p className="text-[11px] font-bold text-white capitalize">
                  {formatLongDateEs(selectedPoint.date)}
                  <span className="ml-1.5 font-semibold text-sky-300">
                    ({clampedOffset === 0 ? 'Hoy' : `en ${clampedOffset} días`})
                  </span>
                </p>
                {selectedPoint.events.length > 0 ? (
                  <p className="text-[11px] text-slate-300 mt-0.5">
                    Ese día:{' '}
                    {selectedPoint.events
                      .map(
                        (ev) =>
                          `${ev.description} (${ev.type === 'INCOME' ? '+' : '−'}${formatMoney(ev.amount, currency)})`
                      )
                      .join(' · ')}
                  </p>
                ) : (
                  <p className="text-[11px] text-slate-400 mt-0.5">
                    Sin vencimientos exactos este día (saldo arrastrado)
                  </p>
                )}
              </div>
              <div className="text-right">
                <span className="block text-[10px] uppercase tracking-wider text-slate-400 font-bold">
                  Tendrás
                </span>
                <span
                  className={`text-base font-extrabold tabular-nums ${
                    selectedPoint.balance < 0 ? 'text-rose-400' : 'text-emerald-300'
                  }`}
                >
                  {formatMoney(selectedPoint.balance, currency)}
                </span>
              </div>
            </div>
          </div>
        </div>

        {/* Barra del Simulador What-If ("¿Me alcanza si...?") */}
        <div className="mt-3">
          <button
            type="button"
            onClick={() => setWhatIfOpen((v) => !v)}
            className={`ios-press w-full flex items-center justify-between rounded-2xl border px-3.5 py-2.5 text-xs font-bold cursor-pointer transition ${
              whatIfOpen
                ? 'border-violet-400/35 bg-violet-500/15 text-violet-200'
                : 'border-white/[0.08] bg-white/[0.03] hover:bg-white/[0.06] text-slate-300'
            }`}
          >
            <span className="inline-flex items-center gap-2">
              <FlaskConical className="h-4 w-4 text-violet-300" />
              <span>Simulador "¿Me alcanza si...?"</span>
            </span>
            <span className="text-[11px] text-violet-300">
              {whatIfOpen ? 'Ocultar' : 'Probar escenario →'}
            </span>
          </button>

          {whatIfOpen && (
            <div className="mt-2.5 rounded-2xl border border-violet-400/25 bg-[#0d1020]/90 p-3.5 space-y-3">
              <div className="grid grid-cols-1 sm:grid-cols-4 gap-2">
                <div className="ios-segmented flex text-[11px] font-bold">
                  <button
                    type="button"
                    onClick={() => setWhatIfType('EXPENSE')}
                    className={`flex-1 py-1.5 rounded-xl cursor-pointer ${
                      whatIfType === 'EXPENSE' ? 'bg-rose-500/30 text-rose-200' : 'text-slate-400'
                    }`}
                  >
                    Gasto
                  </button>
                  <button
                    type="button"
                    onClick={() => setWhatIfType('INCOME')}
                    className={`flex-1 py-1.5 rounded-xl cursor-pointer ${
                      whatIfType === 'INCOME' ? 'bg-emerald-500/30 text-emerald-200' : 'text-slate-400'
                    }`}
                  >
                    Ingreso
                  </button>
                </div>

                <input
                  type="number"
                  step="0.01"
                  min="0"
                  placeholder="Monto (ej. 400)"
                  value={whatIfAmount}
                  onChange={(e) => setWhatIfAmount(e.target.value)}
                  className="ios-input rounded-xl px-3 py-2 text-xs font-bold text-white tabular-nums"
                />

                <input
                  type="number"
                  min="0"
                  max="365"
                  placeholder="En cuántos días (ej. 35)"
                  value={whatIfDays}
                  onChange={(e) => setWhatIfDays(e.target.value)}
                  className="ios-input rounded-xl px-3 py-2 text-xs font-bold text-white tabular-nums"
                />

                <input
                  type="text"
                  placeholder="Concepto (opcional)"
                  value={whatIfDesc}
                  onChange={(e) => setWhatIfDesc(e.target.value)}
                  className="ios-input rounded-xl px-3 py-2 text-xs text-white"
                />
              </div>

              {activeWhatIf && (
                <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-white/[0.04] border border-white/[0.07] px-3 py-2 text-xs">
                  <div className="flex items-center gap-2">
                    <Sparkles className="h-4 w-4 text-violet-300 shrink-0" />
                    {forecast.firstDeficitPoint ? (
                      <span className="text-rose-300 font-semibold">
                        Te dejaría en rojo el {formatShortDateEs(forecast.firstDeficitPoint.date)} (
                        <strong className="tabular-nums">
                          {formatMoney(forecast.firstDeficitPoint.balance, currency)}
                        </strong>
                        )
                      </span>
                    ) : (
                      <span className="text-emerald-300 font-semibold">
                        Sí te alcanza — tu saldo mínimo sería{' '}
                        <strong className="tabular-nums">
                          {formatMoney(forecast.minPoint.balance, currency)}
                        </strong>
                      </span>
                    )}
                  </div>
                  <button
                    type="button"
                    onClick={handleCommitWhatIf}
                    className="ios-press rounded-full bg-violet-400 hover:bg-violet-300 text-slate-950 px-3 py-1 text-[11px] font-extrabold cursor-pointer"
                  >
                    Agendar de verdad
                  </button>
                </div>
              )}
            </div>
          )}
        </div>
      </section>

      {/* Formulario para agendar nueva deuda/pago futuro o ingreso futuro */}
      {showAddForm && (
        <form onSubmit={handleCreateScheduled} className="ios-card p-5 space-y-4">
          <div className="flex items-center justify-between">
            <h3 className="text-sm font-extrabold text-white">
              Agendar compromiso o ingreso futuro
            </h3>
            <button
              type="button"
              onClick={() => setShowAddForm(false)}
              className="text-slate-400 hover:text-white cursor-pointer"
            >
              <X className="h-4 w-4" />
            </button>
          </div>

          {/* Toggle Deuda/Pago vs Ingreso */}
          <div className="ios-segmented grid grid-cols-2 gap-1 text-xs font-bold">
            <button
              type="button"
              onClick={() => handleSwitchFormType('EXPENSE')}
              className={`ios-press flex items-center justify-center gap-1.5 rounded-xl py-2 cursor-pointer transition ${
                formType === 'EXPENSE'
                  ? 'bg-rose-500/25 text-rose-200 border border-rose-400/30'
                  : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              <ArrowDownRight className="h-4 w-4" />
              <span>Deuda / Pago futuro</span>
            </button>
            <button
              type="button"
              onClick={() => handleSwitchFormType('INCOME')}
              className={`ios-press flex items-center justify-center gap-1.5 rounded-xl py-2 cursor-pointer transition ${
                formType === 'INCOME'
                  ? 'bg-emerald-500/25 text-emerald-200 border border-emerald-400/30'
                  : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              <ArrowUpRight className="h-4 w-4" />
              <span>Ingreso futuro</span>
            </button>
          </div>

          {/* Monto + Descripción */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-[11px] font-semibold text-slate-400 mb-1">
                Monto ({currency})
              </label>
              <input
                type="number"
                step="0.01"
                min="0.01"
                required
                placeholder="Ej. 400"
                value={amountInput}
                onChange={(e) => setAmountInput(e.target.value)}
                className="ios-input w-full rounded-2xl px-3.5 py-2.5 text-base font-extrabold text-white tabular-nums"
              />
            </div>

            <div>
              <label className="block text-[11px] font-semibold text-slate-400 mb-1">
                Concepto
              </label>
              <input
                type="text"
                required
                placeholder={
                  formType === 'EXPENSE'
                    ? 'Ej. Deuda tarjeta / Préstamo / Alquiler'
                    : 'Ej. Sueldo quincena / Pago de cliente'
                }
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                className="ios-input w-full rounded-2xl px-3.5 py-2.5 text-sm font-medium text-white"
              />
            </div>
          </div>

          {/* Selector: "En X días" vs "Fecha exacta" */}
          <div className="rounded-2xl border border-white/[0.07] bg-white/[0.025] p-3.5 space-y-2.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="ios-segmented flex text-[11px] font-bold">
                <button
                  type="button"
                  onClick={() => setDateMode('DAYS')}
                  className={`px-3 py-1 rounded-xl cursor-pointer transition ${
                    dateMode === 'DAYS' ? 'bg-sky-400 text-slate-950' : 'text-slate-400'
                  }`}
                >
                  En X días
                </button>
                <button
                  type="button"
                  onClick={() => setDateMode('DATE')}
                  className={`px-3 py-1 rounded-xl cursor-pointer transition ${
                    dateMode === 'DATE' ? 'bg-sky-400 text-slate-950' : 'text-slate-400'
                  }`}
                >
                  Fecha exacta
                </button>
              </div>

              <span className="text-[11px] font-bold text-sky-300">
                📅 {formatLongDateEs(computedTargetDate)} (
                {computedDaysFromToday === 0
                  ? 'Hoy'
                  : computedDaysFromToday > 0
                  ? `en ${computedDaysFromToday}d`
                  : `hace ${Math.abs(computedDaysFromToday)}d`}
                )
              </span>
            </div>

            {dateMode === 'DAYS' ? (
              <div className="space-y-2">
                <div className="flex items-center gap-2">
                  <span className="text-xs text-slate-400">En</span>
                  <input
                    type="number"
                    min="0"
                    max="3650"
                    value={daysAheadInput}
                    onChange={(e) => setDaysAheadInput(e.target.value)}
                    className="ios-input w-24 rounded-xl px-3 py-1.5 text-sm font-extrabold text-white tabular-nums text-center"
                  />
                  <span className="text-xs text-slate-400">días desde hoy</span>
                </div>
                <div className="flex flex-wrap gap-1.5">
                  {QUICK_DAY_CHIPS.map((d) => (
                    <button
                      key={d}
                      type="button"
                      onClick={() => setDaysAheadInput(String(d))}
                      className={`ios-press rounded-full px-2.5 py-1 text-[11px] font-bold cursor-pointer ${
                        Number(daysAheadInput) === d
                          ? 'bg-sky-400/25 text-sky-200 border border-sky-400/40'
                          : 'bg-white/[0.05] text-slate-300 hover:bg-white/[0.1]'
                      }`}
                    >
                      +{d} días
                    </button>
                  ))}
                </div>
              </div>
            ) : (
              <input
                type="date"
                value={exactDateInput}
                onChange={(e) => setExactDateInput(e.target.value)}
                className="ios-input w-full sm:w-auto rounded-xl px-3.5 py-2 text-xs font-bold text-white"
              />
            )}
          </div>

          {/* Frecuencia / Cuotas + Categoría + Medio de pago */}
          <div className="space-y-2.5">
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="text-[11px] font-semibold text-slate-400 mr-1 inline-flex items-center gap-1">
                <Repeat className="h-3 w-3" />
                Frecuencia:
              </span>
              {(
                [
                  { id: 'ONCE', label: 'Único' },
                  { id: 'WEEKLY', label: 'Semanal' },
                  { id: 'BIWEEKLY', label: 'Quincenal' },
                  { id: 'MONTHLY', label: 'Mensual' },
                  { id: 'INSTALLMENTS', label: 'En cuotas' },
                ] as const
              ).map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => setPlanMode(opt.id)}
                  className={`ios-press rounded-full px-2.5 py-1 text-[11px] font-bold cursor-pointer ${
                    planMode === opt.id
                      ? 'bg-white text-slate-950'
                      : 'bg-white/[0.06] text-slate-300 hover:bg-white/[0.12]'
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>

            {planMode === 'INSTALLMENTS' && (
              <div className="flex items-center gap-2 rounded-xl bg-white/[0.04] border border-white/[0.07] px-3 py-2 text-xs text-slate-200">
                <span>Número de cuotas mensuales:</span>
                <input
                  type="number"
                  min={2}
                  max={24}
                  value={installmentCount}
                  onChange={(e) => setInstallmentCount(Math.max(2, Math.min(24, Number(e.target.value) || 2)))}
                  className="ios-input w-16 rounded-lg px-2 py-1 text-center font-extrabold text-white tabular-nums"
                />
                <span className="text-[11px] text-slate-400">
                  (se crearán {installmentCount} fechas automáticas)
                </span>
              </div>
            )}

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              <select
                value={category}
                onChange={(e) => setCategory(e.target.value)}
                className="ios-input rounded-xl px-3 py-2 text-xs font-semibold text-white bg-[#090d16]"
              >
                {filteredCategories.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.emoji} {c.label}
                  </option>
                ))}
              </select>

              <div className="flex items-center gap-1 overflow-x-auto no-scrollbar">
                {PAYMENT_METHODS.map((pm) => (
                  <button
                    key={pm.id}
                    type="button"
                    onClick={() => setPaymentMethod(pm.id)}
                    className={`ios-press shrink-0 rounded-xl px-2.5 py-1.5 text-[11px] font-bold border cursor-pointer ${
                      paymentMethod === pm.id
                        ? pm.badgeClass
                        : 'border-white/[0.07] bg-white/[0.03] text-slate-400'
                    }`}
                  >
                    {pm.emoji} {pm.label}
                  </button>
                ))}
              </div>
            </div>
          </div>

          <button
            type="submit"
            disabled={savingForm}
            className="ios-press w-full rounded-2xl bg-gradient-to-r from-emerald-400 to-sky-400 text-slate-950 py-3 text-xs font-extrabold shadow-lg shadow-emerald-500/20 disabled:opacity-50 cursor-pointer"
          >
            {savingForm
              ? 'Guardando en AWS...'
              : planMode === 'INSTALLMENTS'
              ? `Agendar ${installmentCount} cuotas en el Radar`
              : formType === 'EXPENSE'
              ? 'Agendar deuda / pago futuro'
              : 'Agendar ingreso futuro'}
          </button>
        </form>
      )}

      {/* Lista de Compromisos e Ingresos Programados */}
      <section className="ios-card p-5">
        <div className="flex items-center justify-between mb-3">
          <div>
            <h3 className="text-sm font-extrabold text-white">
              Agenda Financiera ({sortedScheduled.length})
            </h3>
            <p className="text-[11px] text-slate-400">
              Toca el check cuando ya pagues o cobres para pasarlo a tu saldo real
            </p>
          </div>
          {!showAddForm && (
            <button
              type="button"
              onClick={() => setShowAddForm(true)}
              className="ios-press rounded-full bg-white/[0.07] hover:bg-white/[0.12] px-3 py-1 text-[11px] font-bold text-emerald-300 cursor-pointer"
            >
              + Nuevo
            </button>
          )}
        </div>

        {sortedScheduled.length === 0 ? (
          <div className="rounded-2xl border border-dashed border-white/10 py-8 px-4 text-center">
            <p className="text-xs font-semibold text-slate-300">
              Aún no tienes deudas ni ingresos futuros agendados
            </p>
            <p className="text-[11px] text-slate-500 mt-1">
              Ejemplo: agrega una deuda de S/ 400 en 35 días y tu fecha de sueldo para ver cuánto tendrás exacto ese día.
            </p>
          </div>
        ) : (
          <div className="divide-y divide-white/[0.06]">
            {sortedScheduled.map((item) => {
              const cat = getCategoryMeta(item.category, item.type);
              const pm = getPaymentMethodMeta(item.paymentMethod);
              const days = diffDaysIso(today, item.date);
              const isOverdue = days < 0;
              const isToday = days === 0;
              const recLabel =
                item.recurrence && item.recurrence !== 'ONCE'
                  ? RECURRENCE_LABELS[item.recurrence]
                  : null;

              return (
                <div
                  key={item.id}
                  className="py-3 flex items-center justify-between gap-3 group"
                >
                  <div className="flex items-center gap-3 min-w-0">
                    <div
                      className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-2xl border text-base ${cat.color}`}
                    >
                      {cat.emoji}
                    </div>
                    <div className="min-w-0">
                      <div className="flex items-center gap-1.5 flex-wrap">
                        <p className="text-xs font-bold text-white truncate">
                          {item.description}
                        </p>
                        {recLabel && (
                          <span className="inline-flex items-center gap-0.5 rounded-full bg-sky-500/15 border border-sky-400/25 px-1.5 py-0.5 text-[9px] font-bold text-sky-300">
                            <Repeat className="h-2.5 w-2.5" />
                            {recLabel}
                          </span>
                        )}
                      </div>
                      <div className="mt-0.5 flex items-center gap-2 flex-wrap text-[11px]">
                        <span
                          className={`font-bold ${
                            isOverdue
                              ? 'text-rose-400'
                              : isToday
                              ? 'text-amber-300'
                              : 'text-slate-400'
                          }`}
                        >
                          {isOverdue
                            ? `Vencido hace ${Math.abs(days)}d`
                            : isToday
                            ? 'Vence hoy'
                            : `En ${days}d`}
                          {' · '}
                          {formatShortDateEs(item.date)}
                        </span>
                        {pm && (
                          <span className="text-[10px] text-slate-400">
                            {pm.emoji} {pm.label}
                          </span>
                        )}
                      </div>
                    </div>
                  </div>

                  <div className="flex items-center gap-2 shrink-0">
                    <span
                      className={`text-sm font-extrabold tabular-nums ${
                        item.type === 'INCOME' ? 'text-emerald-400' : 'text-rose-300'
                      }`}
                    >
                      {item.type === 'INCOME' ? '+' : '−'}
                      {formatMoney(item.amount, item.currency || currency)}
                    </span>

                    <button
                      type="button"
                      disabled={settlingId === item.id}
                      onClick={async () => {
                        setSettlingId(item.id);
                        try {
                          await onSettleScheduled(item);
                        } finally {
                          setSettlingId(null);
                        }
                      }}
                      title={
                        item.type === 'INCOME'
                          ? 'Marcar como cobrado (pasa al saldo real)'
                          : 'Marcar como pagado (pasa al saldo real)'
                      }
                      className="ios-press inline-flex items-center gap-1 rounded-full bg-emerald-500/20 hover:bg-emerald-400 text-emerald-300 hover:text-slate-950 border border-emerald-400/30 px-2.5 py-1.5 text-[10px] font-extrabold cursor-pointer disabled:opacity-50"
                    >
                      <Check className="h-3.5 w-3.5" />
                      <span className="hidden sm:inline">
                        {item.type === 'INCOME' ? 'Cobrado' : 'Pagado'}
                      </span>
                    </button>

                    <button
                      type="button"
                      onClick={() => onDeleteScheduled(item.id)}
                      title="Eliminar compromiso"
                      className="ios-press rounded-full p-1.5 text-slate-500 hover:text-rose-400 hover:bg-rose-500/10 cursor-pointer"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </section>
    </div>
  );
}
