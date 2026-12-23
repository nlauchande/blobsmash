/**
 * The development folders: used while the rules in src/detective/ were being written.
 */
import { amount, distinct, isoDate, Rng, slug, table, uuid, type ColSpec, type FolderTruth, type Mess } from './kit';

const FIRST = ['Thandi', 'Sipho', 'Lerato', 'Pieter', 'Amina', 'Carlos', 'Grace', 'Daniel', 'Fatima', 'Johan', 'Nomsa', 'Ravi', 'Sarah', 'Tendai', 'Zanele', 'Michael', 'Helena', 'Kwame', 'Priya', 'Lucas'];
const LAST = ['Nkosi', 'Dlamini', 'van der Merwe', 'Naidoo', 'Mokoena', 'Botha', 'Machava', 'Smith', 'Khumalo', 'Jacobs', 'Patel', 'Mbeki', 'Fernandes', 'Molefe', 'Williams', 'Zulu', 'Adams', 'Pillay', 'Moyo', 'Brown'];
const CITIES = ['Cape Town', 'Durban', 'Maputo', 'Johannesburg', 'Pretoria', 'Gaborone', 'Harare', 'Port Elizabeth'];
const COUNTRIES = ['South Africa', 'Mozambique', 'Botswana', 'Namibia', 'Zimbabwe', 'Kenya', 'Nigeria', 'Niger', 'Zambia', 'Gambia'];
const CODES = ['ZA', 'MZ', 'BW', 'NA', 'ZW', 'KE'];
const NOTES = ['Called, no answer', 'Paid 1,200 in cash on 03/04', 'N/A for this one', 'Please deliver before noon', 'New address: 12 Long Street', 'Customer said "maybe later"', 'Follow up next week', 'OK', 'Waiting for approval - see email'];

const MESS = (r: Rng): Mess => ({
  rate: r.pick([0.04, 0.1, 0.2]),
  blanks: ['N/A', 'n/a', '-', 'NULL', 'NaN', 'None', 'unknown', 'na'],
  dates: r.pick([
    ['iso', 'd/m/y', 'd mon y'],
    ['iso', 'm/d/y', 'mon d, y'],
    ['d/m/y', 'd-m-y', 'y/m/d'],
    ['iso', 'd.m.y'],
    ['iso', 'd-mon-yy', 'd/m/y'],
  ] as const),
  dateMix: r.int(2, 3),
  numbers: ['R 1 234.50', '$1,234.50', '1.234,50', '1234,50', '€ 1.234,50', '1,234.50 ZAR'],
  spelling: 0.6,
  typos: 0.4,
  duplicates: 0.4,
  totals: 0.25,
  preamble: 0.25,
  headerAgain: 0.1,
  uniform: r.pick(['d/m/y', 'm/d/y', 'd-m-y'] as const),
});

type Template = (r: Rng, id: string, seed: number) => FolderTruth;
const person = (r: Rng) => `${r.pick(FIRST)} ${r.pick(LAST)}`;
const mail = (r: Rng, name: string, i: number) => `${slug(name.split(' ')[0]!)}${i}@${r.pick(['example.com', 'mail.example', 'example.co.za'])}`;
const phone = (r: Rng) => r.pick([() => `0${r.int(60, 84)} ${r.int(100, 999)} ${r.int(1000, 9999)}`, () => `+27${r.int(600000000, 849999999)}`, () => `${r.int(200, 999)}-${r.int(200, 999)}-${r.int(1000, 9999)}`])();
/** Row ids in one of the ways people make them. */
function ids(r: Rng, n: number, prefix: string): string[] {
  const style = r.pick(['seq', 'seq', 'prefixed', 'uuid', 'random', 'padded']);
  if (style === 'seq') return Array.from({ length: n }, (_, i) => String(i + 1));
  if (style === 'prefixed') return Array.from({ length: n }, (_, i) => `${prefix}-${String(1000 + i * 3)}`);
  if (style === 'uuid') return distinct(n, () => uuid(r));
  if (style === 'padded') return Array.from({ length: n }, (_, i) => String(i * 7 + 1).padStart(6, '0'));
  return distinct(n, () => String(r.int(10000, 99999)));
}
/** Foreign keys, some of which point at nothing. */
const refs = (r: Rng, list: string[], orphans: number, prefix: string) => () => (r.chance(orphans) ? `${prefix}X${r.int(900000, 999999)}` : r.skew(list));
const note = (r: Rng, name: string): ColSpec => ({ name, kind: 'text', make: () => r.pick(NOTES), empty: 0.5 });

