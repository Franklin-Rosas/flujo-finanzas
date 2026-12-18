import { useRef, useState } from 'react';
import { Camera as CapCamera, CameraResultType, CameraSource } from '@capacitor/camera';
import { Capacitor } from '@capacitor/core';
import {
  BookmarkPlus,
  Camera,
  Check,
  Loader2,
  Mic,
  Sparkles,
  Square,
  Trash2,
  Upload,
  Zap,
} from 'lucide-react';
import {
  CATEGORIES,
  CURRENCIES,
  DEFAULT_QUICK_TEMPLATES,
  PAYMENT_METHODS,
  type CaptureSource,
  type CurrencyCode,
  type ParsedMovementDraft,
  type PaymentMethod,
  type QuickTemplate,
  type TransactionType,
  getCategoryMeta,
  todayIso,
} from '../types/finance';
import {
  compressImageFile,
  extractFromNaturalText,
  extractFromReceiptImage,
  extractFromVoiceAudio,
  fileToDataUrlAndBase64,
  hasGeminiApiKey,
} from '../services/geminiExtractor';

const TEMPLATES_STORAGE_KEY = 'flujo_finanzas_quick_templates_v1';

interface QuickCapturePanelProps {
  currency: CurrencyCode;
  onAddMovement: (payload: {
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
  }) => Promise<void>;
  onOpenSettings: () => void;
}

type CaptureTab = 'QUICK' | 'VOICE_TEXT' | 'RECEIPT';

