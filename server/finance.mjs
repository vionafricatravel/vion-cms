import { recalc } from '../src/operations/costs.js';

function invalid(message) {
  throw Object.assign(new Error(message), {status:422});
}

const isDate = value => typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value) &&
  Number.isFinite(Date.parse(value)) && new Date(value).toISOString().slice(0,10) === value;
const isId = value => typeof value === 'string' && /^[0-9a-f-]{36}$/i.test(value);
const clean = (value = '') => {
  if (typeof value !== 'string' || value.length > 2000) invalid('Invalid finance text.');
  return value.trim();
};
function required(value, message) {
  const text = clean(value);
  if (!text) invalid(message);
  return text;
}
function positive(value, allowZero = false) {
  if (!['number','string'].includes(typeof value) || String(value).trim() === '') invalid('Enter a valid amount.');
  const number = Number(value);
  if (!Number.isFinite(number) || number > 1e12 || number < 0 || (!allowZero && number === 0)) invalid('Enter a valid amount.');
  return number;
}
function tzs(amount, currency = 'TZS', rate, allowZero = false) {
  if (!['TZS','USD'].includes(currency)) invalid('Choose TZS or USD.');
  const original = positive(amount, allowZero);
  return currency === 'TZS' ? original : positive(Math.round(original * positive(rate)), allowZero);
}
const cents = amount => BigInt(Math.round(amount * 100));
const adminTypes = ['Staff salary','Licences','Tools / subscriptions','Internet','Stationery','Water','Electricity'];
const renewals = ['Licences','Tools / subscriptions','Internet'];
const categories = ['Administration','Operational','General','Tour'];
const reportScopes = ['All expenses','Expense category','Expense type','Revenue','Tour payments','Other Income'];

export function validateReportFilters(filters) {
  if (!filters) invalid('Enter report filters.');
  const period = filters.period;
  const start = clean(filters.start);
  const end = clean(filters.end);
  const scope = filters.scope;
  const category = clean(filters.category);
  const expenseType = clean(filters.expenseType);
  const month = value => /^\d{4}-\d{2}$/.test(value) && isDate(value + '-01');
  const year = value => /^\d{4}$/.test(value) && isDate(value + '-01-01');
  const checks = {Day:isDate,'Date range':isDate,Month:month,'Month range':month,Year:year};
  const check = checks[period];
  const range = period === 'Date range' || period === 'Month range';
  if (!Object.hasOwn(checks,period) ||
      !check(start) || (range && (!check(end) || end < start)) || !reportScopes.includes(scope)) {
    invalid('Choose a valid reporting period and scope.');
  }
  if (scope.startsWith('Expense ') && !categories.includes(category)) invalid('Choose an expense category.');
  if (scope === 'Expense type' && !expenseType) invalid('Choose an expense type.');
  return {period,start,end:range ? end : start,scope,category,expenseType,expenseName:clean(filters.expenseName)};
}