const webshop: Template = (r, id, seed) => {
  const m = MESS(r);
  const [nc, no] = [r.int(80, 300), r.int(200, 600)];
  const [cust, ord, prod] = [ids(r, nc, 'C'), ids(r, no, 'ORD'), ids(r, 45, 'P')];
  const names = Array.from({ length: nc }, () => person(r));
  const orphans = r.pick([0, 0.02, 0.1]);
  const k = r.pick([
    { c: 'customer_id', o: 'order_id', p: 'product_id', own: 'customer_id' },
    { c: 'CustomerID', o: 'OrderNo', p: 'ProductCode', own: 'CustomerID' },
    { c: 'cust_ref', o: 'order_number', p: 'item_code', own: 'id' },
  ]);
  return {
    id, template: 'webshop', seed,
    files: [
      table(r, m, { path: r.pick(['customers.csv', 'cust_list FINAL.csv', 'clients-2025.csv']), subject: 'customers', rows: nc, columns: [
        { name: k.own, kind: 'id', make: (i) => cust[i]!, keep: true },
        { name: 'full_name', kind: 'name', make: (i) => names[i]! },
        { name: 'email', kind: 'email', make: (i) => mail(r, names[i]!, i), empty: 0.05 },
        { name: 'mobile', kind: 'phone', make: () => phone(r), empty: 0.1 },
        { name: 'city', kind: 'category', make: () => r.skew(CITIES) },
        { name: 'country', kind: 'country', make: () => r.skew(COUNTRIES) },
        { name: 'signup_date', kind: 'date', make: () => isoDate(r, '2020-01-01', '2025-06-01') },
      ] }),
      table(r, m, { path: r.pick(['orders.csv', 'orders_export (2).csv']), subject: 'orders', rows: no, columns: [
        { name: k.o, kind: 'id', make: (i) => ord[i]!, keep: true },
        { name: k.c, kind: 'id', make: refs(r, cust, orphans, 'C'), keep: true },
        { name: 'order_date', kind: 'date', make: () => isoDate(r, '2024-01-01', '2025-06-30') },
        { name: 'status', kind: 'category', make: () => r.skew(['Shipped', 'Pending', 'Cancelled', 'Returned']) },
        { name: 'total', kind: 'money', make: () => amount(r, 20, 5000) },
        note(r, 'notes'),
      ] }),
      table(r, m, { path: 'order_items.csv', subject: 'order lines', rows: no, columns: [
        { name: k.o, kind: 'id', make: refs(r, ord, 0, 'O'), keep: true },
        { name: k.p, kind: 'id', make: () => r.pick(prod), keep: true },
        { name: 'qty', kind: 'number', make: () => String(r.int(1, 6)) },
        { name: 'unit_price', kind: 'money', make: () => amount(r, 10, 900) },
      ] }),
      table(r, m, { path: 'products.csv', subject: 'products', rows: 45, columns: [
        { name: k.p, kind: 'id', make: (i) => prod[i]!, keep: true },
        { name: 'product_name', kind: 'text', make: (i) => `${r.pick(['Lamp', 'Chair', 'Desk', 'Shelf'])} Model ${r.pick(['A', 'B', 'C'])}${i + 1}`, keep: true },
        { name: 'category', kind: 'category', make: () => r.pick(['Lighting', 'Seating', 'Storage', 'Outdoor']) },
        { name: 'price', kind: 'money', make: () => amount(r, 10, 900) },
        { name: 'in_stock', kind: 'yes/no', make: () => r.pick(['Yes', 'No']) },
      ] }),
      table(r, m, { path: 'payments.csv', subject: 'payments', rows: Math.round(no * 0.9), columns: [
        { name: 'payment_id', kind: 'id', make: (i) => String(i + 1), keep: true },
        { name: k.o, kind: 'id', make: refs(r, ord, orphans, 'O'), keep: true },
        { name: 'paid_on', kind: 'date', make: () => isoDate(r, '2024-01-01', '2025-06-30') },
        { name: 'method', kind: 'category', make: () => r.skew(['Card', 'EFT', 'Cash', 'M-Pesa']) },
        { name: 'amount_paid', kind: 'money', make: () => amount(r, 20, 5000) },
      ] }),
    ],
    joins: [
      { a: ['customers', k.own], b: ['orders', k.c], type: 'one-to-many', grade: 'true' },
      { a: ['orders', k.o], b: ['order_items.csv', k.o], type: 'one-to-many', grade: 'true' },
      { a: ['products.csv', k.p], b: ['order_items.csv', k.p], type: 'one-to-many', grade: 'true' },
      { a: ['orders', k.o], b: ['payments.csv', k.o], type: 'one-to-many', grade: 'true' },
      { a: ['order_items.csv', k.o], b: ['payments.csv', k.o], type: 'many-to-many', grade: 'fine' },
    ],
    traps: ['payment_id is 1..n and overlaps any other 1..n id', 'order and customer ids are often both 1..n'],
  };
};

