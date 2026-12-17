import { GoogleGenAI } from '@google/genai';
import {
  CATEGORIES,
  type CurrencyCode,
  type ParsedMovementDraft,
  type TransactionType,
  todayIso,
} from '../types/finance';

const GEMINI_KEY_STORAGE = 'flujo_finanzas_gemini_api_key_v1';
const GEMINI_MODEL = 'gemini-4-hydrogen';

export function getGeminiApiKey(): string {
  const stored = localStorage.getItem(GEMINI_KEY_STORAGE)?.trim();
  if (stored) return stored;
  const envKey = (import.meta.env.VITE_GEMINI_API_KEY as string | undefined)?.trim();
  return envKey || '';
}

export function setGeminiApiKey(key: string): void {
  const clean = key.trim();
  if (clean) {
    localStorage.setItem(GEMINI_KEY_STORAGE, clean);
  } else {
    localStorage.removeItem(GEMINI_KEY_STORAGE);
  }
}

export function hasGeminiApiKey(): boolean {
  return getGeminiApiKey().length > 10;
}

const VALID_CATEGORIES = CATEGORIES.map((c) => c.id);

const MOVEMENT_JSON_SCHEMA = {
  type: 'object',
  description: 'Movimiento financiero extraído desde texto, voz o foto de recibo',
  properties: {
    type: {
      type: 'string',
      enum: ['INCOME', 'EXPENSE'],
      description: 'INCOME si el usuario recibió/cobró dinero, EXPENSE si gastó/pagó/compró o es una factura de compra.',
    },
    amount: {
      type: 'number',
      description: 'Monto total numérico positivo del ingreso o gasto.',
    },
    currency: {
      type: 'string',
      enum: ['USD', 'PEN', 'MXN', 'COP', 'ARS', 'CLP', 'EUR'],
      description: 'Código ISO de la moneda detectada, o la moneda por defecto indicada.',
    },
    category: {
      type: 'string',
      enum: VALID_CATEGORIES,
      description: 'Categoría que mejor corresponde al movimiento.',
    },
    description: {
      type: 'string',
      description: 'Resumen breve y claro en español (ej. "Café y sándwich", "Pago de sueldo", "Compra en supermercado").',
    },
    merchant: {
      type: 'string',
      description: 'Nombre del comercio, empresa o pagador si aparece, o cadena vacía.',
    },
    date: {
      type: 'string',
      description: 'Fecha del movimiento en formato YYYY-MM-DD.',
    },
  },
  required: ['type', 'amount', 'category', 'description', 'date'],
};

function buildSystemInstruction(defaultCurrency: CurrencyCode): string {
  const today = todayIso();
  const expenseCats = CATEGORIES.filter((c) => c.type === 'EXPENSE').map((c) => c.id).join(', ');
  const incomeCats = CATEGORIES.filter((c) => c.type === 'INCOME').map((c) => c.id).join(', ');

  return [
    'Eres un asistente experto en finanzas personales en español.',
    `La fecha actual es ${today} y la moneda predeterminada del usuario es ${defaultCurrency}.`,
    'Tu tarea es extraer con precisión un movimiento financiero (INCOME para ingresos, cobros, sueldos, ventas o reembolsos; EXPENSE para gastos, pagos, compras o tickets).',
    `Categorías válidas para EXPENSE: ${expenseCats}.`,
    `Categorías válidas para INCOME: ${incomeCats}.`,
    'Si es un ticket o factura con varios productos, toma el TOTAL final a pagar.',
    'Si no se menciona fecha explícita, usa la fecha actual.',
    `Si no se menciona moneda explícita, usa ${defaultCurrency}.`,
  ].join(' ');
}

function normalizeDraft(raw: Record<string, unknown>, defaultCurrency: CurrencyCode, usedAi: boolean): ParsedMovementDraft {
  const type: TransactionType = raw.type === 'INCOME' ? 'INCOME' : 'EXPENSE';
  const amountNum = Number(raw.amount);
  const amount = Number.isFinite(amountNum) && amountNum > 0 ? Math.round(amountNum * 100) / 100 : 0;

  const rawCat = typeof raw.category === 'string' ? raw.category : '';
  const validForType = CATEGORIES.filter((c) => c.type === type);
  const matchedCat =
    validForType.find((c) => c.id.toLowerCase() === rawCat.toLowerCase()) ||
    (type === 'INCOME'
      ? CATEGORIES.find((c) => c.id === 'Otros Ingresos')!
      : CATEGORIES.find((c) => c.id === 'Otros Gastos')!);

  const rawDate = typeof raw.date === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(raw.date) ? raw.date : todayIso();
  const rawCurrency = typeof raw.currency === 'string' ? (raw.currency as CurrencyCode) : defaultCurrency;

  return {
    type,
    amount,
    currency: rawCurrency,
    category: matchedCat.id,
    description: typeof raw.description === 'string' && raw.description.trim() ? raw.description.trim() : matchedCat.label,
    merchant: typeof raw.merchant === 'string' && raw.merchant.trim() ? raw.merchant.trim() : undefined,
    date: rawDate,
    usedAi,
  };
}