export function validateLedger(input) {
  if (!input || !Number.isSafeInteger(input.version) || input.version < 0) invalid('Invalid finance ledger.');
  const {rows, trips, invoices = [], loans = [], reports = []} = input;
  for (const [list, limit] of [[rows,2000],[trips,1000],[invoices,1000],[loans,1000],[reports,200]]) {
    if (!Array.isArray(list) || list.length > limit) invalid('Invalid or oversized finance ledger.');
  }

  const byId = new Map();
  const bookings = new Set();
  const cleanTrips = trips.map(trip => {
    if (!trip || !isId(trip.id) || byId.has(trip.id) ||
        !['Day trip','Multi-day trip'].includes(trip.type) || !isDate(trip.start) || !isDate(trip.end) ||
        trip.end < trip.start || (trip.type === 'Day trip' && trip.start !== trip.end) ||
        !Number.isSafeInteger(trip.guests) || trip.guests < 1) invalid('Check trip details and dates.');
    const record = {
      id:trip.id,type:trip.type,start:trip.start,end:trip.end,guests:trip.guests,
      name:required(trip.name,'Enter the trip name.'),
      guestNames:required(trip.guestNames,'Enter the guest names.'),
      guide:required(trip.guide,'Enter the guide name.'),
      contact:required(trip.contact,'Enter the guide contact.'),
      price:tzs(trip.priceOriginal ?? trip.price,trip.priceCurrency,trip.priceRate,true),
      children:trip.children === true,crater:trip.crater === true,dayAccommodation:trip.dayAccommodation === true
    };
    if (trip.bookingId || trip.quotationId) {
      if (!isId(trip.bookingId) || !isId(trip.quotationId)) invalid('Choose a confirmed booking and quotation.');
      if (bookings.has(trip.bookingId)) invalid('This booking already has a finance trip.');
      bookings.add(trip.bookingId);
      record.bookingId = trip.bookingId;
      record.quotationId = trip.quotationId;
    }
    byId.set(record.id,record);
    return record;
  });

  const received = new Map();
  const cleanRows = rows.map(row => {
    if (!row || !['Expenses','Revenue','Other Income'].includes(row.kind) || !isDate(row.date)) invalid('Check the transaction type and date.');
    const isTourExpense = row.kind==='Expenses' && row.category==='Tour';
    const record = {
      kind:row.kind,date:row.date,method:clean(row.method),currency:'TZS',
      amount:tzs(row.original ?? row.amount,row.currency,row.rate,isTourExpense),
      name:required(row.name,'Enter a transaction name.')
    };
    if (row.kind === 'Revenue') {
      if (!byId.has(row.trip) || !['Deposit','Balance'].includes(row.stage)) invalid('Select a tour and payment stage.');
      record.trip=row.trip;
      record.stage=row.stage;
      record.name=byId.get(row.trip).name;
      record.reference=clean(row.reference);
      received.set(row.trip,(received.get(row.trip) ?? 0n)+cents(record.amount));
    } else if (row.kind === 'Other Income') {
      record.description=clean(row.description);
      record.reference=clean(row.reference);
    } else {
      if (!categories.includes(row.category)) invalid('Choose an expense category.');
      record.category=row.category;
      record.type=clean(row.type);
      record.description=clean(row.description);
      record.comment=clean(row.comment);
      if (row.category === 'Administration' && !adminTypes.includes(record.type)) invalid('Choose an administration expense type.');
      if (renewals.includes(record.type)) {
        if (!isDate(row.expiry)) invalid('Enter the expense expiry date.');
        record.expiry=row.expiry;
      }
      if (isTourExpense) {
        if (!byId.has(row.trip) || !record.type) invalid('Select a trip and enter an expense name.');
        record.trip=row.trip;
        record.name=record.type;
      }
    }
    return record;
  });
  for (const [id, amount] of received) {
    if (amount > cents(byId.get(id).price)) invalid('Payments exceed the agreed trip price.');
  }

  const numbers = new Set();
  const cleanInvoices = invoices.map(invoice => {
    if (!invoice || !isDate(invoice.date) || !isDate(invoice.due) || invoice.due < invoice.date ||
        !['Draft','Issued','Paid','Cancelled'].includes(invoice.status) ||
        (invoice.trip && !byId.has(invoice.trip))) invalid('Check the invoice details, dates and linked tour.');
    const number = required(invoice.number,'Enter an invoice number.');
    if (numbers.has(number.toLowerCase())) invalid('An invoice with this number already exists.');
    numbers.add(number.toLowerCase());
    return {
      number,name:required(invoice.name,'Enter the invoice customer.'),
      trip:invoice.trip || '',date:invoice.date,due:invoice.due,status:invoice.status,
      amount:tzs(invoice.amount),description:clean(invoice.description)
    };
  });
  const cleanLoans = loans.map(loan => {
    if (!loan || !isDate(loan.date) || !isDate(loan.due) || loan.due < loan.date) invalid('Check the loan and repayment dates.');
    const principal = tzs(loan.principal);
    const interest = tzs(loan.interest ?? 0,'TZS',null,true);
    const repaid = tzs(loan.repaid ?? 0,'TZS',null,true);
    if (cents(repaid) > cents(principal) + cents(interest)) invalid('Repayments exceed the total loan amount.');
    return {name:required(loan.name,'Enter the lender.'),principal,interest,repaid,date:loan.date,due:loan.due,comment:clean(loan.comment)};
  });
  const cleanReports = reports.map(report => ({
    name:required(report?.name,'Enter a report name.'),filters:validateReportFilters(report.filters)
  }));
  return {version:input.version,rows:cleanRows,trips:cleanTrips,invoices:cleanInvoices,loans:cleanLoans,reports:cleanReports};
}

export function financeBookingChoice(booking, quotation) {
  if (booking?.status !== 'Confirmed' || !isId(booking.id) ||
      quotation?.kind !== 'quotation' || quotation.bookingId !== booking.id ||
      quotation.status === 'Cancelled' || !isId(quotation.id) || !(quotation.version > 0)) return null;
  let total;
  try { total = Number(recalc(quotation).total); }
  catch { return null; }
  const start = quotation.arrivalDate || booking.arrivalDate || '';
  const end = quotation.departureDate || booking.departureDate || '';
  const isDayTrip = quotation.days.length === 1 && (!start || !end || start === end);
  return {
    bookingId:booking.id,quotationId:quotation.id,
    name:quotation.title || booking.tourName || '',guestNames:booking.fullName || quotation.fullName || '',
    guests:quotation.adults + quotation.kids,children:quotation.kids > 0,
    start,end:end || (isDayTrip ? start : ''),type:isDayTrip ? 'Day trip' : 'Multi-day trip',
    quoteAmount:total,quoteCurrency:quotation.currency
  };
}

export function financeBookingId(quote) {
  return quote?.kind === 'quotation' && isId(quote.bookingId) ? quote.bookingId : null;
}
