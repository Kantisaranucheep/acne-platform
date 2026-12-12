import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";

export default defineConfig({
  plugins: [react()],
  server: {
    // `npm run dev`: send /api to the API container published on :8000
    proxy: { "/api": "http://localhost:8000" },
  },
});
