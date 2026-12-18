"use strict";

const pages = ['Dashboard','Tours','Revenue','Expenses','Invoices','Reports','Loans','Settings'];
const categories = ['Administration','Operational','General','Tour'];
const administrationTypes = ['Staff salary','Licences','Tools / subscriptions','Internet','Stationery','Water','Electricity'];
const tripTypes = ['Day trip','Multi-day trip'];
const tripCosts = ['Guide allowance','Fuel','Accommodation','Park fees','Concession fees','Car permit','Crater service'];
const renewals = ['Licences','Tools / subscriptions','Internet'];
const methods = ['Bank transfer','Cash','Card','Mobile money'];
const ledgerKeys = ['rows','trips','invoices','loans','reports'];
const data = {version:0,rows:[],trips:[],invoices:[],loans:[],reports:[]};
const rows = data.rows;
const trips = data.trips;
const currentMonth = new Intl.DateTimeFormat('en-CA',{timeZone:'Africa/Dar_es_Salaam',year:'numeric',month:'2-digit'}).format(new Date());
const today = new Intl.DateTimeFormat('en-CA',{timeZone:'Africa/Dar_es_Salaam',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date());
const currencyFormat = new Intl.NumberFormat('en-TZ',{style:'currency',currency:'TZS',minimumFractionDigits:0,maximumFractionDigits:2});
const fmt = amount => currencyFormat.format(amount);
const roundCents = amount => Math.round(amount * 100) / 100;
const sum = items => roundCents(items.reduce((total,item) => total+item.amount,0));
const esc = value => String(value ?? '').replace(/[&<>"']/g,char=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[char]));
const showDate = value => /^\d{4}-\d{2}-\d{2}$/.test(value ?? '') ? value.split('-').reverse().join('/') : value || '';
const readDate = value => value.split('/').reverse().join('-');
const isDate = value => /^\d{4}-\d{2}-\d{2}$/.test(value) && Number.isFinite(Date.parse(value)) &&
  new Date(value).toISOString().slice(0,10) === value;
const newest = (a,b) => b.date.localeCompare(a.date);
const scoped = month => rows.filter(row => row.date.startsWith(month));
const totals = items => ({
  revenue:sum(items.filter(row=>row.kind==='Revenue')),
  other:sum(items.filter(row=>row.kind==='Other Income')),
  out:sum(items.filter(row=>row.kind==='Expenses')),
});
const tripTotal = trip => totals(rows.filter(row=>row.trip===trip.id));
const outstanding = (trip, received) => Math.max(0,roundCents(trip.price-received));

const view = document.querySelector('#view');
const nav = document.querySelector('nav');
const pageActions = document.querySelector('#finance-page-actions');
const dateMonth = document.querySelector('#month');
const notice = document.querySelector('#notice');
const preview = document.querySelector('#expense-preview');
const usdDialog = document.querySelector('#usd-converter');
const bookingsDialog = document.querySelector('#confirmed-bookings');
let page = 'Dashboard';
let expenseCategory = '';
let expenseType = '';
let tripId = '';
let editor = null;
let tripExpense = null;
let usdTarget = null;
let savedReportIndex = null;
let busy = true;
dateMonth.value = currentMonth;

const field = (label,name,type='text',value='',attrs='') =>
  `<label>${esc(label)}<input name="${name}" type="${type}" value="${esc(value)}" ${attrs}></label>`;
const select = (label,name,options,value='',attrs='') => `<label>${esc(label)}<select name="${name}" aria-label="${esc(label)}" ${attrs}>${options.map(item=>{
  const [key,text] = Array.isArray(item) ? item : [item,item];
  return `<option value="${esc(key)}"${key===value?' selected':''}>${esc(text)}</option>`;
}).join('')}</select></label>`;
const notes = (label,name,value='') => `<label class="wide">${esc(label)}<textarea aria-label="${esc(label)}" name="${name}" rows="2" maxlength="2000">${esc(value)}</textarea></label>`;
const dateField = (label,name,value) => field(label,name,'date',value,'required');
const paidDateField = value => field('Date paid (dd/mm/yyyy)','date','text',showDate(value),
  'required inputmode="numeric" placeholder="dd/mm/yyyy" pattern="[0-9]{2}/[0-9]{2}/[0-9]{4}"');
const methodField = value => select('Payment method','method',value&&!methods.includes(value)?[value,...methods]:methods,value||methods[0],'required');
const amountField = (label,key,value,allowZero=false) => `<div class="form-grid" data-money-field>
  ${field(label,key,'number',value,`required min="${allowZero?'0':'0.01'}" max="1000000000000" step="0.01"`)}
  ${select('Currency','inputCurrency',['TZS','USD'],'TZS')}
</div>`;
const tripOptions = (exclude='') => trips.filter(t=>t.id!==exclude).map(t=>[t.id,t.name+' ('+showDate(t.start)+')']);
const tripSelect = (label,value='',optional=false) =>
  select(label,'trip',[['',optional?'No linked tour':'Select a confirmed tour'],...tripOptions()],value,optional?'':'required');
const actions = (save='Save',cancel='cancel') =>
  `<div class="wide form-actions"><button type="submit">${esc(save)}</button> <button type="button" data-action="${cancel}">Cancel</button></div>`;
const table = (headers,body,empty='No records.',rowActions=null) => body.length ?
  `<div class="scroll"><table><thead><tr>${headers.map(h=>`<th scope="col">${esc(h)}</th>`).join('')}${rowActions?'<th scope="col">Actions</th>':''}</tr></thead><tbody>${
    body.map((record,index)=>`<tr>${record.map(cell=>`<td>${esc(cell)}</td>`).join('')}${rowActions?`<td><div class="checks">${rowActions(index)}</div></td>`:''}</tr>`).join('')
  }</tbody></table></div>` : `<p class="muted">${esc(empty)}</p>`;
const button = (label,action,record='',style='') =>
  `<button type="button" data-action="${action}" data-record="${esc(record)}"${style?` class="${style}"`:''}>${esc(label)}</button>`;
const recordButtons = (kind,index) => button('Edit','edit-'+kind,index)+button('Delete','delete-'+kind,index,'danger');
const metric = (label,value) => `<div class="metric">${esc(label)}<strong>${fmt(value)}</strong></div>`;
const entryName = row => row.category==='Tour' ? row.type : row.name;
const entries = items => table(['Date','Entry','Category / payment','Amount (TZS)'],
  items.map(row=>[showDate(row.date),entryName(row),[row.category,row.type||row.stage].filter(Boolean).join(' / '),fmt(row.amount)]),'No records for this month.');

function dashboard(items){
 const t=totals(items),incoming=t.revenue+t.other,net=incoming-t.out;
 const end=new Date((dateMonth.value||currentMonth)+'-01T12:00:00Z');
 const points=Array.from({length:6},(_,i)=>{const d=new Date(end);d.setUTCMonth(d.getUTCMonth()+i-5);return [d.toISOString().slice(0,7),d.toLocaleString('en',{month:'short',timeZone:'UTC'})];}).map(([key,label])=>{const m=totals(scoped(key));return {label,in:m.revenue+m.other,out:m.out};});
 const max=Math.max(1,...points.flatMap(p=>[p.in,p.out]));
 const share=incoming+t.out?incoming/(incoming+t.out)*100:0;
 return `<div class="cards">${metric('Tour revenue received',t.revenue)}${metric('Other income received',t.other)}${metric('Expenses paid',t.out)}</div>
 <div class="grid"><section class="panel"><h2>Cash flow</h2><p><strong>${fmt(net)}</strong> <span class="muted">net cash this month</span></p><div class="bars">${points.map(p=>`<div class="month"><div class="pair"><div class="bar" style="height:${p.in/max*100}%" title="Received ${fmt(p.in)}"></div><div class="bar out" style="height:${p.out/max*100}%" title="Paid ${fmt(p.out)}"></div></div>${p.label}</div>`).join('')}</div><p class="muted">Dark · received &nbsp; Gold · paid</p></section>
 <section class="panel"><h2>Profit &amp; loss</h2><div class="ring" style="background:conic-gradient(#9eb18b ${share}%,#e7bd61 0)"><span>${fmt(net)}</span></div><p>Cash basis · receipts vs expenses</p><p>Received ${fmt(incoming)}<br>Paid ${fmt(t.out)}</p></section></div><section class="panel"><h2>Recent transactions</h2>${entries([...items].sort((a,b)=>b.date.localeCompare(a.date)).slice(0,6))}</section>`;
}

function toursPage() {
  const trip = trips.find(item=>item.id===tripId);
  if (trip) {
    const total = tripTotal(trip);
    return `<p>${button('Back to tours','trip-list')}</p>
      <section class="panel"><div class="row"><div><h2>${esc(trip.name)}</h2>
      <p class="muted">${esc(trip.type)} · ${showDate(trip.start)} to ${showDate(trip.end)} · ${trip.guests} guests</p></div>
      <div class="checks">${button('Edit trip','edit-trip',trip.id)}${button('Delete trip','delete-trip',trip.id,'danger')}</div></div>
      <dl class="trip-details"><dt>Guest names</dt><dd>${esc(trip.guestNames)}</dd><dt>Guide</dt><dd>${esc(trip.guide)}</dd>
      <dt>Guide contact</dt><dd>${esc(trip.contact)}</dd><dt>Trip entry</dt><dd>${trip.bookingId?'From a confirmed CMS booking':'Manual entry'}</dd></dl></section>
      <div class="cards">${metric('Agreed trip price',trip.price)}${metric('Payments received',total.revenue)}${metric('Balance due',outstanding(trip,total.revenue))}</div>
      ${tripExpenses(trip.id)}`;
  }
  const list = [...trips].sort((a,b)=>b.start.localeCompare(a.start));
  return `<section class="panel"><h2>Tour trips</h2>${table(
    ['Tour','Start date','Guests','Agreed price','Payments received','Tour expenses','Trip profit (projected)'],
    list.map(t=>{
      const total=tripTotal(t);
      return [t.name,showDate(t.start),t.guests,fmt(t.price),fmt(total.revenue),fmt(total.out),fmt(roundCents(t.price-total.out))];
    }), 'No tour trips yet.', index=>{
      const id=list[index].id;
      return button('Open trip','open-trip',id)+recordButtons('trip',id);
    })}</section>`;
}
function tripExpenses(id, staged=null) {
  const list = staged ?? rows.filter(row=>row.kind==='Expenses'&&row.trip===id);
  const price = staged ? editor.draft.price : trips.find(row=>row.id===id)?.price;
  return `<section class="panel expense-category"><div class="row"><h2>Trip expenses</h2>
    ${button('Add expense','new-trip-expense',id)}</div>
    ${tripExpense ? tripExpenseEditor() : ''}
    ${table(['Expense name','Date paid','Payment method','Comment','Amount (TZS)'],
      list.map(row=>[entryName(row),showDate(row.date),row.method,row.comment,fmt(row.amount)]),'No expenses added for this trip.',
      index=>recordButtons(staged?'staged-expense':'expense',staged?index:rows.indexOf(list[index])))}
    <div class="trip-summary"><strong>Total expenses ${fmt(sum(list))}</strong>
    <strong>Trip profit (projected) ${price===''||price===undefined?'—':fmt(roundCents(Number(price)-sum(list)))}</strong>
    <span class="muted">Agreed trip price less trip expenses</span></div></section>`;
}
function revenuePage() {
  const list = rows.filter(row=>row.kind!=='Expenses').sort(newest);
  return `<section class="panel"><div class="row"><h2>Payments received</h2><strong>Total received ${fmt(sum(list))}</strong></div>
    ${table(['Date received','Source / tour','Income type','Description / stage','Payment method','Reference','Amount (TZS)'],
      list.map(row=>[showDate(row.date),row.name,row.kind==='Revenue'?'Tour payment':'Other income',
        row.kind==='Revenue'?row.stage:row.description,row.method,row.reference,fmt(row.amount)]),
      'No payments recorded yet.', index=>recordButtons('payment',rows.indexOf(list[index])))}</section>`;
}
function paymentEditor() {
  const row = editor.draft;
  const tour = row.kind !== 'Other Income';
  return `<section class="panel expense-editor"><h2>${editor.index===null?'Add confirmed payment':'Edit payment'}</h2>
    <form id="payment">
    ${select('Income type','kind',[['Revenue','Tour payment'],['Other Income','Other income']],row.kind)}
    ${tour?tripSelect('Confirmed tour',row.trip)+select('Payment stage','stage',['Deposit','Balance'],row.stage):
      field('Source of income','name','text',row.name,'required maxlength="2000"')+notes('Description','description',row.description)}
    ${dateField('Date received','date',row.date)}
    ${methodField(row.method)}${field('Payment reference','reference','text',row.reference,'maxlength="2000"')}
    ${amountField('Amount (TZS)','amount',row.amount)}
    ${actions('Save payment')}</form></section>`;
}
function expensePage() {
  const paid = scoped(dateMonth.value).filter(row=>row.kind==='Expenses');
  const list = paid.filter(row=>(!expenseCategory||row.category===expenseCategory)&&(!expenseType||row.type===expenseType)).sort(newest);
  const options = expenseCategory==='Administration'?administrationTypes:
    expenseCategory==='Tour'?expenseTypes('Tour'):[];
  return `<section class="expense-summary"><div><h2>${expenseCategory?esc(expenseCategory)+' expenses':'Monthly expenses'}</h2>
    <p>Total paid in the selected month</p></div><strong>${fmt(sum(list))}</strong></section>
    <div class="expense-overview">${categories.map(category=>`<article class="panel expense-card"><h2>${category}</h2>
      <strong>${fmt(sum(paid.filter(row=>row.category===category)))}</strong>${button('View','expense-category',category)}</article>`).join('')}</div>
    <section class="panel expense-category"><div class="row"><h2>Expense records</h2>
      <div class="checks">${expenseCategory?button('All categories','all-expenses'):''}
        ${options.length?select('Expense type','filterExpenseType',[['','All types'],...options],expenseType):''}</div></div>
    ${table(['Date paid','Expense','Category','Tour','Amount'],list.map(row=>[showDate(row.date),entryName(row),row.category,
      row.trip?trips.find(trip=>trip.id===row.trip)?.name:'',fmt(row.amount)]),'No expenses in this view.',index=>{
      const rowIndex=rows.indexOf(list[index]);
      return button('Preview','preview-expense',rowIndex)+recordButtons('expense',rowIndex);
    })}</section>`;
}
function expenseTypes(category) {
  if (category==='Administration') return administrationTypes;
  return [...new Set([...tripCosts,...rows.filter(row=>row.category==='Tour'&&row.type).map(row=>row.type)])];
}
function expenseEditor() {
  const row=editor.draft;
  const type = row.category==='Administration' ? select('Expense type','type',administrationTypes,row.type) : '';
  const tour = row.category === 'Tour';
  const named = tour ? tourExpenseName(row) : field(row.type==='Staff salary'?'Staff name':row.category==='General'?'Product name':'Expense name','name','text',row.name,'required maxlength="2000"');
  return `<section class="panel expense-editor"><h2>${editor.index===null?'Add expense':'Edit expense'}</h2><form id="expense">
    ${select('Expense category','category',categories,row.category)}${type}${tour?tripSelect('Confirmed tour',row.trip):''}${named}
    ${row.type==='Staff salary'||tour?'':notes('Description','description',row.description)}
    ${paidDateField(row.date)}${methodField(row.method)}${amountField('Amount (TZS)','amount',row.amount)}
    ${renewals.includes(row.type)&&!tour?dateField('Expiry / due date','expiry',row.expiry):''}
    ${notes('Comment','comment',row.comment)}${actions('Save expense')}</form></section>`;
}
function tourExpenseName(row) {
  const custom = row.type && !tripCosts.includes(row.type);
  return `${select('Expense name','expenseName',[['','Choose an expense'],...tripCosts,['custom','Enter a custom name']],
    custom?'custom':row.type,'required')}
    <div data-custom-expense ${custom?'':'hidden'}>${field('Custom expense name','customType','text',custom?row.type:'',custom?'required maxlength="2000"':'disabled maxlength="2000"')}</div>`;
}
function tripExpenseEditor() {
  const {draft,index} = tripExpense;
  return `<form id="trip-expense" class="trip-cost-card"><h3 class="wide">${index===null?'Add one trip expense':'Edit trip expense'}</h3>
    ${tourExpenseName(draft)}${amountField('Amount (TZS)','amount',draft.amount)}
    ${paidDateField(draft.date)}${methodField(draft.method)}
    ${notes('Comment','comment',draft.comment)}${actions('Save expense','cancel-trip-expense')}</form>`;
}
function tripEditor() {
  const trip = editor.draft;
  return `<section class="panel expense-editor"><div class="row"><h2>${editor.isNew?'Add new trip':'Edit trip'}</h2>
    ${editor.isNew?button('Fetch confirmed booking','fetch-bookings'):''}</div>
    ${trip.bookingId?'<p class="muted">Details copied from a confirmed booking and saved quotation.</p>':
      editor.isNew?'<p class="muted">Fetch a confirmed booking with a saved quotation or enter the trip details manually.</p>':''}
    <form id="trip">
      ${field('Tour name','name','text',trip.name,'required maxlength="2000"')}${select('Trip type','type',tripTypes,trip.type)}
      ${dateField('Start date','start',trip.start)}${dateField('End date','end',trip.end)}
      ${field('Guest count','guests','number',trip.guests,'required min="1" step="1"')}
      ${field('Guest names','guestNames','text',trip.guestNames,'required maxlength="2000"')}
      ${field('Guide name','guide','text',trip.guide,'required maxlength="2000"')}
      ${field('Guide contact','contact','tel',trip.contact,'required maxlength="2000"')}
      ${amountField('Agreed trip price (TZS)','price',trip.price,true)}
      ${actions('Save trip')}
    </form></section>${editor.isNew?tripExpenses(trip.id,editor.costs):''}`;
}
function showExpense(row) {
  if (!row) return;
  const trip = trips.find(t=>t.id===row.trip);
  preview.querySelector('dl').innerHTML = [['Expense name',entryName(row)],['Tour',trip?.name],
    ['Category',row.category],['Description',row.description],['Date paid',showDate(row.date)],
    ['Amount (TZS)',fmt(row.amount)],['Payment method',row.method],['Comment',row.comment],['Expiry',showDate(row.expiry)]]
    .filter(([,value])=>value).map(([label,value])=>`<dt>${esc(label)}</dt><dd>${esc(value)}</dd>`).join('');
  preview.showModal();
}
function registerPage(kind) {
  const invoices = kind==='invoice';
  const list = data[invoices?'invoices':'loans'];
  return `${invoices?invoiceBalances():''}<section class="panel"><h2>${invoices?'Invoice register':'Loan register'}</h2>
    ${table(invoices?['Invoice no.','Customer','Issued','Due','Status','Amount (TZS)']:
      ['Lender','Received','Repayment due','Principal (TZS)','Interest (TZS)','Repaid (TZS)','Outstanding (TZS)'],
      list.map(row=>invoices?[row.number,row.name,showDate(row.date),showDate(row.due),row.status,fmt(row.amount)]:
        [row.name,showDate(row.date),showDate(row.due),fmt(row.principal),fmt(row.interest),fmt(row.repaid),fmt(roundCents(row.principal+row.interest-row.repaid))]),
      invoices?'No invoices yet.':'No loans yet.',index=>recordButtons(kind,index))}</section>`;
}
function invoiceBalances() {
  return `<section class="panel"><h2>Tour balances</h2>${table(['Tour','Agreed price','Received','Outstanding'],
    trips.map(trip=>{
      const paid=tripTotal(trip).revenue;
      return [trip.name,fmt(trip.price),fmt(paid),fmt(outstanding(trip,paid))];
    }),'No confirmed trips yet.')}</section>`;
}
function registerEditor(kind) {
  const row=editor.draft;
  const invoice=kind==='invoice';
  return `<section class="panel expense-editor"><h2>${editor.index===null?'Add':'Edit'} ${kind}</h2><form id="${kind}">
    ${invoice?field('Invoice number','number','text',row.number,'required maxlength="2000"'):''}
    ${field(invoice?'Customer':'Lender','name','text',row.name,'required maxlength="2000"')}
    ${invoice?tripSelect('Linked tour (optional)',row.trip,true):''}
    ${dateField(invoice?'Issue date':'Date received','date',row.date)}${dateField(invoice?'Due date':'Repayment due date','due',row.due)}
    ${invoice?select('Status','status',['Draft','Issued','Paid','Cancelled'],row.status):''}
    ${invoice?amountField('Invoice amount (TZS)','amount',row.amount):
      amountField('Principal (TZS)','principal',row.principal)+amountField('Interest (TZS)','interest',row.interest,true)+
      amountField('Repaid (TZS)','repaid',row.repaid,true)}
    ${invoice?notes('Description','description',row.description):notes('Comment','comment',row.comment)}
    ${actions('Save '+kind)}</form></section>`;
}

const periodInputs = {Day:'date','Date range':'date',Month:'month','Month range':'month',Year:'number'};
const reportScopes = ['All expenses','Expense category','Expense type','Revenue','Tour payments','Other Income'];
const reportFilters = {period:'Month',start:currentMonth,end:currentMonth,scope:'All expenses',category:'Administration',expenseType:administrationTypes[0],expenseName:''};
const reportColumns = ['Date','Entry','Category / type','Payment method','Amount (TZS)'];
const lastDay = month => {
  const [year,value] = month.split('-').map(Number);
  return month+'-'+String(new Date(Date.UTC(year,value,0)).getUTCDate()).padStart(2,'0');
};
let reportName = '';
function reportData() {
  const {period,start,end,scope,category,expenseType,expenseName} = reportFilters;
  let from=start,to=period.includes('range')?end:start;
  if (period.includes('Month')) {from=start+'-01';to=lastDay(to);}
  if (period==='Year') {from=start+'-01-01';to=start+'-12-31';}
  if (!isDate(from)||!isDate(to)||from>to) return null;
  const kind = scope==='Tour payments'?'Revenue':scope==='Other Income'?'Other Income':'Expenses';
  const items = rows.filter(row=>row.date>=from&&row.date<=to&&(scope==='Revenue'?row.kind!=='Expenses':row.kind===kind)&&
    (scope!=='Expense category'||row.category===category)&&
    (scope!=='Expense type'||(row.category===category&&row.type===expenseType))&&
    (row.kind!=='Expenses'||!expenseName.trim()||entryName(row).toLowerCase().includes(expenseName.trim().toLowerCase())))
    .sort((a,b)=>a.date.localeCompare(b.date));
  const heading = scope==='Expense type'?expenseType:scope==='Expense category'?category+' expenses':scope;
  const lines = items.map(row=>[showDate(row.date),entryName(row),[row.category,row.type||row.stage].filter(Boolean).join(' / ')||
    (row.kind==='Other Income'?'Other income':''),row.method,row.amount]);
  return {from,to,heading,lines,total:sum(items)};
}
function reportsPage() {
  const f=reportFilters;
  const input=periodInputs[f.period];
  const ranged=f.period.includes('range');
  const report=reportData();
  const categoryOptions=f.scope==='Expense type'?['Administration','Tour']:categories;
  return `<section class="panel expense-editor report-controls"><h2>${savedReportIndex===null?'Build a report':'Edit saved report'}</h2>
    <form id="report-filters">
    ${field('Report name (for saving)','reportName','text',reportName,'maxlength="2000"')}
    ${select('Report scope','scope',reportScopes,f.scope)}
    ${f.scope.startsWith('Expense ')?select('Expense category','category',categoryOptions,f.category):''}
    ${f.scope==='Expense type'?select('Expense type','expenseType',expenseTypes(f.category),f.expenseType):''}
    ${['Revenue','Tour payments','Other Income'].includes(f.scope)?'':field('Expense name contains (optional)','expenseName','text',f.expenseName)}
    ${select('Period','period',Object.keys(periodInputs),f.period)}
    ${field(ranged?'Start':f.period,'start',input,f.start,'required'+(input==='number'?' min="1900" max="9999" step="1"':''))}
    ${ranged?field('End','end',input,f.end,'required'):''}
    <div class="wide form-actions"><button type="submit" ${report?'':'disabled'}>Save report</button>
    <button type="button" data-action="print-report" ${report?'':'disabled'}>Print / Save as PDF</button>
    <button type="button" data-action="export-report" ${report?'':'disabled'}>Download Excel (.xlsx)</button>
    ${savedReportIndex===null?'':button('New report','new-report')}</div></form></section>
    <section class="panel report-controls"><h2>Saved reports</h2>${table(['Name','Scope','Period'],data.reports.map(item=>
      [item.name,item.filters.scope,item.filters.period]),'No saved reports.',index=>recordButtons('report',index))}</section>
    <div id="report-result">${reportPreview(report)}</div>`;
}
function reportPreview(report) {
  if (!report) return '<p role="status">Choose a valid reporting period. The end must be on or after the start.</p>';
  return `<section class="panel" id="report-sheet"><p>Vion Africa Travel Finance</p><h2>${esc(reportName||report.heading)}</h2>
    <p>${showDate(report.from)} to ${showDate(report.to)} · Cash basis · ${report.lines.length} entries</p><p><strong>Total ${fmt(report.total)}</strong></p>
    ${table(reportColumns,report.lines.map(line=>[...line.slice(0,4),fmt(line[4])]),'No matching transactions.')}</section>`;
}
function refreshReport(form) {
  const report=reportData();
  view.querySelector('#report-result').innerHTML=reportPreview(report);
  for (const buttonElement of form.querySelectorAll('button[type=submit],[data-action="print-report"],[data-action="export-report"]')) {
    buttonElement.disabled=!report;
  }
}
function updateReport(form) {
  const previous=reportFilters.period;
  const {reportName:name,...settings}=Object.fromEntries(new FormData(form));
  reportName=name;
  Object.assign(reportFilters,settings);
  const f=reportFilters;
  if (f.period!==previous) {
    const month=dateMonth.value;
    f.start=f.period==='Year'?month.slice(0,4):f.period.includes('Month')?month:month+'-01';
    f.end=f.start;
  }
  if (f.scope==='Expense type'&&!['Administration','Tour'].includes(f.category)) f.category='Administration';
  const types=expenseTypes(f.category);
  if (!types.includes(f.expenseType)) f.expenseType=types[0]||'';
}

const xmlEscape=value=>esc(value).replace(/[\x00-\x08\x0b\x0c\x0e-\x1f]/g,'');
function excelReport(report){
 const grid=[['Vion Africa Travel',report.heading],['From',report.from,'To',report.to],['Total (TZS)',report.total],[],reportColumns,...report.lines];
 const worksheet=grid.map((line,index)=>`<row r="${index+1}">${line.map((value,i)=>{
  const address=String.fromCharCode(65+i)+(index+1);
  return typeof value==='number'?'<c r="'+address+'"><v>'+value+'</v></c>':
   `<c r="${address}" t="inlineStr"><is><t xml:space="preserve">${xmlEscape(value)}</t></is></c>`;
 }).join('')}</row>`).join('');
 const files={
  '[Content_Types].xml':'<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/></Types>',
  '_rels/.rels':'<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>',
  'xl/workbook.xml':'<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets><sheet name="Finance report" sheetId="1" r:id="rId1"/></sheets></workbook>',
  'xl/_rels/workbook.xml.rels':'<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/></Relationships>',
  'xl/worksheets/sheet1.xml':`<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><cols><col min="1" max="1" width="13" customWidth="1"/><col min="2" max="4" width="26" customWidth="1"/><col min="5" max="8" width="18" customWidth="1"/></cols><sheetData>${worksheet}</sheetData></worksheet>`
 };
 return new Blob(zipStore(files),{type:'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'});
}
// XLSX is an Open XML package. Store its small XML files in a ZIP without compression.
function zipStore(files){
 const encoder=new TextEncoder(), local=[],central=[];
 const bytes=(size,values)=>{
  const buffer=new ArrayBuffer(size),view=new DataView(buffer);
  for(const [offset,length,value] of values)length===2?view.setUint16(offset,value,true):view.setUint32(offset,value,true);
  return buffer;
 };
 let offset=0,directorySize=0;
 for(const [path,content] of Object.entries(files)){
  const name=encoder.encode(path),data=encoder.encode(content);
  let crc=-1;
  for(const byte of data){crc^=byte;for(let i=0;i<8;i++)crc=(crc>>>1)^((crc&1)?0xedb88320:0);}
  crc=(~crc)>>>0;
  local.push(bytes(30,[[0,4,0x04034b50],[4,2,20],[12,2,33],[14,4,crc],[18,4,data.length],[22,4,data.length],[26,2,name.length]]),name,data);
  central.push(bytes(46,[[0,4,0x02014b50],[4,2,20],[6,2,20],[14,2,33],[16,4,crc],[20,4,data.length],[24,4,data.length],[28,2,name.length],[42,4,offset]]),name);
  offset+=30+name.length+data.length;directorySize+=46+name.length;
 }
 const count=Object.keys(files).length;
 return [...local,...central,bytes(22,[[0,4,0x06054b50],[8,2,count],[10,2,count],[12,4,directorySize],[16,4,offset]])];
}

const createPageAction = {Tours:['Add new trip','new-trip'],Revenue:['Add confirmed payment','new-payment'],
  Expenses:['Add expense','new-expense'],Invoices:['Add invoice','new-invoice'],Loans:['Add loan','new-loan']};
function render() {
  document.querySelector('#title').textContent=page;
  document.querySelector('#reporting-month').hidden=!['Dashboard','Expenses','Reports'].includes(page);
  nav.innerHTML=pages.map(name=>`<a class="finance-nav-main" href="#${name.toLowerCase()}" data-page="${name}" ${name===page?'aria-current="page"':''}>${name}</a>
    ${name==='Expenses'&&page===name?`<div class="finance-subnav">${categories.map(category=>
      button(category,'expense-category',category,expenseCategory===category?'active':'')).join('')}</div>`:''}`).join('');
  const action = !editor&&!(page==='Tours'&&tripId) ? createPageAction[page] : null;
  pageActions.innerHTML=action?button(...action):'';
  if (editor) {
    const {kind}=editor;
    view.innerHTML=`<p>${button('Back to list','cancel')}</p>`+
      (kind==='trip'?tripEditor():kind==='payment'?paymentEditor():kind==='expense'?expenseEditor():registerEditor(kind));
  } else if (page==='Dashboard') view.innerHTML=dashboard(scoped(dateMonth.value));
  else if (page==='Tours') view.innerHTML=toursPage();
  else if (page==='Revenue') view.innerHTML=revenuePage();
  else if (page==='Expenses') view.innerHTML=expensePage();
  else if (page==='Reports') view.innerHTML=reportsPage();
  else if (page==='Invoices'||page==='Loans') view.innerHTML=registerPage(page==='Invoices'?'invoice':'loan');
  else view.innerHTML='<section class="panel"><h2>Finance settings</h2><p>Reporting and saved amounts use TZS.</p><p>Enter the agreed rate to convert USD when recording an amount.</p><p>Access is limited to accounting staff and administrators.</p></section>';
}

function goTo(name) {
  page=name;
  editor=null;
  tripExpense=null;
  tripId='';
  expenseCategory='';
  expenseType='';
  render();
}
function locationPage() {
  return pages.find(name=>name.toLowerCase()===location.hash.slice(1))||'Dashboard';
}
window.addEventListener('hashchange',()=>{if(!busy)goTo(locationPage());});
dateMonth.addEventListener('change',()=>{
  if (!dateMonth.value) dateMonth.value=currentMonth;
  if (!editor&&!busy) render();
});

function rememberTrip() {
  const form = view.querySelector('#trip');
  if (form&&editor?.kind==='trip') Object.assign(editor.draft,Object.fromEntries(new FormData(form)));
}
function openUSD(selectControl,amount='') {
  const container=selectControl.closest('[data-money-field]');
  const target=container.querySelector('input');
  const form=usdDialog.querySelector('form');
  form.reset();
  form.elements.usd.value=amount;
  form.querySelector('output').textContent='';
  usdTarget={target,selectControl};
  usdDialog.showModal();
  (amount?form.elements.rate:form.elements.usd).focus();
}
function convertedAmount(form) {
  const {usd,rate}=form.elements;
  const amount = Math.round(Number(usd.value)*Number(rate.value));
  return usd.value&&rate.value&&usd.validity.valid&&rate.validity.valid&&amount<=1e12&&amount>0 ? amount : null;
}
usdDialog.addEventListener('input',()=>{
  const form=usdDialog.querySelector('form');
  const amount=convertedAmount(form);
  form.querySelector('output').textContent=amount===null?'':fmt(amount);
});
usdDialog.addEventListener('submit',event=>{
  event.preventDefault();
  const amount=convertedAmount(event.target);
  if (amount===null) {
    event.target.querySelector('output').textContent='Check the amount and exchange rate.';
    return;
  }
  usdTarget.target.value=amount;
  usdTarget.target.dispatchEvent(new Event('input',{bubbles:true}));
  usdDialog.close();
});
usdDialog.addEventListener('close',()=>{
  const focus=usdTarget?.selectControl;
  if (focus) {focus.value='TZS';focus.focus();}
  usdTarget=null;
});
view.addEventListener('input',event=>{
  if (event.target.name==='price'&&editor?.isNew&&editor.kind==='trip') {
    editor.draft.price=event.target.value;
    const summary=view.querySelector('.trip-summary strong:nth-child(2)');
    if (summary) summary.textContent='Trip profit (projected) '+(event.target.value===''?'—':fmt(roundCents(Number(event.target.value)-sum(editor.costs))));
  }
  if (event.target.form?.id==='report-filters' && event.target.tagName==='INPUT') {
    updateReport(event.target.form);
    refreshReport(event.target.form);
  }
});
view.addEventListener('change',event=>{
  const target=event.target;
  const form=target.form;
  if (target.name==='inputCurrency'&&target.value==='USD') {openUSD(target);return;}
  if (target.name==='expenseName') {
    const custom=form.querySelector('[data-custom-expense]');
    const input=custom.querySelector('input');
    custom.hidden=target.value!=='custom';
    input.disabled=custom.hidden;
    input.required=!custom.hidden;
    if (!custom.hidden) input.focus();
    return;
  }
  if (target.name==='filterExpenseType') {expenseType=target.value;render();return;}
  if (form?.id==='payment'&&target.name==='kind') {
    const previous=editor.draft.kind;
    const fields=Object.fromEntries(new FormData(form));
    if (previous==='Other Income') editor.other={name:fields.name,description:fields.description};
    else editor.tour={trip:fields.trip,stage:fields.stage};
    Object.assign(editor.draft,fields,target.value==='Other Income'?editor.other:editor.tour);
    render();
    return;
  }
  if (form?.id==='expense'&&['category','type'].includes(target.name)) {
    const fields=Object.fromEntries(new FormData(form));
    fields.date=readDate(fields.date);
    if (target.name==='category') fields.type=fields.category==='Administration'?administrationTypes[0]:'';
    Object.assign(editor.draft,fields);
    render();
    return;
  }
  if (form?.id==='report-filters') {
    updateReport(form);
    if (['period','scope','category','expenseType'].includes(target.name)) {
      render();
      view.querySelector('#report-filters')?.elements[target.name]?.focus({preventScroll:true});
    } else refreshReport(form);
  }
});

const financeRequest = async (payload=null,query='')=>{
  const response=await fetch('/api/finance'+query,{cache:'no-store',...(payload?{
    method:'PUT',headers:{'Content-Type':'application/json'},body:JSON.stringify(payload)
  }:{})});
  const result=await response.json();
  if (!response.ok) throw Error(result.error||'Finance is unavailable.');
  return result;
};
function loadData(result) {
  data.version=result.version;
  for (const key of ledgerKeys) data[key].splice(0,data[key].length,...(result[key]||[]));
}
async function persist(change,after=()=>{},message='Saved.') {
  if (busy) return;
  busy=true;
  view.inert=true;
  pageActions.inert=true;
  notice.textContent='Saving…';
  try {
    const next=structuredClone(data);
    change(next);
    const saved=await financeRequest(next);
    loadData(saved);
    after();
    notice.textContent=message;
    render();
  } catch (error) {
    notice.textContent=error.message;
  } finally {
    view.inert=false;
    pageActions.inert=false;
    busy=false;
  }
}
function replace(list,index,value) {
  if (index===null) list.push(value);
  else list[index]=value;
}
const selectedDate = () => dateMonth.value===currentMonth?today:'';
function normalExpenseEditor(index=null) {
  const row=index===null?{category:expenseCategory||'Administration',type:expenseType||
    ((expenseCategory||'Administration')==='Administration'?administrationTypes[0]:''),date:selectedDate()}:rows[index];
  if (row.category==='Tour'&&index!==null&&page==='Tours'&&tripId===row.trip) {
    tripExpense={index,tripId:row.trip,draft:{...row},staged:false};
  } else editor={kind:'expense',index,draft:{...row}};
}
async function fetchBookings() {
  rememberTrip();
  const selectField=bookingsDialog.querySelector('select');
  const status=bookingsDialog.querySelector('[role=status]');
  const load=bookingsDialog.querySelector('button[type=submit]');
  selectField.replaceChildren(new Option('Choose a confirmed booking and quotation',''));
  load.disabled=true;
  status.textContent='Loading confirmed bookings…';
  bookingsDialog.showModal();
  try {
    const result=await financeRequest(null,'?source=confirmed-bookings');
    if (!bookingsDialog.open) return;
    const linked=new Set(trips.map(trip=>trip.bookingId));
    const choices=result.bookings.filter(item=>!linked.has(item.bookingId));
    selectField.replaceChildren(new Option('Choose a confirmed booking and quotation',''),
      ...choices.map((item,index)=>new Option(
        [item.name,item.guestNames,showDate(item.start),item.quoteCurrency+' '+item.quoteAmount].filter(Boolean).join(' · '),String(index))));
    load.disabled=!choices.length;
    status.textContent=choices.length?'Choose the quotation to use.':'No unlinked confirmed bookings with a priced quotation.';
    bookingsDialog.choices=choices;
  } catch (error) {status.textContent=error.message;}
}
bookingsDialog.addEventListener('submit',event=>{
  event.preventDefault();
  const selected=event.target.elements.booking.value;
  const choice=selected===''?null:bookingsDialog.choices?.[Number(selected)];
  if (!choice||editor?.kind!=='trip') return;
  const {quoteAmount,quoteCurrency,...trip}=choice;
  Object.assign(editor.draft,trip,{price:quoteCurrency==='TZS'?quoteAmount:''});
  bookingsDialog.close();
  render();
  const form=view.querySelector('#trip');
  if (quoteCurrency==='USD') {
    const currency=form.elements.inputCurrency;
    currency.value='USD';
    openUSD(currency,quoteAmount);
  } else if (quoteCurrency!=='TZS') notice.textContent='The quotation uses '+quoteCurrency+'. Enter the agreed trip amount in TZS.';
  else form.elements.guide.focus();
});

function downloadReport() {
  const report=reportData();
  if (!report) return;
  const url=URL.createObjectURL(excelReport(report));
  const link=document.createElement('a');
  link.href=url;
  link.download='vion-finance-'+report.from+'-'+report.to+'.xlsx';
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(()=>URL.revokeObjectURL(url),1000);
}
function deleteTrip(id) {
  const trip=trips.find(item=>item.id===id);
  if (!trip) return;
  if (rows.some(row=>row.trip===id)||data.invoices.some(invoice=>invoice.trip===id)) {
    notice.textContent='Move or delete the linked payments, expenses and invoices before deleting this trip.';
    return;
  }
  if (confirm('Delete the trip “'+trip.name+'”?')) return persist(next=>{
    next.trips=next.trips.filter(item=>item.id!==id);
  },()=>{tripId='';},'Trip deleted.');
}
function deleteRow(key,index,kind) {
  if (!data[key][index]||!confirm('Delete this '+kind+'?')) return;
  return persist(next=>next[key].splice(index,1),()=>{
    if (key==='reports') {savedReportIndex=null;reportName='';}
    if (key==='rows') tripExpense=null;
  },'Record deleted.');
}
function handleAction(action,record) {
  const index=Number(record);
  switch (action) {
    case 'cancel':
      editor=null;tripExpense=null;break;
    case 'trip-list':
      tripId='';tripExpense=null;break;
    case 'open-trip':
      tripId=record;tripExpense=null;break;
    case 'new-trip':
      editor={kind:'trip',isNew:true,costs:[],draft:{id:crypto.randomUUID(),type:'Multi-day trip'}};
      tripExpense=null;break;
    case 'edit-trip': {
      const trip=trips.find(item=>item.id===record);
      if (!trip) return;
      editor={kind:'trip',isNew:false,draft:{...trip}};
      tripExpense=null;break;
    }
    case 'delete-trip': return deleteTrip(record);
    case 'fetch-bookings': return fetchBookings();
    case 'new-payment':
      editor={kind:'payment',index:null,draft:{kind:'Revenue',date:selectedDate(),stage:'Deposit'}}; break;
    case 'edit-payment':
      editor={kind:'payment',index,draft:{...rows[index]}};break;
    case 'delete-payment': return deleteRow('rows',index,'payment');
    case 'expense-category':
      expenseCategory=record;expenseType='';break;
    case 'all-expenses':
      expenseCategory='';expenseType='';break;
    case 'new-expense': normalExpenseEditor();break;
    case 'edit-expense': normalExpenseEditor(index);break;
    case 'delete-expense': return deleteRow('rows',index,'expense');
    case 'preview-expense': return showExpense(rows[index]);
    case 'new-trip-expense':
      rememberTrip();
      tripExpense={index:null,tripId:record,staged:!!editor?.isNew,draft:{date:selectedDate()}};break;
    case 'edit-staged-expense':
      rememberTrip();
      tripExpense={index,tripId:editor.draft.id,staged:true,draft:{...editor.costs[index]}};break;
    case 'delete-staged-expense':
      if (!confirm('Remove this unsaved expense?')) return;
      rememberTrip();
      editor.costs.splice(index,1);tripExpense=null;break;
    case 'cancel-trip-expense':
      rememberTrip();tripExpense=null;break;
    case 'new-invoice':
      editor={kind:'invoice',index:null,draft:{date:selectedDate(),status:'Draft'}};break;
    case 'new-loan':
      editor={kind:'loan',index:null,draft:{date:selectedDate(),interest:0,repaid:0}};break;
    case 'edit-invoice':
      editor={kind:'invoice',index,draft:{...data.invoices[index]}};break;
    case 'edit-loan':
      editor={kind:'loan',index,draft:{...data.loans[index]}};break;
    case 'delete-invoice': return deleteRow('invoices',index,'invoice');
    case 'delete-loan': return deleteRow('loans',index,'loan');
    case 'edit-report':
      savedReportIndex=index;reportName=data.reports[index].name;
      Object.assign(reportFilters,data.reports[index].filters);break;
    case 'new-report':
      savedReportIndex=null;reportName='';break;
    case 'delete-report': return deleteRow('reports',index,'saved report');
    case 'print-report': return window.print();
    case 'export-report': return downloadReport();
    default: return;
  }
  notice.textContent='';
  render();
  if (tripExpense) view.querySelector('#trip-expense')?.querySelector('select')?.focus();
  else if (editor) view.querySelector('form')?.querySelector('input,select')?.focus({preventScroll:true});
}
document.addEventListener('click',event=>{
  const closer=event.target.closest('[data-close-dialog]');
  if (closer) {
    closer.closest('dialog').close();
    return;
  }
  const control=event.target.closest('[data-page],button[data-action]');
  if (!control) return;
  event.preventDefault();
  if (busy) return;
  if (control.dataset.page) {
    const destination=control.dataset.page;
    const hash='#'+destination.toLowerCase();
    if (hash!==location.hash) history.pushState(null,'',hash);
    goTo(destination);
    window.scrollTo(0,0);
    return;
  }
  handleAction(control.dataset.action,control.dataset.record);
});

function expenseRecord(fields,trip=null) {
  const type=fields.expenseName==='custom'?fields.customType?.trim():fields.expenseName;
  const row={kind:'Expenses',category:trip?'Tour':fields.category,date:readDate(fields.date),
    method:fields.method,currency:'TZS',amount:fields.amount,comment:fields.comment};
  if (row.category==='Tour') {
    if (!type) throw Error('Enter the expense name.');
    Object.assign(row,{trip:trip||fields.trip,name:type,type});
  } else Object.assign(row,{name:fields.name,type:fields.type,description:fields.description,expiry:fields.expiry});
  if (!isDate(row.date)) throw Error('Enter the payment date as dd/mm/yyyy.');
  return row;
}
function submitTrip(fields) {
  rememberTrip();
  if (tripExpense) throw Error('Save or cancel the open expense before saving the trip.');
  const {draft,costs=[],isNew}=editor;
  const trip={...draft,...fields,price:Number(fields.price),guests:Number(fields.guests)};
  delete trip.inputCurrency;
  if (trip.start>trip.end||(trip.type==='Day trip'&&trip.start!==trip.end)) {
    throw Error('Check the trip dates. A day trip starts and ends on the same date.');
  }
  const index=isNew?null:trips.findIndex(item=>item.id===trip.id);
  return persist(next=>{
    replace(next.trips,index,trip);
    next.rows.push(...costs);
  },()=>{editor=null;tripExpense=null;tripId=trip.id;page='Tours';});
}
function submitExpense(form,fields) {
  if (form.id==='trip-expense') {
    const {tripId:id,index,staged} = tripExpense;
    const record=expenseRecord(fields,id);
    if (staged) {
      rememberTrip();
      replace(editor.costs,index,{...record,amount:Number(fields.amount)});
      tripExpense=null;
      notice.textContent='Expense added. Save the trip to record it in the ledger.';
      render();
      return;
    }
    return persist(next=>replace(next.rows,index,record),()=>{tripExpense=null;});
  }
  const record=expenseRecord(fields);
  return persist(next=>replace(next.rows,editor.index,record),()=>{
    editor=null;
    dateMonth.value=record.date.slice(0,7);
  });
}
function submitPayment(fields) {
  const trip=trips.find(item=>item.id===fields.trip);
  const record={kind:fields.kind,date:fields.date,currency:'TZS',amount:fields.amount,
    method:fields.method,reference:fields.reference};
  if (fields.kind==='Revenue') {
    if (!trip) throw Error('Select a confirmed finance tour.');
    Object.assign(record,{trip:trip.id,name:trip.name,stage:fields.stage});
  } else {
    if (!fields.name.trim()||!fields.description.trim()) throw Error('Enter the income source and a description.');
    Object.assign(record,{name:fields.name,description:fields.description});
  }
  return persist(next=>replace(next.rows,editor.index,record),()=>{editor=null;});
}
view.addEventListener('submit',event=>{
  event.preventDefault();
  if (busy) return;
  const form=event.target;
  const fields=Object.fromEntries(new FormData(form));
  delete fields.inputCurrency;
  try {
    if (form.id==='trip') submitTrip(fields);
    else if (form.id==='expense'||form.id==='trip-expense') submitExpense(form,fields);
    else if (form.id==='payment') submitPayment(fields);
    else if (form.id==='invoice'||form.id==='loan') {
      const key=form.id==='invoice'?'invoices':'loans';
      persist(next=>replace(next[key],editor.index,fields),()=>{editor=null;});
    } else if (form.id==='report-filters') {
      updateReport(form);
      if (!reportData()) throw Error('Choose a valid reporting period.');
      if (!reportName.trim()) throw Error('Name the report before saving it.');
      const index=savedReportIndex;
      persist(next=>replace(next.reports,index,{name:reportName,filters:{...reportFilters}}),()=>{
        if (index===null) savedReportIndex=data.reports.length-1;
      });
    }
  } catch (error) {
    notice.textContent=error.message;
  }
});

document.querySelector('#finance-signout').addEventListener('click',async event=>{
  const button=event.currentTarget;
  button.disabled=true;
  try{
    const response=await fetch('/api/auth/session',{method:'DELETE'});
    if (!response.ok&&response.status!==401) throw Error('Could not sign out. Please try again.');
    location.assign('/login');
  }catch(error){notice.textContent=error.message;}
  finally{button.disabled=false;}
});
notice.textContent='Loading finance records…';
financeRequest().then(result=>{
  document.querySelector('#workspace-link').hidden=!result.canOpenWorkspace;
  loadData(result);
  busy=false;
  notice.textContent='';
  goTo(locationPage());
}).catch(error=>{notice.textContent=error.message;});
