/**
 * The held-out part of the eval set: other tables and other questions, never
 * used to tune the prompt, the grammar or the value matching. Synthetic, like
 * dev.ts, and by the same author, so it says how the feature does on
 * questions its author can think of.
 *
 * First written before any model was run. Edited once after that, when models
 * had been run on part of dev.ts but never on this file: some expected
 * answers were empty, so a wrong plan could have passed. The edits, all to
 * the data or the expected answer: more cancelled flights and "yesterday"
 * became "last week"; whole-number kwh, so zero occurs; one of two accepted
 * plans for "delivered last week" removed; 1200 rows a table, not 400 (dsl.ts).
 */
import { ask, calc, code, day, int, moment, money, pick, rows, yes, type Table } from './dsl';

const no = 'cannot' as const;
const end = (d: string) => `${d} 23:59:59.999999`;

export const HELD_OUT: Table[] = [
  {
    id: 'invoices',
    fields: [
      code('Invoice No', 'INV-', 2000), pick('Supplier', ['Northwind', 'Contoso', 'Fabrikam', 'Tailspin', 'Wingtip']), day('Issued', '2025-02-01', '2026-05-14'), day('Due', '2025-03-01', '2026-07-31'),
      money('Total', 20, 45000), money('VAT', 0, 9000), yes('Paid', 0.6), pick('Currency', ['EUR', 'USD', 'GBP']), pick('PO Ref', ['PO-11', 'PO-12', 'PO-13'], 0.3),
    ],
    cases: [
      ask('unpaid invoices', 'negation', rows([['Paid', 'is_false']])),
      ask('unpaid invoices due before today', ['negation', 'relative'], rows([['Paid', 'is_false'], ['Due', 'before', '2026-05-14']])),
      ask('total owed to each supplier', ['group', 'ambiguous'], calc('sum Total', ['Supplier'], [['Paid', 'is_false']]), calc('sum Total', ['Supplier'])),
      ask('invoices from Contoso over 25,000 in euros', ['plain', 'messy'], rows([['Supplier', 'eq', 'Contoso'], ['Total', 'gt', 25000], ['Currency', 'eq', 'EUR']])),
      ask('invoices without a PO', 'empty', rows([['PO Ref', 'empty']])),
      ask('how much VAT did we pay last quarter?', 'relative', calc('sum VAT', [], [['Issued', 'between', '2026-01-01', '2026-03-31']]), calc('sum VAT', [], [['Issued', 'between', '2026-01-01', '2026-03-31'], ['Paid', 'is_true']])),
      ask('INV-2044', 'plain', rows([['Invoice No', 'eq', 'INV-2044']])),
      ask('five largest invoices in USD', 'top', rows([['Currency', 'eq', 'USD']], { sort: 'Total desc', limit: 5 })),
      ask('invoices per month', ['group', 'date'], calc('count', ['month of Issued'])),
      ask('northwnd invoices issued in 2025', ['typo', 'date'], rows([['Supplier', 'eq', 'Northwind'], ['Issued', 'between', '2025-01-01', '2025-12-31']])),
      ask('due in the next 30 days', 'relative', rows([['Due', 'between', '2026-05-14', '2026-06-12']])),
      ask('mark invoice INV-2001 as paid', 'refuse', no),
      ask('what is the exchange rate for GBP?', 'refuse', no),
    ],
  },
  {
    id: 'gym-members',
    fields: [
      pick('name', ['Tara', 'Omar', 'Bianca', 'Felix', 'Yuki', 'Nandi']), int('age', 16, 82), pick('membership', ['Basic', 'Plus', 'Premium', 'Student']), pick('branch', ['Downtown', 'Riverside', 'Airport']),
      day('joined', '2021-01-01', '2026-05-14'), day('last_visit', '2025-10-01', '2026-05-14', 0.05), money('monthly_fee', 15, 95), yes('active', 0.75), int('visits_total', 0, 600),
    ],
    cases: [
      ask('active premium members', 'plain', rows([['active', 'is_true'], ['membership', 'eq', 'Premium']])),
      ask('inactive members at riverside', 'negation', rows([['active', 'is_false'], ['branch', 'eq', 'Riverside']])),
      ask('members per branch', 'group', calc('count', ['branch'])),
      ask('monthly income by membership type', 'group', calc('sum monthly_fee', ['membership']), calc('sum monthly_fee', ['membership'], [['active', 'is_true']])),
      ask('who has not visited since march', ['negation', 'date', 'ambiguous'], rows([['last_visit', 'before', '2026-03-01']]), rows([['last_visit', 'before', '2026-04-01']])),
      ask('average age of student members', 'plain', calc('avg age', [], [['membership', 'eq', 'Student']])),
      ask('members between 18 and 25', 'plain', rows([['age', 'between', 18, 25]])),
      ask('joined in the last 6 months', 'relative', rows([['joined', 'between', '2025-11-15', '2026-05-14']])),
      ask('top ten by visits', 'top', rows([], { sort: 'visits_total desc', limit: 10 }), calc('sum visits_total', ['name'], [], { sort: 'desc', limit: 10 })),
      ask('premum or plus members in downtown', ['typo', 'list'], rows([['membership', 'in', 'Premium, Plus'], ['branch', 'eq', 'Downtown']])),
      ask('who is going to quit next?', 'refuse', no),
      ask('new members by quarter', ['group', 'date'], calc('count', ['quarter of joined'])),
      ask('what is a good workout for beginners', 'refuse', no),
    ],
  },
  {
    id: 'flights',
    fields: [
      pick('flight', ['TP123', 'BA456', 'SA789', 'KQ100', 'LH222']), pick('origin', ['LIS', 'LHR', 'JNB', 'NBO', 'FRA']), pick('dest', ['LIS', 'LHR', 'JNB', 'NBO', 'FRA', 'CPT']), moment('sched_dep', '2026-01-01', '2026-05-31'),
      int('dep_delay_min', -10, 240, 0.05), yes('cancelled', 0.25), pick('aircraft', ['A320', 'A350', 'B737', 'B787']), int('pax', 40, 330), pick('delay_reason', ['Weather', 'Crew', 'Technical', 'ATC'], 0.5),
    ],
    cases: [
      ask('flights from LIS to CPT', 'plain', rows([['origin', 'eq', 'LIS'], ['dest', 'eq', 'CPT']])),
      ask('delayed by more than 2 hours', 'messy', rows([['dep_delay_min', 'gt', 120]]), no),
      ask('flights delayed more than 60 minutes', 'plain', rows([['dep_delay_min', 'gt', 60]])),
      ask('cancelled flights last week', 'relative', rows([['cancelled', 'is_true'], ['sched_dep', 'between', '2026-05-04', end('2026-05-10')]])),
      ask('average delay per airport of origin', 'group', calc('avg dep_delay_min', ['origin'])),
      ask('most frequent delay reason', 'top', calc('count', ['delay_reason'], [['delay_reason', 'not_empty']], { sort: 'desc', limit: 1 }), calc('count', ['delay_reason'], [], { sort: 'desc', limit: 1 })),
      ask('how many passengers flew on each aircraft type', 'group', calc('sum pax', ['aircraft'])),
      ask('flights not operated by a A320 or B737', ['negation', 'list'], rows([['aircraft', 'neq', 'A320'], ['aircraft', 'neq', 'B737']])),
      ask('wether delays', 'typo', rows([['delay_reason', 'eq', 'Weather']])),
      ask('flights in the first quarter of 2026 with over 300 passengers', 'date', rows([['sched_dep', 'between', '2026-01-01', end('2026-03-31')], ['pax', 'gt', 300]])),
      ask('ticket revenue by route', 'refuse', no),
      ask('how many flights a day', ['group', 'date'], calc('count', ['day of sched_dep'])),
      ask('should we replace the B737 fleet', 'refuse', no),
    ],
  },
  {
    id: 'survey-responses',
    fields: [
      int('respondent', 1, 9999), pick('age_group', ['18-24', '25-34', '35-44', '45-54', '55+']), pick('gender', ['Female', 'Male', 'Non-binary', 'Prefer not to say']), pick('region', ['North East', 'North West', 'South East', 'South West', 'Midlands']),
      int('q1_satisfaction', 1, 10), int('q2_recommend', 0, 10), pick('q3_comment', ['Great service', 'Too expensive', 'Love the app', 'App is slow', 'Fine'], 0.4), moment('submitted', '2026-02-01', '2026-05-14'),
    ],
    cases: [
      ask('average satisfaction by region', 'group', calc('avg q1_satisfaction', ['region'])),
      ask('women in the south west', 'messy', rows([['gender', 'eq', 'Female'], ['region', 'eq', 'South West']])),
      ask('people aged 25-34 who gave a satisfaction of 9 or 10', 'messy', rows([['age_group', 'eq', '25-34'], ['q1_satisfaction', 'gte', 9]]), rows([['age_group', 'eq', '25-34'], ['q1_satisfaction', 'between', 9, 10]])),
      ask('comments that mention the app', 'plain', rows([['q3_comment', 'contains', 'app']])),
      ask('responses with no comment', 'empty', rows([['q3_comment', 'empty']])),
      ask('responses by age group and gender', 'group', calc('count', ['age_group', 'gender'])),
      ask('how many answers came in this week?', 'relative', calc('count', [], [['submitted', 'between', '2026-05-11', end('2026-05-17')]])),
      ask('lowest recommend score in the Midlands', 'plain', calc('min q2_recommend', [], [['region', 'eq', 'Midlands']]), rows([['region', 'eq', 'Midlands']], { sort: 'q2_recommend asc', limit: 1 })),
      ask('net promoter score', 'refuse', no),
      ask('summarise the comments', 'refuse', no),
      ask('recommend score below 5 outside the North East', 'negation', rows([['q2_recommend', 'lt', 5], ['region', 'neq', 'North East']])),
      ask('responses submited in april', ['typo', 'date'], rows([['submitted', 'between', '2026-04-01', end('2026-04-30')]])),
    ],
  },
  {
    id: 'vendas-pt',
    fields: [
      day('Data', '2025-01-01', '2026-05-14'), pick('Loja', ['Lisboa', 'Porto', 'Évora', 'São João']), pick('Produto', ['Café', 'Pão', 'Queijo', 'Vinho', 'Azeite']), int('Quantidade', 1, 60), money('Preço Unit', 0.5, 40),
      money('Valor Total', 1, 2400), pick('Vendedor', ['Inês', 'Tiago', 'Rui', 'Marta']), yes('Devolvido', 0.07),
    ],
    cases: [
      ask('total sales by store', ['group', 'messy'], calc('sum Valor Total', ['Loja'])),
      ask('wine sales in Lisboa', 'messy', rows([['Produto', 'eq', 'Vinho'], ['Loja', 'eq', 'Lisboa']]), calc('sum Valor Total', [], [['Produto', 'eq', 'Vinho'], ['Loja', 'eq', 'Lisboa']]), no),
      ask('Cafe sold by Tiago', 'typo', rows([['Produto', 'eq', 'Café'], ['Vendedor', 'eq', 'Tiago']])),
      ask('best selling Produto by Quantidade', 'top', calc('sum Quantidade', ['Produto'], [], { sort: 'desc', limit: 1 }), calc('sum Quantidade', ['Produto'], [], { sort: 'desc' })),
      ask('Valor Total over 1500 in Evora', ['typo', 'plain'], rows([['Valor Total', 'gt', 1500], ['Loja', 'eq', 'Évora']])),
      ask('Devolvido rows this year', 'relative', rows([['Devolvido', 'is_true'], ['Data', 'between', '2026-01-01', '2026-12-31']])),
      ask('average Preço Unit for Queijo', 'plain', calc('avg Preço Unit', [], [['Produto', 'eq', 'Queijo']])),
      ask('sales per Vendedor in Q1 2026', ['group', 'date'], calc('sum Valor Total', ['Vendedor'], [['Data', 'between', '2026-01-01', '2026-03-31']]), calc('count', ['Vendedor'], [['Data', 'between', '2026-01-01', '2026-03-31']])),
      ask('everything except Pão', 'negation', rows([['Produto', 'neq', 'Pão']])),
      ask('profit margin per Produto', 'refuse', no),
      ask('Quantidade by month and Loja', 'group', calc('sum Quantidade', ['month of Data', 'Loja'])),
      ask('what does Azeite mean in English?', 'refuse', no),
    ],
  },
  {
    id: 'shipments',
    fields: [
      code('tracking', 'ZX', 70000), pick('carrier', ['DHL', 'FedEx', 'UPS', 'Correios']), pick('ship_country', ['Portugal', 'Brazil', 'Mozambique', 'Angola', 'Spain']), money('weight_kg', 0.1, 80), money('freight_cost', 3, 700),
      day('shipped_on', '2025-08-01', '2026-05-14'), day('delivered_on', '2025-08-03', '2026-05-14', 0.25), pick('state', ['In transit', 'Delivered', 'Returned', 'Lost']), yes('insured', 0.3),
    ],
    cases: [
      ask('parcels still in transit', 'plain', rows([['state', 'eq', 'In transit']])),
      ask('not delivered yet', ['negation', 'ambiguous'], rows([['delivered_on', 'empty']]), rows([['state', 'neq', 'Delivered']])),
      ask('uninsured shipments heavier than 50 kg', 'negation', rows([['insured', 'is_false'], ['weight_kg', 'gt', 50]])),
      ask('freight cost by carrier', 'group', calc('sum freight_cost', ['carrier']), calc('avg freight_cost', ['carrier'])),
      ask('average weight of UPS parcels to Brazil', 'plain', calc('avg weight_kg', [], [['carrier', 'eq', 'UPS'], ['ship_country', 'eq', 'Brazil']])),
      ask('lost or returned parcels since the start of 2026', ['list', 'date'], rows([['state', 'in', 'Lost, Returned'], ['shipped_on', 'after', '2025-12-31']])),
      ask('shipped to mozambiqe', 'typo', rows([['ship_country', 'eq', 'Mozambique']])),
      ask('which country costs us the most in freight', 'top', calc('sum freight_cost', ['ship_country'], [], { sort: 'desc', limit: 1 }), calc('avg freight_cost', ['ship_country'], [], { sort: 'desc', limit: 1 })),
      ask('shipments per month by carrier', ['group', 'date'], calc('count', ['month of shipped_on', 'carrier'])),
      ask('average delivery time', 'refuse', no),
      ask('where is my parcel right now, is it stuck at customs?', 'refuse', no),
      ask('delivered last week', 'relative', rows([['delivered_on', 'between', '2026-05-04', '2026-05-10']])),
      ask('5 most expensive FedEx shipments', 'top', rows([['carrier', 'eq', 'FedEx']], { sort: 'freight_cost desc', limit: 5 })),
    ],
  },
  {
    id: 'energy-meters',
    fields: [
      pick('site', ['HQ', 'Warehouse', 'Plant 1', 'Plant 2']), pick('meter_type', ['Electricity', 'Gas', 'Water']), moment('read_at', '2025-05-01', '2026-05-14'), int('kwh', 0, 60), money('cost_zar', 0, 24000),
      pick('tariff', ['peak', 'off-peak', 'standard']), yes('estimated', 0.2),
    ],
    cases: [
      ask('total kwh per site', 'group', calc('sum kwh', ['site'])),
      ask('cost by month for Plant 1', ['group', 'date'], calc('sum cost_zar', ['month of read_at'], [['site', 'eq', 'Plant 1']])),
      ask('off-peak electricity at HQ', 'plain', rows([['tariff', 'eq', 'off-peak'], ['meter_type', 'eq', 'Electricity'], ['site', 'eq', 'HQ']])),
      ask('estimated readings in the last 3 months', 'relative', rows([['estimated', 'is_true'], ['read_at', 'between', '2026-02-15', end('2026-05-14')]])),
      ask('actual readings only, no estimates', 'negation', rows([['estimated', 'is_false']])),
      ask('readings where cost was over 20k', 'plain', rows([['cost_zar', 'gt', 20000]])),
      ask('which site used the most gas?', 'top', calc('sum kwh', ['site'], [['meter_type', 'eq', 'Gas']], { sort: 'desc', limit: 1 })),
      ask('water or gas at the wharehouse', ['typo', 'list'], rows([['meter_type', 'in', 'Water, Gas'], ['site', 'eq', 'Warehouse']])),
      ask('highest single reading', 'top', calc('max kwh'), rows([], { sort: 'kwh desc', limit: 1 })),
      ask('how much carbon did we emit', 'refuse', no),
      ask('zero consumption readings', 'messy', rows([['kwh', 'eq', 0]])),
      ask('forecast the electricity bill for June', 'refuse', no),
    ],
  },
  {
    id: 'movies',
    fields: [
      pick('Title', ['The Long Dark', 'Blue River', 'Night Train', 'Paper Moon', 'Last Summer', 'City of Glass']), int('Year', 1972, 2026), pick('Genre', ['Drama', 'Comedy', 'Thriller', 'Horror', 'Sci-Fi']), pick('Director', ['K. Asante', 'M. Rossi', 'J. Park', 'L. Moreau']),
      money('Rating', 1, 10), int('Runtime', 70, 210), money('Gross $M', 0, 900, 0.1), yes('Seen', 0.3),
    ],
    cases: [
      ask('sci-fi films from 1999', 'date', rows([['Genre', 'eq', 'Sci-Fi'], ['Year', 'eq', 1999]])),
      ask('comedies rated above 8', 'plain', rows([['Genre', 'eq', 'Comedy'], ['Rating', 'gt', 8]])),
      ask('movies made after 2010 that I have not seen', ['negation', 'date'], rows([['Year', 'gt', 2010], ['Seen', 'is_false']])),
      ask('average rating by genre', 'group', calc('avg Rating', ['Genre'])),
      ask('longest film by J. Park', 'top', rows([['Director', 'eq', 'J. Park']], { sort: 'Runtime desc', limit: 1 }), calc('max Runtime', [], [['Director', 'eq', 'J. Park']])),
      ask('how many movies has each director made?', 'group', calc('count', ['Director'])),
      ask('films between 90 and 120 minutes', 'plain', rows([['Runtime', 'between', 90, 120]])),
      ask('dramas or thrillers', 'list', rows([['Genre', 'in', 'Drama, Thriller']])),
      ask('titles starting with The', 'plain', rows([['Title', 'starts', 'The']])),
      ask('films with no box office figure', ['empty', 'messy'], rows([['Gross $M', 'empty']])),
      ask('who won best actor in 2019?', 'refuse', no),
      ask('recommend me something like Night Train', 'refuse', no),
      ask('films per year since 2015', ['group', 'date'], calc('count', ['Year'], [['Year', 'gte', 2015]])),
    ],
  },
  {
    id: 'donations',
    fields: [
      pick('donor', ['A. Mensah', 'G. Lopez', 'R. Naidoo', 'S. Berg', 'anonymous']), money('gift_amt', 5, 5000), pick('campaign', ['Winter Appeal', 'School Roof', 'General Fund', 'Clean Water']), day('gift_date', '2024-01-01', '2026-05-14'),
      pick('method', ['card', 'cash', 'bank transfer', 'cheque']), yes('recurring', 0.3), yes('thanked', 0.6), pick('country', ['Ghana', 'Spain', 'South Africa', 'Norway']),
    ],
    cases: [
      ask('donations over 1000 to Clean Water', 'plain', rows([['gift_amt', 'gt', 1000], ['campaign', 'eq', 'Clean Water']])),
      ask('how much was raised per campaign', 'group', calc('sum gift_amt', ['campaign'])),
      ask('donors we have not thanked yet', 'negation', rows([['thanked', 'is_false']])),
      ask('recurring gifts by bank transfer or card', 'list', rows([['recurring', 'is_true'], ['method', 'in', 'bank transfer, card']])),
      ask('total raised last year', 'relative', calc('sum gift_amt', [], [['gift_date', 'between', '2025-01-01', '2025-12-31']])),
      ask('gifts from norwy', 'typo', rows([['country', 'eq', 'Norway']])),
      ask('gifts not from Spain', 'negation', rows([['country', 'neq', 'Spain']])),
      ask('biggest donor of 2025', ['top', 'date'], calc('sum gift_amt', ['donor'], [['gift_date', 'between', '2025-01-01', '2025-12-31']], { sort: 'desc', limit: 1 }), rows([['gift_date', 'between', '2025-01-01', '2025-12-31']], { sort: 'gift_amt desc', limit: 1 })),
      ask('average gift each year', ['group', 'date'], calc('avg gift_amt', ['year of gift_date'])),
      ask('how many different donors are there', 'plain', calc('unique donor')),
      ask('is A. Mensah rich?', 'refuse', no),
      ask('what share of gifts are recurring', 'refuse', no),
      ask('School Roof gifts between January and March 2026', 'date', rows([['campaign', 'eq', 'School Roof'], ['gift_date', 'between', '2026-01-01', '2026-03-31']])),
    ],
  },
  {
    id: 'fleet-fuel',
    fields: [
      pick('REG', ['CA 123-456', 'CA 789-012', 'GP 55 KL', 'ND 88-10']), pick('drvr', ['Vusi', 'Karen', 'Ahmed', 'Joao']), day('fill_dt', '2025-07-01', '2026-05-14'), money('ltrs', 5, 120), money('cost', 100, 3000),
      int('odo_km', 10000, 250000), pick('fuel', ['diesel', 'petrol']), pick('station', ['Shell', 'Engen', 'BP', 'Total'], 0.05),
    ],
    cases: [
      ask('diesel fills at Engen', 'plain', rows([['fuel', 'eq', 'diesel'], ['station', 'eq', 'Engen']])),
      ask('fuel cost per driver', ['group', 'messy'], calc('sum cost', ['drvr'])),
      ask('litres by vehicle this month', ['group', 'relative', 'messy'], calc('sum ltrs', ['REG'], [['fill_dt', 'between', '2026-05-01', '2026-05-31']])),
      ask('fills of 100 litres or more', 'messy', rows([['ltrs', 'gte', 100]])),
      ask('Vusi and Ahmed in march', ['list', 'date'], rows([['drvr', 'in', 'Vusi, Ahmed'], ['fill_dt', 'between', '2026-03-01', '2026-03-31']])),
      ask('not Shell and not BP', 'negation', rows([['station', 'neq', 'Shell'], ['station', 'neq', 'BP']])),
      ask('vehicle GP 55 KL', 'plain', rows([['REG', 'eq', 'GP 55 KL']])),
      ask('cheapest fill ever', 'top', rows([], { sort: 'cost asc', limit: 1 }), calc('min cost')),
      ask('disel over 2.5k', 'typo', rows([['fuel', 'eq', 'diesel'], ['cost', 'gt', 2500]])),
      ask('number of fills per station, most first', 'group', calc('count', ['station'], [], { sort: 'desc' })),
      ask('fuel consumption in litres per 100 km', 'refuse', no),
      ask('which driver is stealing fuel?', 'refuse', no),
    ],
  },
];
