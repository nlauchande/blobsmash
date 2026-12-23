/**
 * The held-out folders. Written before any rule in src/detective/ existed, with file layouts
 * modelled (from memory) on what real systems export: Shopify, Stripe, Northwind, Olist, Chinook,
 * an HR system, Zendesk, and a weather station. Names, places, words and dirt differ from the
 * development folders in dev.ts. Looked at once, after the rules were frozen.
 */
import { amount, distinct, isoDate, Rng, slug, table, uuid, type FolderTruth, type Mess } from './kit';

const FIRST = ['Aoife', 'Bruno', 'Chiara', 'Dmitri', 'Elodie', 'Farouk', 'Greta', 'Hiroshi', 'Ingrid', 'João', 'Katarzyna', 'Luca', 'Mireille', 'Nadia', 'Oskar', 'Priyanka', 'Quentin', 'Rosa', 'Søren', 'Tomás', 'Ulrike', 'Valentina', 'Wei', 'Ximena', 'Yusuf', 'Zofia'];
const LAST = ['Andersen', 'Bianchi', 'Castillo', 'Dubois', 'Eriksson', 'Fischer', 'García', 'Hoffmann', 'Ivanova', 'Jansen', 'Kowalski', 'Lefèvre', 'Moreau', 'Nakamura', 'O’Connor', 'Pereira', 'Quispe', 'Rossi', 'Schmidt', 'Tanaka', 'Ueda', 'Vargas', 'Weber', 'Xu', 'Yamamoto', 'Zimmermann'];
const CITIES = ['Lyon', 'Porto', 'Gdańsk', 'Osaka', 'Turin', 'Malmö', 'Leipzig', 'Sevilla', 'Utrecht', 'Graz', 'Cork', 'Bergen'];
const COUNTRIES = ['Germany', 'France', 'Spain', 'Italy', 'Portugal', 'Poland', 'Sweden', 'Netherlands', 'Austria', 'Ireland', 'Norway', 'Japan'];
const CODES = ['DE', 'FR', 'ES', 'IT', 'PT', 'PL', 'SE', 'NL', 'AT', 'IE', 'NO', 'JP'];
const COMPANY = ['Alpenblick', 'Baltic Traders', 'Casa Verde', 'Delikatessen Nord', 'Escargots Nouveaux', 'Fjordfisk', 'Gourmet Lanchonetes', 'Heli Süßwaren', 'Ikura Foods', 'Karkki Oy', 'Leka Trading', 'Mayumi', 'New Orleans Cajun', 'Pasta Buttini', 'Refrescos Americanas', 'Specialty Biscuits', 'Tokyo Traders', 'Zaanse Snoep'];
const SENTENCES = ['Leave with the neighbour if nobody answers', 'Second attempt; gate code n/a', 'Asked for a call back, no hurry', 'Box was dented but contents fine', 'Prefers afternoon, not before 2', 'Gift wrap please', 'See thread from last week', 'Refund approved by manager, 1,200 total', 'Wrong size sent - exchange', 'All good'];

const MESS = (r: Rng): Mess => ({
  rate: r.pick([0.03, 0.08, 0.15]),
  blanks: ['#N/A', 'NULL', 'none', '--', 'n.a.', '(blank)', 'nil', '?'],
  dates: r.pick([
    ['iso', 'm/d/y', 'mon d, y'],
    ['iso', 'd.m.y', 'd mon y'],
    ['d/m/y', 'd-mon-yy', 'iso'],
    ['iso', 'y/m/d', 'weekday'],
    ['iso-time', 'iso', 'd-m-y'],
  ] as const),
  dateMix: r.int(2, 3),
  numbers: ['€ 1.234,50', '1 234,50 €', "1'234.50", '£1234.50', '1234.50 kr', 'USD 1,234.50', '(1,234.50)', '1234,50'],
  spelling: 0.6,
  typos: 0.4,
  duplicates: 0.4,
  totals: 0.25,
  preamble: 0.3,
  headerAgain: 0.15,
  uniform: r.pick(['d.m.y', 'm/d/y', 'd mon y'] as const),
});

