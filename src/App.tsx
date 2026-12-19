import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  CheckCircle2,
  Cloud,
  Download,
  LayoutGrid,
  ListOrdered,
  Loader2,
  LogOut,
  PlusCircle,
  Radar,
  RefreshCw,
  RotateCcw,
  Settings,
  TrendingUp,
} from 'lucide-react';
import {
  type CaptureSource,
  type CurrencyCode,
  type PaymentMethod,
  type TransactionItem,
  type TransactionType,
  formatShortDateEs,
  todayIso,
} from './types/finance';
import {
  type AwsStatus,
  createCloudTransaction,
  deleteCloudTransaction,
  fetchCloudTransactions,
  getAwsStatus,
  initAwsAmplify,
  loadLocalTransactions,
  saveLocalTransactions,
  subscribeToCloudChanges,
  syncPendingLocalToCloud,
  updateCloudTransaction,
} from './services/awsCloud';
import { SummaryCards, formatMoney } from './components/SummaryCards';
import { QuickCapturePanel } from './components/QuickCapturePanel';
import { TransactionList } from './components/TransactionList';
import { CashflowRadar, type NewScheduledPayload } from './components/CashflowRadar';
import { CloudSettingsModal } from './components/CloudSettingsModal';
import { LoginScreen } from './components/LoginScreen';
import { advanceRecurrenceDate } from './services/cashflowEngine';
import {
  clearActiveSession,
  getActiveSessionEmail,
  saveActiveSession,
} from './services/authGate';

const CURRENCY_PREF_KEY = 'flujo_finanzas_currency_v2';

interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>;
}

interface ToastState {
  id: number;
  message: string;
  undoAction?: () => Promise<void>;
}

type MobileTab = 'SUMMARY' | 'CAPTURE' | 'RADAR' | 'ACTIVITY';

