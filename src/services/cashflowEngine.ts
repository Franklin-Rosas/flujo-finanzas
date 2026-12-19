import {
  type PaymentMethod,
  type RecurrenceType,
  type TransactionItem,
  type TransactionType,
  addDaysIso,
  addMonthsIso,
  diffDaysIso,
  todayIso,
} from '../types/finance';

export interface WhatIfScenario {
  type: TransactionType;
  amount: number;
  date: string; // YYYY-MM-DD
  description: string;
}

export interface ProjectedEvent {
  uid: string;
  sourceId: string;
  type: TransactionType;
  amount: number;
  category: string;
  description: string;
  merchant?: string;
  paymentMethod?: PaymentMethod;
  recurrence: RecurrenceType;
  originalDate: string;
  effectiveDate: string; // Si venció antes de hoy, se proyecta hoy para no ocultar deuda impaga
  daysFromToday: number;
  isOverdue: boolean;
  isWhatIf?: boolean;
}

export interface DailyProjectionPoint {
  dayOffset: number;
  date: string;
  balance: number;
  baselineBalance: number;
  dayIncome: number;
  dayExpense: number;
  events: ProjectedEvent[];
}

export interface CashflowForecastResult {
  today: string;
  horizonDays: number;
  startingBalance: number;
  safetyBuffer: number;
  points: DailyProjectionPoint[];
  upcomingEvents: ProjectedEvent[];
  safeToSpend: number;
  committedNext30d: number;
  expectedIncomeNext30d: number;
  minPoint: DailyProjectionPoint;
  maxPoint: DailyProjectionPoint;
  firstDeficitPoint?: DailyProjectionPoint;
  firstBufferBreachPoint?: DailyProjectionPoint;
}

export function advanceRecurrenceDate(dateIso: string, recurrence: RecurrenceType): string {
  switch (recurrence) {
    case 'WEEKLY':
      return addDaysIso(dateIso, 7);
    case 'BIWEEKLY':
      return addDaysIso(dateIso, 15);
    case 'MONTHLY':
      return addMonthsIso(dateIso, 1);
    default:
      return dateIso;
  }
}

function expandScheduledEvents(
  items: TransactionItem[],
  today: string,
  endDate: string
): ProjectedEvent[] {
  const expanded: ProjectedEvent[] = [];

  for (const item of items) {
    if (!item.isScheduled) continue;
    const recurrence: RecurrenceType = item.recurrence || 'ONCE';

    if (recurrence === 'ONCE') {
      if (item.date <= endDate) {
        const isOverdue = item.date < today;
        const effectiveDate = isOverdue ? today : item.date;
        expanded.push({
          uid: `${item.id}_${item.date}`,
          sourceId: item.id,
          type: item.type,
          amount: item.amount,
          category: item.category,
          description: item.description,
          merchant: item.merchant,
          paymentMethod: item.paymentMethod,
          recurrence,
          originalDate: item.date,
          effectiveDate,
          daysFromToday: diffDaysIso(today, item.date),
          isOverdue,
        });
      }
      continue;
    }

    // Para eventos recurrentes, expandimos ocurrencias dentro del horizonte.
    // Si el evento quedó atrasado, mostramos solo la ocurrencia vencida más próxima + las futuras.
    let cursor = item.date;
    let safety = 0;
    let overdueIncluded = false;

    while (cursor <= endDate && safety < 80) {
      safety += 1;
      const isOverdue = cursor < today;
      if (isOverdue) {
        const nextCursor = advanceRecurrenceDate(cursor, recurrence);
        // Solo incluimos la última vencida antes de hoy si todavía no se ha incluido
        if (nextCursor >= today && !overdueIncluded) {
          overdueIncluded = true;
          expanded.push({
            uid: `${item.id}_${cursor}`,
            sourceId: item.id,
            type: item.type,
            amount: item.amount,
            category: item.category,
            description: item.description,
            merchant: item.merchant,
            paymentMethod: item.paymentMethod,
            recurrence,
            originalDate: cursor,
            effectiveDate: today,
            daysFromToday: diffDaysIso(today, cursor),
            isOverdue: true,
          });
        }
        cursor = nextCursor;
        continue;
      }

      expanded.push({
        uid: `${item.id}_${cursor}`,
        sourceId: item.id,
        type: item.type,
        amount: item.amount,
        category: item.category,
        description: item.description,
        merchant: item.merchant,
        paymentMethod: item.paymentMethod,
        recurrence,
        originalDate: cursor,
        effectiveDate: cursor,
        daysFromToday: diffDaysIso(today, cursor),
        isOverdue: false,
      });

      const nextCursor = advanceRecurrenceDate(cursor, recurrence);
      if (nextCursor <= cursor) break;
      cursor = nextCursor;
    }
  }

  return expanded.sort(
    (a, b) =>
      a.effectiveDate.localeCompare(b.effectiveDate) ||
      (a.type === 'INCOME' ? -1 : 1) - (b.type === 'INCOME' ? -1 : 1)
  );
}

