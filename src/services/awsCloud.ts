import { Amplify } from 'aws-amplify';
import {
  signIn,
  signUp,
  confirmSignUp,
  signOut,
  getCurrentUser,
  fetchAuthSession,
} from 'aws-amplify/auth';
import { generateClient } from 'aws-amplify/data';
import { uploadData, getUrl } from 'aws-amplify/storage';
import type { Schema } from '../../amplify/data/resource';
import bundledOutputs from '../amplify_outputs.json';
import type { CurrencyCode, PaymentMethod, RecurrenceType, TransactionItem } from '../types/finance';

const LOCAL_TX_KEY = 'flujo_finanzas_transactions_v1';
const CUSTOM_AWS_CONFIG_KEY = 'flujo_finanzas_aws_outputs_v1';

let isAmplifyConfigured = false;

export interface AwsStatus {
  configured: boolean;
  authenticated: boolean;
  userEmail?: string;
  userId?: string;
}

/**
 * Codifica y decodifica metadatos de método de pago y programación futura dentro del campo `merchant`
 * de DynamoDB (ej. "[PLAN:MONTHLY] [PM:YAPE] Alquiler") para 100% compatibilidad inmediata con la
 * tabla Transaction desplegada en AWS us-east-2 sin romper registros existentes.
 */
function encodeMerchantMetadata(
  merchant?: string,
  paymentMethod?: PaymentMethod,
  isScheduled?: boolean,
  recurrence?: RecurrenceType
): string | undefined {
  const cleanMerchant = (merchant || '')
    .replace(/^\[PLAN:(ONCE|WEEKLY|BIWEEKLY|MONTHLY)\]\s*/, '')
    .replace(/^\[PM:[A-Z]+\]\s*/, '')
    .trim();

  const parts: string[] = [];
  if (isScheduled) {
    parts.push(`[PLAN:${recurrence || 'ONCE'}]`);
  }
  if (paymentMethod) {
    parts.push(`[PM:${paymentMethod}]`);
  }
  if (cleanMerchant) {
    parts.push(cleanMerchant);
  }
  return parts.length > 0 ? parts.join(' ') : undefined;
}

function decodeMerchantMetadata(rawMerchant?: string | null): {
  merchant?: string;
  paymentMethod?: PaymentMethod;
  isScheduled?: boolean;
  recurrence?: RecurrenceType;
} {
  if (!rawMerchant) return {};
  let rest = rawMerchant.trim();
  let isScheduled: boolean | undefined;
  let recurrence: RecurrenceType | undefined;
  let paymentMethod: PaymentMethod | undefined;

  const planMatch = rest.match(/^\[PLAN:(ONCE|WEEKLY|BIWEEKLY|MONTHLY)\]\s*(.*)$/);
  if (planMatch) {
    isScheduled = true;
    recurrence = planMatch[1] as RecurrenceType;
    rest = planMatch[2].trim();
  }

  const pmMatch = rest.match(/^\[PM:(YAPE|PLIN|EFECTIVO|TARJETA|TRANSFERENCIA)\]\s*(.*)$/);
  if (pmMatch) {
    paymentMethod = pmMatch[1] as PaymentMethod;
    rest = pmMatch[2].trim();
  }

  return {
    merchant: rest || undefined,
    paymentMethod,
    isScheduled,
    recurrence,
  };
}

function getEffectiveOutputs(): Record<string, unknown> | null {
  try {
    const customRaw = localStorage.getItem(CUSTOM_AWS_CONFIG_KEY);
    if (customRaw) {
      const parsed = JSON.parse(customRaw);
      if (parsed && !parsed._stub && (parsed.auth || parsed.data)) {
        return parsed;
      }
    }
  } catch {
    // ignore malformed local config
  }

  const bundled = bundledOutputs as Record<string, unknown>;
  if (bundled && !bundled._stub && (bundled.auth || bundled.data)) {
    return bundled;
  }
  return null;
}

export function initAwsAmplify(): boolean {
  const outputs = getEffectiveOutputs();
  if (!outputs) {
    isAmplifyConfigured = false;
    return false;
  }
  try {
    if (!isAmplifyConfigured) {
      Amplify.configure(outputs as Parameters<typeof Amplify.configure>[0]);
      isAmplifyConfigured = true;
    }
    return true;
  } catch (err) {
    console.warn('Error configurando AWS Amplify:', err);
    isAmplifyConfigured = false;
    return false;
  }
}

