/** Puts the slices of a file back together as one table of typed arrays, which takes far less memory than its text. */
import type { Frame, FrameColumn } from '../learn/frame';

export class Gather {
  private parts: Frame[] = [];

  add(part: Frame) {
    this.parts.push(part);
  }

  /** The whole table. The slices are let go of column by column. */
  finish(): Frame {
    const { parts } = this;
    this.parts = [];
    const rows = parts.reduce((n, p) => n + p.rows, 0);
    const columns = (parts[0]?.columns ?? []).map((first, c): FrameColumn => {
      const pieces = parts.map((p) => {
        const piece = p.columns[c]!;
        delete (p.columns as (FrameColumn | undefined)[])[c];
        return piece;
      });
      if (first.kind !== 'category') {
        const values = new Float64Array(rows);
        let at = 0;
        for (const piece of pieces) {
          if (piece.kind === 'category') throw new Error('The slices differ');
          values.set(piece.values, at);
          at += piece.values.length;
        }
        return { name: first.name, kind: first.kind, values };
      }
      // Each slice numbers its categories in its own order.
      const places = new Map<string, number>();
      const codes = new Int32Array(rows);
      let at = 0;
      for (const piece of pieces) {
        if (piece.kind !== 'category') throw new Error('The slices differ');
        const place = Int32Array.from(piece.levels, (level) => {
          let found = places.get(level);
          if (found === undefined) places.set(level, (found = places.size));
          return found;
        });
        for (const code of piece.codes) codes[at++] = code < 0 ? -1 : place[code]!;
      }
      return { name: first.name, kind: 'category', codes, levels: [...places.keys()] };
    });
    return { rows, columns };
  }
}