/** In joins, "customers" and "staff" stand for the first file, whose name varies by seed. */
type Template = (r: Rng, id: string, seed: number) => FolderTruth;
const person = (r: Rng) => `${r.pick(FIRST)} ${r.pick(LAST)}`;
const people = (r: Rng, n: number) => distinct(n, () => person(r));
const mail = (r: Rng, name: string, i: number) => `${slug(name.split(' ')[0]!)}.${slug(name.split(' ')[1]!)}${i % 3 ? i : ''}@${r.pick(['posteo.example', 'mailbox.example', 'webmail.example'])}`;
const phone = (r: Rng) => r.pick([() => `+49 ${r.int(30, 89)} ${r.int(1000000, 9999999)}`, () => `+33 ${r.int(1, 9)} ${r.int(10, 99)} ${r.int(10, 99)} ${r.int(10, 99)} ${r.int(10, 99)}`, () => `(0${r.int(10, 99)}) ${r.int(100, 999)}-${r.int(1000, 9999)}`])();

const shopify: Template = (r, id, seed) => {
  const m = MESS(r);
  const n = r.int(60, 260);
  const names = people(r, n);
  const emails = names.map((x, i) => mail(r, x, i));
  const orders = r.int(150, 500);
  const orderNames = Array.from({ length: orders }, (_, i) => `#${1001 + i}`);
  const status = ['paid', 'pending', 'refunded', 'partially_refunded', 'voided'];
  const skus = distinct(40, () => `${r.pick(['TEE', 'MUG', 'CAP', 'BAG'])}-${r.pick(['BLK', 'WHT', 'NVY'])}-${r.int(100, 999)}`);
  const lines = Math.round(orders * 1.7);
  return {
    id, template: 'shopify', seed,
    files: [
      table(r, m, { path: r.pick(['customers_export.csv', 'shop/customers_export_1.csv']), subject: 'customers', rows: n, columns: [
        { name: 'First Name', kind: 'name', make: (i) => names[i]!.split(' ')[0]! },
        { name: 'Last Name', kind: 'name', make: (i) => names[i]!.split(' ')[1]! },
        { name: 'Email', kind: 'email', make: (i) => emails[i]!, keep: true },
        { name: 'Accepts Email Marketing', kind: 'yes/no', make: () => r.pick(['yes', 'no']) },
        { name: 'City', kind: 'category', make: () => r.pick(CITIES) },
        { name: 'Country Code', kind: 'country', make: () => r.skew(CODES) },
        { name: 'Phone', kind: 'phone', make: () => phone(r), empty: 0.3 },
        { name: 'Total Spent', kind: 'money', make: () => amount(r, 0, 2400) },
        { name: 'Total Orders', kind: 'number', make: () => String(r.int(0, 19)) },
        { name: 'Tags', kind: 'category', make: () => r.pick(['vip', 'wholesale', 'newsletter']), empty: 0.6 },
      ] }),
      table(r, m, { path: 'orders_export.csv', subject: 'orders', rows: orders, columns: [
        { name: 'Name', kind: 'id', make: (i) => orderNames[i]!, keep: true },
        { name: 'Email', kind: 'email', make: () => r.pick(emails), keep: true },
        { name: 'Financial Status', kind: 'category', make: () => r.skew(status) },
        { name: 'Paid at', kind: 'date', make: () => isoDate(r, '2024-01-02', '2025-06-30'), empty: 0.05 },
        { name: 'Fulfillment Status', kind: 'category', make: () => r.pick(['fulfilled', 'unfulfilled', 'partial']) },
        { name: 'Currency', kind: 'category', make: () => 'EUR' },
        { name: 'Subtotal', kind: 'money', make: () => amount(r, 9, 640) },
        { name: 'Shipping', kind: 'money', make: () => r.pick(['0.00', '4.90', '9.90']) },
        { name: 'Notes', kind: 'text', make: () => r.pick(SENTENCES), empty: 0.6 },
      ] }),
      table(r, m, { path: 'line-items.csv', subject: 'order lines', rows: lines, columns: [
        { name: 'Order', kind: 'id', make: () => r.pick(orderNames), keep: true },
        { name: 'Lineitem sku', kind: 'id', make: () => r.pick(skus), keep: true },
        { name: 'Lineitem quantity', kind: 'number', make: () => String(r.int(1, 5)) },
        { name: 'Lineitem price', kind: 'money', make: () => amount(r, 5, 120) },
      ] }),
      table(r, m, { path: 'products_export.csv', subject: 'products', rows: 40, columns: [
        { name: 'Variant SKU', kind: 'id', make: (i) => skus[i]!, keep: true },
        { name: 'Title', kind: 'text', make: (i) => `${r.pick(['Classic', 'Heavy', 'Organic', 'Summer'])} ${r.pick(['Tee', 'Mug', 'Cap', 'Tote'])} ${i + 1}`, keep: true },
        { name: 'Vendor', kind: 'category', make: () => r.pick(COMPANY.slice(0, 5)) },
        { name: 'Variant Price', kind: 'money', make: () => amount(r, 5, 120) },
        { name: 'Published', kind: 'yes/no', make: () => r.pick(['TRUE', 'FALSE']) },
      ] }),
    ],
    joins: [
      { a: ['customers', 'Email'], b: ['orders_export.csv', 'Email'], type: 'one-to-many', grade: 'true' },
      { a: ['orders_export.csv', 'Name'], b: ['line-items.csv', 'Order'], type: 'one-to-many', grade: 'true' },
      { a: ['products_export.csv', 'Variant SKU'], b: ['line-items.csv', 'Lineitem sku'], type: 'one-to-many', grade: 'true' },
    ],
    traps: ['Vendor, City and Currency repeat across files', 'Total Orders and Lineitem quantity hold the same small numbers'],
  };
};

