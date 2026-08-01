---
name: Autonomous engine safety guards
description: Required guards in autonomous.ts to prevent NaN/divide-by-zero position sizing
---

## Rule
Before any division by leverage in `computeEntry`:
```ts
const leverage = Math.max(1, Math.round(box.leverageCap));
```

Before entering on a signal, validate:
- `stopDistance > 0`
- `stopDistance / currentPrice > 0.0005` (degenerate volatility check)
- `finalUnits >= 0.001` (minimum position size)
- `Number(qty) > 0` after rounding

**Why:** Admin leverage updates accept user-typed numbers and round them — a value can become 0. box.leverageCap coming from DB as a string or 0 would cause division by zero in margin calculation. ATR-based stop can be near-zero in very low volatility, producing infinite position sizes.

**How to apply:** Any function that derives position size from leverage or ATR must include these guards. Do not trust box fields as already validated.
