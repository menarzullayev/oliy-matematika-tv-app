import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import { fileURLToPath } from "node:url";

export default defineConfig({
  plugins: [react()],
  // `@malakapro/shared` dist'i CommonJS (api NestJS uni require qiladi). Vite linked
  // workspace paketiga cjs-interop qo'llamaydi, shuning uchun runtime import
  // ("isPracticeKind") dist'dan ko'rinmaydi. Manbaga alias — dev va prod bir xil
  // kodni yuklaydi va shared'ni oldin build qilish shart bo'lmaydi.
  resolve: {
    alias: {
      "@malakapro/shared": fileURLToPath(
        new URL("../packages/shared/src/index.ts", import.meta.url),
      ),
    },
  },
  server: { port: 5173, host: true },
  build: { outDir: "dist" },
});