const stripe: Template = (r, id, seed) => {
  const m = MESS(r);
  const n = r.int(50, 180);
  const cus = distinct(n, () => `cus_${uuid(r).replace(/-/g, '').slice(0, 14)}`);
  const subs = distinct(Math.round(n * 0.8), () => `sub_${uuid(r).replace(/-/g, '').slice(0, 14)}`);
  const names = people(r, n);
  const charges = r.int(150, 420);
  const inv = distinct(charges, (i) => `in_${uuid(r).slice(0, 8)}${i}`);
  return {
    id, template: 'stripe', seed,
    files: [
      table(r, m, { path: 'unified_customers.csv', subject: 'customers', rows: n, columns: [
        { name: 'id', kind: 'id', make: (i) => cus[i]!, keep: true },
        { name: 'Email', kind: 'email', make: (i) => mail(r, names[i]!, i) },
        { name: 'Name', kind: 'name', make: (i) => names[i]! },
        { name: 'Created (UTC)', kind: 'date', make: () => isoDate(r, '2021-02-01', '2025-05-01') },
        { name: 'Delinquent', kind: 'yes/no', make: () => (r.chance(0.1) ? 'true' : 'false') },
        { name: 'Card Address Country', kind: 'country', make: () => r.skew(CODES) },
      ] }),
      table(r, m, { path: 'unified_payments.csv', subject: 'payments', rows: charges, columns: [
        { name: 'id', kind: 'id', make: () => `ch_${uuid(r).replace(/-/g, '').slice(0, 16)}`, keep: true },
        { name: 'Created date (UTC)', kind: 'date', make: () => isoDate(r, '2024-06-01', '2025-06-01') },
        { name: 'Amount', kind: 'money', make: () => amount(r, 5, 900) },
        { name: 'Amount Refunded', kind: 'money', make: () => (r.chance(0.9) ? '0.00' : amount(r, 5, 100)) },
        { name: 'Currency', kind: 'category', make: () => r.skew(['eur', 'usd', 'gbp']) },
        { name: 'Status', kind: 'category', make: () => r.skew(['Paid', 'Refunded', 'Failed', 'Requires action']) },
        { name: 'Customer ID', kind: 'id', make: () => r.pick(cus), keep: true, empty: 0.05 },
        { name: 'Invoice ID', kind: 'id', make: (i) => inv[i]!, keep: true },
      ] }),
      table(r, m, { path: 'subscriptions.csv', subject: 'subscriptions', rows: subs.length, columns: [
        { name: 'id', kind: 'id', make: (i) => subs[i]!, keep: true },
        { name: 'Customer ID', kind: 'id', make: () => r.pick(cus), keep: true },
        { name: 'Plan', kind: 'category', make: () => r.pick(['Starter monthly', 'Team monthly', 'Team yearly', 'Enterprise']) },
        { name: 'Status', kind: 'category', make: () => r.skew(['active', 'canceled', 'past_due', 'trialing']) },
        { name: 'Current Period Start (UTC)', kind: 'date', make: () => isoDate(r, '2025-04-01', '2025-06-01') },
      ] }),
      table(r, m, { path: 'invoices.csv', subject: 'invoices', rows: charges, columns: [
        { name: 'id', kind: 'id', make: (i) => inv[i]!, keep: true },
        { name: 'Customer', kind: 'id', make: () => r.pick(cus), keep: true },
        { name: 'Amount Due', kind: 'money', make: () => amount(r, 5, 900) },
        { name: 'Due Date (UTC)', kind: 'date', make: () => isoDate(r, '2024-06-15', '2025-07-01') },
        { name: 'Paid', kind: 'yes/no', make: () => r.pick(['true', 'true', 'false']) },
      ] }),
    ],
    joins: [
      { a: ['unified_customers.csv', 'id'], b: ['unified_payments.csv', 'Customer ID'], type: 'one-to-many', grade: 'true' },
      { a: ['unified_customers.csv', 'id'], b: ['subscriptions.csv', 'Customer ID'], type: 'one-to-many', grade: 'true' },
      { a: ['unified_customers.csv', 'id'], b: ['invoices.csv', 'Customer'], type: 'one-to-many', grade: 'true' },
      { a: ['invoices.csv', 'id'], b: ['unified_payments.csv', 'Invoice ID'], type: 'one-to-one', grade: 'true' },
      { a: ['unified_payments.csv', 'Customer ID'], b: ['subscriptions.csv', 'Customer ID'], type: 'many-to-many', grade: 'fine' },
      { a: ['unified_payments.csv', 'Customer ID'], b: ['invoices.csv', 'Customer'], type: 'many-to-many', grade: 'fine' },
      { a: ['subscriptions.csv', 'Customer ID'], b: ['invoices.csv', 'Customer'], type: 'many-to-many', grade: 'fine' },
    ],
    traps: ['Every file has an "id" column', 'Status appears in two files with different meanings'],
  };
};