export default function App() {
  const [authChecking, setAuthChecking] = useState(true);
  const [sessionEmail, setSessionEmail] = useState<string | null>(() =>
    getActiveSessionEmail()
  );
  const [mobileTab, setMobileTab] = useState<MobileTab>('CAPTURE');
  const [currency, setCurrency] = useState<CurrencyCode>(() => {
    return (localStorage.getItem(CURRENCY_PREF_KEY) as CurrencyCode) || 'PEN';
  });
  const [periodMode, setPeriodMode] = useState<'MONTH' | 'ALL'>('MONTH');
  const [selectedMonth, setSelectedMonth] = useState<string>(() => todayIso().slice(0, 7));
  const [transactions, setTransactions] = useState<TransactionItem[]>(() =>
    loadLocalTransactions()
  );
  const [awsStatus, setAwsStatus] = useState<AwsStatus>({
    configured: false,
    authenticated: false,
  });
  const [syncingNow, setSyncingNow] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [installPrompt, setInstallPrompt] = useState<BeforeInstallPromptEvent | null>(null);
  const [toast, setToast] = useState<ToastState | null>(null);
  const toastTimerRef = useRef<number | null>(null);

  const showToast = useCallback((message: string, undoAction?: () => Promise<void>) => {
    if (toastTimerRef.current) {
      window.clearTimeout(toastTimerRef.current);
    }
    setToast({ id: Date.now(), message, undoAction });
    toastTimerRef.current = window.setTimeout(() => {
      setToast(null);
    }, 5500);
  }, []);

  useEffect(() => {
    const handler = (e: Event) => {
      e.preventDefault();
      setInstallPrompt(e as BeforeInstallPromptEvent);
    };
    window.addEventListener('beforeinstallprompt', handler);
    return () => window.removeEventListener('beforeinstallprompt', handler);
  }, []);

  const handleInstallPwa = async () => {
    if (!installPrompt) return;
    await installPrompt.prompt();
    const choice = await installPrompt.userChoice;
    if (choice.outcome === 'accepted') {
      setInstallPrompt(null);
    }
  };

  const handleCurrencyChange = (next: CurrencyCode) => {
    setCurrency(next);
    localStorage.setItem(CURRENCY_PREF_KEY, next);
  };

  /**
   * Sincroniza bidireccionalmente: sube cualquier movimiento local pendiente
   * y descarga los últimos movimientos de AWS DynamoDB.
   */
  const refreshAwsAndSync = useCallback(async () => {
    initAwsAmplify();
    const status = await getAwsStatus();
    setAwsStatus(status);

    if (status.configured && status.authenticated) {
      setSyncingNow(true);
      try {
        if (status.userEmail) {
          setSessionEmail(status.userEmail);
          saveActiveSession(status.userEmail, true);
        }
        const currentLocal = loadLocalTransactions();
        const merged = await syncPendingLocalToCloud(currentLocal);
        setTransactions(merged);
      } finally {
        setSyncingNow(false);
      }
    } else if (status.configured && !status.authenticated && navigator.onLine) {
      // Si AWS está configurado pero este navegador aún no tiene token Cognito activo,
      // solicitamos login para que teléfono y laptop queden 100% enlazados a la nube.
      setSessionEmail(null);
    }
  }, []);

  // Verificación inicial al abrir la app
  useEffect(() => {
    refreshAwsAndSync()
      .catch(() => {})
      .finally(() => setAuthChecking(false));
  }, [refreshAwsAndSync]);

  // Suscripción en tiempo real (AWS AppSync WebSockets) + auto-refresco al volver a la ventana/pestaña
  useEffect(() => {
    if (!awsStatus.configured || !awsStatus.authenticated) return;

    const pullLatestQuietly = async () => {
      try {
        setSyncingNow(true);
        const currentLocal = loadLocalTransactions();
        const hasPending = currentLocal.some((t) => !t.syncedToAws);
        const latest = hasPending
          ? await syncPendingLocalToCloud(currentLocal)
          : await fetchCloudTransactions();
        setTransactions(latest);
        saveLocalTransactions(latest);
      } catch {
        // ignore transient offline
      } finally {
        setSyncingNow(false);
      }
    };

    const unsubscribeWs = subscribeToCloudChanges(() => {
      pullLatestQuietly();
    });

    const onVisibilityOrFocus = () => {
      if (document.visibilityState === 'visible') {
        pullLatestQuietly();
      }
    };

    window.addEventListener('focus', onVisibilityOrFocus);
    window.addEventListener('online', pullLatestQuietly);
    document.addEventListener('visibilitychange', onVisibilityOrFocus);

    return () => {
      unsubscribeWs();
      window.removeEventListener('focus', onVisibilityOrFocus);
      window.removeEventListener('online', pullLatestQuietly);
      document.removeEventListener('visibilitychange', onVisibilityOrFocus);
    };
  }, [awsStatus.configured, awsStatus.authenticated]);

  const handleAddMovement = async (payload: {
    type: TransactionType;
    amount: number;
    currency: CurrencyCode;
    category: string;
    description: string;
    merchant?: string;
    paymentMethod?: PaymentMethod;
    date: string;
    source: CaptureSource;
    receiptPreview?: string;
  }) => {
    const tempId: string = crypto.randomUUID();
    let finalId: string = tempId;

    const newTx: TransactionItem = {
      id: tempId,
      type: payload.type,
      amount: payload.amount,
      currency: payload.currency,
      category: payload.category,
      description: payload.description,
      merchant: payload.merchant,
      paymentMethod: payload.paymentMethod,
      date: payload.date,
      createdAt: new Date().toISOString(),
      source: payload.source,
      receiptPreview: payload.receiptPreview,
      syncedToAws: false,
    };

    const txMonth = payload.date.slice(0, 7);
    if (periodMode === 'MONTH' && txMonth !== selectedMonth) {
      setSelectedMonth(txMonth);
    }

    setTransactions((prev) => {
      const nextList = [newTx, ...prev].sort(
        (a, b) => b.date.localeCompare(a.date) || b.createdAt.localeCompare(a.createdAt)
      );
      saveLocalTransactions(nextList);
      return nextList;
    });

    // Consultamos estado Cognito en vivo para evitar cierres desactualizados recién iniciado sesión
    const liveStatus = await getAwsStatus();
    setAwsStatus(liveStatus);

    if (liveStatus.configured && liveStatus.authenticated) {
      setSyncingNow(true);
      try {
        const savedCloud = await createCloudTransaction(newTx);
        finalId = savedCloud.id;
        setTransactions((prev) => {
          const updated = prev.map((item) => (item.id === tempId ? savedCloud : item));
          saveLocalTransactions(updated);
          return updated;
        });
      } catch (err) {
        console.warn('Guardado local OK; se sincronizará al recuperar red:', err);
      } finally {
        setSyncingNow(false);
      }
    }

    const labelTipo = payload.type === 'INCOME' ? 'Ingreso' : 'Gasto';
    showToast(
      `${labelTipo} • ${formatMoney(payload.amount, payload.currency)}`,
      async () => {
        setTransactions((prev) => {
          const remaining = prev.filter((t) => t.id !== finalId && t.id !== tempId);
          saveLocalTransactions(remaining);
          return remaining;
        });
        const st = await getAwsStatus();
        if (st.configured && st.authenticated) {
          try {
            await deleteCloudTransaction(finalId);
          } catch {
            // ignore
          }
        }
      }
    );
  };

  const handleUpdateMovement = async (updatedItem: TransactionItem) => {
    setTransactions((prev) => {
      const nextList = prev
        .map((item) => (item.id === updatedItem.id ? { ...updatedItem } : item))
        .sort((a, b) => b.date.localeCompare(a.date) || b.createdAt.localeCompare(a.createdAt));
      saveLocalTransactions(nextList);
      return nextList;
    });

    const liveStatus = await getAwsStatus();
    if (updatedItem.syncedToAws && liveStatus.configured && liveStatus.authenticated) {
      setSyncingNow(true);
      try {
        const saved = await updateCloudTransaction(updatedItem);
        setTransactions((prev) => {
          const nextList = prev.map((item) => (item.id === saved.id ? saved : item));
          saveLocalTransactions(nextList);
          return nextList;
        });
      } catch (err) {
        console.warn('No se pudo actualizar en DynamoDB:', err);
      } finally {
        setSyncingNow(false);
      }
    }
    showToast('Movimiento actualizado');
  };

  const handleDeleteMovement = async (id: string) => {
    const deletedItem = transactions.find((t) => t.id === id);
    if (!deletedItem) return;

    setTransactions((prev) => {
      const remaining = prev.filter((t) => t.id !== id);
      saveLocalTransactions(remaining);
      return remaining;
    });

    const liveStatus = await getAwsStatus();
    if (deletedItem.syncedToAws && liveStatus.configured && liveStatus.authenticated) {
      setSyncingNow(true);
      try {
        await deleteCloudTransaction(id);
      } catch (err) {
        console.warn('No se pudo eliminar en DynamoDB:', err);
      } finally {
        setSyncingNow(false);
      }
    }

    showToast(deletedItem.isScheduled ? 'Compromiso eliminado' : 'Movimiento eliminado', async () => {
      if (deletedItem.isScheduled) {
        await handleAddScheduledBatch([
          {
            type: deletedItem.type,
            amount: deletedItem.amount,
            currency: deletedItem.currency,
            category: deletedItem.category,
            description: deletedItem.description,
            merchant: deletedItem.merchant,
            paymentMethod: deletedItem.paymentMethod,
            date: deletedItem.date,
            recurrence: deletedItem.recurrence || 'ONCE',
          },
        ]);
        return;
      }
      await handleAddMovement({
        type: deletedItem.type,
        amount: deletedItem.amount,
        currency: deletedItem.currency,
        category: deletedItem.category,
        description: deletedItem.description,
        merchant: deletedItem.merchant,
        paymentMethod: deletedItem.paymentMethod,
        date: deletedItem.date,
        source: deletedItem.source,
        receiptPreview: deletedItem.receiptPreview,
      });
    });
  };

  const handleImportBatch = async (
    batch: Omit<TransactionItem, 'id' | 'createdAt' | 'syncedToAws'>[]
  ) => {
    const createdLocal: TransactionItem[] = batch.map((b) => ({
      ...b,
      id: crypto.randomUUID(),
      createdAt: new Date().toISOString(),
      syncedToAws: false,
    }));

    const mergedLocal = [...createdLocal, ...transactions].sort(
      (a, b) => b.date.localeCompare(a.date) || b.createdAt.localeCompare(a.createdAt)
    );
    setTransactions(mergedLocal);
    saveLocalTransactions(mergedLocal);
    showToast(`${createdLocal.length} movimientos importados`);

    const liveStatus = await getAwsStatus();
    if (liveStatus.configured && liveStatus.authenticated) {
      setSyncingNow(true);
      try {
        const synced = await syncPendingLocalToCloud(mergedLocal);
        setTransactions(synced);
      } catch (err) {
        console.warn('Error sincronizando lote importado:', err);
      } finally {
        setSyncingNow(false);
      }
    }
  };

  const handleAddScheduledBatch = async (batch: NewScheduledPayload[]) => {
    const createdLocal: TransactionItem[] = batch.map((b) => ({
      id: crypto.randomUUID(),
      type: b.type,
      amount: b.amount,
      currency: b.currency,
      category: b.category,
      description: b.description,
      merchant: b.merchant,
      paymentMethod: b.paymentMethod,
      date: b.date,
      createdAt: new Date().toISOString(),
      source: 'QUICK_FORM',
      syncedToAws: false,
      isScheduled: true,
      recurrence: b.recurrence,
    }));

    const mergedLocal = [...createdLocal, ...transactions].sort(
      (a, b) => b.date.localeCompare(a.date) || b.createdAt.localeCompare(a.createdAt)
    );
    setTransactions(mergedLocal);
    saveLocalTransactions(mergedLocal);

    showToast(
      createdLocal.length > 1
        ? `${createdLocal.length} cuotas agendadas en tu Radar`
        : `Agendado para ${formatShortDateEs(createdLocal[0].date)}`
    );

    const liveStatus = await getAwsStatus();
    setAwsStatus(liveStatus);
    if (liveStatus.configured && liveStatus.authenticated) {
      setSyncingNow(true);
      try {
        const synced = await syncPendingLocalToCloud(mergedLocal);
        setTransactions(synced);
      } catch (err) {
        console.warn('Compromiso guardado local; se sincronizará con AWS al recuperar red:', err);
      } finally {
        setSyncingNow(false);
      }
    }
  };

  const handleSettleScheduled = async (item: TransactionItem) => {
    const today = todayIso();
    const isRecurring = Boolean(item.recurrence && item.recurrence !== 'ONCE');

    if (isRecurring && item.recurrence) {
      const nextDate = advanceRecurrenceDate(item.date, item.recurrence);
      const advancedScheduled: TransactionItem = {
        ...item,
        date: nextDate,
      };
      const realizedTx: TransactionItem = {
        id: crypto.randomUUID(),
        type: item.type,
        amount: item.amount,
        currency: item.currency,
        category: item.category,
        description: item.description,
        merchant: item.merchant,
        paymentMethod: item.paymentMethod,
        date: today,
        createdAt: new Date().toISOString(),
        source: 'QUICK_FORM',
        syncedToAws: false,
        isScheduled: false,
      };

      setTransactions((prev) => {
        const nextList = [
          realizedTx,
          ...prev.map((t) => (t.id === item.id ? advancedScheduled : t)),
        ].sort((a, b) => b.date.localeCompare(a.date) || b.createdAt.localeCompare(a.createdAt));
        saveLocalTransactions(nextList);
        return nextList;
      });

      const liveStatus = await getAwsStatus();
      if (liveStatus.configured && liveStatus.authenticated) {
        setSyncingNow(true);
        try {
          if (item.syncedToAws) {
            await updateCloudTransaction(advancedScheduled);
          }
          const savedReal = await createCloudTransaction(realizedTx);
          setTransactions((prev) => {
            const updated = prev.map((t) => (t.id === realizedTx.id ? savedReal : t));
            saveLocalTransactions(updated);
            return updated;
          });
        } catch (err) {
          console.warn('Error sincronizando ciclo ejecutado en AWS:', err);
        } finally {
          setSyncingNow(false);
        }
      }

      showToast(
        `${item.type === 'INCOME' ? 'Cobrado' : 'Pagado'} • Próximo: ${formatShortDateEs(nextDate)}`
      );
      return;
    }

    // Pago o ingreso único: se convierte directamente en movimiento real de hoy
    const settledItem: TransactionItem = {
      ...item,
      date: today,
      isScheduled: false,
      recurrence: undefined,
    };
    await handleUpdateMovement(settledItem);
    showToast(
      item.type === 'INCOME'
        ? `¡Cobrado! +${formatMoney(item.amount, item.currency)} sumado a tu saldo`
        : `¡Pagado! −${formatMoney(item.amount, item.currency)} descontado de tu saldo`
    );
  };

  const realTransactions = useMemo(
    () => transactions.filter((t) => !t.isScheduled),
    [transactions]
  );

  const scheduledItems = useMemo(
    () => transactions.filter((t) => t.isScheduled),
    [transactions]
  );

  const realTotalBalance = useMemo(
    () =>
      realTransactions.reduce(
        (acc, t) => acc + (t.type === 'INCOME' ? t.amount : -t.amount),
        0
      ),
    [realTransactions]
  );

  const visibleTransactions = useMemo(() => {
    if (periodMode === 'ALL') return realTransactions;
    return realTransactions.filter((t) => t.date.startsWith(selectedMonth));
  }, [realTransactions, periodMode, selectedMonth]);

  const unsyncedCount = useMemo(
    () => transactions.filter((t) => !t.syncedToAws).length,
    [transactions]
  );

  if (authChecking) {
    return (
      <div className="min-h-screen flex flex-col items-center justify-center gap-3 text-slate-400">
        <Loader2 className="h-7 w-7 animate-spin text-emerald-400" />
        <span className="text-xs font-medium">Sincronizando con AWS Cloud...</span>
      </div>
    );
  }

  if (!sessionEmail) {
    return (
      <LoginScreen
        onAuthenticated={(email) => {
          setSessionEmail(email);
          refreshAwsAndSync().catch(() => {});
        }}
      />
    );
  }

  return (
    <div className="min-h-screen pb-28 lg:pb-16">
      {/* Barra superior translúcida estilo iOS Navigation Bar */}
      <header className="sticky top-0 z-30 safe-top border-b border-white/[0.07] bg-[#06080e]/75 backdrop-blur-2xl">
        <div className="mx-auto flex max-w-6xl items-center justify-between px-4 sm:px-6 py-3.5">
          <div className="flex items-center gap-3">
            <div className="flex h-10 w-10 items-center justify-center rounded-[14px] bg-gradient-to-b from-emerald-400 to-emerald-600 text-slate-950 shadow-lg shadow-emerald-500/20 border border-white/20">
              <TrendingUp className="h-5 w-5 stroke-[2.5]" />
            </div>
            <div>
              <h1 className="text-[17px] font-extrabold tracking-[-0.025em] text-white leading-none">
                TuFinanza
              </h1>
              <button
                type="button"
                onClick={() => refreshAwsAndSync()}
                title="Toca para sincronizar ahora con AWS"
                className="mt-1 inline-flex items-center gap-1.5 text-[11px] font-medium text-slate-400 hover:text-emerald-300 transition cursor-pointer"
              >
                <span
                  className={`h-1.5 w-1.5 rounded-full ${
                    syncingNow
                      ? 'bg-sky-400 animate-ping'
                      : awsStatus.authenticated
                      ? 'bg-emerald-400'
                      : 'bg-amber-400'
                  }`}
                />
                <span>
                  {syncingNow
                    ? 'Sincronizando nube...'
                    : awsStatus.authenticated
                    ? 'AWS en tiempo real'
                    : 'Modo offline'}
                </span>
                <RefreshCw className={`h-2.5 w-2.5 ${syncingNow ? 'animate-spin text-sky-400' : ''}`} />
              </button>
            </div>
          </div>

          <div className="flex items-center gap-2">
            {installPrompt && (
              <button
                type="button"
                onClick={handleInstallPwa}
                className="ios-press inline-flex items-center gap-1.5 rounded-full bg-white text-slate-950 px-3.5 py-1.5 text-xs font-bold shadow-sm cursor-pointer"
              >
                <Download className="h-3.5 w-3.5" />
                <span className="hidden sm:inline">Instalar</span>
              </button>
            )}

            <button
              type="button"
              onClick={() => setSettingsOpen(true)}
              className="ios-press inline-flex items-center gap-1.5 rounded-full border border-white/[0.09] bg-white/[0.05] hover:bg-white/[0.1] px-3 py-1.5 text-xs font-semibold text-slate-200 cursor-pointer"
            >
              <Cloud className={`h-3.5 w-3.5 ${awsStatus.authenticated ? 'text-emerald-400' : 'text-amber-300'}`} />
              <span className="hidden sm:inline">Ajustes</span>
              <Settings className="h-3.5 w-3.5 text-slate-400" />
            </button>

            <button
              type="button"
              onClick={async () => {
                await clearActiveSession();
                setSessionEmail(null);
              }}
              title={`Cerrar sesión (${sessionEmail})`}
              className="ios-press inline-flex items-center justify-center rounded-full border border-white/[0.09] bg-white/[0.05] hover:border-rose-500/40 hover:text-rose-300 h-8 w-8 sm:w-auto sm:px-3 text-xs font-semibold text-slate-300 cursor-pointer"
            >
              <LogOut className="h-3.5 w-3.5" />
              <span className="hidden sm:inline sm:ml-1.5">Salir</span>
            </button>
          </div>
        </div>
      </header>

      {/* Layout Principal: Vistas nativas por Tab en iPhone/Móvil y Bento Grid 2 columnas en Laptop */}
      <main className="mx-auto max-w-6xl px-4 sm:px-6 pt-5 grid grid-cols-1 lg:grid-cols-12 gap-6">
        {/* Columna Izquierda (Balance, Meta y Gráficos) */}
        <div
          className={`lg:col-span-5 space-y-5 ${
            mobileTab === 'SUMMARY' ? 'block' : 'hidden lg:block'
          }`}
        >
          <SummaryCards
            transactions={visibleTransactions}
            allTransactions={realTransactions}
            currency={currency}
            onCurrencyChange={handleCurrencyChange}
            periodMode={periodMode}
            onPeriodModeChange={setPeriodMode}
            selectedMonth={selectedMonth}
            onSelectedMonthChange={setSelectedMonth}
          />
        </div>

        {/* Columna Derecha (Captura Rápida + Actividad Agrupada) */}
        <div className="lg:col-span-7 space-y-6">
          {/* En móvil mostramos un mini resumen compacto de Balance encima de Registrar */}
          {mobileTab === 'CAPTURE' && (
            <div className="lg:hidden ios-card px-4 py-3 flex items-center justify-between">
              <div>
                <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400">
                  Balance del periodo
                </span>
                <p className="text-lg font-extrabold tracking-[-0.02em] text-white tabular-nums">
                  {formatMoney(
                    visibleTransactions.reduce(
                      (acc, t) => acc + (t.type === 'INCOME' ? t.amount : -t.amount),
                      0
                    ),
                    currency
                  )}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setMobileTab('SUMMARY')}
                className="ios-press rounded-full bg-white/[0.07] px-3 py-1.5 text-xs font-semibold text-emerald-300 cursor-pointer"
              >
                Ver análisis →
              </button>
            </div>
          )}

          <div className={mobileTab === 'CAPTURE' ? 'block' : 'hidden lg:block'}>
            <QuickCapturePanel
              currency={currency}
              onAddMovement={handleAddMovement}
              onOpenSettings={() => setSettingsOpen(true)}
            />

            {/* Vista previa compacta de los últimos 3 movimientos solo en móvil dentro de Registrar */}
            {visibleTransactions.length > 0 && (
              <div className="mt-4 lg:hidden ios-card p-4">
                <div className="flex items-center justify-between mb-2.5">
                  <span className="text-[11px] font-bold uppercase tracking-wider text-slate-400">
                    Recientes
                  </span>
                  <button
                    type="button"
                    onClick={() => setMobileTab('ACTIVITY')}
                    className="text-xs font-semibold text-emerald-400 cursor-pointer"
                  >
                    Ver todos ({visibleTransactions.length}) →
                  </button>
                </div>
                <div className="divide-y divide-white/[0.06]">
                  {visibleTransactions.slice(0, 3).map((t) => (
                    <div key={t.id} className="flex items-center justify-between py-2 text-xs">
                      <span className="font-medium text-slate-200 truncate pr-3">
                        {t.description}
                      </span>
                      <span
                        className={`font-bold tabular-nums shrink-0 ${
                          t.type === 'INCOME' ? 'text-emerald-400' : 'text-white'
                        }`}
                      >
                        {t.type === 'INCOME' ? '+' : '−'}
                        {formatMoney(t.amount, t.currency || currency)}
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>

          <div className={mobileTab === 'RADAR' ? 'block' : 'hidden lg:block'}>
            <CashflowRadar
              realBalance={realTotalBalance}
              scheduledItems={scheduledItems}
              currency={currency}
              onAddScheduledBatch={handleAddScheduledBatch}
              onSettleScheduled={handleSettleScheduled}
              onDeleteScheduled={handleDeleteMovement}
            />
          </div>

          <div className={mobileTab === 'ACTIVITY' ? 'block' : 'hidden lg:block'}>
            <TransactionList
              transactions={visibleTransactions}
              currency={currency}
              onUpdate={handleUpdateMovement}
              onDelete={handleDeleteMovement}
              onImportBatch={handleImportBatch}
            />
          </div>
        </div>
      </main>

      {/* Toast estilo Dynamic Island iOS con Deshacer */}
      {toast && (
        <div className="fixed bottom-24 lg:bottom-6 left-1/2 -translate-x-1/2 z-40 flex items-center gap-3 rounded-full border border-white/15 bg-[#111723]/95 px-4 py-2.5 text-xs font-semibold text-white shadow-2xl backdrop-blur-2xl">
          <CheckCircle2 className="h-4 w-4 text-emerald-400 shrink-0" />
          <span className="tabular-nums">{toast.message}</span>
          {toast.undoAction && (
            <button
              type="button"
              onClick={async () => {
                const fn = toast.undoAction;
                setToast(null);
                if (fn) await fn();
              }}
              className="ios-press inline-flex items-center gap-1 rounded-full bg-white/10 hover:bg-white/20 px-3 py-1 font-bold text-emerald-300 cursor-pointer"
            >
              <RotateCcw className="h-3 w-3" />
              Deshacer
            </button>
          )}
        </div>
      )}

      {/* Barra Inferior Translúcida Estilo iPhone (UITabBar) solo en móvil/tablet vertical */}
      <nav className="lg:hidden fixed bottom-0 inset-x-0 z-30 safe-bottom-dock border-t border-white/[0.08] bg-[#090d15]/85 backdrop-blur-2xl">
        <div className="mx-auto grid max-w-md grid-cols-4 px-3 py-2">
          <button
            type="button"
            onClick={() => setMobileTab('SUMMARY')}
            className={`ios-press flex flex-col items-center justify-center gap-1 py-1 cursor-pointer ${
              mobileTab === 'SUMMARY' ? 'text-emerald-400' : 'text-slate-400'
            }`}
          >
            <LayoutGrid className="h-5 w-5" />
            <span className="text-[10px] font-bold">Resumen</span>
          </button>

          <button
            type="button"
            onClick={() => setMobileTab('CAPTURE')}
            className={`ios-press flex flex-col items-center justify-center gap-1 py-1 cursor-pointer ${
              mobileTab === 'CAPTURE' ? 'text-emerald-400' : 'text-slate-400'
            }`}
          >
            <PlusCircle className="h-5 w-5" />
            <span className="text-[10px] font-bold">Registrar</span>
          </button>

          <button
            type="button"
            onClick={() => setMobileTab('RADAR')}
            className={`ios-press relative flex flex-col items-center justify-center gap-1 py-1 cursor-pointer ${
              mobileTab === 'RADAR' ? 'text-sky-400' : 'text-slate-400'
            }`}
          >
            <div className="relative">
              <Radar className="h-5 w-5" />
              {scheduledItems.length > 0 && (
                <span className="absolute -top-1 -right-2 flex h-4 min-w-[16px] items-center justify-center rounded-full bg-sky-400 px-1 text-[9px] font-extrabold text-slate-950">
                  {scheduledItems.length}
                </span>
              )}
            </div>
            <span className="text-[10px] font-bold">Radar</span>
          </button>

          <button
            type="button"
            onClick={() => setMobileTab('ACTIVITY')}
            className={`ios-press relative flex flex-col items-center justify-center gap-1 py-1 cursor-pointer ${
              mobileTab === 'ACTIVITY' ? 'text-emerald-400' : 'text-slate-400'
            }`}
          >
            <ListOrdered className="h-5 w-5" />
            <span className="text-[10px] font-bold">Actividad</span>
          </button>
        </div>
      </nav>

      <CloudSettingsModal
        open={settingsOpen}
        onClose={() => setSettingsOpen(false)}
        sessionEmail={sessionEmail}
        awsStatus={awsStatus}
        unsyncedCount={unsyncedCount}
        onRefreshAwsAndSync={refreshAwsAndSync}
      />
    </div>
  );
}
