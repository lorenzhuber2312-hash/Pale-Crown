// Seeded RNG (mulberry32). The whole state is one 32-bit integer, so it lives in the save game:
// reloading a save never re-rolls a result.

export class Rng {
  state: number;

  constructor(state: number) {
    this.state = state >>> 0;
  }

  /** float in [0, 1) */
  next(): number {
    this.state = (this.state + 0x6d2b79f5) >>> 0;
    let t = this.state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  }

  /** integer in [min, max] (inclusive) */
  int(min: number, max: number): number {
    return min + Math.floor(this.next() * (max - min + 1));
  }

  /** true with probability `percent` / 100 */
  chance(percent: number): boolean {
    return this.next() * 100 < percent;
  }

  pick<T>(list: readonly T[]): T {
    return list[Math.floor(this.next() * list.length)];
  }

  weighted<T>(list: readonly T[], weight: (item: T) => number): T | undefined {
    let total = 0;
    for (const item of list) total += Math.max(0, weight(item));
    if (total <= 0) return undefined;
    let roll = this.next() * total;
    for (const item of list) {
      roll -= Math.max(0, weight(item));
      if (roll < 0) return item;
    }
    return list[list.length - 1];
  }

  shuffle<T>(list: T[]): T[] {
    for (let i = list.length - 1; i > 0; i--) {
      const j = Math.floor(this.next() * (i + 1));
      [list[i], list[j]] = [list[j], list[i]];
    }
    return list;
  }
}

export function newSeed(): number {
  return (Math.random() * 4294967296) >>> 0;
}