const northwind: Template = (r, id, seed) => {
  const m = MESS(r);
  const firms = distinct(70, (i) => `${r.pick(COMPANY)} ${r.pick(['GmbH', 'S.A.', 'AB', 'Oy', 'Srl'])}${i > 60 ? ` ${i}` : ''}`);
  const cust = distinct(70, () => Array.from({ length: 5 }, () => 'ABCDEFGHIKLMNOPRSTUVWZ'[r.int(0, 21)]).join(''));
  const orders = r.int(200, 500);
  return {
    id, template: 'northwind', seed,
    files: [
      table(r, m, { path: 'Customers.csv', subject: 'customers', rows: 70, columns: [
        { name: 'CustomerID', kind: 'id', make: (i) => cust[i]!, keep: true },
        { name: 'CompanyName', kind: 'name', make: (i) => firms[i]! },
        { name: 'ContactName', kind: 'name', make: () => person(r) },
        { name: 'ContactTitle', kind: 'category', make: () => r.pick(['Owner', 'Sales Manager', 'Sales Agent', 'Marketing Manager']) },
        { name: 'Country', kind: 'country', make: () => r.pick(COUNTRIES) },
        { name: 'Phone', kind: 'phone', make: () => phone(r) },
      ] }),
      table(r, m, { path: 'Orders.csv', subject: 'orders', rows: orders, columns: [
        { name: 'OrderID', kind: 'id', make: (i) => String(10248 + i), keep: true },
        { name: 'CustomerID', kind: 'id', make: () => r.pick(cust), keep: true },
        { name: 'EmployeeID', kind: 'id', make: () => String(r.int(1, 9)), keep: true },
        { name: 'OrderDate', kind: 'date', make: () => isoDate(r, '1996-07-04', '1998-05-06') },
        { name: 'ShipVia', kind: 'id', make: () => String(r.int(1, 3)), keep: true },
        { name: 'Freight', kind: 'money', make: () => amount(r, 1, 500) },
        { name: 'ShipCountry', kind: 'country', make: () => r.pick(COUNTRIES) },
      ] }),
      table(r, m, { path: 'Employees.csv', subject: 'employees', rows: 9, columns: [
        { name: 'EmployeeID', kind: 'id', make: (i) => String(i + 1), keep: true },
        { name: 'LastName', kind: 'name', make: () => r.pick(LAST) },
        { name: 'FirstName', kind: 'name', make: () => r.pick(FIRST) },
        { name: 'Title', kind: 'category', make: () => r.pick(['Sales Representative', 'Vice President, Sales', 'Sales Manager']) },
        { name: 'HireDate', kind: 'date', make: () => isoDate(r, '1992-04-01', '1994-11-15') },
      ] }),
      table(r, m, { path: 'Products.csv', subject: 'products', rows: 77, columns: [
        { name: 'ProductID', kind: 'id', make: (i) => String(i + 1), keep: true },
        { name: 'ProductName', kind: 'text', make: (i) => `${r.pick(['Chai', 'Chang', 'Aniseed Syrup', 'Tofu', 'Konbu', 'Pavlova', 'Ikura'])} no. ${i + 1}`, keep: true },
        { name: 'SupplierID', kind: 'id', make: () => String(r.int(1, 18)), keep: true },
        { name: 'UnitPrice', kind: 'money', make: () => amount(r, 2, 260) },
        { name: 'UnitsInStock', kind: 'number', make: () => String(r.int(0, 125)) },
        { name: 'Discontinued', kind: 'yes/no', make: () => (r.chance(0.1) ? '1' : '0') },
      ] }),
      table(r, m, { path: 'Suppliers.csv', subject: 'suppliers', rows: 18, columns: [
        { name: 'SupplierID', kind: 'id', make: (i) => String(i + 1), keep: true },
        { name: 'CompanyName', kind: 'name', make: (i) => COMPANY[i]! },
        { name: 'City', kind: 'category', make: () => r.pick(CITIES) },
        { name: 'Country', kind: 'country', make: () => r.pick(COUNTRIES) },
      ] }),
    ],
    joins: [
      { a: ['Customers.csv', 'CustomerID'], b: ['Orders.csv', 'CustomerID'], type: 'one-to-many', grade: 'true' },
      { a: ['Employees.csv', 'EmployeeID'], b: ['Orders.csv', 'EmployeeID'], type: 'one-to-many', grade: 'true' },
      { a: ['Suppliers.csv', 'SupplierID'], b: ['Products.csv', 'SupplierID'], type: 'one-to-many', grade: 'true' },
    ],
    traps: ['EmployeeID, ProductID, SupplierID and ShipVia are all 1..n', 'CompanyName in customers and suppliers', 'Orders.EmployeeID fits inside ProductID'],
  };
};

