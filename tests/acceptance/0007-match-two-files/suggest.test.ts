// Acceptance tests for change 0007: which columns to match on. Row 7 of spec.md.
import { describe, expect, it } from 'vitest';
import { suggestKeys } from '../../../src/match/suggest';

const col = (name: string, type = 'VARCHAR') => ({ name, type });

describe('suggestKeys', () => {
  it('suggestions: likely key pairs first, unrelated columns give none', () => {
    expect(suggestKeys([col('order_id', 'BIGINT'), col('customer_id'), col('amount', 'DOUBLE')], [col('id'), col('name')])[0])
      .toEqual({ a: 'customer_id', b: 'id' });
    expect(suggestKeys([col('Email'), col('Name')], [col('full_name'), col('email_address')])[0])
      .toEqual({ a: 'Email', b: 'email_address' });
    expect(suggestKeys([col('Invoice No'), col('amount', 'DOUBLE')], [col('total', 'DOUBLE'), col('invoice_no')])[0])
      .toEqual({ a: 'Invoice No', b: 'invoice_no' });
    expect(suggestKeys([col('colour')], [col('weight', 'DOUBLE')])).toEqual([]);
  });
});