export function saveCustomAwsOutputs(jsonText: string): boolean {
  const parsed = JSON.parse(jsonText);
  if (!parsed || (!parsed.auth && !parsed.data)) {
    throw new Error('El JSON no parece un archivo amplify_outputs.json válido.');
  }
  localStorage.setItem(CUSTOM_AWS_CONFIG_KEY, JSON.stringify(parsed));
  isAmplifyConfigured = false;
  return initAwsAmplify();
}

export function clearCustomAwsOutputs(): void {
  localStorage.removeItem(CUSTOM_AWS_CONFIG_KEY);
  isAmplifyConfigured = false;
  initAwsAmplify();
}

export async function getAwsStatus(): Promise<AwsStatus> {
  const configured = isAmplifyConfigured || initAwsAmplify();
  if (!configured) {
    return { configured: false, authenticated: false };
  }
  try {
    const user = await getCurrentUser();
    const session = await fetchAuthSession();
    if (!session.tokens) {
      return { configured: true, authenticated: false };
    }
    return {
      configured: true,
      authenticated: true,
      userEmail: user.signInDetails?.loginId || user.username,
      userId: user.userId,
    };
  } catch {
    return { configured: true, authenticated: false };
  }
}

export async function awsSignUp(email: string, password: string) {
  initAwsAmplify();
  return signUp({
    username: email.trim(),
    password,
    options: {
      userAttributes: { email: email.trim() },
    },
  });
}

export async function awsConfirmSignUp(email: string, code: string) {
  initAwsAmplify();
  return confirmSignUp({
    username: email.trim(),
    confirmationCode: code.trim(),
  });
}

export async function awsSignIn(email: string, password: string) {
  initAwsAmplify();
  return signIn({
    username: email.trim(),
    password,
  });
}

export async function awsSignOut() {
  initAwsAmplify();
  return signOut();
}

// --- Persistencia Local (Offline-First) ---