const olist: Template = (r, id, seed) => {
  const m = MESS(r);
  const n = r.int(120, 300);
  const hex = () => uuid(r).replace(/-/g, '');
  const cust = distinct(n, hex);
  const ord = distinct(n, hex);
  const prod = distinct(60, hex);
  const sellers = distinct(20, hex);
  const states = ['SP', 'RJ', 'MG', 'RS', 'PR', 'BA', 'SC'];
  const cats = ['beleza_saude', 'informatica_acessorios', 'automotivo', 'cama_mesa_banho', 'moveis_decoracao', 'esporte_lazer', 'perfumaria', 'brinquedos'];
  return {
    id, template: 'olist', seed,
    files: [
      table(r, m, { path: 'olist_customers_dataset.csv', subject: 'customers', rows: n, columns: [
        { name: 'customer_id', kind: 'id', make: (i) => cust[i]!, keep: true },
        { name: 'customer_zip_code_prefix', kind: 'id', make: () => String(r.int(1003, 99980)).padStart(5, '0'), keep: true },
        { name: 'customer_city', kind: 'category', make: () => r.skew(['sao paulo', 'rio de janeiro', 'belo horizonte', 'curitiba', 'campinas', 'salvador']) },
        { name: 'customer_state', kind: 'category', make: () => r.skew(states) },
      ] }),
      table(r, m, { path: 'olist_orders_dataset.csv', subject: 'orders', rows: n, columns: [
        { name: 'order_id', kind: 'id', make: (i) => ord[i]!, keep: true },
        { name: 'customer_id', kind: 'id', make: (i) => cust[i]!, keep: true },
        { name: 'order_status', kind: 'category', make: () => r.skew(['delivered', 'shipped', 'canceled', 'invoiced', 'processing']) },
        { name: 'order_purchase_timestamp', kind: 'date', make: () => isoDate(r, '2016-09-04', '2018-10-17') },
        { name: 'order_estimated_delivery_date', kind: 'date', make: () => isoDate(r, '2016-10-04', '2018-11-12') },
      ] }),
      table(r, m, { path: 'olist_order_items_dataset.csv', subject: 'order lines', rows: Math.round(n * 1.4), columns: [
        { name: 'order_id', kind: 'id', make: () => r.pick(ord), keep: true },
        { name: 'order_item_id', kind: 'id', make: () => r.pick(['1', '1', '1', '2', '3']), keep: true },
        { name: 'product_id', kind: 'id', make: () => r.pick(prod), keep: true },
        { name: 'seller_id', kind: 'id', make: () => r.pick(sellers), keep: true },
        { name: 'price', kind: 'money', make: () => amount(r, 9, 700) },
        { name: 'freight_value', kind: 'money', make: () => amount(r, 7, 60) },
      ] }),
      table(r, m, { path: 'olist_order_payments_dataset.csv', subject: 'payments', rows: Math.round(n * 1.1), columns: [
        { name: 'order_id', kind: 'id', make: () => r.pick(ord), keep: true },
        { name: 'payment_sequential', kind: 'number', make: () => String(r.pick([1, 1, 1, 2])) },
        { name: 'payment_type', kind: 'category', make: () => r.skew(['credit_card', 'boleto', 'voucher', 'debit_card']) },
        { name: 'payment_installments', kind: 'number', make: () => String(r.int(1, 10)) },
        { name: 'payment_value', kind: 'money', make: () => amount(r, 9, 900) },
      ] }),
      table(r, m, { path: 'olist_products_dataset.csv', subject: 'products', rows: 60, columns: [
        { name: 'product_id', kind: 'id', make: (i) => prod[i]!, keep: true },
        { name: 'product_category_name', kind: 'category', make: () => r.pick(cats) },
        { name: 'product_weight_g', kind: 'number', make: () => String(r.int(50, 9000)) },
        { name: 'product_photos_qty', kind: 'number', make: () => String(r.int(1, 6)) },
      ] }),
    ],
    joins: [
      { a: ['olist_customers_dataset.csv', 'customer_id'], b: ['olist_orders_dataset.csv', 'customer_id'], type: 'one-to-one', grade: 'true' },
      { a: ['olist_orders_dataset.csv', 'order_id'], b: ['olist_order_items_dataset.csv', 'order_id'], type: 'one-to-many', grade: 'true' },
      { a: ['olist_orders_dataset.csv', 'order_id'], b: ['olist_order_payments_dataset.csv', 'order_id'], type: 'one-to-many', grade: 'true' },
      { a: ['olist_products_dataset.csv', 'product_id'], b: ['olist_order_items_dataset.csv', 'product_id'], type: 'one-to-many', grade: 'true' },
      { a: ['olist_order_items_dataset.csv', 'order_id'], b: ['olist_order_payments_dataset.csv', 'order_id'], type: 'many-to-many', grade: 'fine' },
    ],
    traps: ['order_item_id is 1, 2, 3 and looks like payment_sequential', 'seller_id has no sellers file'],
  };
};

