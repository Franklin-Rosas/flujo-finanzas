import { awsSignIn, awsSignOut, getAwsStatus } from './awsCloud';

const SALT = 'flujo_salt_2026_pe';
const DEFAULT_EMAIL_HASH = 'af40571a6eaf40d81b7c59c68620a3df1d3a700db24b45acfefa353659f27dfa';
const DEFAULT_AUTH_HASH = '447d28383e6a476ba2ee998e8522eb2dc7cf94475707e91bd13fcd6e7d6def23';

const CUSTOM_AUTH_HASH_KEY = 'flujo_finanzas_custom_auth_hash_v1';
const SESSION_PERSIST_KEY = 'flujo_finanzas_session_email_v1';

export async function sha256Hex(text: string): Promise<string> {
  const encoder = new TextEncoder();
  const data = encoder.encode(text);
  const digest = await crypto.subtle.digest('SHA-256', data);
  return Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

export function getActiveSessionEmail(): string | null {
  return (
    sessionStorage.getItem(SESSION_PERSIST_KEY) ||
    localStorage.getItem(SESSION_PERSIST_KEY) ||
    null
  );
}

export function saveActiveSession(email: string, remember: boolean): void {
  const clean = email.trim().toLowerCase();
  sessionStorage.setItem(SESSION_PERSIST_KEY, clean);
  if (remember) {
    localStorage.setItem(SESSION_PERSIST_KEY, clean);
  } else {
    localStorage.removeItem(SESSION_PERSIST_KEY);
  }
}

export async function clearActiveSession(): Promise<void> {
  sessionStorage.removeItem(SESSION_PERSIST_KEY);
  localStorage.removeItem(SESSION_PERSIST_KEY);
  try {
    const aws = await getAwsStatus();
    if (aws.configured && aws.authenticated) {
      await awsSignOut();
    }
  } catch {
    // ignore offline signout errors
  }
}

export async function verifyAndLogin(
  email: string,
  password: string,
  remember: boolean
): Promise<{ email: string; viaAws: boolean }> {
  const cleanEmail = email.trim().toLowerCase();
  if (!cleanEmail || !password) {
    throw new Error('Ingresa tu correo y contraseña.');
  }

  // 1. Si AWS Amplify Cognito está activo, autenticamos contra AWS Cognito
  const aws = await getAwsStatus();
  if (aws.configured) {
    try {
      await awsSignIn(cleanEmail, password);
      saveActiveSession(cleanEmail, remember);
      return { email: cleanEmail, viaAws: true };
    } catch (awsErr) {
      // Si aún no registró la cuenta en Cognito pero coincide con su acceso principal, permitimos acceso local
      const localOk = await checkLocalHash(cleanEmail, password);
      if (!localOk) {
        throw awsErr instanceof Error
          ? awsErr
          : new Error('Correo o contraseña incorrectos.');
      }
      saveActiveSession(cleanEmail, remember);
      return { email: cleanEmail, viaAws: false };
    }
  }

  // 2. Verificación criptográfica SHA-256 (sin exponer credenciales en texto plano en código)
  const valid = await checkLocalHash(cleanEmail, password);
  if (!valid) {
    throw new Error('Correo o contraseña incorrectos.');
  }

  saveActiveSession(cleanEmail, remember);
  return { email: cleanEmail, viaAws: false };
}

async function checkLocalHash(cleanEmail: string, password: string): Promise<boolean> {
  const customRaw = localStorage.getItem(CUSTOM_AUTH_HASH_KEY);
  const candidateHash = await sha256Hex(`${SALT}:${cleanEmail}:${password}`);

  if (customRaw) {
    return candidateHash === customRaw;
  }

  const emailHash = await sha256Hex(`${SALT}:email:${cleanEmail}`);
  return emailHash === DEFAULT_EMAIL_HASH && candidateHash === DEFAULT_AUTH_HASH;
}

export async function changeLocalPassword(
  email: string,
  newPassword: string
): Promise<void> {
  const cleanEmail = email.trim().toLowerCase();
  if (newPassword.length < 8) {
    throw new Error('La nueva contraseña debe tener al menos 8 caracteres.');
  }
  const newHash = await sha256Hex(`${SALT}:${cleanEmail}:${newPassword}`);
  localStorage.setItem(CUSTOM_AUTH_HASH_KEY, newHash);
}
