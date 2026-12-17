import { useCallback, useEffect, useMemo, useState } from 'react';
import { Cloud, LogOut, Settings, TrendingUp } from 'lucide-react';
import {
  type CaptureSource,
  type CurrencyCode,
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
} from './services/awsCloud';
import { SummaryCards } from './components/SummaryCards';
import { QuickCapturePanel } from './components/QuickCapturePanel';
import { TransactionList } from './components/TransactionList';
import { CloudSettingsModal } from './components/CloudSettingsModal';
import { LoginScreen } from './components/LoginScreen';
import { clearActiveSession, getActiveSessionEmail } from './services/authGate';

const CURRENCY_PREF_KEY = 'flujo_finanzas_currency_v2';

export default function App() {
  const [sessionEmail, setSessionEmail] = useState<string | null>(() =>
    getActiveSessionEmail()
  );
  const [currency, setCurrency] = useState<CurrencyCode>(() => {
    return (localStorage.getItem(CURRENCY_PREF_KEY) as CurrencyCode) || 'PEN';
  });
  const [periodFilter, setPeriodFilter] = useState<'MONTH' | 'ALL'>('MONTH');
  const [transactions, setTransactions] = useState<TransactionItem[]>(() =>
    loadLocalTransactions()
  );
  const [awsStatus, setAwsStatus] = useState<AwsStatus>({
    configured: false,
    authenticated: false,
  });
  const [settingsOpen, setSettingsOpen] = useState(false);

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
    refreshAwsAndSync().catch(() => {
      // Si no hay red al abrir, seguimos operando offline sin bloquear
    });
  }, [refreshAwsAndSync]);

  const handleAddMovement = async (payload: {
    type: TransactionType;
    amount: number;
    currency: CurrencyCode;
    category: string;
    description: string;
    merchant?: string;
    date: string;
    source: CaptureSource;
    receiptPreview?: string;
  }) => {
    const newTx: TransactionItem = {
      id: crypto.randomUUID(),
      type: payload.type,
      amount: payload.amount,
      currency: payload.currency,
      category: payload.category,
      description: payload.description,
      merchant: payload.merchant,
      date: payload.date,
      createdAt: new Date().toISOString(),
      source: payload.source,
      receiptPreview: payload.receiptPreview,
      syncedToAws: false,
    };

    // Guardado optimista inmediato
    const nextList = [newTx, ...transactions].sort(
      (a, b) => b.date.localeCompare(a.date) || b.createdAt.localeCompare(a.createdAt)
    );
    setTransactions(nextList);
    saveLocalTransactions(nextList);

    // Si está autenticado en AWS, subimos a DynamoDB + S3 en segundo plano
    if (awsStatus.configured && awsStatus.authenticated) {
      try {
        const savedCloud = await createCloudTransaction(newTx);
        const updated = nextList.map((item) =>
          item.id === newTx.id ? savedCloud : item
        );
        setTransactions(updated);
        saveLocalTransactions(updated);
      } catch (err) {
        console.warn('Guardado local OK; pendiente sincronizar con AWS:', err);
      }
    }
  };

  const handleDeleteMovement = async (id: string) => {
    const target = transactions.find((t) => t.id === id);
    const remaining = transactions.filter((t) => t.id !== id);
    setTransactions(remaining);
    saveLocalTransactions(remaining);

    if (target?.syncedToAws && awsStatus.configured && awsStatus.authenticated) {
      try {
        await deleteCloudTransaction(id);
      } catch (err) {
        console.warn('No se pudo eliminar en DynamoDB:', err);
      }
    }
  };

  const visibleTransactions = useMemo(() => {
    if (periodFilter === 'ALL') return transactions;
    const currentMonth = todayIso().slice(0, 7); // YYYY-MM
    return transactions.filter((t) => t.date.startsWith(currentMonth));
  }, [transactions, periodFilter]);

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
    <div className="min-h-screen bg-slate-950 text-slate-100 pb-14">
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
                Ingresos y Gastos • IA + AWS
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2">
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
                {awsStatus.authenticated ? 'AWS Sincronizado' : 'Conectar AWS / IA'}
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
            currency={currency}
            onCurrencyChange={handleCurrencyChange}
            periodFilter={periodFilter}
            onPeriodFilterChange={setPeriodFilter}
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
            onDelete={handleDeleteMovement}
          />
        </div>
      </main>

      <CloudSettingsModal
        open={settingsOpen}
        onClose={() => setSettingsOpen(false)}
        awsStatus={awsStatus}
        unsyncedCount={unsyncedCount}
        onRefreshAwsAndSync={refreshAwsAndSync}
      />
    </div>
  );
}
