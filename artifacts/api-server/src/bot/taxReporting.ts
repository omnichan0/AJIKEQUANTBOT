/**
 * Feature N10 — Tax Reporting Engine
 * Generates FIFO P&L tax reports per user for any date range.
 * Outputs CSV: date, asset, buy price, sell price, quantity, short/long term gain.
 * Users download from mini app. No tax advice — just maths.
 */
import { db }         from "@workspace/db";
import { tradesTable } from "@workspace/db";
import { eq, and, gte, lte } from "drizzle-orm";


interface TaxLot { asset: string; qty: number; costBasis: number; acquiredAt: Date; }
interface TaxLine { asset: string; acquiredAt: Date; soldAt: Date; qty: number; costBasis: number; proceeds: number; gain: number; term: "short" | "long"; }

export async function generateTaxReport(
  userId: number, fromDate: Date, toDate: Date
): Promise<{ csv: string; totalGain: number; shortTermGain: number; longTermGain: number }> {
  const trades = await db.select().from(tradesTable)
    .where(and(eq((tradesTable as any).userId, userId), gte(tradesTable.createdAt, fromDate), lte(tradesTable.createdAt, toDate)))
    .orderBy(tradesTable.createdAt);

  // FIFO matching
  const lots     = new Map<string, TaxLot[]>(); // asset → FIFO queue
  const lines: TaxLine[] = [];

  for (const trade of trades) {
    const asset = trade.symbol.replace("USDT","");
    const qty   = Number(trade.qty ?? 0);
    const price = Number(trade.entryPrice ?? 0);

    if (trade.side === "Buy") {
      const existing = lots.get(asset) ?? [];
      existing.push({ asset, qty, costBasis: price, acquiredAt: trade.createdAt ?? new Date() });
      lots.set(asset, existing);
    } else {
      // Match against FIFO lots
      let remaining = qty;
      const queue   = lots.get(asset) ?? [];
      while (remaining > 0 && queue.length > 0) {
        const lot  = queue[0];
        const used = Math.min(lot.qty, remaining);
        const proceeds = used * Number(trade.exitPrice ?? price);
        const cost     = used * lot.costBasis;
        const gain     = proceeds - cost;
        const msHeld   = (trade.createdAt?.getTime() ?? 0) - lot.acquiredAt.getTime();
        const term     = msHeld > 365 * 86_400_000 ? "long" : "short";
        lines.push({ asset, acquiredAt: lot.acquiredAt, soldAt: trade.createdAt ?? new Date(), qty: used, costBasis: lot.costBasis, proceeds: proceeds / used, gain, term });
        remaining -= used;
        lot.qty   -= used;
        if (lot.qty <= 0) queue.shift();
      }
      lots.set(asset, queue);
    }
  }

  const totalGain     = lines.reduce((s, l) => s + l.gain, 0);
  const shortTermGain = lines.filter(l => l.term === "short").reduce((s, l) => s + l.gain, 0);
  const longTermGain  = lines.filter(l => l.term === "long").reduce((s, l) => s + l.gain, 0);

  const csvHeader = "Asset,Acquired,Sold,Qty,Cost Basis,Proceeds,Gain/Loss,Term\n";
  const csvRows   = lines.map(l =>
    `${l.asset},${l.acquiredAt.toISOString().slice(0,10)},${l.soldAt.toISOString().slice(0,10)},` +
    `${l.qty.toFixed(6)},${l.costBasis.toFixed(4)},${l.proceeds.toFixed(4)},${l.gain.toFixed(4)},${l.term}`
  ).join("\n");

  return { csv: csvHeader + csvRows, totalGain, shortTermGain, longTermGain };
}

export function formatTaxSummary(report: Awaited<ReturnType<typeof generateTaxReport>>): string {
  return (
    `🧾 *Tax Report Summary*\n\n` +
    `Total Gain/Loss: ${report.totalGain >= 0 ? "+" : ""}$${report.totalGain.toFixed(2)}\n` +
    `Short-term: $${report.shortTermGain.toFixed(2)}\n` +
    `Long-term: $${report.longTermGain.toFixed(2)}\n\n` +
    `_FIFO method. Not tax advice. Download full CSV from Mini App._`
  );
}
