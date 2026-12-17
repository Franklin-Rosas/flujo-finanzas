import { useState } from 'react';
import {
  CheckCircle2,
  Cloud,
  KeyRound,
  Loader2,
  LogOut,
  RefreshCw,
  X,
} from 'lucide-react';
import {
  type AwsStatus,
  awsConfirmSignUp,
  awsSignIn,
  awsSignOut,
  awsSignUp,
  clearCustomAwsOutputs,
  saveCustomAwsOutputs,
} from '../services/awsCloud';
import { getGeminiApiKey, setGeminiApiKey } from '../services/geminiExtractor';

interface CloudSettingsModalProps {
  open: boolean;
  onClose: () => void;
  awsStatus: AwsStatus;
  unsyncedCount: number;
  onRefreshAwsAndSync: () => Promise<void>;
}

export function CloudSettingsModal({
  open,
  onClose,
  awsStatus,
  unsyncedCount,
  onRefreshAwsAndSync,
}: CloudSettingsModalProps) {
  const [geminiKey, setGeminiKey] = useState(getGeminiApiKey());
  const [savedGeminiMsg, setSavedGeminiMsg] = useState(false);

  // Auth form AWS Cognito
  const [authMode, setAuthMode] = useState<'SIGN_IN' | 'SIGN_UP' | 'CONFIRM'>('SIGN_IN');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState(false);
  const [feedback, setFeedback] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  // Custom amplify_outputs.json
  const [customJson, setCustomJson] = useState('');
  const [showJsonPaste, setShowJsonPaste] = useState(false);

  if (!open) return null;

  function handleSaveGemini(e: React.FormEvent) {
    e.preventDefault();
    setGeminiApiKey(geminiKey);
    setSavedGeminiMsg(true);
    setTimeout(() => setSavedGeminiMsg(false), 2500);
  }

  async function handleCognitoSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setFeedback(null);
    setBusy(true);
    try {
      if (authMode === 'SIGN_UP') {
        const res = await awsSignUp(email, password);
        if (res.isSignUpComplete) {
          await awsSignIn(email, password);
          await onRefreshAwsAndSync();
          setFeedback('¡Cuenta creada y sincronizada con AWS!');
        } else {
          setAuthMode('CONFIRM');
          setFeedback('Revisa tu correo e ingresa el código de verificación de AWS Cognito.');
        }
      } else if (authMode === 'CONFIRM') {
        await awsConfirmSignUp(email, code);
        await awsSignIn(email, password);
        await onRefreshAwsAndSync();
        setFeedback('¡Correo verificado y sesión iniciada en AWS!');
      } else {
        await awsSignIn(email, password);
        await onRefreshAwsAndSync();
        setFeedback('¡Sesión iniciada y datos sincronizados con DynamoDB!');
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Error de autenticación en AWS Cognito.');
    } finally {
      setBusy(false);
    }
  }

  async function handleSignOut() {
    setBusy(true);
    try {
      await awsSignOut();
      await onRefreshAwsAndSync();
      setFeedback('Sesión cerrada.');
    } finally {
      setBusy(false);
    }
  }

  async function handleSaveCustomOutputs(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    try {
      saveCustomAwsOutputs(customJson);
      setCustomJson('');
      setShowJsonPaste(false);
      await onRefreshAwsAndSync();
      setFeedback('Configuración AWS Amplify cargada correctamente.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'JSON inválido.');
    }
  }

  return (
    <div
      onClick={onClose}
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-sm overflow-y-auto"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-lg rounded-3xl border border-slate-800 bg-slate-900 p-6 shadow-2xl space-y-6 my-8"
      >
        <div className="flex items-center justify-between">
          <h2 className="text-lg font-bold text-white">
            Ajustes de IA (Gemini) y Nube (AWS)
          </h2>
          <button
            type="button"
            onClick={onClose}
            className="rounded-xl p-1.5 text-slate-400 hover:bg-slate-800 hover:text-white cursor-pointer"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {/* SECCIÓN 1: GEMINI API KEY */}
        <form onSubmit={handleSaveGemini} className="rounded-2xl border border-slate-800 bg-slate-950/70 p-4 space-y-3">
          <div className="flex items-center gap-2 text-sm font-semibold text-emerald-400">
            <KeyRound className="h-4 w-4" />
            <span>1. Inteligencia Artificial — Gemini 4 Hydrogen</span>
          </div>
          <p className="text-xs text-slate-400">
            Pega tu clave de Google AI Studio para activar el escaneo automático de fotos de tickets y comprensión directa de notas de voz. Se guarda únicamente en tu dispositivo.
          </p>
          <div className="flex gap-2">
            <input
              type="password"
              placeholder="AIzaSy..."
              value={geminiKey}
              onChange={(e) => setGeminiKey(e.target.value)}
              className="flex-1 rounded-xl border border-slate-800 bg-slate-900 px-3 py-2 text-xs text-white focus:border-emerald-500 focus:outline-none"
            />
            <button
              type="submit"
              className="rounded-xl bg-emerald-500 hover:bg-emerald-400 px-4 py-2 text-xs font-bold text-slate-950 transition cursor-pointer"
            >
              Guardar
            </button>
          </div>
          {savedGeminiMsg && (
            <p className="flex items-center gap-1 text-xs text-emerald-400">
              <CheckCircle2 className="h-3.5 w-3.5" /> Clave de Gemini actualizada.
            </p>
          )}
        </form>

        {/* SECCIÓN 2: AWS AMPLIFY GEN 2 (COGNITO + DYNAMODB + S3) */}
        <div className="rounded-2xl border border-slate-800 bg-slate-950/70 p-4 space-y-3">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2 text-sm font-semibold text-sky-400">
              <Cloud className="h-4 w-4" />
              <span>2. Sincronización AWS (DynamoDB + Cognito + S3)</span>
            </div>
            <span
              className={`rounded-full px-2.5 py-0.5 text-[10px] font-bold ${
                awsStatus.authenticated
                  ? 'bg-emerald-500/20 text-emerald-300'
                  : awsStatus.configured
                  ? 'bg-sky-500/20 text-sky-300'
                  : 'bg-slate-800 text-slate-400'
              }`}
            >
              {awsStatus.authenticated
                ? 'Conectado'
                : awsStatus.configured
                ? 'Listo para login'
                : 'Modo Local'}
            </span>
          </div>

          {error && (
            <div className="rounded-xl border border-rose-500/30 bg-rose-500/10 p-2.5 text-xs text-rose-300">
              {error}
            </div>
          )}
          {feedback && (
            <div className="rounded-xl border border-emerald-500/30 bg-emerald-500/10 p-2.5 text-xs text-emerald-300">
              {feedback}
            </div>
          )}

          {!awsStatus.configured ? (
            <div className="space-y-3 text-xs text-slate-400">
              <p>
                Tus ingresos y gastos ya se guardan al instante en este dispositivo. Cuando conectes el repositorio de <strong>GitHub</strong> en <strong>AWS Amplify Console</strong>, AWS desplegará automáticamente Cognito, DynamoDB y S3 usando el archivo <code>amplify.yml</code> incluido.
              </p>
              <button
                type="button"
                onClick={() => setShowJsonPaste(!showJsonPaste)}
                className="text-sky-400 hover:underline font-medium cursor-pointer"
              >
                {showJsonPaste
                  ? 'Ocultar configuración manual'
                  : '¿Ya ejecutaste ampx sandbox? Pegar amplify_outputs.json'}
              </button>

              {showJsonPaste && (
                <form onSubmit={handleSaveCustomOutputs} className="space-y-2">
                  <textarea
                    rows={4}
                    placeholder='Pega aquí el contenido de amplify_outputs.json...'
                    value={customJson}
                    onChange={(e) => setCustomJson(e.target.value)}
                    className="w-full rounded-xl border border-slate-800 bg-slate-900 p-2.5 text-xs font-mono text-slate-200"
                  />
                  <button
                    type="submit"
                    className="rounded-xl bg-sky-500 hover:bg-sky-400 px-3.5 py-2 text-xs font-bold text-slate-950 cursor-pointer"
                  >
                    Conectar con AWS
                  </button>
                </form>
              )}
            </div>
          ) : awsStatus.authenticated ? (
            <div className="space-y-3">
              <p className="text-xs text-slate-300">
                Sesión activa como <strong className="text-white">{awsStatus.userEmail}</strong>. Tus movimientos se sincronizan entre celular y PC en Amazon DynamoDB.
              </p>
              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  disabled={busy}
                  onClick={async () => {
                    setBusy(true);
                    try {
                      await onRefreshAwsAndSync();
                      setFeedback('Sincronización completada con éxito.');
                    } finally {
                      setBusy(false);
                    }
                  }}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-sky-500 hover:bg-sky-400 px-3.5 py-2 text-xs font-bold text-slate-950 cursor-pointer"
                >
                  <RefreshCw className={`h-3.5 w-3.5 ${busy ? 'animate-spin' : ''}`} />
                  <span>
                    Sincronizar ahora {unsyncedCount > 0 ? `(${unsyncedCount} pendientes)` : ''}
                  </span>
                </button>

                <button
                  type="button"
                  disabled={busy}
                  onClick={handleSignOut}
                  className="inline-flex items-center gap-1.5 rounded-xl border border-slate-700 bg-slate-900 hover:bg-slate-800 px-3.5 py-2 text-xs font-medium text-slate-300 cursor-pointer"
                >
                  <LogOut className="h-3.5 w-3.5" />
                  <span>Cerrar sesión</span>
                </button>
              </div>
            </div>
          ) : (
            <form onSubmit={handleCognitoSubmit} className="space-y-3">
              <div className="flex gap-2 text-xs">
                <button
                  type="button"
                  onClick={() => setAuthMode('SIGN_IN')}
                  className={`font-semibold cursor-pointer ${
                    authMode === 'SIGN_IN' ? 'text-sky-400 underline' : 'text-slate-400'
                  }`}
                >
                  Iniciar sesión
                </button>
                <span className="text-slate-600">|</span>
                <button
                  type="button"
                  onClick={() => setAuthMode('SIGN_UP')}
                  className={`font-semibold cursor-pointer ${
                    authMode === 'SIGN_UP' ? 'text-sky-400 underline' : 'text-slate-400'
                  }`}
                >
                  Crear cuenta AWS
                </button>
              </div>

              <input
                type="email"
                required
                placeholder="Tu correo electrónico"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                className="w-full rounded-xl border border-slate-800 bg-slate-900 px-3 py-2 text-xs text-white"
              />

              {authMode !== 'CONFIRM' ? (
                <input
                  type="password"
                  required
                  minLength={8}
                  placeholder="Contraseña (mín. 8 caracteres)"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  className="w-full rounded-xl border border-slate-800 bg-slate-900 px-3 py-2 text-xs text-white"
                />
              ) : (
                <input
                  type="text"
                  required
                  placeholder="Código de 6 dígitos enviado a tu correo"
                  value={code}
                  onChange={(e) => setCode(e.target.value)}
                  className="w-full rounded-xl border border-slate-800 bg-slate-900 px-3 py-2 text-xs text-white"
                />
              )}

              <div className="flex items-center justify-between">
                <button
                  type="submit"
                  disabled={busy}
                  className="inline-flex items-center gap-2 rounded-xl bg-sky-500 hover:bg-sky-400 px-4 py-2 text-xs font-bold text-slate-950 cursor-pointer"
                >
                  {busy && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                  <span>
                    {authMode === 'SIGN_UP'
                      ? 'Registrarme'
                      : authMode === 'CONFIRM'
                      ? 'Confirmar código'
                      : 'Entrar y sincronizar'}
                  </span>
                </button>

                <button
                  type="button"
                  onClick={() => {
                    clearCustomAwsOutputs();
                    onRefreshAwsAndSync();
                  }}
                  className="text-[11px] text-slate-500 hover:text-slate-300 cursor-pointer"
                >
                  Restablecer config
                </button>
              </div>
            </form>
          )}
        </div>
      </div>
    </div>
  );
}