export function QuickCapturePanel({
  currency,
  onAddMovement,
  onOpenSettings,
}: QuickCapturePanelProps) {
  const [activeTab, setActiveTab] = useState<CaptureTab>('QUICK');

  // --- Plantillas 1-Toque ---
  const [templates, setTemplates] = useState<QuickTemplate[]>(() => {
    try {
      const raw = localStorage.getItem(TEMPLATES_STORAGE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw) as QuickTemplate[];
        if (Array.isArray(parsed) && parsed.length > 0) return parsed;
      }
    } catch {
      // ignore
    }
    return DEFAULT_QUICK_TEMPLATES;
  });
  const [managingTemplates, setManagingTemplates] = useState(false);

  // --- Estado Tab 1: Formulario Rápido ---
  const [txType, setTxType] = useState<TransactionType>('EXPENSE');
  const [amountInput, setAmountInput] = useState('');
  const [selectedCategory, setSelectedCategory] = useState('Alimentación');
  const [paymentMethod, setPaymentMethod] = useState<PaymentMethod>('YAPE');
  const [noteInput, setNoteInput] = useState('');
  const [dateInput, setDateInput] = useState(todayIso());
  const [savingQuick, setSavingQuick] = useState(false);

  // --- Estado Tab 2: Texto natural o Voz ---
  const [naturalText, setNaturalText] = useState('');
  const [isRecording, setIsRecording] = useState(false);
  const [recordingMode, setRecordingMode] = useState<'SPEECH' | 'AUDIO' | null>(null);
  const [analyzingAi, setAnalyzingAi] = useState(false);
  const [draft, setDraft] = useState<ParsedMovementDraft | null>(null);
  const [draftSource, setDraftSource] = useState<CaptureSource>('VOICE_TEXT');
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  // --- Estado Tab 3: Foto de Ticket / Captura Yape ---
  const [receiptPreview, setReceiptPreview] = useState<string | undefined>(undefined);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const speechRecRef = useRef<{ stop: () => void } | null>(null);
  const audioChunksRef = useRef<Blob[]>([]);

  const categoriesForType = CATEGORIES.filter((c) => c.type === txType);
  const currencySymbol = CURRENCIES.find((c) => c.code === currency)?.symbol || currency;

  function saveTemplatesList(next: QuickTemplate[]) {
    setTemplates(next);
    localStorage.setItem(TEMPLATES_STORAGE_KEY, JSON.stringify(next));
  }

  async function handleFireTemplate(tpl: QuickTemplate) {
    if (managingTemplates) {
      saveTemplatesList(templates.filter((t) => t.id !== tpl.id));
      return;
    }
    setSavingQuick(true);
    try {
      await onAddMovement({
        type: tpl.type,
        amount: tpl.amount,
        currency,
        category: tpl.category,
        description: tpl.label,
        paymentMethod: tpl.paymentMethod,
        date: todayIso(),
        source: 'QUICK_FORM',
      });
    } finally {
      setSavingQuick(false);
    }
  }

  function handleSaveCurrentAsTemplate() {
    const numeric = parseFloat(amountInput.replace(',', '.'));
    if (!Number.isFinite(numeric) || numeric <= 0) {
      setErrorMsg('Escribe primero un monto para guardarlo como botón rápido de 1 toque.');
      return;
    }
    setErrorMsg(null);
    const catMeta = getCategoryMeta(selectedCategory, txType);
    const newTpl: QuickTemplate = {
      id: `tpl-${Date.now()}`,
      label: noteInput.trim() || catMeta.label,
      emoji: catMeta.emoji,
      type: txType,
      amount: numeric,
      category: selectedCategory,
      paymentMethod,
    };
    saveTemplatesList([newTpl, ...templates].slice(0, 8));
  }

  function handleSwitchType(nextType: TransactionType) {
    setTxType(nextType);
    const firstCat = CATEGORIES.find((c) => c.type === nextType);
    if (firstCat) setSelectedCategory(firstCat.id);
  }

  function addPresetAmount(add: number) {
    const current = parseFloat(amountInput) || 0;
    setAmountInput(String(Math.round((current + add) * 100) / 100));
  }

  async function handleQuickSubmit(e: React.FormEvent) {
    e.preventDefault();
    const numeric = parseFloat(amountInput.replace(',', '.'));
    if (!Number.isFinite(numeric) || numeric <= 0) {
      setErrorMsg('Ingresa un monto válido mayor a 0.');
      return;
    }
    setErrorMsg(null);
    setSavingQuick(true);
    try {
      await onAddMovement({
        type: txType,
        amount: numeric,
        currency,
        category: selectedCategory,
        description: noteInput.trim() || selectedCategory,
        paymentMethod,
        date: dateInput || todayIso(),
        source: 'QUICK_FORM',
      });
      setAmountInput('');
      setNoteInput('');
    } finally {
      setSavingQuick(false);
    }
  }

  // --- Texto natural ---
  async function handleAnalyzeText(e?: React.FormEvent) {
    if (e) e.preventDefault();
    if (!naturalText.trim()) return;
    setErrorMsg(null);
    setAnalyzingAi(true);
    try {
      const parsed = await extractFromNaturalText(naturalText, currency);
      setDraft({
        ...parsed,
        paymentMethod: parsed.paymentMethod || paymentMethod,
      });
      setDraftSource('VOICE_TEXT');
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'No se pudo analizar el texto.');
    } finally {
      setAnalyzingAi(false);
    }
  }

  // --- Grabación de Voz ---
  async function handleToggleVoice() {
    setErrorMsg(null);

    if (isRecording) {
      if (recordingMode === 'AUDIO' && mediaRecorderRef.current) {
        mediaRecorderRef.current.stop();
      } else if (recordingMode === 'SPEECH' && speechRecRef.current) {
        speechRecRef.current.stop();
      }
      setIsRecording(false);
      return;
    }

    if (hasGeminiApiKey() && navigator.mediaDevices?.getUserMedia) {
      try {
        const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
        const recorder = new MediaRecorder(stream);
        audioChunksRef.current = [];

        recorder.ondataavailable = (ev) => {
          if (ev.data.size > 0) audioChunksRef.current.push(ev.data);
        };

        recorder.onstop = async () => {
          stream.getTracks().forEach((t) => t.stop());
          const audioBlob = new Blob(audioChunksRef.current, {
            type: recorder.mimeType || 'audio/webm',
          });
          if (audioBlob.size === 0) return;

          setAnalyzingAi(true);
          try {
            const { base64, mimeType } = await fileToDataUrlAndBase64(audioBlob);
            const parsed = await extractFromVoiceAudio(base64, mimeType, currency);
            setDraft({
              ...parsed,
              paymentMethod: parsed.paymentMethod || paymentMethod,
            });
            setDraftSource('VOICE_TEXT');
          } catch (err) {
            setErrorMsg(err instanceof Error ? err.message : 'Error procesando el audio con Gemini.');
          } finally {
            setAnalyzingAi(false);
          }
        };

        mediaRecorderRef.current = recorder;
        setRecordingMode('AUDIO');
        setIsRecording(true);
        recorder.start();
        return;
      } catch {
        // Fallback a Web Speech abajo
      }
    }

    const SpeechRecognitionCtor =
      (window as unknown as Record<string, unknown>).SpeechRecognition ||
      (window as unknown as Record<string, unknown>).webkitSpeechRecognition;

    if (!SpeechRecognitionCtor) {
      setErrorMsg('Tu navegador no soporta dictado directo. Configura tu Gemini API Key en Ajustes para notas de voz con IA o escribe la frase.');
      return;
    }

    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const recognition = new (SpeechRecognitionCtor as any)();
    recognition.lang = 'es-PE';
    recognition.interimResults = false;
    recognition.maxAlternatives = 1;

    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    recognition.onresult = async (event: any) => {
      const transcript = event.results?.[0]?.[0]?.transcript || '';
      if (transcript) {
        setNaturalText(transcript);
        setAnalyzingAi(true);
        try {
          const parsed = await extractFromNaturalText(transcript, currency);
          setDraft({
            ...parsed,
            paymentMethod: parsed.paymentMethod || paymentMethod,
          });
          setDraftSource('VOICE_TEXT');
        } finally {
          setAnalyzingAi(false);
        }
      }
    };

    recognition.onerror = () => {
      setIsRecording(false);
      setErrorMsg('No se pudo escuchar el micrófono. Verifica los permisos.');
    };

    recognition.onend = () => {
      setIsRecording(false);
    };

    speechRecRef.current = recognition;
    setRecordingMode('SPEECH');
    setIsRecording(true);
    recognition.start();
  }

  // --- Captura de Foto / Boleta / Yape comprimida ---
  async function processReceiptBase64(dataUrl: string, base64: string, mimeType: string) {
    setReceiptPreview(dataUrl);
    setErrorMsg(null);

    if (!hasGeminiApiKey()) {
      setDraft({
        type: 'EXPENSE',
        amount: 0,
        currency,
        category: 'Compras',
        paymentMethod,
        description: 'Comprobante adjunto',
        date: todayIso(),
        confidenceNote: 'Comprobante comprimido y adjuntado. Activa tu Gemini API Key en Ajustes para auto-leer el monto y comercio.',
        usedAi: false,
      });
      setDraftSource('RECEIPT_SCAN');
      return;
    }

    setAnalyzingAi(true);
    try {
      const parsed = await extractFromReceiptImage(base64, mimeType, currency);
      setDraft({
        ...parsed,
        paymentMethod: parsed.paymentMethod || paymentMethod,
      });
      setDraftSource('RECEIPT_SCAN');
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Error leyendo el comprobante con Gemini.');
    } finally {
      setAnalyzingAi(false);
    }
  }

  async function handleNativeOrWebCamera() {
    setErrorMsg(null);
    if (Capacitor.isNativePlatform()) {
      try {
        const photo = await CapCamera.getPhoto({
          quality: 78,
          width: 1280,
          allowEditing: false,
          resultType: CameraResultType.DataUrl,
          source: CameraSource.Prompt,
        });
        if (photo.dataUrl) {
          const commaIdx = photo.dataUrl.indexOf(',');
          const base64 = commaIdx >= 0 ? photo.dataUrl.slice(commaIdx + 1) : '';
          await processReceiptBase64(photo.dataUrl, base64, `image/${photo.format || 'jpeg'}`);
        }
        return;
      } catch {
        return;
      }
    }
    fileInputRef.current?.click();
  }

  async function handleFileSelected(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    const { dataUrl, base64, mimeType } = await compressImageFile(file, 1280, 0.82);
    await processReceiptBase64(dataUrl, base64, mimeType);
    e.target.value = '';
  }

  async function handleConfirmDraft() {
    if (!draft) return;
    if (!Number.isFinite(draft.amount) || draft.amount <= 0) {
      setErrorMsg('Verifica que el monto sea mayor a 0 antes de guardar.');
      return;
    }
    setErrorMsg(null);
    setSavingQuick(true);
    try {
      await onAddMovement({
        type: draft.type,
        amount: draft.amount,
        currency: draft.currency || currency,
        category: draft.category,
        description: draft.description,
        merchant: draft.merchant,
        paymentMethod: draft.paymentMethod || paymentMethod,
        date: draft.date || todayIso(),
        source: draftSource,
        receiptPreview: draftSource === 'RECEIPT_SCAN' ? receiptPreview : undefined,
      });
      setDraft(null);
      setNaturalText('');
      setReceiptPreview(undefined);
    } finally {
      setSavingQuick(false);
    }
  }

  return (
    <section className="rounded-3xl border border-slate-800/90 bg-slate-900/75 p-5 shadow-xl">
      {/* Barra de Favoritos de 1 Toque */}
      {templates.length > 0 && (
        <div className="mb-4">
          <div className="flex items-center justify-between mb-2">
            <span className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">
              ⚡ Subida en 1 toque
            </span>
            <button
              type="button"
              onClick={() => setManagingTemplates(!managingTemplates)}
              className="text-[11px] text-slate-400 hover:text-emerald-400 transition cursor-pointer"
            >
              {managingTemplates ? 'Listo' : 'Editar botones'}
            </button>
          </div>
          <div className="flex gap-1.5 overflow-x-auto pb-1">
            {templates.map((tpl) => (
              <button
                key={tpl.id}
                type="button"
                disabled={savingQuick}
                onClick={() => handleFireTemplate(tpl)}
                className={`group shrink-0 inline-flex items-center gap-1.5 rounded-xl border px-3 py-1.5 text-xs font-medium transition cursor-pointer ${
                  managingTemplates
                    ? 'border-rose-500/40 bg-rose-500/10 text-rose-200 hover:bg-rose-500/20'
                    : tpl.type === 'INCOME'
                    ? 'border-emerald-500/30 bg-emerald-500/10 text-emerald-200 hover:bg-emerald-500/20'
                    : 'border-slate-800 bg-slate-950/80 text-slate-200 hover:border-emerald-500/40 hover:bg-slate-800'
                }`}
              >
                <span>{tpl.emoji}</span>
                <span>{tpl.label}</span>
                <span className="font-bold text-emerald-400">
                  {currencySymbol}
                  {tpl.amount}
                </span>
                {managingTemplates && <Trash2 className="h-3 w-3 text-rose-400 ml-0.5" />}
              </button>
            ))}
          </div>
        </div>
      )}

      {/* Selector de los 3 modos de subida */}
      <div className="grid grid-cols-3 gap-1.5 rounded-2xl bg-slate-950/90 p-1.5 border border-slate-800/80">
        <button
          type="button"
          onClick={() => {
            setActiveTab('QUICK');
            setErrorMsg(null);
          }}
          className={`flex items-center justify-center gap-1.5 rounded-xl py-2.5 px-2 text-xs sm:text-sm font-semibold transition cursor-pointer ${
            activeTab === 'QUICK'
              ? 'bg-emerald-500 text-slate-950 shadow-md shadow-emerald-500/20'
              : 'text-slate-400 hover:text-slate-200'
          }`}
        >
          <Zap className="h-4 w-4 shrink-0" />
          <span>2 Toques</span>
        </button>

        <button
          type="button"
          onClick={() => {
            setActiveTab('VOICE_TEXT');
            setErrorMsg(null);
          }}
          className={`flex items-center justify-center gap-1.5 rounded-xl py-2.5 px-2 text-xs sm:text-sm font-semibold transition cursor-pointer ${
            activeTab === 'VOICE_TEXT'
              ? 'bg-emerald-500 text-slate-950 shadow-md shadow-emerald-500/20'
              : 'text-slate-400 hover:text-slate-200'
          }`}
        >
          <Mic className="h-4 w-4 shrink-0" />
          <span>Texto / Voz</span>
        </button>

        <button
          type="button"
          onClick={() => {
            setActiveTab('RECEIPT');
            setErrorMsg(null);
          }}
          className={`flex items-center justify-center gap-1.5 rounded-xl py-2.5 px-2 text-xs sm:text-sm font-semibold transition cursor-pointer ${
            activeTab === 'RECEIPT'
              ? 'bg-emerald-500 text-slate-950 shadow-md shadow-emerald-500/20'
              : 'text-slate-400 hover:text-slate-200'
          }`}
        >
          <Camera className="h-4 w-4 shrink-0" />
          <span>Boleta / Yape</span>
        </button>
      </div>

      {errorMsg && (
        <div className="mt-3 rounded-xl border border-rose-500/40 bg-rose-500/10 px-3.5 py-2.5 text-xs text-rose-300">
          {errorMsg}
        </div>
      )}

      {/* MODO 1: FORMULARIO ULTRA-RÁPIDO */}
      {activeTab === 'QUICK' && (
        <form onSubmit={handleQuickSubmit} className="mt-4 space-y-4">
          {/* Switch Gasto / Ingreso */}
          <div className="grid grid-cols-2 gap-2">
            <button
              type="button"
              onClick={() => handleSwitchType('EXPENSE')}
              className={`rounded-xl py-2.5 text-sm font-bold border transition cursor-pointer ${
                txType === 'EXPENSE'
                  ? 'bg-rose-500/20 border-rose-500/50 text-rose-300'
                  : 'bg-slate-950/60 border-slate-800 text-slate-400 hover:text-slate-200'
              }`}
            >
              − Gasto
            </button>
            <button
              type="button"
              onClick={() => handleSwitchType('INCOME')}
              className={`rounded-xl py-2.5 text-sm font-bold border transition cursor-pointer ${
                txType === 'INCOME'
                  ? 'bg-emerald-500/20 border-emerald-500/50 text-emerald-300'
                  : 'bg-slate-950/60 border-slate-800 text-slate-400 hover:text-slate-200'
              }`}
            >
              + Ingreso
            </button>
          </div>

          {/* Input grande de monto + chips rápidos */}
          <div>
            <div className="relative flex items-center">
              <span className="absolute left-4 text-lg font-bold text-emerald-400">
                {currencySymbol}
              </span>
              <input
                type="number"
                inputMode="decimal"
                step="0.01"
                min="0"
                placeholder="0.00"
                value={amountInput}
                onChange={(e) => setAmountInput(e.target.value)}
                className="w-full rounded-2xl border border-slate-800 bg-slate-950 py-3.5 pl-14 pr-4 text-2xl font-bold text-white placeholder:text-slate-600 focus:border-emerald-500 focus:outline-none"
                required
              />
            </div>
            <div className="mt-2 flex flex-wrap items-center justify-between gap-1.5">
              <div className="flex flex-wrap gap-1.5">
                {[5, 10, 20, 50, 100].map((preset) => (
                  <button
                    key={preset}
                    type="button"
                    onClick={() => addPresetAmount(preset)}
                    className="rounded-lg border border-slate-800 bg-slate-950/80 px-2.5 py-1 text-xs font-medium text-slate-300 hover:border-slate-700 hover:bg-slate-800 cursor-pointer"
                  >
                    +{preset}
                  </button>
                ))}
                {amountInput && (
                  <button
                    type="button"
                    onClick={() => setAmountInput('')}
                    className="rounded-lg px-2 py-1 text-xs text-slate-500 hover:text-slate-300 cursor-pointer"
                  >
                    Limpiar
                  </button>
                )}
              </div>

              <button
                type="button"
                onClick={handleSaveCurrentAsTemplate}
                title="Guardar como botón rápido de 1 toque"
                className="inline-flex items-center gap-1 rounded-lg px-2 py-1 text-[11px] font-medium text-emerald-400 hover:bg-emerald-500/10 transition cursor-pointer"
              >
                <BookmarkPlus className="h-3.5 w-3.5" />
                <span>Guardar favorito</span>
              </button>
            </div>
          </div>

          {/* Selector de Medio de Pago (Yape, Plin, Efectivo, Tarjeta, Banco) */}
          <div>
            <p className="text-xs font-medium text-slate-400 mb-2">Medio de pago / cobro</p>
            <div className="grid grid-cols-5 gap-1.5">
              {PAYMENT_METHODS.map((pm) => {
                const active = paymentMethod === pm.id;
                return (
                  <button
                    key={pm.id}
                    type="button"
                    onClick={() => setPaymentMethod(pm.id)}
                    className={`flex flex-col sm:flex-row items-center justify-center gap-1 rounded-xl border py-2 px-1.5 text-[11px] font-semibold transition cursor-pointer ${
                      active
                        ? pm.badgeClass
                        : 'border-slate-800 bg-slate-950/60 text-slate-400 hover:text-slate-200'
                    }`}
                  >
                    <span>{pm.emoji}</span>
                    <span>{pm.label}</span>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Grilla visual de categorías */}
          <div>
            <p className="text-xs font-medium text-slate-400 mb-2">Categoría</p>
            <div className="grid grid-cols-3 sm:grid-cols-5 gap-2">
              {categoriesForType.map((cat) => {
                const active = selectedCategory === cat.id;
                return (
                  <button
                    key={cat.id}
                    type="button"
                    onClick={() => setSelectedCategory(cat.id)}
                    className={`flex flex-col items-center justify-center rounded-xl border p-2 text-center transition cursor-pointer ${
                      active
                        ? 'border-emerald-500 bg-emerald-500/15 text-white shadow-sm'
                        : 'border-slate-800/90 bg-slate-950/60 text-slate-400 hover:border-slate-700 hover:text-slate-200'
                    }`}
                  >
                    <span className="text-lg">{cat.emoji}</span>
                    <span className="mt-1 text-[11px] font-medium leading-tight line-clamp-1">
                      {cat.label}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Nota opcional y Fecha */}
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
            <input
              type="text"
              placeholder="Detalle opcional (ej. Almuerzo ejecutivo)"
              value={noteInput}
              onChange={(e) => setNoteInput(e.target.value)}
              className="sm:col-span-2 rounded-xl border border-slate-800 bg-slate-950 px-3.5 py-2.5 text-sm text-white placeholder:text-slate-500 focus:border-emerald-500 focus:outline-none"
            />
            <input
              type="date"
              value={dateInput}
              onChange={(e) => setDateInput(e.target.value)}
              className="rounded-xl border border-slate-800 bg-slate-950 px-3 py-2.5 text-sm text-slate-200 focus:border-emerald-500 focus:outline-none"
            />
          </div>

          <button
            type="submit"
            disabled={savingQuick}
            className={`w-full flex items-center justify-center gap-2 rounded-2xl py-3.5 text-sm font-bold shadow-lg transition cursor-pointer disabled:opacity-50 ${
              txType === 'INCOME'
                ? 'bg-emerald-500 hover:bg-emerald-400 text-slate-950 shadow-emerald-500/20'
                : 'bg-rose-500 hover:bg-rose-400 text-white shadow-rose-500/20'
            }`}
          >
            {savingQuick ? (
              <Loader2 className="h-4 w-4 animate-spin" />
            ) : (
              <Check className="h-4 w-4" />
            )}
            <span>
              Guardar {txType === 'INCOME' ? 'Ingreso' : 'Gasto'}
            </span>
          </button>
        </form>
      )}

      {/* MODO 2: TEXTO NATURAL O VOZ */}
      {activeTab === 'VOICE_TEXT' && (
        <div className="mt-4 space-y-4">
          <div className="flex items-center justify-between text-xs text-slate-400">
            <span>Escribe o dicta como hablas normalmente:</span>
            {!hasGeminiApiKey() && (
              <button
                type="button"
                onClick={onOpenSettings}
                className="text-emerald-400 hover:underline font-medium cursor-pointer"
              >
                + Activar Gemini IA
              </button>
            )}
          </div>

          <form onSubmit={handleAnalyzeText} className="space-y-3">
            <div className="relative">
              <textarea
                rows={2}
                value={naturalText}
                onChange={(e) => setNaturalText(e.target.value)}
                placeholder='Ej: "Me yapearon 180 de venta" o "Gasté 16.50 en almuerzo con Plin"'
                className="w-full rounded-2xl border border-slate-800 bg-slate-950 p-3.5 pr-14 text-sm text-white placeholder:text-slate-500 focus:border-emerald-500 focus:outline-none resize-none"
              />
              <button
                type="button"
                onClick={handleToggleVoice}
                title={isRecording ? 'Detener grabación' : 'Dictar por voz'}
                className={`absolute right-3 top-3 flex h-10 w-10 items-center justify-center rounded-xl transition cursor-pointer ${
                  isRecording
                    ? 'bg-rose-500 text-white animate-pulse shadow-lg shadow-rose-500/40'
                    : 'bg-slate-800 text-emerald-400 hover:bg-slate-700'
                }`}
              >
                {isRecording ? <Square className="h-4 w-4" /> : <Mic className="h-5 w-5" />}
              </button>
            </div>

            <div className="flex flex-wrap gap-1.5">
              {[
                'Cobré 2500 de sueldo',
                'Yapeé 15.50 en almuerzo',
                'Me plinearon 180 de venta',
                'Gasté 45 en Plaza Vea con tarjeta',
              ].map((sample) => (
                <button
                  key={sample}
                  type="button"
                  onClick={() => setNaturalText(sample)}
                  className="rounded-lg border border-slate-800 bg-slate-950/70 px-2.5 py-1 text-[11px] text-slate-400 hover:border-slate-700 hover:text-slate-200 cursor-pointer"
                >
                  “{sample}”
                </button>
              ))}
            </div>

            <button
              type="submit"
              disabled={analyzingAi || !naturalText.trim()}
              className="w-full flex items-center justify-center gap-2 rounded-2xl bg-emerald-500 hover:bg-emerald-400 disabled:opacity-50 py-3 text-sm font-bold text-slate-950 transition cursor-pointer"
            >
              {analyzingAi ? (
                <>
                  <Loader2 className="h-4 w-4 animate-spin" />
                  <span>Analizando movimiento...</span>
                </>
              ) : (
                <>
                  <Sparkles className="h-4 w-4" />
                  <span>Interpretar Movimiento</span>
                </>
              )}
            </button>
          </form>
        </div>
      )}

      {/* MODO 3: ESCANEO DE BOLETAS / CAPTURAS DE YAPE Y PLIN */}
      {activeTab === 'RECEIPT' && (
        <div className="mt-4 space-y-4">
          <input
            ref={fileInputRef}
            type="file"
            accept="image/*"
            onChange={handleFileSelected}
            className="hidden"
          />

          <div
            onClick={handleNativeOrWebCamera}
            className="group flex flex-col items-center justify-center rounded-2xl border-2 border-dashed border-slate-700 hover:border-emerald-500/70 bg-slate-950/60 p-6 text-center transition cursor-pointer"
          >
            {analyzingAi ? (
              <div className="flex flex-col items-center py-3">
                <Loader2 className="h-9 w-9 text-emerald-400 animate-spin" />
                <p className="mt-3 text-sm font-semibold text-white">
                  Gemini está leyendo tu comprobante...
                </p>
                <p className="mt-1 text-xs text-slate-400">
                  Extrayendo monto en Soles, comercio, medio de pago y fecha
                </p>
              </div>
            ) : receiptPreview ? (
              <div className="flex flex-col items-center">
                <img
                  src={receiptPreview}
                  alt="Vista previa del comprobante"
                  className="max-h-44 rounded-xl border border-slate-800 object-contain shadow-md"
                />
                <span className="mt-2.5 text-xs text-emerald-400 font-medium group-hover:underline">
                  Toca para elegir otra captura o foto
                </span>
              </div>
            ) : (
              <>
                <div className="flex h-14 w-14 items-center justify-center rounded-2xl bg-emerald-500/15 text-emerald-400 group-hover:scale-105 transition">
                  <Upload className="h-7 w-7" />
                </div>
                <p className="mt-3 text-sm font-semibold text-white">
                  Subir captura de Yape / Plin o foto de boleta
                </p>
                <p className="mt-1 text-xs text-slate-400 max-w-xs">
                  Comprime la imagen automáticamente para ahorrar datos y guardarla en tu Amazon S3 privado.
                </p>
              </>
            )}
          </div>

          {!hasGeminiApiKey() && (
            <div className="flex items-center justify-between rounded-xl border border-amber-500/30 bg-amber-500/10 px-3.5 py-2.5 text-xs text-amber-200">
              <span>Activa tu clave gratuita de Gemini para lectura automática de boletas y Yape.</span>
              <button
                type="button"
                onClick={onOpenSettings}
                className="ml-2 shrink-0 rounded-lg bg-amber-400 px-2.5 py-1 font-bold text-slate-950 hover:bg-amber-300 cursor-pointer"
              >
                Configurar
              </button>
            </div>
          )}
        </div>
      )}

      {/* TARJETA DE CONFIRMACIÓN RÁPIDA PARA TEXTO/VOZ Y BOLETAS */}
      {draft && activeTab !== 'QUICK' && (
        <div className="mt-4 rounded-2xl border border-emerald-500/40 bg-slate-950/95 p-4 space-y-3 shadow-lg">
          <div className="flex items-center justify-between">
            <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-emerald-400">
              <Sparkles className="h-3.5 w-3.5" />
              {draft.usedAi ? 'Extraído con Gemini 4 Hydrogen' : 'Vista previa editable'}
            </span>
            <button
              type="button"
              onClick={() => setDraft(null)}
              className="text-xs text-slate-400 hover:text-white cursor-pointer"
            >
              Descartar
            </button>
          </div>

          {draft.confidenceNote && (
            <p className="text-[11px] text-slate-400">{draft.confidenceNote}</p>
          )}

          <div className="grid grid-cols-2 gap-2.5">
            <div>
              <label className="block text-[11px] text-slate-400 mb-1">Tipo</label>
              <select
                value={draft.type}
                onChange={(e) => {
                  const nextType = e.target.value as TransactionType;
                  const fallbackCat = nextType === 'INCOME' ? 'Sueldo' : 'Compras';
                  setDraft({ ...draft, type: nextType, category: fallbackCat });
                }}
                className="w-full rounded-xl border border-slate-800 bg-slate-900 px-3 py-2 text-xs font-semibold text-white"
              >
                <option value="EXPENSE">− Gasto</option>
                <option value="INCOME">+ Ingreso</option>
              </select>
            </div>

            <div>
              <label className="block text-[11px] text-slate-400 mb-1">
                Monto ({draft.currency || currency})
              </label>
              <input
                type="number"
                step="0.01"
                value={draft.amount || ''}
                onChange={(e) =>
                  setDraft({ ...draft, amount: parseFloat(e.target.value) || 0 })
                }
                placeholder="0.00"
                className="w-full rounded-xl border border-slate-800 bg-slate-900 px-3 py-2 text-xs font-bold text-white"
              />
            </div>
          </div>

          <div className="grid grid-cols-3 gap-2">
            <div>
              <label className="block text-[11px] text-slate-400 mb-1">Categoría</label>
              <select
                value={draft.category}
                onChange={(e) => setDraft({ ...draft, category: e.target.value })}
                className="w-full rounded-xl border border-slate-800 bg-slate-900 px-2.5 py-2 text-xs text-white"
              >
                {CATEGORIES.filter((c) => c.type === draft.type).map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.emoji} {c.label}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-[11px] text-slate-400 mb-1">Medio</label>
              <select
                value={draft.paymentMethod || 'YAPE'}
                onChange={(e) =>
                  setDraft({ ...draft, paymentMethod: e.target.value as PaymentMethod })
                }
                className="w-full rounded-xl border border-slate-800 bg-slate-900 px-2.5 py-2 text-xs text-white"
              >
                {PAYMENT_METHODS.map((pm) => (
                  <option key={pm.id} value={pm.id}>
                    {pm.emoji} {pm.label}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-[11px] text-slate-400 mb-1">Fecha</label>
              <input
                type="date"
                value={draft.date}
                onChange={(e) => setDraft({ ...draft, date: e.target.value })}
                className="w-full rounded-xl border border-slate-800 bg-slate-900 px-2.5 py-2 text-xs text-white"
              />
            </div>
          </div>

          <div>
            <label className="block text-[11px] text-slate-400 mb-1">Descripción / Comercio</label>
            <input
              type="text"
              value={draft.description}
              onChange={(e) => setDraft({ ...draft, description: e.target.value })}
              className="w-full rounded-xl border border-slate-800 bg-slate-900 px-3 py-2 text-xs text-white"
            />
          </div>

          <button
            type="button"
            onClick={handleConfirmDraft}
            disabled={savingQuick}
            className="w-full flex items-center justify-center gap-2 rounded-xl bg-emerald-500 hover:bg-emerald-400 py-2.5 text-xs font-bold text-slate-950 transition cursor-pointer"
          >
            {savingQuick ? <Loader2 className="h-4 w-4 animate-spin" /> : <Check className="h-4 w-4" />}
            <span>Confirmar y Guardar</span>
          </button>
        </div>
      )}
    </section>
  );
}