const chinook: Template = (r, id, seed) => {
  const m = MESS(r);
  const artists = distinct(60, (i) => `${r.pick(['The', 'Los', 'Die', 'Les'])} ${r.pick(['Velvet', 'Iron', 'Paper', 'Electric', 'Silent'])} ${r.pick(['Foxes', 'Harbours', 'Lanterns', 'Engines', 'Rivers'])}${i > 40 ? ` ${i}` : ''}`);
  const albums = 110;
  return {
    id, template: 'chinook', seed,
    files: [
      table(r, m, { path: 'music/Artist.csv', subject: null, rows: 60, columns: [
        { name: 'ArtistId', kind: 'id', make: (i) => String(i + 1), keep: true },
        { name: 'Name', kind: 'name', make: (i) => artists[i]! },
      ] }),
      table(r, m, { path: 'music/Album.csv', subject: null, rows: albums, columns: [
        { name: 'AlbumId', kind: 'id', make: (i) => String(i + 1), keep: true },
        { name: 'Title', kind: 'text', make: (i) => `${r.pick(['Live at', 'Songs for', 'Return to', 'Nights in'])} ${r.pick(CITIES)} vol ${i % 7 + 1}`, keep: true },
        { name: 'ArtistId', kind: 'id', make: () => String(r.int(1, 60)), keep: true },
      ] }),
      table(r, m, { path: 'music/Track.csv', subject: null, rows: 420, columns: [
        { name: 'TrackId', kind: 'id', make: (i) => String(i + 1), keep: true },
        { name: 'AlbumId', kind: 'id', make: () => String(r.int(1, albums)), keep: true },
        { name: 'Genre', kind: 'category', make: () => r.skew(['Rock', 'Jazz', 'Metal', 'Latin', 'Blues', 'Hip Hop/Rap', 'None']) },
        { name: 'Milliseconds', kind: 'number', make: () => String(r.int(90000, 420000)) },
        { name: 'UnitPrice', kind: 'money', make: () => r.pick(['0.99', '1.99']) },
      ] }),
      table(r, m, { path: 'Invoice.csv', subject: 'invoices', rows: 300, columns: [
        { name: 'InvoiceId', kind: 'id', make: (i) => String(i + 1), keep: true },
        { name: 'CustomerId', kind: 'id', make: () => String(r.int(1, 59)), keep: true },
        { name: 'InvoiceDate', kind: 'date', make: () => isoDate(r, '2021-01-01', '2025-12-22') },
        { name: 'BillingCountry', kind: 'country', make: () => r.pick(COUNTRIES) },
        { name: 'Total', kind: 'money', make: () => amount(r, 0.99, 25) },
      ] }),
    ],
    joins: [
      { a: ['music/Artist.csv', 'ArtistId'], b: ['music/Album.csv', 'ArtistId'], type: 'one-to-many', grade: 'true' },
      { a: ['music/Album.csv', 'AlbumId'], b: ['music/Track.csv', 'AlbumId'], type: 'one-to-many', grade: 'true' },
    ],
    traps: ['Invoice.CustomerId (1..59) fits inside ArtistId, AlbumId and TrackId, but there is no customer file', '"None" is a real genre'],
  };
};