const clinic: Template = (r, id, seed) => {
  const m = MESS(r);
  const n = r.int(80, 220);
  const pat = ids(r, n, 'PT');
  const docs = ids(r, 8, 'DR');
  return {
    id, template: 'clinic', seed,
    files: [
      table(r, m, { path: 'patients.csv', subject: 'patients', rows: n, columns: [
        { name: 'Patient No', kind: 'id', make: (i) => pat[i]!, keep: true },
        { name: 'Name', kind: 'name', make: () => person(r) },
        { name: 'Date of Birth', kind: 'date', make: () => isoDate(r, '1940-01-01', '2020-12-31') },
        { name: 'Gender', kind: 'category', make: () => r.pick(['Female', 'Male']) },
        { name: 'Tel', kind: 'phone', make: () => phone(r) },
        { name: 'Medical Aid', kind: 'category', make: () => r.skew(['Discovery', 'Bonitas', 'Momentum', 'None']), empty: 0.1 },
      ] }),
      table(r, m, { path: 'appointments 2025.csv', subject: 'bookings', rows: r.int(200, 500), delimiter: ';', columns: [
        { name: 'Patient', kind: 'id', make: refs(r, pat, 0.03, 'P'), keep: true },
        { name: 'Doctor ID', kind: 'id', make: () => r.pick(docs), keep: true },
        { name: 'Appointment Date', kind: 'date', make: () => isoDate(r, '2025-01-01', '2025-12-01') },
        { name: 'Status', kind: 'category', make: () => r.skew(['Attended', 'No show', 'Cancelled', 'Booked']) },
        { name: 'Fee', kind: 'money', make: () => amount(r, 300, 2500) },
        note(r, 'Comments'),
      ] }),
      table(r, m, { path: 'doctors.csv', subject: 'employees', rows: 8, columns: [
        { name: 'Doctor ID', kind: 'id', make: (i) => docs[i]!, keep: true },
        { name: 'Name', kind: 'name', make: () => `Dr ${person(r)}` },
        { name: 'Speciality', kind: 'category', make: () => r.pick(['GP', 'Paediatrics', 'Cardiology']) },
      ] }),
    ],
    joins: [
      { a: ['patients.csv', 'Patient No'], b: ['appointments 2025.csv', 'Patient'], type: 'one-to-many', grade: 'true' },
      { a: ['doctors.csv', 'Doctor ID'], b: ['appointments 2025.csv', 'Doctor ID'], type: 'one-to-many', grade: 'true' },
    ],
    traps: ['Doctor ids 1..8 fit inside patient numbers 1..n', 'Name in both patients and doctors', '"None" is a real medical aid answer'],
  };
};

