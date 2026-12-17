import { type ClientSchema, a, defineData } from '@aws-amplify/backend';

/**
 * Esquema de base de datos en Amazon DynamoDB (Always Free hasta 25 GB).
 * Cada usuario solo puede leer, crear, editar o borrar sus propios movimientos.
 */
const schema = a.schema({
  Transaction: a
    .model({
      type: a.enum(['INCOME', 'EXPENSE']),
      amount: a.float().required(),
      currency: a.string().default('USD'),
      category: a.string().required(),
      description: a.string(),
      merchant: a.string(),
      date: a.string().required(), // YYYY-MM-DD
      source: a.enum(['QUICK_FORM', 'VOICE_TEXT', 'RECEIPT_SCAN']),
      receiptKey: a.string(), // Ruta del ticket en Amazon S3
    })
    .authorization((allow) => [allow.owner()]),
});

export type Schema = ClientSchema<typeof schema>;

export const data = defineData({
  schema,
  authorizationModes: {
    defaultAuthorizationMode: 'userPool',
  },
});
