---
name: Demo mode design
description: How AJIKE's demo/virtual-money trading mode is built and why it must never use fake price data.
---

Demo mode ("virtual money, real market") reuses the exact same signal/entry/exit decision
engine as live trading (`computeEntry` in `bot/autonomous.ts`) against real, live public
market data (public klines, no credentials needed). It tracks one open virtual position
per target box (a dedicated table) and only realizes P&L into the user's virtual balance
on close — mirroring how the live engine only realizes P&L when a real position closes.

**Why:** the user explicitly rejected any synthetic/random-walk P&L simulation — demo mode
exists to prove AJIKE's real decision-making under real market conditions, with only the
money being fake. A formula-based fake P&L generator would misrepresent her actual trading
skill and defeat the purpose of the demo.

**How to apply:** any change to the live entry/exit logic must be reflected in the demo
tick too (or refactored into a shared function) — they must never diverge in decision logic,
only in whether a real exchange order vs. a virtual position record is created.