export function loadLocalTransactions(): TransactionItem[] {
  try {
    const raw = localStorage.getItem(LOCAL_TX_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as TransactionItem[];
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export function saveLocalTransactions(items: TransactionItem[]): void {
  localStorage.setItem(LOCAL_TX_KEY, JSON.stringify(items));
}

// --- Operaciones en Amazon DynamoDB y Amazon S3 ---

export async function uploadReceiptToS3(dataUrl: string, fileName: string): Promise<string | undefined> {
  const status = await getAwsStatus();
  if (!status.configured || !status.authenticated) return undefined;

  const session = await fetchAuthSession();
  const identityId = session.identityId;
  if (!identityId) return undefined;

  const res = await fetch(dataUrl);
  const blob = await res.blob();
  const safeName = fileName.replace(/[^a-zA-Z0-9._-]/g, '_');
  const path = `receipts/${identityId}/${Date.now()}_${safeName}`;

  await uploadData({
    path,
    data: blob,
    options: { contentType: blob.type || 'image/jpeg' },
  }).result;

  return path;
}

export async function getReceiptSignedUrl(receiptKey: string): Promise<string | undefined> {
  try {
    const result = await getUrl({ path: receiptKey });
    return result.url.toString();
  } catch {
    return undefined;
  }
}

async function mapCloudRecord(r: Schema['Transaction']['type']): Promise<TransactionItem> {
  let previewUrl: string | undefined;
  if (r.receiptKey) {
    previewUrl = await getReceiptSignedUrl(r.receiptKey);
  }
  const { merchant, paymentMethod, isScheduled, recurrence } = decodeMerchantMetadata(r.merchant);
  return {
    id: r.id,
    type: (r.type as 'INCOME' | 'EXPENSE') || 'EXPENSE',
    amount: r.amount,
    currency: (r.currency as CurrencyCode) || 'PEN',
    category: r.category,
    description: r.description || '',
    merchant,
    paymentMethod,
    date: r.date,
    createdAt: r.createdAt,
    source: (r.source as TransactionItem['source']) || 'QUICK_FORM',
    receiptKey: r.receiptKey || undefined,
    receiptPreview: previewUrl,
    syncedToAws: true,
    isScheduled,
    recurrence,
  };
}

export async function fetchCloudTransactions(): Promise<TransactionItem[]> {
  initAwsAmplify();
  const client = generateClient<Schema>();
  const { data: records, errors } = await client.models.Transaction.list({ limit: 1000 });
  if (errors && errors.length > 0) {
    throw new Error(errors[0].message);
  }

  const mapped = await Promise.all(records.map(mapCloudRecord));
  return mapped.sort((a, b) => b.date.localeCompare(a.date) || b.createdAt.localeCompare(a.createdAt));
}

export async function createCloudTransaction(tx: TransactionItem): Promise<TransactionItem> {
  initAwsAmplify();
  const client = generateClient<Schema>();
  let receiptKey = tx.receiptKey;

  if (!receiptKey && tx.receiptPreview && tx.receiptPreview.startsWith('data:')) {
    receiptKey = await uploadReceiptToS3(tx.receiptPreview, `ticket_${tx.id}.jpg`);
  }

  const encodedMerchant = encodeMerchantMetadata(
    tx.merchant,
    tx.paymentMethod,
    tx.isScheduled,
    tx.recurrence
  );

  const { data: created, errors } = await client.models.Transaction.create({
    type: tx.type,
    amount: tx.amount,
    currency: tx.currency,
    category: tx.category,
    description: tx.description,
    merchant: encodedMerchant,
    date: tx.date,
    source: tx.source,
    receiptKey,
  });

  if (errors && errors.length > 0) {
    throw new Error(errors[0].message);
  }
  if (!created) {
    throw new Error('No se recibió confirmación de DynamoDB.');
  }

  return {
    ...tx,
    id: created.id,
    createdAt: created.createdAt,
    receiptKey,
    syncedToAws: true,
  };
}

export async function updateCloudTransaction(tx: TransactionItem): Promise<TransactionItem> {
  initAwsAmplify();
  const client = generateClient<Schema>();
  const encodedMerchant = encodeMerchantMetadata(
    tx.merchant,
    tx.paymentMethod,
    tx.isScheduled,
    tx.recurrence
  );

  const { data: updated, errors } = await client.models.Transaction.update({
    id: tx.id,
    type: tx.type,
    amount: tx.amount,
    currency: tx.currency,
    category: tx.category,
    description: tx.description,
    merchant: encodedMerchant,
    date: tx.date,
    source: tx.source,
    receiptKey: tx.receiptKey,
  });

  if (errors && errors.length > 0) {
    throw new Error(errors[0].message);
  }
  if (!updated) {
    throw new Error('No se pudo actualizar en DynamoDB.');
  }

  return {
    ...tx,
    syncedToAws: true,
  };
}

export async function deleteCloudTransaction(id: string): Promise<void> {
  initAwsAmplify();
  const client = generateClient<Schema>();
  const { errors } = await client.models.Transaction.delete({ id });
  if (errors && errors.length > 0) {
    throw new Error(errors[0].message);
  }
}

/**
 * Sube todos los registros locales aún no sincronizados a AWS DynamoDB
 * evitando duplicados y devuelve la lista unificada desde la nube.
 */
export async function syncPendingLocalToCloud(localItems: TransactionItem[]): Promise<TransactionItem[]> {
  const status = await getAwsStatus();
  if (!status.configured || !status.authenticated) return localItems;

  const existingCloud = await fetchCloudTransactions();
  const cloudSignatures = new Set(
    existingCloud.map(
      (c) => `${c.isScheduled ? 'P' : 'R'}|${c.date}|${c.type}|${c.amount}|${c.category}|${c.description}`
    )
  );

  const unsynced = localItems.filter((item) => !item.syncedToAws);
  let uploadedAny = false;

  for (const item of unsynced) {
    const sig = `${item.isScheduled ? 'P' : 'R'}|${item.date}|${item.type}|${item.amount}|${item.category}|${item.description}`;
    if (!cloudSignatures.has(sig)) {
      await createCloudTransaction(item);
      cloudSignatures.add(sig);
      uploadedAny = true;
    }
  }

  const finalCloud = uploadedAny ? await fetchCloudTransactions() : existingCloud;
  saveLocalTransactions(finalCloud);
  return finalCloud;
}

/**
 * Suscripción WebSocket en tiempo real de AWS AppSync:
 * Cualquier ingreso o gasto creado, editado o borrado en el teléfono
 * actualiza instantáneamente la laptop (y viceversa) sin recargar la página.
 */
export function subscribeToCloudChanges(onRemoteChange: () => void): () => void {
  initAwsAmplify();
  try {
    const client = generateClient<Schema>();
    const createSub = client.models.Transaction.onCreate().subscribe({
      next: () => onRemoteChange(),
      error: (e) => console.warn('AppSync onCreate sub:', e),
    });
    const updateSub = client.models.Transaction.onUpdate().subscribe({
      next: () => onRemoteChange(),
      error: (e) => console.warn('AppSync onUpdate sub:', e),
    });
    const deleteSub = client.models.Transaction.onDelete().subscribe({
      next: () => onRemoteChange(),
      error: (e) => console.warn('AppSync onDelete sub:', e),
    });

    return () => {
      createSub.unsubscribe();
      updateSub.unsubscribe();
      deleteSub.unsubscribe();
    };
  } catch {
    return () => {};
  }
}
