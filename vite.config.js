import { defineConfig } from "vite";
import { respond, respondBox } from "./lib/handler.js";

try { process.loadEnvFile(".env.local"); } catch { /* no keys yet, so plain rules run */ }

// In development the same handlers that run on the host answer /api/run and /api/box.
const body = (fn) => (req, res) => { const parts = []; let size = 0; req.on("data", (c) => { size += c.length; if (size > 4_400_000) req.destroy(); else parts.push(c); }); req.on("end", () => { let json = null; try { json = JSON.parse(Buffer.concat(parts).toString("utf8")); } catch { /* answered as a bad request */ } fn(req, res, json); }); };
const api = { name: "api", configureServer(server) { server.middlewares.use("/api/run", body(respond)); server.middlewares.use("/api/box", body(respondBox)); } };
export default defineConfig({ plugins: [api], server: { port: 5191, strictPort: true, watch: { ignored: ["**/.paidproof/**"] } }, build: { rollupOptions: { input: ["index.html", "404.html", "privacy.html", "reply.html"] } } });
