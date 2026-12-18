import { requireActor, sameOrigin, jsonBody, failure } from "../../../server/auth.mjs";
import { admin } from "../../../server/firebase.mjs";
import { canAccessFinance } from "../../../server/policy.mjs";
import { financeBookingChoice, financeBookingId, validateLedger } from "../../../server/finance.mjs";
import { entryId, LIMITS } from "../../../server/persistence.mjs";

export const runtime = "nodejs";
const headers = { "Cache-Control": "private, no-store" };
const bookingPrefix = "private-booking:";
const quotePrefix = "private-operation:";
const metaRef = (db: ReturnType<typeof admin>["db"], key: string) =>
  db.collection("cms_entries").doc(entryId("meta", key));
function metaValue(data: { store?: string; key?: string; json?: string } | undefined, key: string) {
  return data?.store === "meta" && data.key === key && data.json ? JSON.parse(data.json).value : null;
}

async function financeActor() {
  const actor = await requireActor();
  if (!canAccessFinance(actor.role)) throw Object.assign(Error("Finance access required."), {status:403});
  return actor;
}

async function confirmedBookings(db: ReturnType<typeof admin>["db"]) {
  const quoteDocs = await db.collection("cms_entries").orderBy("key")
    .startAt(quotePrefix).endAt(quotePrefix + "\uf8ff").limit(LIMITS.entries + 1).get();
  if (quoteDocs.size > LIMITS.entries) {
    throw Object.assign(Error("Too many quotations to load."), {status:503});
  }
  const quotes = quoteDocs.docs.map(doc => metaValue(doc.data(),doc.data().key))
    .filter(quote => financeBookingId(quote));
  const bookings = new Map();
  const ids = [...new Set(quotes.map(quote => quote.bookingId))];
  for (let i = 0; i < ids.length; i += 200) {
    const batch = ids.slice(i,i+200);
    const docs = await db.getAll(...batch.map(id => metaRef(db,bookingPrefix + id)));
    docs.forEach((doc,index) => bookings.set(batch[index],metaValue(doc.data(),bookingPrefix + batch[index])));
  }
  return quotes.map(quote => financeBookingChoice(bookings.get(quote.bookingId),quote)).filter(Boolean);
}

export async function GET(request: Request) {
  try {
    const actor = await financeActor();
    const {db} = admin();
    if (new URL(request.url).searchParams.get("source") === "confirmed-bookings") {
      return Response.json({bookings:await confirmedBookings(db)},{headers});
    }
    const doc = await db.doc("cms_finance/ledger").get();
    const data = doc.data();
    const ledger = validateLedger({version:0,rows:[],trips:[],...data});
    return Response.json({canOpenWorkspace:actor.role === "admin",...ledger},{headers});
  } catch(error) { return failure(error); }
}

export async function PUT(request: Request) {
  try {
    sameOrigin(request);
    const actor = await financeActor();
    const input = await jsonBody(request, 600000);
    const {db} = admin();
    const ref = db.doc("cms_finance/ledger");
    const saved = await db.runTransaction(async tx => {
      const prior = await tx.get(ref);
      const current = prior.data();
      const ledger = validateLedger({
        invoices:current?.invoices,reports:current?.reports,loans:current?.loans,...input
      });
      if ((current?.version ?? 0) !== ledger.version) {
        throw Object.assign(Error("Finance changed in another session. Reload before saving."),{status:409});
      }
      const priorTrips = new Map<string, {bookingId?: string; quotationId?: string}>(
        (current?.trips ?? []).map((trip: {id: string}) => [trip.id,trip])
      );
      const links = ledger.trips.filter(trip => trip.bookingId &&
        (priorTrips.get(trip.id)?.bookingId !== trip.bookingId ||
         priorTrips.get(trip.id)?.quotationId !== trip.quotationId));
      if (links.length) {
        const keys: string[] = links.flatMap(trip => [bookingPrefix + trip.bookingId,quotePrefix + trip.quotationId]);
        const unique = [...new Set(keys)];
        const evidence = await tx.getAll(...unique.map(key => metaRef(db,key)));
        const lookup = new Map(unique.map((key,index) => [key,metaValue(evidence[index].data(),key)]));
        for (const link of links) {
          if (!financeBookingChoice(lookup.get(bookingPrefix + link.bookingId),lookup.get(quotePrefix + link.quotationId))) {
            throw Object.assign(Error("The booking or quotation changed. Refresh the confirmed bookings and try again."), {status:409});
          }
        }
      }
      const version = ledger.version + 1;
      const updatedAt = new Date().toISOString();
      const result = {...ledger,version};
      tx.set(ref,{...result,updatedBy:actor.uid,updatedAt});
      tx.create(db.collection("cms_audit").doc(),{
        at:updatedAt,actorUid:actor.uid,role:actor.role,operation:"finance.save",version
      });
      return result;
    });
    return Response.json(saved,{headers});
  } catch(error) { return failure(error); }
}
