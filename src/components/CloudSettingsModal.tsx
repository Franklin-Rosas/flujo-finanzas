import { useState } from 'react';
import {
  CheckCircle2,
  Cloud,
  KeyRound,
  Loader2,
  Lock,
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
import { changeLocalPassword } from '../services/authGate';

interface CloudSettingsModalProps {
  open: boolean;
  onClose: () => void;
  sessionEmail: string;
  awsStatus: AwsStatus;
  unsyncedCount: number;
  onRefreshAwsAndSync: () => Promise<void>;
}

export function CloudSettingsModal({
  open,
  onClose,
  sessionEmail,
  awsStatus,
  unsyncedCount,
  onRefreshAwsAndSync,
}: CloudSettingsModalProps) {
  const [geminiKey, setGeminiKey] = useState(getGeminiApiKey());
  const [savedGeminiMsg, setSavedGeminiMsg] = useState(false);

  const [newLocalPass, setNewLocalPass] = useState('');
  const [savedPassMsg, setSavedPassMsg] = useState<string | null>(null);

  const [authMode, setAuthMode] = useState<'SIGN_IN' | 'SIGN_UP' | 'CONFIRM'>('SIGN_IN');
  const [email, setEmail] = useState(sessionEmail || '');
  const [password, setPassword] = useState('');
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState(false);
  const [feedback, setFeedback] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const [customJson, setCustomJson] = useState('');
  const [showJsonPaste, setShowJsonPaste] = useState(false);

  if (!open) return null;

  function handleSaveGemini(e: React.FormEvent) {
    e.preventDefault();
    setGeminiApiKey(geminiKey);
    setSavedGeminiMsg(true);
    setTimeout(() => setSavedGeminiMsg(false), 2500);
  }

  async function handleSaveLocalPassword(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    try {
      await changeLocalPassword(sessionEmail, newLocalPass);
      setNewLocalPass('');
      setSavedPassMsg('Contraseña offline actualizada en este dispositivo.');
      setTimeout(() => setSavedPassMsg(null), 3000);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No se pudo actualizar la contraseña.');
    }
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
          setFeedback('¡Cuenta conectada y sincronizada con AWS!');
        } else {
          setAuthMode('CONFIRM');
          setFeedback('Revisa tu correo e ingresa el código de verificación de AWS Cognito.');
        }
      } else if (authMode === 'CONFIRM') {
        await awsConfirmSignUp(email, code);
        await awsSignIn(email, password);
        await onRefreshAwsAndSync();
        setFeedback('¡Correo verificado y sesión activa en AWS!');
      } else {
        await awsSignIn(email, password);
        await onRefreshAwsAndSync();
        setFeedback('¡Sincronización en tiempo real activada!');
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
      setFeedback('Sesión de nube desconectada.');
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
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/75 p-3 sm:p-4 backdrop-blur-md overflow-y-auto"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-lg ios-card-hero p-6 space-y-5 my-4"
      >
        <div className="flex items-center justify-between">
          <div>
            <h2 className="text-lg font-extrabold tracking-[-0.02em] text-white">
              Preferencias
            </h2>
            <p className="text-xs text-slate-400">Sincronización AWS, Gemini IA y Seguridad</p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-full bg-white/[0.08] p-2 text-slate-300 hover:text-white cursor-pointer"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* SECCIÓN 1: NUBE AWS EN TIEMPO REAL */}
        <div className="rounded-[22px] border border-white/[0.08] bg-black/35 p-4 space-y-3">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2 text-sm font-bold text-sky-400">
              <Cloud className="h-4 w-4" />
              <span>Nube AWS (Teléfono ↔ Laptop)</span>
            </div>
            <span
              className={`rounded-full px-2.5 py-0.5 text-[10px] font-bold ${
                awsStatus.authenticated
                  ? 'bg-emerald-400/15 text-emerald-300 border border-emerald-400/25'
                  : awsStatus.configured
                  ? 'bg-amber-400/15 text-amber-300 border border-amber-400/25'
                  : 'bg-white/10 text-slate-400'
              }`}
            >
              {awsStatus.authenticated
                ? 'Tiempo Real Activo'
                : awsStatus.configured
                ? 'Requiere Login'
                : 'Modo Local'}
            </span>
          </div>

          {error && (
            <div className="rounded-xl border border-rose-500/30 bg-rose-500/10 p-2.5 text-xs text-rose-200">
              {error}
            </div>
          )}
          {feedback && (
            <div className="rounded-xl border border-emerald-500/30 bg-emerald-500/10 p-2.5 text-xs text-emerald-200">
              {feedback}
            </div>
          )}

          {!awsStatus.configured ? (
            <div className="space-y-2.5 text-xs text-slate-400">
              <p>Guardando en almacenamiento local.</p>
              <button
                type="button"
                onClick={() => setShowJsonPaste(!showJsonPaste)}
                className="text-sky-400 hover:underline font-semibold cursor-pointer"
              >
                {showJsonPaste ? 'Ocultar JSON' : 'Cargar amplify_outputs.json manual'}
              </button>
              {showJsonPaste && (
                <form onSubmit={handleSaveCustomOutputs} className="space-y-2">
                  <textarea
                    rows={3}
                    placeholder="Pega amplify_outputs.json..."
                    value={customJson}
                    onChange={(e) => setCustomJson(e.target.value)}
                    className="w-full rounded-xl ios-input p-2.5 text-xs font-mono text-slate-200"
                  />
                  <button
                    type="submit"
                    className="ios-press rounded-xl bg-sky-400 px-3.5 py-2 text-xs font-bold text-slate-950 cursor-pointer"
                  >
                    Conectar
                  </button>
                </form>
              )}
            </div>
          ) : awsStatus.authenticated ? (
            <div className="space-y-3">
              <p className="text-xs text-slate-300 leading-relaxed">
                Conectado como <strong className="text-white">{awsStatus.userEmail}</strong> en{' '}
                <span className="text-emerald-300 font-semibold">Amazon DynamoDB + S3</span>. Todo cambio en tu celular aparece al instante en tu laptop.
              </p>
              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  disabled={busy}
                  onClick={async () => {
                    setBusy(true);
                    try {
                      await onRefreshAwsAndSync();
                      setFeedback('¡Teléfono y laptop sincronizados al 100%!');
                    } finally {
                      setBusy(false);
                    }
                  }}
                  className="ios-press inline-flex items-center gap-1.5 rounded-xl bg-sky-400 hover:bg-sky-300 px-3.5 py-2 text-xs font-bold text-slate-950 cursor-pointer"
                >
                  <RefreshCw className={`h-3.5 w-3.5 ${busy ? 'animate-spin' : ''}`} />
                  <span>
                    Forzar sincronización {unsyncedCount > 0 ? `(${unsyncedCount} locales)` : ''}
                  </span>
                </button>

                <button
                  type="button"
                  disabled={busy}
                  onClick={handleSignOut}
                  className="ios-press inline-flex items-center gap-1.5 rounded-xl bg-white/[0.06] hover:bg-white/[0.12] px-3.5 py-2 text-xs font-semibold text-slate-300 cursor-pointer"
                >
                  <LogOut className="h-3.5 w-3.5" />
                  <span>Desconectar</span>
                </button>
              </div>
            </div>
          ) : (
            <form onSubmit={handleCognitoSubmit} className="space-y-3">
              <p className="text-xs text-amber-200/90">
                Inicia sesión aquí para subir tus movimientos locales a AWS DynamoDB:
              </p>
              <div className="flex gap-3 text-xs">
                <button
                  type="button"
                  onClick={() => setAuthMode('SIGN_IN')}
                  className={`font-bold cursor-pointer ${
                    authMode === 'SIGN_IN' ? 'text-sky-400 underline' : 'text-slate-400'
                  }`}
                >
                  Entrar
                </button>
                <button
                  type="button"
                  onClick={() => setAuthMode('SIGN_UP')}
                  className={`font-bold cursor-pointer ${
                    authMode === 'SIGN_UP' ? 'text-sky-400 underline' : 'text-slate-400'
                  }`}
                >
                  Crear cuenta
                </button>
              </div>

              <input
                type="email"
                required
                placeholder="Tu correo electrónico"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                className="w-full rounded-xl ios-input px-3.5 py-2.5 text-xs text-white"
              />

              {authMode !== 'CONFIRM' ? (
                <input
                  type="password"
                  required
                  minLength={8}
                  placeholder="Contraseña AWS"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  className="w-full rounded-xl ios-input px-3.5 py-2.5 text-xs text-white"
                />
              ) : (
                <input
                  type="text"
                  required
                  placeholder="Código de 6 dígitos"
                  value={code}
                  onChange={(e) => setCode(e.target.value)}
                  className="w-full rounded-xl ios-input px-3.5 py-2.5 text-xs text-white"
                />
              )}

              <div className="flex items-center justify-between">
                <button
                  type="submit"
                  disabled={busy}
                  className="ios-press inline-flex items-center gap-2 rounded-xl bg-sky-400 hover:bg-sky-300 px-4 py-2 text-xs font-bold text-slate-950 cursor-pointer"
                >
                  {busy && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                  <span>Conectar y Sincronizar</span>
                </button>

                <button
                  type="button"
                  onClick={() => {
                    clearCustomAwsOutputs();
                    onRefreshAwsAndSync();
                  }}
                  className="text-[11px] text-slate-500 hover:text-slate-300 cursor-pointer"
                >
                  Restablecer
                </button>
              </div>
            </form>
          )}
        </div>

        {/* SECCIÓN 2: GEMINI API KEY */}
        <form onSubmit={handleSaveGemini} className="rounded-[22px] border border-white/[0.08] bg-black/35 p-4 space-y-3">
          <div className="flex items-center gap-2 text-sm font-bold text-emerald-400">
            <KeyRound className="h-4 w-4" />
            <span>Inteligencia Artificial — Gemini 4 Hydrogen</span>
          </div>
          <p className="text-xs text-slate-400 leading-relaxed">
            Pega tu clave gratuita de Google AI Studio para lectura automática de capturas de Yape/Plin, boletas y notas de voz.
          </p>
          <div className="flex gap-2">
            <input
              type="password"
              placeholder="AIzaSy..."
              value={geminiKey}
              onChange={(e) => setGeminiKey(e.target.value)}
              className="flex-1 rounded-xl ios-input px-3.5 py-2.5 text-xs text-white"
            />
            <button
              type="submit"
              className="ios-press rounded-xl bg-emerald-400 hover:bg-emerald-300 px-4 py-2.5 text-xs font-bold text-slate-950 cursor-pointer"
            >
              Guardar
            </button>
          </div>
          {savedGeminiMsg && (
            <p className="flex items-center gap-1 text-xs font-medium text-emerald-400">
              <CheckCircle2 className="h-3.5 w-3.5" /> Clave guardada.
            </p>
          )}
        </form>

        {/* SECCIÓN 3: SEGURIDAD OFFLINE */}
        <form onSubmit={handleSaveLocalPassword} className="rounded-[22px] border border-white/[0.08] bg-black/35 p-4 space-y-2.5">
          <div className="flex items-center gap-2 text-sm font-bold text-slate-200">
            <Lock className="h-4 w-4 text-slate-400" />
            <span>PIN / Contraseña Offline</span>
          </div>
          <div className="flex gap-2">
            <input
              type="password"
              minLength={8}
              placeholder="Nueva clave offline (mín. 8 caracteres)"
              value={newLocalPass}
              onChange={(e) => setNewLocalPass(e.target.value)}
              className="flex-1 rounded-xl ios-input px-3.5 py-2.5 text-xs text-white"
            />
            <button
              type="submit"
              disabled={newLocalPass.length < 8}
              className="ios-press rounded-xl bg-white/[0.08] hover:bg-white/[0.14] disabled:opacity-35 px-4 py-2.5 text-xs font-semibold text-white cursor-pointer"
            >
              Cambiar
            </button>
          </div>
          {savedPassMsg && (
            <p className="text-xs text-emerald-400">{savedPassMsg}</p>
          )}
        </form>
      </div>
    </div>
  );
}