const school: Template = (r, id, seed) => {
  const m = MESS(r);
  const n = r.int(100, 300);
  const st = ids(r, n, 'S');
  const grades = ['Grade 8', 'Grade 9', 'Grade 10', 'Grade 11', 'Grade 12'];
  return {
    id, template: 'school', seed,
    files: [
      table(r, m, { path: 'learners.csv', subject: 'students', rows: n, columns: [
        { name: 'student_id', kind: 'id', make: (i) => st[i]!, keep: true },
        { name: 'first_name', kind: 'name', make: () => r.pick(FIRST) },
        { name: 'surname', kind: 'name', make: () => r.pick(LAST) },
        { name: 'grade', kind: 'category', make: () => r.pick(grades) },
        { name: 'dob', kind: 'date', make: () => isoDate(r, '2006-01-01', '2012-12-31') },
        { name: 'parent_email', kind: 'email', make: (i) => mail(r, person(r), i), empty: 0.1 },
      ] }),
      table(r, m, { path: 'marks_term2.csv', subject: 'marks', rows: n * 3, columns: [
        { name: 'student_id', kind: 'id', make: (i) => st[i % n]!, keep: true },
        { name: 'subject', kind: 'category', make: (i) => ['Maths', 'English', 'Science'][Math.floor(i / n)]! },
        { name: 'mark', kind: 'number', make: () => String(r.int(20, 100)), empty: 0.04 },
      ] }),
      table(r, m, { path: 'fees.csv', subject: 'payments', rows: r.int(100, 250), columns: [
        { name: 'receipt_no', kind: 'id', make: (i) => String(5001 + i), keep: true },
        { name: 'learner', kind: 'id', make: () => r.pick(st), keep: true },
        { name: 'paid_date', kind: 'date', make: () => isoDate(r, '2025-01-05', '2025-06-30') },
        { name: 'amount', kind: 'money', make: () => amount(r, 100, 9000) },
      ] }),
    ],
    joins: [
      { a: ['learners.csv', 'student_id'], b: ['marks_term2.csv', 'student_id'], type: 'one-to-many', grade: 'true' },
      { a: ['learners.csv', 'student_id'], b: ['fees.csv', 'learner'], type: 'one-to-many', grade: 'true' },
      { a: ['marks_term2.csv', 'student_id'], b: ['fees.csv', 'learner'], type: 'many-to-many', grade: 'fine' },
    ],
    traps: ['mark (20..100) fits inside student ids 1..n', '"Grade 8" and "Grade 9" differ by one character'],
  };
};

const gym: Template = (r, id, seed) => {
  const m = MESS(r);
  const n = r.int(90, 260);
  const names = Array.from({ length: n }, () => person(r));
  const mails = names.map((x, i) => mail(r, x, i));
  const listB = r.sample(mails, Math.round(n * 0.6)).concat(Array.from({ length: 40 }, (_, i) => mail(r, person(r), 5000 + i)));
  return {
    id, template: 'gym', seed,
    files: [
      table(r, m, { path: 'members.csv', subject: 'customers', rows: n, columns: [
        { name: 'Member #', kind: 'id', make: (i) => String(i + 1), keep: true },
        { name: 'Member Name', kind: 'name', make: (i) => names[i]! },
        { name: 'E-mail', kind: 'email', make: (i) => mails[i]!, keep: true },
        { name: 'Plan', kind: 'category', make: () => r.skew(['Basic', 'Off-peak', 'Premium']) },
        { name: 'Monthly Fee', kind: 'money', make: () => r.pick(['299.00', '449.50', '699.00']) },
        { name: 'Joined', kind: 'date', make: () => isoDate(r, '2019-01-01', '2025-05-31') },
        { name: 'Active', kind: 'yes/no', make: () => r.pick(['Y', 'Y', 'N']) },
      ] }),
      table(r, m, { path: 'newsletter_subscribers.csv', subject: 'customers', rows: listB.length, columns: [
        { name: 'Email Address', kind: 'email', make: (i) => listB[i]!, keep: true },
        { name: 'Subscribed On', kind: 'date', make: () => isoDate(r, '2021-01-01', '2025-05-31') },
        { name: 'Source', kind: 'category', make: () => r.skew(['Website', 'Front desk', 'Event']) },
      ] }),
      table(r, m, { path: 'visits_june.csv', subject: 'events', rows: r.int(200, 500), columns: [
        { name: 'Visit ID', kind: 'id', make: (i) => String(i + 1), keep: true },
        { name: 'Member #', kind: 'id', make: () => String(r.int(1, n)), keep: true },
        { name: 'Date', kind: 'date', make: () => isoDate(r, '2025-06-01', '2025-06-30') },
        { name: 'Minutes', kind: 'number', make: () => String(r.int(15, 150)) },
      ] }),
    ],
    joins: [
      { a: ['members.csv', 'E-mail'], b: ['newsletter_subscribers.csv', 'Email Address'], type: 'one-to-one', grade: 'true' },
      { a: ['members.csv', 'Member #'], b: ['visits_june.csv', 'Member #'], type: 'one-to-many', grade: 'true' },
    ],
    traps: ['Visit ID and Member # are both 1..n', 'Minutes fall inside Member #'],
  };
};

