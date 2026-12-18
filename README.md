# Flujo Finanzas v2.0 — Control Inteligente de Ingresos y Gastos en Soles (`S/`)

Aplicación multiplataforma (**Web App PWA instalable** en Android, iPhone y PC + **Capacitor nativo**) conectada en tiempo real a **AWS Amplify Gen 2 (`us-east-2`)** y **Gemini 4 Hydrogen IA**.

### Enlaces en Producción
- **AWS Amplify Cloud (`us-east-2`):** https://main.d3lbzzlsj01ie3.amplifyapp.com
- **GitHub Pages Mirror:** https://franklin-rosas.github.io/flujo-finanzas/

---

## Características Principales (v2.0)

1. **Subida Ultra-Rápida en 1 o 2 Toques:**
   - **Botones personalizables de 1 toque** (*Menú S/ 15*, *Taxi S/ 12*, *Café S/ 8*, *Cobro rápido*, etc.).
   - Selector nativo de medios de pago peruanos: **💜 Yape, 🩵 Plin, 💵 Efectivo, 💳 Tarjeta y 🏦 Banco**.
   - Notificación flotante con botón **Deshacer** para revertir al instante cualquier toque accidental.
2. **Captura Multimodal con IA (`Gemini 4 Hydrogen`):**
   - **Texto natural o Voz (`es-PE`):** Reconoce expresiones cotidianas (*"Me yapearon 180 de venta"*, *"Gasté 45 en Plaza Vea con tarjeta"*).
   - **Escáner de Boletas y Capturas de Yape/Plin:** Comprime automáticamente fotos de cámara móvil (~10 MB → ~120 KB) para respuestas 5x más rápidas y ahorro de almacenamiento en **Amazon S3**.
3. **Control Financiero Completo:**
   - **Navegador por meses** (`< Mes anterior | Mes actual | Mes siguiente >` o *Todo el historial*).
   - **Meta / Tope de Gasto Mensual** con cálculo automático de cuánto puedes gastar por día.
   - **Gráfico de pulso de los últimos 7 días** (Ingresos vs. Gastos) y **Anillo Donut SVG** por categoría.
   - **Edición completa de movimientos** sincronizada con **Amazon DynamoDB**, filtros por medio de pago e **importación/exportación CSV (Excel)**.
4. **Arquitectura Cloud Serverless AWS (`us-east-2`):**
   - **Amazon Cognito:** Autenticación segura por usuario.
   - **Amazon DynamoDB + AWS AppSync:** Sincronización en tiempo real entre celular y PC con soporte *Offline-First*.
   - **Amazon S3:** Almacenamiento privado de comprobantes.

---

## Desarrollo Local y Compilación Móvil

```bash
npm install
npm run dev
```

Para generar proyecto nativo Android/iOS con Capacitor:

```bash
npm run build
npx cap add android
npx cap sync
npx cap open android
```
