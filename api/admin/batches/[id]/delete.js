import worker from "../../../../src/index.js";
// Vercel Edge Function: runs the same code as the Cloudflare version.
// Needs environment variables DATABASE_URL and ADMIN_PASSWORD (Vercel → Project → Settings → Environment Variables).
export const config = { runtime: "edge" };
export default (request) => worker.fetch(request, globalThis.__magicEnv || process.env);
