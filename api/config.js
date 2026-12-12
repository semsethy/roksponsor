// GET /api/config: the public settings the browser needs. Never returns a secret.
export default function handler(req, res) {
  res.setHeader("Cache-Control", "no-store");
  res.status(200).json({
    supabaseUrl: process.env.SUPABASE_URL || "",
    supabaseAnonKey: process.env.SUPABASE_ANON_KEY || "",
    ai: Boolean(process.env.GEMINI_API_KEY || process.env.ANTHROPIC_API_KEY),
  });
}