const books: Template = (r, id, seed) => {
  const m = MESS(r);
  const [ns, ni] = [r.int(15, 40), r.int(120, 350)];
  const sup = ids(r, ns, 'SUP');
  const inv = Array.from({ length: ni }, (_, i) => `INV${String(2025000 + i)}`);
  const firms = distinct(ns, (i) => `${r.pick(['Acme', 'Umoja', 'Karoo', 'Zambezi', 'Table Bay', 'Highveld'])} ${r.pick(['Trading', 'Supplies', 'Logistics', 'Foods'])} ${i + 1}`);
  return {
    id, template: 'books', seed,
    files: [
      table(r, m, { path: 'suppliers.csv', subject: 'suppliers', rows: ns, columns: [
        { name: 'supplier_code', kind: 'id', make: (i) => sup[i]!, keep: true },
        { name: 'supplier_name', kind: 'name', make: (i) => firms[i]! },
        { name: 'contact_email', kind: 'email', make: (i) => mail(r, person(r), i) },
        { name: 'country_code', kind: 'country', make: () => r.skew(CODES) },
        { name: 'payment_terms', kind: 'category', make: () => r.pick(['30 days', '60 days', 'COD']) },
      ] }),
      table(r, m, { path: 'invoices_2025.csv', subject: 'invoices', rows: ni, columns: [
        { name: 'invoice_no', kind: 'id', make: (i) => inv[i]!, keep: true },
        { name: 'supplier_code', kind: 'id', make: () => r.pick(sup), keep: true },
        { name: 'invoice_date', kind: 'date', make: () => isoDate(r, '2025-01-01', '2025-06-30') },
        { name: 'due_date', kind: 'date', make: () => isoDate(r, '2025-02-01', '2025-08-30') },
        { name: 'net', kind: 'money', make: () => amount(r, 100, 90000) },
        { name: 'vat', kind: 'money', make: () => amount(r, 15, 13000) },
        { name: 'status', kind: 'category', make: () => r.skew(['Paid', 'Open', 'Overdue']) },
      ] }),
      table(r, m, { path: 'bank_statement_june.csv', subject: 'bank transactions', rows: r.int(120, 300), columns: [
        { name: 'Date', kind: 'date', make: () => isoDate(r, '2025-06-01', '2025-06-30') },
        { name: 'Description', kind: 'text', make: () => `${r.pick(['CARD PURCHASE', 'EFT', 'DEBIT ORDER', 'TRANSFER'])} ${r.pick(LAST).toUpperCase()} ${r.int(100, 999)}`, keep: true },
        { name: 'Amount', kind: 'money', make: () => (r.chance(0.7) ? '-' : '') + amount(r, 20, 9000) },
        { name: 'Balance', kind: 'money', make: () => amount(r, 1000, 200000) },
      ] }),
      table(r, m, { path: 'expenses.csv', subject: 'expenses', rows: r.int(60, 160), columns: [
        { name: 'expense_date', kind: 'date', make: () => isoDate(r, '2025-01-01', '2025-06-30') },
        { name: 'employee', kind: 'name', make: () => person(r) },
        { name: 'category', kind: 'category', make: () => r.skew(['Travel', 'Meals', 'Software', 'Office supplies']) },
        { name: 'amount', kind: 'money', make: () => amount(r, 20, 4000) },
        { name: 'reimbursed', kind: 'yes/no', make: () => r.pick(['yes', 'no']) },
      ] }),
    ],
    joins: [{ a: ['suppliers.csv', 'supplier_code'], b: ['invoices_2025.csv', 'supplier_code'], type: 'one-to-many', grade: 'true' }],
    traps: ['status and category words repeat', 'dates overlap in every file'],
  };
};

