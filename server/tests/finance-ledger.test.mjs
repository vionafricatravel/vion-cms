import test from 'node:test';
import assert from 'node:assert/strict';
import { financeBookingChoice, validateLedger } from '../finance.mjs';

const tripId='00000000-0000-4000-8000-000000000001';
const bookingId='00000000-0000-4000-8000-000000000002';
const quotationId='00000000-0000-4000-8000-000000000003';
const today='2026-12-18';
const basicTrip={id:tripId,name:'Serengeti trip',guestNames:'Example Guest',type:'Day trip',start:today,end:today,
  guide:'Example Guide',contact:'555-0100',guests:2,price:2500000};

test('legacy USD entries are stored once as TZS and retain their amounts on repeat saves',()=>{
  const input={version:1,trips:[{...basicTrip,priceOriginal:1000,priceCurrency:'USD',priceRate:2500}],rows:[
    {kind:'Revenue',trip:tripId,stage:'Deposit',name:'Original trip name',date:today,currency:'USD',original:400.50,rate:2500.04},
    {kind:'Other Income',name:'Equipment rental',description:'Two bags',date:today,currency:'TZS',original:50000},
    {kind:'Expenses',category:'Tour',trip:tripId,type:'Crater fees',name:'Original trip name',date:today,currency:'USD',original:1.25,rate:2500},
  ]};
  const ledger=validateLedger(input);
  assert.equal(ledger.trips[0].price,2500000);
  assert.equal(ledger.rows[0].amount,1001266);
  assert.equal(ledger.rows[1].description,'Two bags');
  assert.equal(ledger.rows[2].amount,3125);
  assert.equal(ledger.rows[2].name,'Crater fees');
  for (const row of ledger.rows) {
    assert.equal(row.currency,'TZS');
    assert.equal(Object.hasOwn(row,'original'),false);
    assert.equal(Object.hasOwn(row,'rate'),false);
  }
  assert.equal(Object.hasOwn(ledger.trips[0],'priceOriginal'),false);
  assert.deepEqual(validateLedger(ledger),ledger);
});

test('custom trip expenses, unlinked income and editable registers round-trip, while dangling or excessive payments fail',()=>{
  const trip={...basicTrip,bookingId,quotationId};
  const rows=[
    {kind:'Expenses',category:'Tour',trip:tripId,type:'Boat transfer',name:'Boat transfer',date:today,amount:25000,method:'Cash',comment:'Paid at gate'},
    {kind:'Revenue',trip:tripId,stage:'Balance',name:trip.name,date:today,amount:trip.price,method:'Bank transfer'},
    {kind:'Other Income',name:'Photography',description:'Photo licensing',date:today,amount:1000},
  ];
  const input={version:2,rows,trips:[trip],
    invoices:[{number:'INV-100',name:'Example Guest',trip:tripId,date:today,due:today,status:'Issued',amount:50000}],
    loans:[{name:'Example Lender',date:today,due:today,principal:100000,interest:10000,repaid:5000}],
    reports:[{name:'All December receipts',filters:{period:'Month',start:'2026-12',scope:'Revenue'}}]};
  const result=validateLedger(input);
  assert.deepEqual(validateLedger(result),result);
  assert.equal(result.rows[0].comment,'Paid at gate');
  assert.throws(()=>validateLedger({...input,trips:[]}),/trip|tour/i);
  assert.throws(()=>validateLedger({...input,rows:[...rows,{...rows[1],amount:0.01}]}),/exceed/);
  assert.throws(()=>validateLedger({...input,trips:[trip,{...trip,id:quotationId}]}),/already has a finance trip/);
  assert.throws(()=>validateLedger({...input,reports:[{name:'Invalid month',filters:{period:'Month',start:'2026-13',scope:'Revenue'}}]}),/valid reporting/);
});

test('only a confirmed booking with a saved, calculable quotation contributes allowed finance fields',()=>{
  const booking={id:bookingId,status:'Confirmed',fullName:'Example Guest',email:'private@example.test',phone:'555-0101'};
  const quote={kind:'quotation',id:quotationId,bookingId,version:1,title:'Serengeti trip',arrivalDate:today,departureDate:today,
    adults:2,kids:0,currency:'USD',profitRules:[{target:'all',percent:'25'}],
    days:[{lines:[{included:true,basis:'trip',category:'other',label:'Fuel',amount:'240.00'}]}]};
  assert.deepEqual(financeBookingChoice(booking,quote),{
    bookingId,quotationId,name:'Serengeti trip',guestNames:'Example Guest',guests:2,children:false,
    start:today,end:today,type:'Day trip',quoteAmount:300,quoteCurrency:'USD'
  });
  assert.equal(financeBookingChoice({...booking,status:'Not Confirmed'},quote),null);
  assert.equal(financeBookingChoice(booking,{...quote,version:0}),null);
  assert.equal(financeBookingChoice(booking,{...quote,days:[]}),null);
});
