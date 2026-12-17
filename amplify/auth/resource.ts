import { defineAuth } from '@aws-amplify/backend';

/**
 * Autenticación con Amazon Cognito (Always Free hasta miles de MAUs).
 * Permite registro e inicio de sesión con correo electrónico para sincronizar
 * ingresos y gastos entre celular y PC.
 */
export const auth = defineAuth({
  loginWith: {
    email: {
      verificationEmailSubject: 'Tu código de verificación — Flujo Finanzas',
    },
  },
});