const warehouse: Template = (r, id, seed) => {
  const m = MESS(r);
  const skus = distinct(80, () => `SKU${r.int(10000, 99999)}`);
  const wh = ['CPT1', 'JHB1', 'DUR2'];
  const ships = ids(r, 260, 'SH');
  return {
    id, template: 'warehouse', seed,
    files: [
      table(r, m, { path: 'stock/stock_levels.csv', subject: 'stock', rows: 200, columns: [
        { name: 'sku', kind: 'id', make: () => r.pick(skus), keep: true },
        { name: 'warehouse', kind: 'id', make: () => r.pick(wh), keep: true },
        { name: 'on_hand', kind: 'number', make: () => String(r.int(0, 900)) },
        { name: 'reorder_level', kind: 'number', make: () => String(r.int(5, 50)) },
      ] }),
      table(r, m, { path: 'stock/catalogue.csv', subject: 'products', rows: 80, columns: [
        { name: 'item', kind: 'id', make: (i) => skus[i]!, keep: true },
        { name: 'description', kind: 'text', make: (i) => `Steel bracket ${r.int(5, 60)}mm type ${i + 1}`, keep: true },
        { name: 'list_price', kind: 'money', make: () => amount(r, 4, 700) },
        { name: 'size', kind: 'category', make: () => r.pick(['S', 'M', 'L', 'XL']) },
      ] }),
      table(r, m, { path: 'stock/warehouses.csv', subject: 'places', rows: 3, columns: [
        { name: 'code', kind: 'id', make: (i) => wh[i]!, keep: true },
        { name: 'city', kind: 'category', make: (i) => CITIES[i]!, keep: true },
        { name: 'manager', kind: 'name', make: () => person(r) },
      ] }),
      table(r, m, { path: 'shipments.csv', subject: 'shipments', rows: 260, columns: [
        { name: 'shipment_id', kind: 'id', make: (i) => ships[i]!, keep: true },
        { name: 'tracking_number', kind: 'id', make: () => `TRK${r.int(10000000, 99999999)}`, keep: true },
        { name: 'from_warehouse', kind: 'id', make: () => r.pick(wh), keep: true },
        { name: 'dispatched', kind: 'date', make: () => isoDate(r, '2025-01-01', '2025-06-30') },
        { name: 'carrier', kind: 'category', make: () => r.skew(['DHL', 'Aramex', 'PostNet', 'RAM']) },
        { name: 'weight_kg', kind: 'number', make: () => (r.next() * 40).toFixed(1) },
      ] }),
    ],
    joins: [
      { a: ['stock/catalogue.csv', 'item'], b: ['stock/stock_levels.csv', 'sku'], type: 'one-to-many', grade: 'true' },
      { a: ['stock/warehouses.csv', 'code'], b: ['stock/stock_levels.csv', 'warehouse'], type: 'one-to-many', grade: 'true' },
      { a: ['stock/warehouses.csv', 'code'], b: ['shipments.csv', 'from_warehouse'], type: 'one-to-many', grade: 'true' },
      { a: ['stock/stock_levels.csv', 'warehouse'], b: ['shipments.csv', 'from_warehouse'], type: 'many-to-many', grade: 'fine' },
    ],
    traps: ['on_hand and reorder_level share small numbers with shipment ids'],
  };
};

