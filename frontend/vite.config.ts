import { defineConfig, loadEnv } from "vite";
import react from "@vitejs/plugin-react";

// The backend default is PORT=4000. Override with VITE_API_PROXY_TARGET (see README.md).
export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), "");
  const target = env.VITE_API_PROXY_TARGET || "http://localhost:4000";
  const proxy = {
    "/api": {
      target,
      changeOrigin: false,
      ws: true
    }
  };

  return {
    plugins: [react()],
    server: { port: 5173, proxy },
    preview: { port: 4173, proxy }
  };
});
