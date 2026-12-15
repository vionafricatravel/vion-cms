import { makeContext } from '../src/modules/shared/records.js';
import { TAXONOMY_PUBLICATION_ID } from '../src/modules/shared/taxonomy.js';
import { cataloguePage } from '../src/modules/shared/list-definitions.js';
import { BOOKING_ROLES, dashboardSummary, bookingPage, mediaPage, editorialPage } from '../src/review/summary.js';
import { DEFINITIONS, REVIEW_PREFIX } from '../src/review/model.js';

// The persisted snapshot is revision-checked before this runs. Read-only
// screens need plain record values, not an entire temporary IndexedDB
// instance. Preserve the ordering and shapes of IndexedDB getAll().
const keyOrder = (a,b) => a.key < b.key ? -1 : a.key > b.key ? 1 : 0;
function inputs(entries) {
  const groups = new Map();
  for (const entry of entries) {
    const rows = groups.get(entry.store) || [];
    rows.push(entry); groups.set(entry.store, rows);
  }
  for (const rows of groups.values()) rows.sort(keyOrder);
  const rows = store => groups.get(store) || [];
  const values = store => rows(store).map(e=>e.value);
  const meta = prefix => values('meta').filter(e=>e.key.startsWith(prefix)).map(e=>e.value);
  const docs = () => meta(REVIEW_PREFIX).sort((a,b)=>Number(a.record.order||0)-Number(b.record.order||0)||b.updatedAt.localeCompare(a.updatedAt)||a.id.localeCompare(b.id));
  const bookings = () => meta('private-booking:').sort((a,b)=>b.receivedAt.localeCompare(a.receivedAt)||a.id.localeCompare(b.id));
  const context = ({ withEditorial = true } = {}) => {
    const ctx = makeContext({
      records:values('records'), published:values('published'), redirects:values('redirects'),
      assets:values('assets'), blobKeys:rows('assetBlobs').map(e=>e.key),
      taxonomies:values('taxonomies'), taxonomyPublication:values('taxonomyPublished').find(e=>e.id===TAXONOMY_PUBLICATION_ID)||null,
      siteRecords:values('siteRecords'), sitePublished:values('sitePublished')
    });
    ctx.reviewRecords = withEditorial ? meta(REVIEW_PREFIX) : [];
    return ctx;
  };
  return { context, docs, bookings, values, operations:()=>meta('private-operation:') };
}

export function directRead(actor, service, method, args, entries) {
  const { context, docs, bookings, operations, values } = inputs(entries);
  const visibleDocs = () => docs().filter(doc=>actor.role==='admin'||doc.kind!=='staff');
  const canBook = BOOKING_ROLES.includes(actor.role);
  if(service==='content' && method==='loadContext') {
    const ctx=context();
    if(actor.role!=='admin')ctx.reviewRecords=ctx.reviewRecords.filter(e=>e.kind!=='staff');
    return ctx;
  }
  if(service==='review' && method==='list')return visibleDocs().filter(doc=>!args[0]||doc.kind===DEFINITIONS[args[0]]?.kind);
  if(service==='media' && method==='list'){
    const blobs=new Set(values('assetBlobs').map(a=>a.id));
    return values('assets').map(a=>({...a,hasBlob:blobs.has(a.id)})).sort((a,b)=>b.createdAt.localeCompare(a.createdAt)||a.id.localeCompare(b.id));
  }
  if(service==='content' && method==='list')return values('records').filter(e=>!args[0]||e.kind===args[0]);
  if(service!=='summaries')throw Error('Unsupported read-only summary.');
  switch(method){
    case 'dashboard': return dashboardSummary({ctx:context({withEditorial:false}),docs:visibleDocs(),bookings:canBook?bookings():[],quotes:canBook?operations().filter(x=>x.kind==='quotation'):[],bookingsAllowed:canBook,timeZone:args[0]?.timeZone});
    case 'cataloguePage': return cataloguePage(context({withEditorial:false}),args[0],args[1]);
    case 'bookingPage': return canBook?bookingPage(bookings(),args[0]):{total:0,filtered:0,offset:0,next:null,rows:[],restricted:true};
    case 'mediaPage': {const ctx=context();if(actor.role!=='admin')ctx.reviewRecords=ctx.reviewRecords.filter(e=>e.kind!=='staff');return mediaPage(ctx,args[0]);}
    case 'editorialPage': return editorialPage(visibleDocs().filter(doc=>!args[0]||doc.kind===DEFINITIONS[args[0]]?.kind),args[1]);
    default: throw Error('Unsupported read-only summary.');
  }
}
