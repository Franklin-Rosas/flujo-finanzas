import { GoogleGenAI } from '@google/genai';
import {
  CATEGORIES,
  type CurrencyCode,
  type ParsedMovementDraft,
  type PaymentMethod,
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
      enum: ['PEN', 'USD', 'MXN', 'COP', 'ARS', 'CLP', 'EUR'],
      description: 'Código ISO de la moneda detectada, o la moneda por defecto indicada.',
    },
    category: {
      type: 'string',
      enum: VALID_CATEGORIES,
      description: 'Categoría que mejor corresponde al movimiento.',
    },
    paymentMethod: {
      type: 'string',
      enum: ['YAPE', 'PLIN', 'EFECTIVO', 'TARJETA', 'TRANSFERENCIA'],
      description: 'Medio de pago o cobro detectado (YAPE, PLIN, EFECTIVO, TARJETA, TRANSFERENCIA).',
    },
    description: {
      type: 'string',
      description: 'Resumen breve y claro en español (ej. "Almuerzo ejecutivo", "Pago de sueldo", "Compra en supermercado").',
    },
    merchant: {
      type: 'string',
      description: 'Nombre del comercio, empresa o persona si aparece, o cadena vacía.',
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
    'Eres un asistente experto en finanzas personales en Perú y Latinoamérica.',
    `La fecha actual es ${today} y la moneda predeterminada del usuario es ${defaultCurrency} (Soles peruanos si es PEN).`,
    'Tu tarea es extraer con precisión un movimiento financiero (INCOME para ingresos, cobros, yapeos recibidos, sueldos, ventas o reembolsos; EXPENSE para gastos, pagos, yapeos enviados, compras o boletas/facturas).',
    `Categorías válidas para EXPENSE: ${expenseCats}.`,
    `Categorías válidas para INCOME: ${incomeCats}.`,
    'Si es una captura de Yape, Plin, transferencia bancaria o boleta electrónica SUNAT, extrae monto total, destinatario/comercio, fecha y método de pago (YAPE, PLIN, TRANSFERENCIA, TARJETA o EFECTIVO).',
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
  const validPm = ['YAPE', 'PLIN', 'EFECTIVO', 'TARJETA', 'TRANSFERENCIA'];
  const paymentMethod =
    typeof raw.paymentMethod === 'string' && validPm.includes(raw.paymentMethod)
      ? (raw.paymentMethod as PaymentMethod)
      : undefined;

  return {
    type,
    amount,
    currency: rawCurrency,
    category: matchedCat.id,
    paymentMethod,
    description: typeof raw.description === 'string' && raw.description.trim() ? raw.description.trim() : matchedCat.label,
    merchant: typeof raw.merchant === 'string' && raw.merchant.trim() ? raw.merchant.trim() : undefined,
    date: rawDate,
    usedAi,
  };
}

/**
 * Parser inteligente local en español (Perú / Latam) cuando no hay API Key de Gemini o no hay internet.
 */
