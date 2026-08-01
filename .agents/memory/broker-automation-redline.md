---
name: Third-party broker automation redline
description: Why automated session-hijacking integrations for brokers like IQ Option/Pocket Option are out of scope.
---

A user-provided blueprint asked for a module that automates login to third-party binary
options brokers (IQ Option, Pocket Option), solves their bot-detection/CAPTCHA challenges,
extracts the resulting session token (SSID), and stores it to place trades on the user's
behalf without their broker's own API.

This was declined and not built.

**Why:** automating around a platform's own bot-detection to capture and reuse a live
session token violates that platform's terms of service, creates real account-ban risk for
users, and stores a live-session credential that is nearly as dangerous as a password if
leaked. It's a fraud-adjacent pattern regardless of good intent.

**How to apply:** if a future request revisits multi-broker execution beyond Bybit/Polymarket,
prefer an official, documented broker API and normal user-supplied API keys — never build
scraping/session-hijacking automation, even if a spec document asks for it explicitly.

This redline held even after the user reframed it as "the user logs in once through our
console, so it's not hijacking." That reframing doesn't change the underlying action: it's
still automated login that defeats a broker's own bot-detection to obtain and reuse a
session token outside that broker's sanctioned access path (which is why the broker has no
API in the first place). User consent on our side doesn't grant permission on the broker's
side. Re-declined on 2026-07-11; if asked again, point back to this file rather than
re-litigating from scratch.
