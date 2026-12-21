import basicSsl from "@vitejs/plugin-basic-ssl";
import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";

export default defineConfig(({ mode }) => ({
  // `npm run dev:phone`: phones only allow the camera over https
  plugins: [react(), mode === "phone" && basicSsl()],
  server: {
    // `npm run dev`: send /api to the API container published on :8000
    proxy: { "/api": "http://localhost:8000" },
  },
}));