export function buildCashflowForecast(params: {
  startingBalance: number;
  scheduledItems: TransactionItem[];
  horizonDays: number;
  safetyBuffer?: number;
  whatIf?: WhatIfScenario | null;
}): CashflowForecastResult {
  const today = todayIso();
  const horizonDays = Math.max(7, Math.min(365, Math.round(params.horizonDays)));
  const safetyBuffer = Math.max(0, params.safetyBuffer || 0);
  const endDate = addDaysIso(today, horizonDays);

  const scheduledEvents = expandScheduledEvents(params.scheduledItems, today, endDate);
  const allEvents: ProjectedEvent[] = [...scheduledEvents];

  if (params.whatIf && params.whatIf.amount > 0) {
    const isOverdue = params.whatIf.date < today;
    const effectiveDate = isOverdue ? today : params.whatIf.date;
    if (effectiveDate <= endDate) {
      allEvents.push({
        uid: `whatif_${effectiveDate}`,
        sourceId: 'whatif',
        type: params.whatIf.type,
        amount: params.whatIf.amount,
        category: params.whatIf.type === 'INCOME' ? 'Otros Ingresos' : 'Deudas',
        description: params.whatIf.description || 'Simulación rápida',
        recurrence: 'ONCE',
        originalDate: params.whatIf.date,
        effectiveDate,
        daysFromToday: diffDaysIso(today, params.whatIf.date),
        isOverdue,
        isWhatIf: true,
      });
    }
  }

  const eventsByDate = new Map<string, ProjectedEvent[]>();
  for (const ev of allEvents) {
    const arr = eventsByDate.get(ev.effectiveDate) || [];
    arr.push(ev);
    eventsByDate.set(ev.effectiveDate, arr);
  }

  const points: DailyProjectionPoint[] = [];
  let runningBalance = params.startingBalance;
  let runningBaseline = params.startingBalance;

  for (let i = 0; i <= horizonDays; i++) {
    const date = addDaysIso(today, i);
    const dayEvents = eventsByDate.get(date) || [];

    let dayIncome = 0;
    let dayExpense = 0;
    let baselineDelta = 0;

    for (const ev of dayEvents) {
      const signed = ev.type === 'INCOME' ? ev.amount : -ev.amount;
      if (ev.type === 'INCOME') {
        dayIncome += ev.amount;
      } else {
        dayExpense += ev.amount;
      }
      if (!ev.isWhatIf) {
        baselineDelta += signed;
      }
    }

    runningBalance += dayIncome - dayExpense;
    runningBaseline += baselineDelta;

    points.push({
      dayOffset: i,
      date,
      balance: runningBalance,
      baselineBalance: runningBaseline,
      dayIncome,
      dayExpense,
      events: dayEvents,
    });
  }

  let minPoint = points[0];
  let maxPoint = points[0];
  let firstDeficitPoint: DailyProjectionPoint | undefined;
  let firstBufferBreachPoint: DailyProjectionPoint | undefined;

  for (const pt of points) {
    if (pt.balance < minPoint.balance) minPoint = pt;
    if (pt.balance > maxPoint.balance) maxPoint = pt;
    if (!firstDeficitPoint && pt.balance < 0) firstDeficitPoint = pt;
    if (!firstBufferBreachPoint && safetyBuffer > 0 && pt.balance < safetyBuffer) {
      firstBufferBreachPoint = pt;
    }
  }

  // Safe-to-Spend: mínimo saldo proyectado en los próximos 30 días (o todo el horizonte) menos colchón
  const safeWindowEnd = Math.min(points.length - 1, Math.max(30, horizonDays));
  let minSafeBalance = params.startingBalance;
  for (let i = 0; i <= safeWindowEnd; i++) {
    if (points[i].balance < minSafeBalance) {
      minSafeBalance = points[i].balance;
    }
  }
  const safeToSpend = Math.max(0, minSafeBalance - safetyBuffer);

  const next30End = addDaysIso(today, 30);
  let committedNext30d = 0;
  let expectedIncomeNext30d = 0;
  for (const ev of scheduledEvents) {
    if (ev.effectiveDate <= next30End) {
      if (ev.type === 'EXPENSE') committedNext30d += ev.amount;
      else expectedIncomeNext30d += ev.amount;
    }
  }

  return {
    today,
    horizonDays,
    startingBalance: params.startingBalance,
    safetyBuffer,
    points,
    upcomingEvents: allEvents.sort((a, b) => a.effectiveDate.localeCompare(b.effectiveDate)),
    safeToSpend,
    committedNext30d,
    expectedIncomeNext30d,
    minPoint,
    maxPoint,
    firstDeficitPoint,
    firstBufferBreachPoint,
  };
}
