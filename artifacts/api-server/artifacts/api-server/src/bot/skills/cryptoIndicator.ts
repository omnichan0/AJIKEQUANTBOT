// cryptoIndicator.ts
interface Ohlc {
  open: number;
  high: number;
  low: number;
  close: number;
  volume?: number;
}

interface FvgResult {
  fvg: number | null;
  top: number | null;
  bottom: number | null;
  mitigatedIndex: number | null;
}

interface SwingHighsLowsResult {
  highLow: number | null;
  level: number | null;
}

interface BosChochResult {
  bos: boolean;
  choch: boolean;
}

class CryptoIndicator {
  private ohlc: Ohlc[];

  constructor(ohlc: Ohlc[]) {
    this.ohlc = ohlc;
  }

  private validateInput(): void {
    if (!this.ohlc || !this.ohlc.length) {
      throw new Error("Invalid input: ohlc array is empty or null");
    }

    for (const candle of this.ohlc) {
      if (
        !candle ||
        !candle.open ||
        !candle.high ||
        !candle.low ||
        !candle.close
      ) {
        throw new Error("Invalid input: ohlc candle is missing required properties");
      }
    }
  }

  public calculateFvg(joinConsecutive: boolean = false): FvgResult[] {
    this.validateInput();

    const fvgResults: FvgResult[] = [];

    for (let i = 0; i < this.ohlc.length; i++) {
      const currentCandle = this.ohlc[i];
      const previousCandle = this.ohlc[i - 1];
      const nextCandle = this.ohlc[i + 1];

      if (!previousCandle || !nextCandle) {
        fvgResults.push({ fvg: null, top: null, bottom: null, mitigatedIndex: null });
        continue;
      }

      const isBullish = currentCandle.close > currentCandle.open;
      const isBearish = currentCandle.close < currentCandle.open;

      let fvg: number | null = null;
      let top: number | null = null;
      let bottom: number | null = null;
      let mitigatedIndex: number | null = null;

      if (isBullish && previousCandle.high < nextCandle.low) {
        fvg = 1;
        top = nextCandle.low;
        bottom = previousCandle.high;
      } else if (isBearish && previousCandle.low > nextCandle.high) {
        fvg = -1;
        top = previousCandle.low;
        bottom = nextCandle.high;
      }

      fvgResults.push({ fvg, top, bottom, mitigatedIndex });
    }

    if (joinConsecutive) {
      // Implement logic to join consecutive FVGs
    }

    return fvgResults;
  }

  public calculateSwingHighsLows(swingLength: number = 50): SwingHighsLowsResult[] {
    this.validateInput();

    const swingHighsLowsResults: SwingHighsLowsResult[] = [];

    for (let i = 0; i < this.ohlc.length; i++) {
      const currentCandle = this.ohlc[i];

      let highLow: number | null = null;
      let level: number | null = null;

      // Implement logic to calculate swing highs and lows
      // This is a simplified example and may not be accurate
      if (i >= swingLength && i < this.ohlc.length - swingLength) {
        const maxHigh = Math.max(...this.ohlc.slice(i - swingLength, i + swingLength + 1).map(c => c.high));
        const minLow = Math.min(...this.ohlc.slice(i - swingLength, i + swingLength + 1).map(c => c.low));

        if (currentCandle.high === maxHigh) {
          highLow = 1;
          level = maxHigh;
        } else if (currentCandle.low === minLow) {
          highLow = -1;
          level = minLow;
        }
      }

      swingHighsLowsResults.push({ highLow, level });
    }

    return swingHighsLowsResults;
  }

  public calculateBosChoch(swingHighsLows: SwingHighsLowsResult[]): BosChochResult[] {
    this.validateInput();

    const bosChochResults: BosChochResult[] = [];

    for (let i = 0; i < this.ohlc.length; i++) {
      const currentCandle = this.ohlc[i];
      const swingHighsLowsResult = swingHighsLows[i];

      let bos: boolean = false;
      let choch: boolean = false;

      // Implement logic to calculate break of structure and change of character
      // This is a simplified example and may not be accurate
      if (swingHighsLowsResult.highLow === 1) {
        bos = true;
      } else if (swingHighsLowsResult.highLow === -1) {
        choch = true;
      }

      bosChochResults.push({ bos, choch });
    }

    return bosChochResults;
  }
}

export function main(ohlc: Ohlc[]): void {
  const cryptoIndicator = new CryptoIndicator(ohlc);

  const fvgResults = cryptoIndicator.calculateFvg();
  const swingHighsLowsResults = cryptoIndicator.calculateSwingHighsLows();
  const bosChochResults = cryptoIndicator.calculateBosChoch(swingHighsLowsResults);

  console.log(fvgResults);
  console.log(swingHighsLowsResults);
  console.log(bosChochResults);
}
