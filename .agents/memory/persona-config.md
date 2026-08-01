---
name: Persona config file
description: AJIKE_PERSONA.md is the live config file for AJIKE's behavior — parsed at runtime, 5-min cache
---

## Rule
`readPersonaConfig()` in `src/bot/personaConfig.ts`:
- Reads `AJIKE_PERSONA.md` from the api-server root directory
- Caches the result for 5 minutes (TTL = 5 * 60 * 1000 ms)
- Degrades gracefully to `DEFAULTS` if the file is missing or malformed
- Call `invalidatePersonaCache()` to force a re-read immediately

Sections parsed: AUTHORIZATION, TRADING_STYLE, SELF_CONCEPT, TEMPERATURE, COMMUNICATION_STYLE, SPY_PROTOCOL, MEMORY, GROW, ADMIN_NOTES.

**Why:** Omni-SAMA wanted to edit AJIKE's behavior in plain text without code changes. The file is a first-class config surface, not just docs.

**How to apply:**
- Always call `readPersonaConfig()` at the point of use (not at module load) to pick up config changes between restarts.
- Never hardcode temperature, risk %, or authorization mode — always read from config.
- Admin can change the file directly; changes take effect within 5 minutes or on restart.