const hris: Template = (r, id, seed) => {
  const m = MESS(r);
  const n = r.int(80, 240);
  const pad = r.chance(0.5);
  const emp = distinct(n, () => String(r.int(1, 99999))).map((x) => (pad ? x.padStart(6, '0') : `E${x.padStart(5, '0')}`));
  const names = people(r, n);
  const depts = ['Engineering', 'People Operations', 'Finance', 'Legal', 'Customer Success', 'Marketing'];
  const cc = depts.map((_, i) => `CC-${100 + i * 10}`);
  return {
    id, template: 'hris', seed,
    files: [
      table(r, m, { path: r.pick(['Headcount June.csv', 'workers.csv', 'staff_master.csv']), subject: 'employees', rows: n, columns: [
        { name: 'Worker', kind: 'id', make: (i) => emp[i]!, keep: true },
        { name: 'Legal Name', kind: 'name', make: (i) => names[i]! },
        { name: 'Work Email', kind: 'email', make: (i) => mail(r, names[i]!, i) },
        { name: 'Cost Center', kind: 'id', make: () => r.pick(cc), keep: true },
        { name: 'Employment Type', kind: 'category', make: () => r.skew(['Full-time', 'Part-time', 'Contractor', 'Intern']) },
        { name: 'Start Date', kind: 'date', make: () => isoDate(r, '2010-01-04', '2025-06-02') },
        { name: 'Annual Salary', kind: 'money', make: () => amount(r, 28000, 145000) },
      ] }),
      table(r, m, { path: 'cost centers.csv', subject: null, rows: depts.length, columns: [
        { name: 'Code', kind: 'id', make: (i) => cc[i]!, keep: true },
        { name: 'Department', kind: 'category', make: (i) => depts[i]!, keep: true },
        { name: 'Annual Budget', kind: 'money', make: () => amount(r, 200000, 4000000) },
      ] }),
      table(r, m, { path: 'time off.csv', subject: null, rows: r.int(120, 300), columns: [
        { name: 'Worker', kind: 'id', make: () => r.pick(emp), keep: true },
        { name: 'Type', kind: 'category', make: () => r.skew(['Vacation', 'Sick', 'Parental', 'Unpaid']) },
        { name: 'From', kind: 'date', make: () => isoDate(r, '2025-01-01', '2025-08-31') },
        { name: 'Days', kind: 'number', make: () => String(r.int(1, 20)) },
        { name: 'Approved', kind: 'yes/no', make: () => r.pick(['Y', 'N']) },
      ] }),
    ],
    joins: [
      { a: ['staff', 'Worker'], b: ['time off.csv', 'Worker'], type: 'one-to-many', grade: 'true' },
      { a: ['cost centers.csv', 'Code'], b: ['staff', 'Cost Center'], type: 'one-to-many', grade: 'true' },
    ],
    traps: pad ? ['Worker numbers have leading zeros that must survive'] : [],
  };
};

