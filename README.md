# Flujo Finanzas — Control Rápido de Ingresos y Gastos (Web PWA + Móvil + AWS + Gemini IA)

Aplicación multiplataforma (**Web App instalable PWA** para PC/celular y **App nativa Android/iOS** mediante Capacitor) diseñada para registrar **ingresos y gastos** en segundos:

1. **Formulario de 2 toques:** Elige Ingreso/Gasto, monto y categoría visual.
2. **Texto libre o Voz con IA:** Escribe o dicta frases naturales (*"Cobré 1500 de sueldo"*, *"Gasté 14.50 en almuerzo"*).
3. **Escaneo de Tickets / Comprobantes con IA:** Toma foto de una factura o comprobante de pago y **Gemini 4 Hydrogen** (`@google/genai`) extrae monto, tipo, fecha, comercio y categoría.
4. **Offline-First + Nube AWS Amplify Gen 2:** Funciona de inmediato sin conexión y sincroniza entre celular y PC usando **Amazon Cognito** (Auth), **Amazon DynamoDB** (Base de datos Always Free) y **Amazon S3** (Fotos de tickets).

---

## 1. Ejecutar localmente (PC / Navegador)

```bash
npm install
npm run dev
```

Puedes agregar tu clave de **Google AI Studio (Gemini)** en `.env` (`VITE_GEMINI_API_KEY=...`) o directamente desde el botón **Conectar AWS / IA** dentro de la app.

---

## 2. Desplegar automáticamente con GitHub + AWS Amplify Gen 2

El proyecto ya incluye toda la infraestructura como código en la carpeta `amplify/` y el pipeline `amplify.yml`:

1. Entra a la consola de **[AWS Amplify](https://console.aws.amazon.com/amplify/)**.
2. Haz clic en **Create new app** -> elige **GitHub** y selecciona este repositorio (`flujo-finanzas`) y la rama `main`.
3. AWS detectará automáticamente `amplify.yml` y desplegará en un solo paso:
   - **Amazon Cognito** (`amplify/auth/resource.ts`)
   - **Amazon DynamoDB + AppSync** (`amplify/data/resource.ts`)
   - **Amazon S3** (`amplify/storage/resource.ts`)
   - **Hosting HTTPS global** para tu Web App / PWA (instalable en iPhone, Android y PC).

> Si deseas levantar un entorno de pruebas AWS desde tu PC: ejecuta `npx ampx sandbox --outputs-out-dir src` tras iniciar sesión en AWS CLI.

---

## 3. Generar App Nativa (Android / iOS) con Capacitor

```bash
npm run build
npx cap add android
npx cap sync
npx cap open android
```
*(En Mac puedes usar `npx cap add ios && npx cap open ios` para Xcode).*