/**
 * Parser inteligente local en español para cuando aún no hay API Key de Gemini o no hay internet.
 */
export function parseTextLocally(text: string, defaultCurrency: CurrencyCode): ParsedMovementDraft {
  const clean = text.trim();
  const lower = clean.toLowerCase();

  const incomePatterns = /\b(cobr[eé]|recib[ií]|ingres[oó]|sueldo|salario|quincena|me pagaron|me yapearon|me plinearon|pago recibido|vend[ií]|venta|gan[eé]|bono|reembolso|regalo|honorarios|freelance)\b/i;
  const type: TransactionType = incomePatterns.test(lower) ? 'INCOME' : 'EXPENSE';

  // Extraer monto (soporta 1,250.50 o 15.50 o 15,50)
  const numMatch = clean.match(/(\d{1,3}(?:[.,]\d{3})+|\d+)(?:[.,](\d{1,2}))?/);
  let amount = 0;
  if (numMatch) {
    const rawNum = numMatch[0].replace(/,(?=\d{3}\b)/g, '').replace(',', '.');
    const parsed = parseFloat(rawNum);
    if (Number.isFinite(parsed)) amount = parsed;
  }

  // Detectar moneda opcional
  let currency: CurrencyCode = defaultCurrency;
  if (/\b(soles|pen)\b|s\//i.test(clean)) currency = 'PEN';
  else if (/\b(euros?|eur)\b|€/i.test(clean)) currency = 'EUR';
  else if (/\b(d[oó]lares?|usd)\b/i.test(clean)) currency = 'USD';
  else if (/\b(mxn|pesos mexicanos)\b/i.test(clean)) currency = 'MXN';
  else if (/\b(cop|pesos colombianos)\b/i.test(clean)) currency = 'COP';

  // Detectar categoría por palabras clave
  let category = type === 'INCOME' ? 'Otros Ingresos' : 'Otros Gastos';
  if (type === 'INCOME') {
    if (/sueldo|salario|quincena|n[oó]mina/.test(lower)) category = 'Sueldo';
    else if (/freelance|proyecto|cliente|honorarios/.test(lower)) category = 'Freelance';
    else if (/vend[ií]|venta/.test(lower)) category = 'Ventas';
    else if (/inversi[oó]n|dividendo|intereses/.test(lower)) category = 'Inversiones';
    else if (/reembolso|devoluci[oó]n/.test(lower)) category = 'Reembolso';
    else if (/regalo/.test(lower)) category = 'Regalo';
  } else {
    if (/caf[eé]|almuerzo|cena|desayuno|comida|restaurante|pizza|hamburguesa|men[uú]|pollo/.test(lower)) category = 'Alimentación';
    else if (/uber|taxi|bus|metro|gasolina|combustible|peaje|pasaje|vuelo|transporte/.test(lower)) category = 'Transporte';
    else if (/super|supermercado|mercado|abarrotes|verduras|frutas/.test(lower)) category = 'Supermercado';
    else if (/alquiler|renta|hipoteca|depa|mantenimiento/.test(lower)) category = 'Vivienda';
    else if (/luz|agua|internet|celular|gas|electricidad|tel[eé]fono/.test(lower)) category = 'Servicios';
    else if (/farmacia|m[eé]dico|doctor|medicina|consulta|salud|dentista/.test(lower)) category = 'Salud';
    else if (/netflix|spotify|youtube|suscripci[oó]n|prime|icloud|gym|gimnasio/.test(lower)) category = 'Suscripciones';
    else if (/cine|juego|bar|salida|concierto|fiesta|ocio/.test(lower)) category = 'Ocio';
    else if (/ropa|zapatos|compra|amazon|tienda|regalo/.test(lower)) category = 'Compras';
  }

  // Limpiar descripción
  const description = clean.replace(/\s+/g, ' ').slice(0, 90) || category;

  return {
    type,
    amount,
    currency,
    category,
    description,
    date: todayIso(),
    confidenceNote: 'Interpretado con motor local rápido (agrega tu Gemini API Key en Ajustes para IA completa).',
    usedAi: false,
  };
}

export async function extractFromNaturalText(
  text: string,
  defaultCurrency: CurrencyCode
): Promise<ParsedMovementDraft> {
  const apiKey = getGeminiApiKey();
  if (!apiKey) {
    return parseTextLocally(text, defaultCurrency);
  }

  const ai = new GoogleGenAI({ apiKey });
  const interaction = await ai.interactions.create({
    model: GEMINI_MODEL,
    store: false,
    system_instruction: buildSystemInstruction(defaultCurrency),
    input: [{ type: 'text', text }],
    response_format: {
      type: 'text',
      mime_type: 'application/json',
      schema: MOVEMENT_JSON_SCHEMA,
    },
  });

  const jsonText = interaction.output_text || '{}';
  const parsed = JSON.parse(jsonText) as Record<string, unknown>;
  return normalizeDraft(parsed, defaultCurrency, true);
}

export async function extractFromVoiceAudio(
  base64Audio: string,
  mimeType: string,
  defaultCurrency: CurrencyCode
): Promise<ParsedMovementDraft> {
  const apiKey = getGeminiApiKey();
  if (!apiKey) {
    throw new Error('Configura tu Gemini API Key en Ajustes para analizar grabaciones de audio con IA (o usa el botón de dictado en vivo).');
  }

  const cleanMime = mimeType.split(';')[0] || 'audio/webm';
  const ai = new GoogleGenAI({ apiKey });
  const interaction = await ai.interactions.create({
    model: GEMINI_MODEL,
    store: false,
    system_instruction: buildSystemInstruction(defaultCurrency),
    input: [
      {
        type: 'text',
        text: 'Escucha esta nota de voz en español y extrae el ingreso o gasto mencionado.',
      },
      {
        type: 'audio',
        data: base64Audio,
        mime_type: cleanMime,
      },
    ],
    response_format: {
      type: 'text',
      mime_type: 'application/json',
      schema: MOVEMENT_JSON_SCHEMA,
    },
  });

  const jsonText = interaction.output_text || '{}';
  const parsed = JSON.parse(jsonText) as Record<string, unknown>;
  return normalizeDraft(parsed, defaultCurrency, true);
}

export async function extractFromReceiptImage(
  base64Image: string,
  mimeType: string,
  defaultCurrency: CurrencyCode
): Promise<ParsedMovementDraft> {
  const apiKey = getGeminiApiKey();
  if (!apiKey) {
    throw new Error('Ingresa tu Gemini API Key gratuita en Ajustes para escanear fotos de tickets y facturas automáticamente.');
  }

  const ai = new GoogleGenAI({ apiKey });
  const interaction = await ai.interactions.create({
    model: GEMINI_MODEL,
    store: false,
    system_instruction: buildSystemInstruction(defaultCurrency),
    input: [
      {
        type: 'text',
        text: 'Analiza esta imagen de recibo, boleta, ticket o comprobante de pago/transferencia y extrae monto total, tipo (EXPENSE o INCOME), comercio, categoría, descripción y fecha.',
      },
      {
        type: 'image',
        data: base64Image,
        mime_type: mimeType || 'image/jpeg',
      },
    ],
    response_format: {
      type: 'text',
      mime_type: 'application/json',
      schema: MOVEMENT_JSON_SCHEMA,
    },
  });

  const jsonText = interaction.output_text || '{}';
  const parsed = JSON.parse(jsonText) as Record<string, unknown>;
  return normalizeDraft(parsed, defaultCurrency, true);
}

export function fileToDataUrlAndBase64(file: Blob): Promise<{ dataUrl: string; base64: string; mimeType: string }> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const dataUrl = String(reader.result || '');
      const commaIdx = dataUrl.indexOf(',');
      const base64 = commaIdx >= 0 ? dataUrl.slice(commaIdx + 1) : '';
      resolve({
        dataUrl,
        base64,
        mimeType: file.type || 'image/jpeg',
      });
    };
    reader.onerror = () => reject(new Error('No se pudo leer el archivo.'));
    reader.readAsDataURL(file);
  });
}
