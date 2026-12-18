import { useState } from 'react';
import { Cloud, Eye, EyeOff, Loader2, Lock, Mail, ArrowRight, TrendingUp } from 'lucide-react';
import { verifyAndLogin } from '../services/authGate';

interface LoginScreenProps {
  onAuthenticated: (email: string) => void;
}

export function LoginScreen({ onAuthenticated }: LoginScreenProps) {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [remember, setRemember] = useState(true);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setLoading(true);
    try {
      const result = await verifyAndLogin(email, password, remember);
      onAuthenticated(result.email);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No se pudo iniciar sesión.');
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="min-h-screen flex items-center justify-center px-5 py-10 relative overflow-hidden">
      {/* Iluminación ambiental estilo iOS */}
      <div className="absolute -top-32 left-1/2 -translate-x-1/2 h-96 w-96 rounded-full bg-emerald-500/15 blur-[110px] pointer-events-none" />
      <div className="absolute bottom-0 right-0 h-80 w-80 rounded-full bg-sky-500/10 blur-[100px] pointer-events-none" />

      <div className="w-full max-w-[400px] ios-card-hero p-7 sm:p-8 relative z-10">
        <div className="flex flex-col items-center text-center">
          <div className="flex h-16 w-16 items-center justify-center rounded-[20px] bg-gradient-to-b from-emerald-400 to-emerald-600 text-slate-950 shadow-xl shadow-emerald-500/25 border border-white/25">
            <TrendingUp className="h-8 w-8 stroke-[2.5]" />
          </div>

          <div className="mt-3.5 inline-flex items-center gap-1.5 rounded-full bg-white/[0.06] border border-white/[0.09] px-3 py-1 text-[11px] font-medium text-emerald-300">
            <Cloud className="h-3 w-3" />
            <span>Sincronización AWS Cloud en Tiempo Real</span>
          </div>

          <h1 className="mt-3 text-[26px] font-extrabold tracking-[-0.03em] text-white">
            TuFinanza
          </h1>
          <p className="mt-1 text-[13px] text-slate-400 leading-relaxed">
            Inicia sesión para sincronizar tus ingresos y gastos entre tu teléfono y tu laptop
          </p>
        </div>

        {error && (
          <div className="mt-5 rounded-2xl border border-rose-500/35 bg-rose-500/12 px-4 py-3 text-xs font-medium text-rose-200 text-center">
            {error}
          </div>
        )}

        <form onSubmit={handleSubmit} className="mt-6 space-y-4">
          <div>
            <label className="block text-xs font-semibold text-slate-300 mb-1.5 ml-1">
              Correo electrónico
            </label>
            <div className="relative">
              <Mail className="absolute left-3.5 top-1/2 -translate-y-1/2 h-4 w-4 text-slate-500" />
              <input
                type="email"
                required
                autoComplete="email"
                placeholder="fjrosash@gmail.com"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                className="w-full rounded-2xl ios-input py-3.5 pl-10 pr-4 text-[14px] font-medium text-white placeholder:text-slate-600"
              />
            </div>
          </div>

          <div>
            <label className="block text-xs font-semibold text-slate-300 mb-1.5 ml-1">
              Contraseña
            </label>
            <div className="relative">
              <Lock className="absolute left-3.5 top-1/2 -translate-y-1/2 h-4 w-4 text-slate-500" />
              <input
                type={showPassword ? 'text' : 'password'}
                required
                autoComplete="current-password"
                placeholder="••••••••••••"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                className="w-full rounded-2xl ios-input py-3.5 pl-10 pr-11 text-[14px] font-medium text-white placeholder:text-slate-600"
              />
              <button
                type="button"
                onClick={() => setShowPassword(!showPassword)}
                className="absolute right-3 top-1/2 -translate-y-1/2 rounded-xl p-1.5 text-slate-400 hover:text-white transition cursor-pointer"
                aria-label="Mostrar u ocultar contraseña"
              >
                {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
              </button>
            </div>
          </div>

          <label className="flex items-center gap-2.5 text-xs text-slate-400 cursor-pointer select-none pt-0.5 ml-1">
            <input
              type="checkbox"
              checked={remember}
              onChange={(e) => setRemember(e.target.checked)}
              className="h-4 w-4 rounded-md border-white/15 bg-white/5 text-emerald-500 focus:ring-emerald-500"
            />
            <span>Mantener sesión activa en este dispositivo</span>
          </label>

          <button
            type="submit"
            disabled={loading}
            className="ios-press mt-2 w-full flex items-center justify-center gap-2 rounded-2xl bg-gradient-to-b from-emerald-400 to-emerald-500 hover:from-emerald-300 hover:to-emerald-500 disabled:opacity-50 py-3.5 text-[14px] font-bold text-slate-950 shadow-lg shadow-emerald-500/25 cursor-pointer"
          >
            {loading ? (
              <>
                <Loader2 className="h-4 w-4 animate-spin" />
                <span>Conectando con AWS Cloud...</span>
              </>
            ) : (
              <>
                <span>Continuar</span>
                <ArrowRight className="h-4 w-4 stroke-[2.5]" />
              </>
            )}
          </button>
        </form>
      </div>
    </div>
  );
}
