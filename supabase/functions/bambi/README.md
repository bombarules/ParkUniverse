# bambi: Bambi's brain inside Park Universe

A port of the PC brain (`bambi-brain/`, version free-21) to a Supabase Edge Function, so the BambAI
phone app works with the PC off. Same free models (Groq, then the backup provider), same Park Universe
tools (through `pu-mcp`), weather, news, web lookup, reminders and voice notes.

- URL: `https://obfembzzqikqufuyniuc.supabase.co/functions/v1/bambi` (`/health`, `/v1/chat/completions`, `/pair/new`, `/pair/claim`, `/tick`)
- Deploy with JWT check off (the function checks `BAMBI_PROXY_TOKEN` itself):
  `npx supabase functions deploy bambi --no-verify-jwt --project-ref obfembzzqikqufuyniuc`
- Secrets (set from the PC, never committed): `BAMBI_PROXY_TOKEN`, `LLM_API_KEY`, `PU_MCP_URL`, `PU_MCP_KEY`,
  `BACKUP_LLM_BASE_URL`, `BACKUP_LLM_MODEL`, `BACKUP_LLM_API_KEY`, `NTFY_TOPIC`
- Tables (migration `20261214000000_bambi_brain.sql`): `bambi_notes`, `bambi_reminders`, `bambi_kv`. RLS on, no policies.
- `/tick` (needs the token) sends due reminders to phones, checks for snow alerts and refreshes saved copies.
- Persona: `persona.ts` (copy of `bambi-brain/persona/bambi.md`).
- The speaker still needs the PC's xiaozhi-esp32-server for speech.