export function parseTextLocally(text: string, defaultCurrency: CurrencyCode): ParsedMovementDraft {
  const clean = text.trim();
  const lower = clean.toLowerCase();

  const incomePatterns = /\b(cobr[eé]|recib[ií]|ingres[oó]|sueldo|salario|quincena|gratificaci[oó]n|me pagaron|me yapearon|me plinearon|me depositaron|me transfirieron|pago recibido|vend[ií]|venta|gan[eé]|bono|reembolso|regalo|honorarios|freelance)\b/i;
  const type: TransactionType = incomePatterns.test(lower) ? 'INCOME' : 'EXPENSE';

  // Detectar método de pago
  let paymentMethod: PaymentMethod | undefined;
  if (/yape|yape[eé]|yapearon/.test(lower)) paymentMethod = 'YAPE';
  else if (/plin|pline[eé]|plinearon/.test(lower)) paymentMethod = 'PLIN';
  else if (/tarjeta|cr[eé]dito|d[eé]bito|visa|mastercard/.test(lower)) paymentMethod = 'TARJETA';
  else if (/transferencia|banco|bcp|interbank|bbva|scotiabank|dep[oó]sito/.test(lower)) paymentMethod = 'TRANSFERENCIA';
  else if (/efectivo|cash/.test(lower)) paymentMethod = 'EFECTIVO';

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
  else if (/\b(d[oó]lares?|usd)\b|\$/i.test(clean)) currency = 'USD';
  else if (/\b(euros?|eur)\b|€/i.test(clean)) currency = 'EUR';
  else if (/\b(mxn|pesos mexicanos)\b/i.test(clean)) currency = 'MXN';
  else if (/\b(cop|pesos colombianos)\b/i.test(clean)) currency = 'COP';

  // Detectar categoría por palabras clave
  let category = type === 'INCOME' ? 'Otros Ingresos' : 'Otros Gastos';
  if (type === 'INCOME') {
    if (/sueldo|salario|quincena|n[oó]mina|gratificaci[oó]n/.test(lower)) category = 'Sueldo';
    else if (/freelance|proyecto|cliente|honorarios|chamba/.test(lower)) category = 'Freelance';
    else if (/vend[ií]|venta|pedido/.test(lower)) category = 'Ventas';
    else if (/inversi[oó]n|dividendo|intereses|plazo fijo/.test(lower)) category = 'Inversiones';
    else if (/reembolso|devoluci[oó]n/.test(lower)) category = 'Reembolso';
    else if (/regalo|propina/.test(lower)) category = 'Regalo';
  } else {
    if (/caf[eé]|almuerzo|cena|desayuno|comida|restaurante|pizza|hamburguesa|men[uú]|pollo|ceviche|chifa|bodega|pan/.test(lower)) category = 'Alimentación';
    else if (/uber|cabify|indrive|taxi|bus|metropolitano|corredor|combi|colectivo|metro|gasolina|grifo|peaje|pasaje|vuelo|transporte/.test(lower)) category = 'Transporte';
    else if (/super|supermercado|mercado|plaza vea|wong|metro|tottus|mass|vivanda|tambo|abarrotes|verduras|frutas/.test(lower)) category = 'Supermercado';
    else if (/alquiler|renta|hipoteca|depa|mantenimiento|arbitrios/.test(lower)) category = 'Vivienda';
    else if (/luz|agua|sedapal|enel|luz del sur|internet|celular|claro|movistar|entel|bitel|gas|electricidad/.test(lower)) category = 'Servicios';
    else if (/farmacia|inkafarma|mifarma|m[eé]dico|doctor|medicina|pastillas|consulta|salud|cl[ií]nica|dentista/.test(lower)) category = 'Salud';
    else if (/netflix|spotify|youtube|suscripci[oó]n|prime|icloud|chatgpt|gym|gimnasio|smartfit/.test(lower)) category = 'Suscripciones';
    else if (/cine|cineplanet|juego|bar|salida|concierto|fiesta|ocio|chelas/.test(lower)) category = 'Ocio';
    else if (/ropa|zapatos|zapatillas|compra|falabella|ripley|oechsle|amazon|tienda/.test(lower)) category = 'Compras';
  }

  const description = clean.replace(/\s+/g, ' ').slice(0, 90) || category;

  return {
    type,
    amount,
    currency,
    category,
    paymentMethod,
    description,
    date: todayIso(),
    confidenceNote: 'Interpretado al instante (agrega tu Gemini API Key en Ajustes para IA avanzada y lectura OCR de fotos).',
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
    throw new Error('Configura tu Gemini API Key en Ajustes para analizar notas de audio con IA (o usa el dictado en vivo).');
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
        text: 'Escucha esta nota de voz en español y extrae el ingreso o gasto mencionado (incluyendo medio de pago si menciona Yape, Plin, efectivo o tarjeta).',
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
    throw new Error('Ingresa tu Gemini API Key gratuita en Ajustes para leer capturas de Yape/Plin y boletas automáticamente.');
  }

  const ai = new GoogleGenAI({ apiKey });
  const interaction = await ai.interactions.create({
    model: GEMINI_MODEL,
    store: false,
    system_instruction: buildSystemInstruction(defaultCurrency),
    input: [
      {
        type: 'text',
        text: 'Analiza esta imagen (boleta, factura, ticket o captura de Yape / Plin / transferencia bancaria) y extrae monto total, tipo (EXPENSE o INCOME), comercio o destinatario, método de pago, categoría, descripción y fecha.',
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

/**
 * Comprime imágenes de cámara móvil (de ~10 MB a ~120 KB, máx 1280px JPEG)
 * para que Gemini 4 Hydrogen responda hasta 5x más rápido y Amazon S3 casi no consuma espacio.
 */
export function compressImageFile(
  file: Blob,
  maxDimension = 1280,
  quality = 0.82
): Promise<{ dataUrl: string; base64: string; mimeType: string }> {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      URL.revokeObjectURL(url);
      let { width, height } = img;
      if (width > maxDimension || height > maxDimension) {
        const ratio = Math.min(maxDimension / width, maxDimension / height);
        width = Math.round(width * ratio);
        height = Math.round(height * ratio);
      }
      const canvas = document.createElement('canvas');
      canvas.width = width;
      canvas.height = height;
      const ctx = canvas.getContext('2d');
      if (!ctx) {
        fileToDataUrlAndBase64(file).then(resolve).catch(reject);
        return;
      }
      ctx.drawImage(img, 0, 0, width, height);
      const dataUrl = canvas.toDataURL('image/jpeg', quality);
      const commaIdx = dataUrl.indexOf(',');
      const base64 = commaIdx >= 0 ? dataUrl.slice(commaIdx + 1) : '';
      resolve({
        dataUrl,
        base64,
        mimeType: 'image/jpeg',
      });
    };
    img.onerror = () => {
      URL.revokeObjectURL(url);
      fileToDataUrlAndBase64(file).then(resolve).catch(reject);
    };
    img.src = url;
  });
}