const saas: Template = (r, id, seed) => {
  const m = MESS(r);
  const n = r.int(60, 200);
  const acc = ids(r, n, 'ACC');
  return {
    id, template: 'saas', seed,
    files: [
      table(r, m, { path: 'accounts.csv', subject: 'customers', rows: n, columns: [
        { name: 'account_id', kind: 'id', make: (i) => acc[i]!, keep: true },
        { name: 'company', kind: 'name', make: (i) => `${r.pick(LAST)} ${r.pick(['Ltd', 'Pty', 'Group', 'Labs'])} ${i + 1}` },
        { name: 'billing_email', kind: 'email', make: (i) => mail(r, person(r), i) },
        { name: 'industry', kind: 'category', make: () => r.skew(['Retail', 'Education', 'Healthcare', 'Mining', 'Hospitality']) },
        { name: 'country', kind: 'country', make: () => r.skew(COUNTRIES) },
      ] }),
      table(r, m, { path: 'subs.csv', subject: 'subscriptions', rows: n, columns: [
        { name: 'subscription_id', kind: 'id', make: (i) => String(i + 1), keep: true },
        { name: 'account_id', kind: 'id', make: refs(r, acc, 0.05, 'A'), keep: true },
        { name: 'plan', kind: 'category', make: () => r.skew(['Free', 'Pro', 'Business']) },
        { name: 'renews_on', kind: 'date', make: () => isoDate(r, '2025-07-01', '2026-06-30') },
        { name: 'mrr', kind: 'money', make: () => amount(r, 0, 900) },
      ] }),
      table(r, m, { path: 'support_tickets.csv', subject: 'support tickets', rows: r.int(150, 350), columns: [
        { name: 'ticket_id', kind: 'id', make: (i) => String(i + 1), keep: true },
        { name: 'account', kind: 'id', make: () => r.pick(acc), keep: true },
        { name: 'opened_at', kind: 'date', make: () => isoDate(r, '2025-01-01', '2025-06-30') },
        { name: 'priority', kind: 'category', make: () => r.skew(['Low', 'Medium', 'High']) },
        { name: 'summary', kind: 'text', make: () => `${r.pick(['Cannot', 'Unable to', 'Please help me'])} ${r.pick(['log in', 'export data', 'change plan', 'add a user'])} since ${r.pick(['Monday', 'the update', 'yesterday'])}` },
      ] }),
      table(r, m, { path: 'app_events.csv', subject: 'events', rows: 500, columns: [
        { name: 'event_id', kind: 'id', make: () => uuid(r), keep: true },
        { name: 'account_id', kind: 'id', make: () => r.pick(acc), keep: true },
        { name: 'event', kind: 'category', make: () => r.skew(['login', 'export', 'invite_sent', 'logout']) },
        { name: 'timestamp', kind: 'date', make: () => isoDate(r, '2025-06-01', '2025-06-30') },
      ] }),
    ],
    joins: [
      { a: ['accounts.csv', 'account_id'], b: ['subs.csv', 'account_id'], type: 'one-to-many', grade: 'true' },
      { a: ['accounts.csv', 'account_id'], b: ['support_tickets.csv', 'account'], type: 'one-to-many', grade: 'true' },
      { a: ['accounts.csv', 'account_id'], b: ['app_events.csv', 'account_id'], type: 'one-to-many', grade: 'true' },
      { a: ['subs.csv', 'account_id'], b: ['support_tickets.csv', 'account'], type: 'many-to-many', grade: 'fine' },
      { a: ['subs.csv', 'account_id'], b: ['app_events.csv', 'account_id'], type: 'many-to-many', grade: 'fine' },
      { a: ['support_tickets.csv', 'account'], b: ['app_events.csv', 'account_id'], type: 'many-to-many', grade: 'fine' },
    ],
    traps: ['subscription_id and ticket_id are both 1..n'],
  };
};