const zendesk: Template = (r, id, seed) => {
  const m = MESS(r);
  const users = r.int(60, 160);
  const uid = distinct(users, () => String(r.int(360000000000, 369999999999)));
  const names = people(r, users);
  const tickets = r.int(160, 420);
  return {
    id, template: 'zendesk', seed,
    files: [
      table(r, m, { path: 'export/tickets.csv', subject: 'support tickets', rows: tickets, columns: [
        { name: 'Ticket ID', kind: 'id', make: (i) => String(4000 + i), keep: true },
        { name: 'Requester ID', kind: 'id', make: () => r.pick(uid), keep: true },
        { name: 'Subject', kind: 'text', make: () => r.pick(SENTENCES), keep: true },
        { name: 'Priority', kind: 'category', make: () => r.skew(['Normal', 'High', 'Low', 'Urgent']) },
        { name: 'Status', kind: 'category', make: () => r.skew(['Solved', 'Closed', 'Open', 'On-hold']) },
        { name: 'Requested', kind: 'date', make: () => isoDate(r, '2024-09-01', '2025-06-20') },
        { name: 'Channel', kind: 'category', make: () => r.pick(['Web form', 'Mail', 'Chat', 'Phone call']) },
      ] }),
      table(r, m, { path: 'export/end_users.csv', subject: 'customers', rows: users, columns: [
        { name: 'User ID', kind: 'id', make: (i) => uid[i]!, keep: true },
        { name: 'Full name', kind: 'name', make: (i) => names[i]! },
        { name: 'Primary email', kind: 'email', make: (i) => mail(r, names[i]!, i) },
        { name: 'Locale', kind: 'category', make: () => r.pick(['de-DE', 'fr-FR', 'es-ES', 'it-IT']) },
        { name: 'Last login', kind: 'date', make: () => isoDate(r, '2025-01-01', '2025-06-20'), empty: 0.2 },
      ] }),
      table(r, m, { path: 'export/csat.csv', subject: 'survey answers', rows: Math.round(tickets / 3), columns: [
        { name: 'Ticket', kind: 'id', make: (i) => String(4000 + i * 3), keep: true },
        { name: 'Score', kind: 'number', make: () => String(r.int(1, 5)) },
        { name: 'Comment', kind: 'text', make: () => r.pick(SENTENCES), empty: 0.4 },
      ] }),
    ],
    joins: [
      { a: ['export/end_users.csv', 'User ID'], b: ['export/tickets.csv', 'Requester ID'], type: 'one-to-many', grade: 'true' },
      { a: ['export/tickets.csv', 'Ticket ID'], b: ['export/csat.csv', 'Ticket'], type: 'one-to-one', grade: 'true' },
    ],
    traps: ['Scores are 1..5'],
  };
};

const weather: Template = (r, id, seed) => {
  const m = MESS(r);
  const st = distinct(12, () => `WS${r.int(100, 999)}`);
  return {
    id, template: 'weather', seed,
    files: [
      table(r, m, { path: 'stations.csv', subject: null, rows: 12, columns: [
        { name: 'station', kind: 'id', make: (i) => st[i]!, keep: true },
        { name: 'site', kind: 'category', make: (i) => CITIES[i]!, keep: true },
        { name: 'elevation_m', kind: 'number', make: () => String(r.int(0, 1800)) },
        { name: 'country', kind: 'country', make: () => r.pick(CODES), keep: true },
      ] }),
      table(r, m, { path: 'readings_2025.csv', subject: 'readings', rows: 600, columns: [
        { name: 'station_code', kind: 'id', make: () => r.pick(st), keep: true },
        { name: 'observed_on', kind: 'date', make: () => isoDate(r, '2025-01-01', '2025-06-30') },
        { name: 'temp_c', kind: 'number', make: () => (r.next() * 40 - 10).toFixed(1) },
        { name: 'humidity', kind: 'number', make: () => String(r.int(20, 100)) },
        { name: 'condition', kind: 'category', make: () => r.skew(['Clear', 'Overcast', 'Drizzle', 'Thunderstorm']) },
      ] }),
      table(r, m, { path: 'expenses-field-team.csv', subject: 'expenses', rows: 90, delimiter: ';', columns: [
        { name: 'Datum', kind: 'date', make: () => isoDate(r, '2025-01-01', '2025-06-30') },
        { name: 'Paid by', kind: 'name', make: () => r.pick(FIRST) },
        { name: 'Expense type', kind: 'category', make: () => r.skew(['Fuel', 'Lodging', 'Meals', 'Spare parts']) },
        { name: 'Amount', kind: 'money', make: () => amount(r, 4, 480) },
        { name: 'Remarks', kind: 'text', make: () => r.pick(SENTENCES), empty: 0.5 },
      ] }),
    ],
    joins: [{ a: ['stations.csv', 'station'], b: ['readings_2025.csv', 'station_code'], type: 'one-to-many', grade: 'true' }],
    traps: ['elevation, humidity and temperature share numbers'],
  };
};

export const HELDOUT = { shopify, stripe, northwind, olist, chinook, hris, zendesk, weather };
export const HELDOUT_SEEDS = [9001, 9002, 9003, 9004, 9005];
