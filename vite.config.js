import { defineConfig } from "vite";
import { respond } from "./lib/handler.js";

try { process.loadEnvFile(".env.local"); } catch { /* no keys yet, so plain rules run */ }

// In development the same handler that runs on the host answers /api/run.
const api = { name: "api", configureServer(server) {
  server.middlewares.use("/api/run", (req, res) => { const parts = []; let size = 0; req.on("data", (c) => { size += c.length; if (size > 4_400_000) req.destroy(); else parts.push(c); }); req.on("end", () => { let body = null; try { body = JSON.parse(Buffer.concat(parts).toString("utf8")); } catch { /* answered as a bad request */ } respond(req, res, body); }); });
} };
export default defineConfig({ plugins: [api], server: { port: 5191, strictPort: true }, build: { rollupOptions: { input: ["index.html", "404.html", "privacy.html"] } } });
