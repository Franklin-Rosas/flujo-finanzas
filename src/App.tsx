import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { CheckCircle2, Cloud, Download, LogOut, RotateCcw, Settings, TrendingUp } from 'lucide-react';
import {
  type CaptureSource,
  type CurrencyCode,
  type PaymentMethod,
  type TransactionItem,
  type TransactionType,
  todayIso,
} from './types/finance';
import {
  type AwsStatus,
  createCloudTransaction,
  deleteCloudTransaction,
  getAwsStatus,
  initAwsAmplify,
  loadLocalTransactions,
  saveLocalTransactions,
  syncPendingLocalToCloud,
  updateCloudTransaction,
} from './services/awsCloud';
import { SummaryCards, formatMoney } from './components/SummaryCards';
import { QuickCapturePanel } from './components/QuickCapturePanel';
import { TransactionList } from './components/TransactionList';
import { CloudSettingsModal } from './components/CloudSettingsModal';
import { LoginScreen } from './components/LoginScreen';
import { clearActiveSession, getActiveSessionEmail } from './services/authGate';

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

export default function App() {
  const [sessionEmail, setSessionEmail] = useState<string | null>(() =>
    getActiveSessionEmail()
  );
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
    }, 6000);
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

  const refreshAwsAndSync = useCallback(async () => {
    initAwsAmplify();
    const status = await getAwsStatus();
    setAwsStatus(status);
    if (status.configured && status.authenticated) {
      const currentLocal = loadLocalTransactions();
      const merged = await syncPendingLocalToCloud(currentLocal);
      setTransactions(merged);
    }
  }, []);

  useEffect(() => {
    if (sessionEmail) {
      refreshAwsAndSync().catch(() => {
        // Modo offline transparente
      });
    }
  }, [sessionEmail, refreshAwsAndSync]);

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

    // Si la fecha pertenece a otro mes, cambiamos la vista a ese mes para que el usuario lo vea al instante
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

    if (awsStatus.configured && awsStatus.authenticated) {
      try {
        const savedCloud = await createCloudTransaction(newTx);
        finalId = savedCloud.id;
        setTransactions((prev) => {
          const updated = prev.map((item) => (item.id === tempId ? savedCloud : item));
          saveLocalTransactions(updated);
          return updated;
        });
      } catch (err) {
        console.warn('Guardado local OK; pendiente sincronizar con AWS:', err);
      }
    }

    const labelTipo = payload.type === 'INCOME' ? 'Ingreso' : 'Gasto';
    showToast(
      `${labelTipo} de ${formatMoney(payload.amount, payload.currency)} registrado`,
      async () => {
        setTransactions((prev) => {
          const remaining = prev.filter((t) => t.id !== finalId && t.id !== tempId);
          saveLocalTransactions(remaining);
          return remaining;
        });
        if (awsStatus.configured && awsStatus.authenticated) {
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

    if (updatedItem.syncedToAws && awsStatus.configured && awsStatus.authenticated) {
      try {
        const saved = await updateCloudTransaction(updatedItem);
        setTransactions((prev) => {
          const nextList = prev.map((item) => (item.id === saved.id ? saved : item));
          saveLocalTransactions(nextList);
          return nextList;
        });
      } catch (err) {
        console.warn('No se pudo actualizar en DynamoDB:', err);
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

    if (deletedItem.syncedToAws && awsStatus.configured && awsStatus.authenticated) {
      try {
        await deleteCloudTransaction(id);
      } catch (err) {
        console.warn('No se pudo eliminar en DynamoDB:', err);
      }
    }

    showToast('Movimiento eliminado', async () => {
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

    if (awsStatus.configured && awsStatus.authenticated) {
      try {
        const synced = await syncPendingLocalToCloud(mergedLocal);
        setTransactions(synced);
      } catch (err) {
        console.warn('Error sincronizando lote importado:', err);
      }
    }
  };

  const visibleTransactions = useMemo(() => {
    if (periodMode === 'ALL') return transactions;
    return transactions.filter((t) => t.date.startsWith(selectedMonth));
  }, [transactions, periodMode, selectedMonth]);

  const unsyncedCount = useMemo(
    () => transactions.filter((t) => !t.syncedToAws).length,
    [transactions]
  );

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
    <div className="min-h-screen bg-slate-950 text-slate-100 pb-20">
      {/* Barra superior */}
      <header className="sticky top-0 z-30 border-b border-slate-800/80 bg-slate-950/85 backdrop-blur-md">
        <div className="mx-auto flex max-w-5xl items-center justify-between px-4 py-3.5">
          <div className="flex items-center gap-2.5">
            <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-gradient-to-tr from-emerald-500 to-teal-400 text-slate-950 shadow-md shadow-emerald-500/20">
              <TrendingUp className="h-5 w-5 stroke-[2.5]" />
            </div>
            <div>
              <h1 className="text-base font-extrabold tracking-tight text-white leading-none">
                Flujo Finanzas
              </h1>
              <p className="text-[11px] text-slate-400 mt-0.5">
                Soles (S/) • IA + AWS Cloud
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            {installPrompt && (
              <button
                type="button"
                onClick={handleInstallPwa}
                className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-500 hover:bg-emerald-400 px-3 py-1.5 text-xs font-bold text-slate-950 shadow-sm transition cursor-pointer"
              >
                <Download className="h-3.5 w-3.5" />
                <span className="hidden sm:inline">Instalar App</span>
              </button>
            )}

            <button
              type="button"
              onClick={() => setSettingsOpen(true)}
              className={`inline-flex items-center gap-1.5 rounded-xl border px-3 py-1.5 text-xs font-semibold transition cursor-pointer ${
                awsStatus.authenticated
                  ? 'border-emerald-500/30 bg-emerald-500/10 text-emerald-300'
                  : 'border-slate-800 bg-slate-900 text-slate-300 hover:border-slate-700'
              }`}
            >
              <Cloud className="h-3.5 w-3.5" />
              <span className="hidden sm:inline">
                {awsStatus.authenticated ? 'AWS Sincronizado' : 'Ajustes AWS / IA'}
              </span>
              <Settings className="h-3.5 w-3.5 sm:ml-0.5 text-slate-400" />
            </button>

            <button
              type="button"
              onClick={async () => {
                await clearActiveSession();
                setSessionEmail(null);
              }}
              title={`Cerrar sesión (${sessionEmail})`}
              className="inline-flex items-center gap-1.5 rounded-xl border border-slate-800 bg-slate-900 hover:border-rose-500/40 hover:text-rose-300 px-2.5 py-1.5 text-xs font-medium text-slate-300 transition cursor-pointer"
            >
              <LogOut className="h-3.5 w-3.5" />
              <span className="hidden md:inline">Salir</span>
            </button>
          </div>
        </div>
      </header>

      {/* Layout principal adaptable: 1 columna en móvil, 2 columnas en PC */}
      <main className="mx-auto max-w-5xl px-4 pt-5 grid grid-cols-1 lg:grid-cols-12 gap-6">
        <div className="lg:col-span-5 space-y-6">
          <SummaryCards
            transactions={visibleTransactions}
            allTransactions={transactions}
            currency={currency}
            onCurrencyChange={handleCurrencyChange}
            periodMode={periodMode}
            onPeriodModeChange={setPeriodMode}
            selectedMonth={selectedMonth}
            onSelectedMonthChange={setSelectedMonth}
          />
        </div>

        <div className="lg:col-span-7 space-y-6">
          <QuickCapturePanel
            currency={currency}
            onAddMovement={handleAddMovement}
            onOpenSettings={() => setSettingsOpen(true)}
          />

          <TransactionList
            transactions={visibleTransactions}
            currency={currency}
            onUpdate={handleUpdateMovement}
            onDelete={handleDeleteMovement}
            onImportBatch={handleImportBatch}
          />
        </div>
      </main>

      {/* Toast flotante con opción Deshacer */}
      {toast && (
        <div className="fixed bottom-5 left-1/2 -translate-x-1/2 z-40 flex items-center gap-3 rounded-2xl border border-slate-700/90 bg-slate-900/95 px-4 py-3 text-xs font-medium text-white shadow-2xl backdrop-blur-md">
          <CheckCircle2 className="h-4 w-4 text-emerald-400 shrink-0" />
          <span>{toast.message}</span>
          {toast.undoAction && (
            <button
              type="button"
              onClick={async () => {
                const fn = toast.undoAction;
                setToast(null);
                if (fn) await fn();
              }}
              className="inline-flex items-center gap-1 rounded-lg bg-slate-800 hover:bg-slate-700 px-2.5 py-1 font-bold text-emerald-400 transition cursor-pointer"
            >
              <RotateCcw className="h-3 w-3" />
              Deshacer
            </button>
          )}
        </div>
      )}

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
