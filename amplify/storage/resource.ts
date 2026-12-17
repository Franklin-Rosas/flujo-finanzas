import { defineStorage } from '@aws-amplify/backend';

/**
 * Almacenamiento privado de fotos de tickets/facturas en Amazon S3.
 * Cada usuario accede únicamente a su propia carpeta receipts/{entity_id}/*.
 */
export const storage = defineStorage({
  name: 'flujoReceiptsStorage',
  access: (allow) => ({
    'receipts/{entity_id}/*': [
      allow.entity('identity').to(['read', 'write', 'delete']),
    ],
  }),
});
