// Acceptance tests for change 0011: the SQL around a model, run in a real DuckDB. Rows 13 to 16 of spec.md.
import { beforeAll, describe, expect, it } from 'vitest';
import { familyOf, type Column } from '../../../src/filter/query';
import { answeredSql, answersSql, fitSql, learnTableSql, profileSql, profileTableSql, readingSql, resultSql, rowsToLearnFrom, sliceSql, statsFrom } from '../../../src/learn/sql';
import { openDb, type Db } from '../0007-match-two-files/duck';

let db: Db;
beforeAll(async () => {
  db = await openDb();
});

const columnsOf = (table: string): Column[] =>
  db.rows(`DESCRIBE ${table}`).map((r) => ({ name: String(r.column_name), type: String(r.column_type), family: familyOf(String(r.column_type)) }));

describe('learn SQL', () => {
  it('measures every column', () => {
    db.run(`CREATE OR REPLACE TABLE data AS SELECT i AS id, CASE WHEN i % 4 = 0 THEN NULL ELSE 'some words here ' || i END AS note, CASE WHEN i = 7 THEN ' ' ELSE (i * 1.5)::VARCHAR END AS total, lpad(i::VARCHAR, 5, '0') AS code, DATE '2026-01-01' + i::INTEGER AS day, [i] AS list FROM range(200) t(i)`);
    const columns = columnsOf('data');
    db.run(profileTableSql('data', 'p', columns));
    const [id, note, total, code] = statsFrom(db.rows(profileSql('p', columns))[0]!, columns);
    expect(id).toMatchObject({ rows: 200, filled: 200, distinct: 200, whole: true, range: 199 });
    expect(note).toMatchObject({ filled: 150, distinct: 150, words: 4 });
    expect(total!.filled).toBe(199);
    expect(total!.numeric).toBe(1);
    expect(code).toMatchObject({ leadingZeros: true });
  });

  it('takes a repeatable random sample of the rows that have an answer', () => {
    db.run(`CREATE OR REPLACE TABLE big AS SELECT CASE WHEN i % 2 = 0 THEN i END AS y, i AS x FROM range(5000) t(i)`);
    const used = columnsOf('big').map((column) => ({ column, reading: 'number' as const }));
    db.run(learnTableSql('big', 'one', used, 1000));
    db.run(learnTableSql('big', 'two', used, 1000));
    const sum = (t: string) => db.rows(`SELECT count(*) AS n, count(c0) AS answered, sum(c1)::DOUBLE AS s FROM ${t}`)[0]!;
    expect(sum('one')).toMatchObject({ n: 1000, answered: 1000 });
    expect(sum('two')).toEqual(sum('one'));
    expect(rowsToLearnFrom(10)).toBe(200_000);
    expect(rowsToLearnFrom(200)).toBe(40_000);
    expect(rowsToLearnFrom(50, 10)).toBe(48_000);
    expect(db.rows(answeredSql('big', used[0]!))[0]).toEqual({ n: 2500, total: 5000 });
  });

  it('reads odd values: thousands commas, times, 1.0 as 1, text where numbers were', () => {
    db.run(`CREATE OR REPLACE TABLE odd AS SELECT * FROM (VALUES (' 1,250.50 ', TIME '08:30:00', 1.0::DOUBLE, 'x', '2026-02-01'), ('n/a', NULL, 0.0, '7', 'soon')) t(money, clock, flag, mixed, day)`);
    const [money, clock, flag, mixed, day] = columnsOf('odd');
    const read = (sql: string) => db.rows(`SELECT ${sql} AS v FROM odd`).map((r) => r.v);
    expect(read(readingSql(money!, 'number'))).toEqual([1250.5, null]);
    expect(read(readingSql(clock!, 'time'))).toEqual([30600, null]);
    expect(read(readingSql(flag!, 'category'))).toEqual(['1', '0']);
    expect(read(readingSql(mixed!, 'number'))).toEqual([null, 7]);
    expect(read(readingSql(day!, 'date'))).toEqual([Date.UTC(2026, 1, 1) / 1000, null]);
    expect(db.rows(fitSql('odd', [{ column: mixed!, reading: 'number' }, { column: day!, reading: 'date' }]))[0]).toEqual({ filled_0: 2, read_0: 1, filled_1: 2, read_1: 1 });
    expect(db.rows(answersSql('odd', { column: flag!, reading: 'category' }))).toHaveLength(2);
  });

  it('puts the guesses next to the right rows, keeps labels as text, and survives hostile names', () => {
    db.run(`CREATE OR REPLACE TABLE fill AS SELECT i AS "o""dd'; DROP TABLE fill; --", 'x' AS "predicted y" FROM range(5) t(i)`);
    const columns = columnsOf('fill');
    db.run(sliceSql('fill', 'part', [{ column: columns[0]!, reading: 'number' }], 2, 3));
    expect(db.rows('SELECT c0 FROM part')).toEqual([{ c0: 3 }, { c0: 4 }]);
    db.run(`CREATE OR REPLACE TABLE guess AS SELECT i % 2 AS k, 0.5 + i / 10 AS p FROM range(5) t(i)`);
    db.run(resultSql('fill', 'guess', 'filled', 'y', ['01', "it's"], columns.map((c) => c.name)));
    const rows = db.rows('SELECT * FROM filled');
    expect(Object.keys(rows[0]!)).toEqual([columns[0]!.name, 'predicted y', 'predicted y (2)', 'predicted y (2): how sure']);
    expect(rows.map((r) => r['predicted y (2)'])).toEqual(['01', "it's", '01', "it's", '01']);
    expect(rows.map((r) => r[columns[0]!.name])).toEqual([0, 1, 2, 3, 4]);
  });
});