const strangers: Template = (r, id, seed) => {
  const m = MESS(r);
  return {
    id, template: 'strangers', seed,
    files: [
      table(r, m, { path: 'employees.csv', subject: 'employees', rows: 120, columns: [
        { name: 'id', kind: 'id', make: (i) => String(i + 1), keep: true },
        { name: 'name', kind: 'name', make: () => person(r) },
        { name: 'job_title', kind: 'category', make: () => r.pick(['Clerk', 'Driver', 'Supervisor', 'Accountant']) },
        { name: 'salary', kind: 'money', make: () => amount(r, 5000, 60000) },
        { name: 'hired', kind: 'date', make: () => isoDate(r, '2008-01-01', '2025-01-31') },
      ] }),
      table(r, m, { path: 'survey-responses.csv', subject: 'survey answers', rows: 180, columns: [
        { name: 'Response ID', kind: 'id', make: (i) => String(i + 1), keep: true },
        { name: 'Q1 How satisfied are you?', kind: 'number', make: () => String(r.int(1, 5)) },
        { name: 'Q2 Would you recommend us?', kind: 'yes/no', make: () => r.pick(['Yes', 'No']) },
        { name: 'Q3 Anything else?', kind: 'text', make: () => r.pick(NOTES), empty: 0.4 },
      ] }),
      table(r, m, { path: 'random_export_7.csv', subject: null, rows: 150, columns: [
        { name: 'id', kind: 'id', make: (i) => String(i + 1), keep: true },
        { name: 'x1', kind: 'number', make: () => (r.next() * 100).toFixed(3) },
        { name: 'x2', kind: 'number', make: () => String(r.int(1, 180)) },
        { name: 'flag', kind: 'yes/no', make: () => String(r.int(0, 1)) },
      ] }),
      table(r, m, { path: 'branches.csv', subject: 'places', rows: 8, columns: [
        { name: 'branch', kind: 'category', make: (i) => CITIES[i]!, keep: true },
        { name: 'address', kind: 'text', make: () => `${r.int(1, 200)} ${r.pick(['Long', 'Main', 'Church'])} Street` },
        { name: 'phone', kind: 'phone', make: () => phone(r) },
      ] }),
    ],
    joins: [],
    traps: ['Four files with nothing in common; three have id 1..n'],
  };
};

/** Dates that all fall early in the month, so nothing in the file says which number is the day. */
const rent: Template = (r, id, seed) => {
  const m: Mess = { ...MESS(r), dates: r.pick([['d/m/y', 'iso'], ['m/d/y', 'iso'], ['d-m-y', 'd/m/y'], ['d/m/y', 'm/d/y', 'iso']] as const), dateMix: 2 };
  const units = distinct(40, () => `${r.pick(['A', 'B', 'C'])}${r.int(1, 9)}0${r.int(1, 9)}`);
  return {
    id, template: 'rent', seed,
    files: [
      table(r, m, { path: 'tenants.csv', subject: 'customers', rows: units.length, columns: [
        { name: 'Unit', kind: 'id', make: (i) => units[i]!, keep: true },
        { name: 'Tenant', kind: 'name', make: () => person(r) },
        { name: 'Cell', kind: 'phone', make: () => phone(r) },
        { name: 'Lease start', kind: 'date', make: () => `20${r.int(18, 25)}-${String(r.int(1, 12)).padStart(2, '0')}-01` },
      ] }),
      table(r, m, { path: 'rent_received.csv', subject: 'payments', rows: 240, columns: [
        { name: 'Unit', kind: 'id', make: () => r.pick(units), keep: true },
        { name: 'Date paid', kind: 'date', make: () => `2025-${String(r.int(1, 12)).padStart(2, '0')}-0${r.int(1, 7)}` },
        { name: 'Rent', kind: 'money', make: () => amount(r, 4000, 16000) },
        { name: 'Paid by', kind: 'category', make: () => r.skew(['EFT', 'Cash', 'Debit order']) },
      ] }),
    ],
    joins: [{ a: ['tenants.csv', 'Unit'], b: ['rent_received.csv', 'Unit'], type: 'one-to-many', grade: 'true' }],
    traps: ['Every date is in the first week of a month, so day and month cannot be told apart'],
  };
};

export const DEV = { webshop, clinic, school, gym, books, warehouse, saas, strangers, rent };
export const DEV_SEEDS = [1, 2, 3, 4, 5];
