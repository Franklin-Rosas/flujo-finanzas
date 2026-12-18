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
        // fallback Web Speech
      }
    }

    const SpeechRecognitionCtor =
      (window as unknown as Record<string, unknown>).SpeechRecognition ||
      (window as unknown as Record<string, unknown>).webkitSpeechRecognition;

    if (!SpeechRecognitionCtor) {
      setErrorMsg('Configura tu Gemini API Key en Ajustes para notas de voz con IA o escribe la frase.');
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
        confidenceNote: 'Comprobante comprimido y adjuntado. Activa tu clave Gemini en Ajustes para auto-lectura OCR.',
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
    <section className="ios-card p-5 sm:p-6">
      {/* Atajos de 1 toque estilo iOS Shortcuts */}
      {templates.length > 0 && (
        <div className="mb-4">
          <div className="flex items-center justify-between mb-2">
            <span className="text-[11px] font-semibold uppercase tracking-[0.1em] text-slate-400">
              Atajos de 1 toque
            </span>
            <button
              type="button"
              onClick={() => setManagingTemplates(!managingTemplates)}
              className="text-[11px] font-semibold text-emerald-400 hover:text-emerald-300 transition cursor-pointer"
            >
              {managingTemplates ? 'Listo' : 'Personalizar'}
            </button>
          </div>
          <div className="flex gap-2 overflow-x-auto no-scrollbar pb-1">
            {templates.map((tpl) => (
              <button
                key={tpl.id}
                type="button"
                disabled={savingQuick}
                onClick={() => handleFireTemplate(tpl)}
                className={`ios-press shrink-0 inline-flex items-center gap-1.5 rounded-2xl border px-3.5 py-2 text-[12px] font-semibold tabular-nums cursor-pointer ${
                  managingTemplates
                    ? 'border-rose-500/40 bg-rose-500/12 text-rose-200'
                    : tpl.type === 'INCOME'
                    ? 'border-emerald-400/30 bg-emerald-400/10 text-emerald-200 hover:bg-emerald-400/15'
                    : 'border-white/[0.08] bg-white/[0.04] text-slate-200 hover:bg-white/[0.08]'
                }`}
              >
                <span className="text-sm">{tpl.emoji}</span>
                <span>{tpl.label}</span>
                <span className="font-extrabold text-emerald-300 ml-0.5">
                  {currencySymbol}
                  {tpl.amount}
                </span>
                {managingTemplates && <Trash2 className="h-3.5 w-3.5 text-rose-400 ml-0.5" />}
              </button>
            ))}
          </div>
        </div>
      )}

      {/* UISegmentedControl iOS para los 3 métodos */}
      <div className="ios-segmented grid grid-cols-3 gap-1">
        <button
          type="button"
          onClick={() => {
            setActiveTab('QUICK');
            setErrorMsg(null);
          }}
          className={`ios-press flex items-center justify-center gap-1.5 rounded-xl py-2.5 px-2 text-xs font-bold cursor-pointer ${
            activeTab === 'QUICK'
              ? 'bg-white text-slate-950 shadow-md'
              : 'text-slate-400 hover:text-white'
          }`}
        >
          <Zap className="h-3.5 w-3.5 shrink-0" />
          <span>Rápido</span>
        </button>

        <button
          type="button"
          onClick={() => {
            setActiveTab('VOICE_TEXT');
            setErrorMsg(null);
          }}
          className={`ios-press flex items-center justify-center gap-1.5 rounded-xl py-2.5 px-2 text-xs font-bold cursor-pointer ${
            activeTab === 'VOICE_TEXT'
              ? 'bg-white text-slate-950 shadow-md'
              : 'text-slate-400 hover:text-white'
          }`}
        >
          <Mic className="h-3.5 w-3.5 shrink-0" />
          <span>Voz / IA</span>
        </button>

        <button
          type="button"
          onClick={() => {
            setActiveTab('RECEIPT');
            setErrorMsg(null);
          }}
          className={`ios-press flex items-center justify-center gap-1.5 rounded-xl py-2.5 px-2 text-xs font-bold cursor-pointer ${
            activeTab === 'RECEIPT'
              ? 'bg-white text-slate-950 shadow-md'
              : 'text-slate-400 hover:text-white'
          }`}
        >
          <Camera className="h-3.5 w-3.5 shrink-0" />
          <span>Boleta</span>
        </button>
      </div>

      {errorMsg && (
        <div className="mt-3.5 rounded-2xl border border-rose-500/35 bg-rose-500/12 px-4 py-2.5 text-xs font-medium text-rose-200">
          {errorMsg}
        </div>
      )}

      {/* MODO 1: ESTILO APPLE CASH */}
      {activeTab === 'QUICK' && (
        <form onSubmit={handleQuickSubmit} className="mt-5 space-y-4">
          {/* Switch Gasto / Ingreso */}
          <div className="grid grid-cols-2 gap-2.5">
            <button
              type="button"
              onClick={() => handleSwitchType('EXPENSE')}
              className={`ios-press rounded-2xl py-2.5 text-[13px] font-bold border cursor-pointer ${
                txType === 'EXPENSE'
                  ? 'bg-rose-500/18 border-rose-400/45 text-rose-200 shadow-sm'
                  : 'bg-white/[0.03] border-white/[0.06] text-slate-400 hover:text-white'
              }`}
            >
              − Gasto
            </button>
            <button
              type="button"
              onClick={() => handleSwitchType('INCOME')}
              className={`ios-press rounded-2xl py-2.5 text-[13px] font-bold border cursor-pointer ${
                txType === 'INCOME'
                  ? 'bg-emerald-500/18 border-emerald-400/45 text-emerald-200 shadow-sm'
                  : 'bg-white/[0.03] border-white/[0.06] text-slate-400 hover:text-white'
              }`}
            >
              + Ingreso
            </button>
          </div>

          {/* Display de monto grande estilo Apple Cash */}
          <div className="rounded-[24px] bg-black/35 border border-white/[0.07] p-4">
            <div className="flex items-center gap-2">
              <span
                className={`text-2xl font-extrabold ${
                  txType === 'INCOME' ? 'text-emerald-400' : 'text-rose-400'
                }`}
              >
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
                className="w-full bg-transparent text-[34px] leading-none font-extrabold tracking-[-0.03em] text-white placeholder:text-slate-700 focus:outline-none tabular-nums"
                required
              />
            </div>

            <div className="mt-3 pt-3 border-t border-white/[0.06] flex flex-wrap items-center justify-between gap-1.5">
              <div className="flex flex-wrap gap-1.5">
                {[5, 10, 20, 50, 100].map((preset) => (
                  <button
                    key={preset}
                    type="button"
                    onClick={() => addPresetAmount(preset)}
                    className="ios-press rounded-xl bg-white/[0.06] hover:bg-white/[0.12] px-2.5 py-1 text-xs font-semibold text-slate-200 tabular-nums cursor-pointer"
                  >
                    +{preset}
                  </button>
                ))}
                {amountInput && (
                  <button
                    type="button"
                    onClick={() => setAmountInput('')}
                    className="rounded-xl px-2 py-1 text-xs font-medium text-slate-500 hover:text-slate-300 cursor-pointer"
                  >
                    Borrar
                  </button>
                )}
              </div>

              <button
                type="button"
                onClick={handleSaveCurrentAsTemplate}
                className="ios-press inline-flex items-center gap-1 rounded-xl bg-emerald-400/10 hover:bg-emerald-400/18 px-2.5 py-1 text-[11px] font-semibold text-emerald-300 cursor-pointer"
              >
                <BookmarkPlus className="h-3.5 w-3.5" />
                <span>Atajo</span>
              </button>
            </div>
          </div>

          {/* Medios de pago */}
          <div>
            <p className="text-[11px] font-semibold uppercase tracking-[0.08em] text-slate-400 mb-2 ml-1">
              Medio de pago
            </p>
            <div className="grid grid-cols-5 gap-1.5">
              {PAYMENT_METHODS.map((pm) => {
                const active = paymentMethod === pm.id;
                return (
                  <button
                    key={pm.id}
                    type="button"
                    onClick={() => setPaymentMethod(pm.id)}
                    className={`ios-press flex flex-col sm:flex-row items-center justify-center gap-1 rounded-2xl border py-2 px-1 text-[11px] font-semibold cursor-pointer ${
                      active
                        ? pm.badgeClass
                        : 'border-white/[0.06] bg-white/[0.03] text-slate-400 hover:text-white'
                    }`}
                  >
                    <span>{pm.emoji}</span>
                    <span>{pm.label}</span>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Grilla de categorías con íconos Squircle */}
          <div>
            <p className="text-[11px] font-semibold uppercase tracking-[0.08em] text-slate-400 mb-2 ml-1">
              Categoría
            </p>
            <div className="grid grid-cols-3 sm:grid-cols-5 gap-2">
              {categoriesForType.map((cat) => {
                const active = selectedCategory === cat.id;
                return (
                  <button
                    key={cat.id}
                    type="button"
                    onClick={() => setSelectedCategory(cat.id)}
                    className={`ios-press flex flex-col items-center justify-center rounded-2xl border p-2.5 text-center cursor-pointer ${
                      active
                        ? 'border-emerald-400/60 bg-emerald-400/14 text-white shadow-sm'
                        : 'border-white/[0.06] bg-white/[0.025] text-slate-400 hover:bg-white/[0.06] hover:text-slate-200'
                    }`}
                  >
                    <span className="text-xl">{cat.emoji}</span>
                    <span className="mt-1 text-[11px] font-semibold leading-tight line-clamp-1">
                      {cat.label}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Nota y Fecha */}
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
            <input
              type="text"
              placeholder="Nota opcional (ej. Almuerzo)"
              value={noteInput}
              onChange={(e) => setNoteInput(e.target.value)}
              className="sm:col-span-2 rounded-2xl ios-input px-4 py-3 text-[13px] font-medium text-white placeholder:text-slate-500"
            />
            <input
              type="date"
              value={dateInput}
              onChange={(e) => setDateInput(e.target.value)}
              className="rounded-2xl ios-input px-3.5 py-3 text-[13px] font-medium text-slate-200 tabular-nums"
            />
          </div>

          <button
            type="submit"
            disabled={savingQuick}
            className={`ios-press w-full flex items-center justify-center gap-2 rounded-2xl py-3.5 text-[14px] font-bold shadow-lg cursor-pointer disabled:opacity-50 ${
              txType === 'INCOME'
                ? 'bg-gradient-to-b from-emerald-400 to-emerald-500 text-slate-950 shadow-emerald-500/25'
                : 'bg-gradient-to-b from-rose-500 to-rose-600 text-white shadow-rose-500/25'
            }`}
          >
            {savingQuick ? (
              <Loader2 className="h-4 w-4 animate-spin" />
            ) : (
              <Check className="h-4 w-4 stroke-[2.5]" />
            )}
            <span>
              Registrar {txType === 'INCOME' ? 'Ingreso' : 'Gasto'}
            </span>
          </button>
        </form>
      )}

      {/* MODO 2: TEXTO NATURAL O VOZ */}
      {activeTab === 'VOICE_TEXT' && (
        <div className="mt-5 space-y-4">
          <div className="flex items-center justify-between text-xs text-slate-400">
            <span>Escribe o dicta con naturalidad:</span>
            {!hasGeminiApiKey() && (
              <button
                type="button"
                onClick={onOpenSettings}
                className="text-emerald-400 hover:underline font-semibold cursor-pointer"
              >
                + Conectar Gemini IA
              </button>
            )}
          </div>

          <form onSubmit={handleAnalyzeText} className="space-y-3">
            <div className="relative">
              <textarea
                rows={3}
                value={naturalText}
                onChange={(e) => setNaturalText(e.target.value)}
                placeholder='Ej: "Me yapearon 180 de venta" o "Gasté 16.50 en almuerzo con Plin"'
                className="w-full rounded-2xl ios-input p-4 pr-14 text-[14px] text-white placeholder:text-slate-500 resize-none"
              />
              <button
                type="button"
                onClick={handleToggleVoice}
                title={isRecording ? 'Detener grabación' : 'Dictar por voz'}
                className={`ios-press absolute right-3 top-3 flex h-10 w-10 items-center justify-center rounded-2xl cursor-pointer ${
                  isRecording
                    ? 'bg-rose-500 text-white animate-pulse shadow-lg shadow-rose-500/40'
                    : 'bg-white/[0.08] text-emerald-400 hover:bg-white/[0.14]'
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
                  className="ios-press rounded-xl border border-white/[0.07] bg-white/[0.03] px-2.5 py-1.5 text-[11px] text-slate-300 hover:bg-white/[0.08] cursor-pointer"
                >
                  “{sample}”
                </button>
              ))}
            </div>

            <button
              type="submit"
              disabled={analyzingAi || !naturalText.trim()}
              className="ios-press w-full flex items-center justify-center gap-2 rounded-2xl bg-gradient-to-b from-emerald-400 to-emerald-500 disabled:opacity-40 py-3.5 text-[14px] font-bold text-slate-950 shadow-lg shadow-emerald-500/20 cursor-pointer"
            >
              {analyzingAi ? (
                <>
                  <Loader2 className="h-4 w-4 animate-spin" />
                  <span>Interpretando...</span>
                </>
              ) : (
                <>
                  <Sparkles className="h-4 w-4" />
                  <span>Interpretar con IA</span>
                </>
              )}
            </button>
          </form>
        </div>
      )}

      {/* MODO 3: ESCANEO DE BOLETAS / YAPE */}
      {activeTab === 'RECEIPT' && (
        <div className="mt-5 space-y-4">
          <input
            ref={fileInputRef}
            type="file"
            accept="image/*"
            onChange={handleFileSelected}
            className="hidden"
          />

          <div
            onClick={handleNativeOrWebCamera}
            className="ios-press group flex flex-col items-center justify-center rounded-[24px] border border-dashed border-white/15 hover:border-emerald-400/60 bg-white/[0.025] p-7 text-center cursor-pointer"
          >
            {analyzingAi ? (
              <div className="flex flex-col items-center py-3">
                <Loader2 className="h-9 w-9 text-emerald-400 animate-spin" />
                <p className="mt-3 text-sm font-bold text-white">
                  Leyendo comprobante con Gemini...
                </p>
                <p className="mt-1 text-xs text-slate-400">
                  Detectando monto en Soles, comercio, fecha y medio de pago
                </p>
              </div>
            ) : receiptPreview ? (
              <div className="flex flex-col items-center">
                <img
                  src={receiptPreview}
                  alt="Vista previa del comprobante"
                  className="max-h-48 rounded-2xl border border-white/10 object-contain shadow-lg"
                />
                <span className="mt-3 text-xs text-emerald-400 font-semibold group-hover:underline">
                  Toca para elegir otra imagen
                </span>
              </div>
            ) : (
              <>
                <div className="flex h-14 w-14 items-center justify-center rounded-2xl bg-emerald-400/15 text-emerald-400 group-hover:scale-105 transition">
                  <Upload className="h-7 w-7" />
                </div>
                <p className="mt-3.5 text-sm font-bold text-white">
                  Subir captura de Yape / Plin o foto de boleta
                </p>
                <p className="mt-1 text-xs text-slate-400 max-w-xs leading-relaxed">
                  Optimiza automáticamente la imagen y la respalda de forma privada en tu Amazon S3.
                </p>
              </>
            )}
          </div>

          {!hasGeminiApiKey() && (
            <div className="flex items-center justify-between rounded-2xl border border-amber-400/25 bg-amber-400/10 px-4 py-3 text-xs text-amber-200">
              <span>Conecta tu clave gratuita de Gemini para lectura automática OCR.</span>
              <button
                type="button"
                onClick={onOpenSettings}
                className="ios-press ml-2 shrink-0 rounded-xl bg-amber-400 px-3 py-1.5 font-bold text-slate-950 cursor-pointer"
              >
                Activar
              </button>
            </div>
          )}
        </div>
      )}

      {/* TARJETA DE CONFIRMACIÓN DE BORRADOR IA */}
      {draft && activeTab !== 'QUICK' && (
        <div className="mt-4 rounded-[24px] border border-emerald-400/35 bg-black/50 p-4 space-y-3 shadow-xl">
          <div className="flex items-center justify-between">
            <span className="inline-flex items-center gap-1.5 text-xs font-bold text-emerald-400">
              <Sparkles className="h-3.5 w-3.5" />
              {draft.usedAi ? 'Extraído con Gemini 4 Hydrogen' : 'Confirmar datos'}
            </span>
            <button
              type="button"
              onClick={() => setDraft(null)}
              className="text-xs font-medium text-slate-400 hover:text-white cursor-pointer"
            >
              Descartar
            </button>
          </div>

          {draft.confidenceNote && (
            <p className="text-[11px] text-slate-400">{draft.confidenceNote}</p>
          )}

          <div className="grid grid-cols-2 gap-2.5">
            <div>
              <label className="block text-[11px] font-medium text-slate-400 mb-1">Tipo</label>
              <select
                value={draft.type}
                onChange={(e) => {
                  const nextType = e.target.value as TransactionType;
                  const fallbackCat = nextType === 'INCOME' ? 'Sueldo' : 'Compras';
                  setDraft({ ...draft, type: nextType, category: fallbackCat });
                }}
                className="w-full rounded-xl ios-input px-3 py-2 text-xs font-semibold text-white"
              >
                <option value="EXPENSE" className="bg-slate-900">− Gasto</option>
                <option value="INCOME" className="bg-slate-900">+ Ingreso</option>
              </select>
            </div>

            <div>
              <label className="block text-[11px] font-medium text-slate-400 mb-1">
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
                className="w-full rounded-xl ios-input px-3 py-2 text-xs font-bold text-white tabular-nums"
              />
            </div>
          </div>

          <div className="grid grid-cols-3 gap-2">
            <div>
              <label className="block text-[11px] font-medium text-slate-400 mb-1">Categoría</label>
              <select
                value={draft.category}
                onChange={(e) => setDraft({ ...draft, category: e.target.value })}
                className="w-full rounded-xl ios-input px-2.5 py-2 text-xs text-white"
              >
                {CATEGORIES.filter((c) => c.type === draft.type).map((c) => (
                  <option key={c.id} value={c.id} className="bg-slate-900">
                    {c.emoji} {c.label}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-[11px] font-medium text-slate-400 mb-1">Medio</label>
              <select
                value={draft.paymentMethod || 'YAPE'}
                onChange={(e) =>
                  setDraft({ ...draft, paymentMethod: e.target.value as PaymentMethod })
                }
                className="w-full rounded-xl ios-input px-2.5 py-2 text-xs text-white"
              >
                {PAYMENT_METHODS.map((pm) => (
                  <option key={pm.id} value={pm.id} className="bg-slate-900">
                    {pm.emoji} {pm.label}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-[11px] font-medium text-slate-400 mb-1">Fecha</label>
              <input
                type="date"
                value={draft.date}
                onChange={(e) => setDraft({ ...draft, date: e.target.value })}
                className="w-full rounded-xl ios-input px-2.5 py-2 text-xs text-white tabular-nums"
              />
            </div>
          </div>

          <div>
            <label className="block text-[11px] font-medium text-slate-400 mb-1">Descripción</label>
            <input
              type="text"
              value={draft.description}
              onChange={(e) => setDraft({ ...draft, description: e.target.value })}
              className="w-full rounded-xl ios-input px-3 py-2 text-xs text-white"
            />
          </div>

          <button
            type="button"
            onClick={handleConfirmDraft}
            disabled={savingQuick}
            className="ios-press w-full flex items-center justify-center gap-2 rounded-xl bg-emerald-400 hover:bg-emerald-300 py-2.5 text-xs font-bold text-slate-950 cursor-pointer"
          >
            {savingQuick ? <Loader2 className="h-4 w-4 animate-spin" /> : <Check className="h-4 w-4 stroke-[2.5]" />}
            <span>Confirmar y Guardar</span>
          </button>
        </div>
      )}
    </section>
  );
}
