/**
 * R's random numbers, reproduced so that the port of the reference generator
 * gives the same data as the R original, not only the same distributions:
 * the Mersenne Twister as set.seed() seeds it, unif_rand(), and sample() with
 * R's default "Rejection" method (R >= 3.6; src/main/RNG.c and random.c).
 */
const N = 624;
const M = 397;
const TO_UNIT = 2.3283064365386963e-10; // 2^-32

export class RRandom {
  private readonly mt = new Int32Array(N);
  private at = N;

  constructor(seed: number) {
    let s = seed | 0;
    const next = () => (s = (Math.imul(69069, s) + 1) | 0);
    for (let i = 0; i < 50; i++) next();
    next(); // R keeps its position in the first word, then overwrites it
    for (let i = 0; i < N; i++) this.mt[i] = next();
  }

  /** The next 32 random bits, as an unsigned integer. */
  bits32(): number {
    const mt = this.mt;
    if (this.at >= N) {
      for (let k = 0; k < N; k++) {
        const y = (mt[k]! & 0x80000000) | (mt[(k + 1) % N]! & 0x7fffffff);
        mt[k] = mt[(k + M) % N]! ^ (y >>> 1) ^ (y & 1 ? 0x9908b0df : 0);
      }
      this.at = 0;
    }
    let y = mt[this.at++]!;
    y ^= y >>> 11;
    y ^= (y << 7) & 0x9d2c5680;
    y ^= (y << 15) & 0xefc60000;
    y ^= y >>> 18;
    return y >>> 0;
  }

  /** unif_rand(): a number strictly between 0 and 1. */
  unif(): number {
    const u = this.bits32() * TO_UNIT;
    return u <= 0 ? 0.5 * TO_UNIT : 1 - u <= 0 ? 1 - 0.5 * TO_UNIT : u;
  }

  /** R_unif_index(n): a whole number from 0 to n - 1. `width` is ceil(log2(n)). */
  private index(n: number, width: number): number {
    const mask = 2 ** width - 1;
    for (;;) {
      // Built from 16-bit pieces. n < 2^31 here, so at most two or three pieces.
      let v = 0;
      for (let k = 0; k <= width; k += 16) v = v * 65536 + (this.bits32() >>> 16);
      v = width < 31 ? (v % 2 ** 32 & mask) >>> 0 : v % 2 ** width;
      if (v < n) return v;
    }
  }

  /** sample(n, size, replace = TRUE): whole numbers from 1 to n. */
  sample(n: number, size: number): Int32Array {
    const out = new Int32Array(size);
    const width = Math.ceil(Math.log2(n));
    for (let i = 0; i < size; i++) out[i] = this.index(n, width) + 1;
    return out;
  }

  /** sample(n): the numbers 1 to n in random order. */
  shuffle(n: number): Int32Array {
    const left = new Int32Array(n);
    for (let i = 0; i < n; i++) left[i] = i + 1;
    const out = new Int32Array(n);
    for (let i = 0; i < n; i++) {
      const rest = n - i;
      const j = this.index(rest, Math.ceil(Math.log2(rest)));
      out[i] = left[j]!;
      left[j] = left[rest - 1]!;
    }
    return out;
  }

  /** round(runif(size, max = 100), 6) */
  values(size: number): Float64Array {
    const out = new Float64Array(size);
    for (let i = 0; i < size; i++) out[i] = Math.round(this.unif() * 100 * 1e6) / 1e6;
    return out;
  }
}
