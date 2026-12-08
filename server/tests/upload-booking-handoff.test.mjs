
import test from 'node:test';
import assert from 'node:assert/strict';
import {createHmac} from 'node:crypto';
import {authorizeWebsiteBooking} from '../booking-ingest.mjs';
import {ingestWebsiteBooking,syncBookings} from '../booking-sync.mjs';
import {createPersistence} from '../persistence.mjs';
import {cloudinaryConfig} from '../cloudinary-config.mjs';
import {beginUpload} from '../direct-media.mjs';
import {cloud} from '../media.mjs';
import {fakeFirestore} from './support/fake-firestore.mjs';

const env={FIREBASE_PROJECT_ID:'example-vion',CMS_BOOKING_SYNC_SECRET:'synthetic-only-012345678901234567890'};
const actor={uid:'test',role:'reservations',name:'Test',email:''};
const input={bookingId:'Booking0000000000001',projectId:env.FIREBASE_PROJECT_ID,timestamp:1796720400000};
function sign(body){
 return createHmac('sha256',env.CMS_BOOKING_SYNC_SECRET)
  .update(JSON.stringify([body.bookingId,body.projectId,body.timestamp])).digest('hex');
}

test('Website booking authorization checks signature, age and Firestore source',()=>{
 const settings={env,now:input.timestamp};
 assert.deepEqual(authorizeWebsiteBooking(input,sign(input),settings),{
  bookingId:input.bookingId,projectId:input.projectId
 });
 assert.throws(()=>authorizeWebsiteBooking({...input,bookingId:'Booking0000000000002'},sign(input),settings),{status:401});
 assert.throws(()=>authorizeWebsiteBooking(input,sign(input),{...settings,now:input.timestamp+300001}),{status:401});
 const wrong={...input,projectId:'legacy-project'};
 assert.throws(()=>authorizeWebsiteBooking(wrong,sign(wrong),settings),{code:'booking-sync-source'});
 assert.throws(()=>authorizeWebsiteBooking(input,sign(input),{...settings,env:{...env,FIRESTORE_DATABASE_ID:'archive'}}),{code:'booking-sync-source'});
 assert.throws(()=>authorizeWebsiteBooking(input,sign(input),{...settings,env:{}}),{code:'booking-sync-unconfigured'});
});

test('A valid handoff and a scheduled sync share the same booking and keep staff edits',async()=>{
 const db=fakeFirestore();
 const persistence=createPersistence(()=>db);
 const other=createPersistence(()=>db);
 const settings={db,projectId:input.projectId,collection:'bookings'};
 const receivedAt='2026-12-08T10:00:00.000Z';
 await db.doc('bookings/'+input.bookingId).set({
  bookingStatus:'requested',fullName:'Example guest',email:'guest@example.com',
  phone:'+255 700 000 000',adultsNumber:2,kidsNumber:1,arrivalDate:'2027-03-01',
  depatureDate:'2027-03-06',bookingCategory:'simple-customization',createdAt:receivedAt
 });
 const results=await Promise.all([
  ingestWebsiteBooking(input.bookingId,actor,{...settings,persistence}),
  syncBookings(actor,{...settings,persistence:other,now:()=>Date.parse(receivedAt)})
 ]);
 assert.equal(results.reduce((n,result)=>n+result.added,0),1);
 const {entries}=await persistence.snapshot();
 const [entry]=entries.filter(row=>row.key.startsWith('private-booking:'));
 assert.equal(entry.value.value.receivedAt,receivedAt);
 assert.equal(entry.value.value.kids,1);
 assert.equal(entry.value.value.sourceId,input.bookingId);
 const initial=await persistence.snapshot();
 await persistence.commit(initial,initial.entries.map(row=>row.key===entry.key
  ?{...row,value:{...row.value,value:{...row.value.value,status:'Confirmed',additionalDetails:'Staff follow-up'}}}
  :row),actor,'bookings.save');
 assert.deepEqual(await ingestWebsiteBooking(input.bookingId,actor,{...settings,persistence}),{added:0,skipped:1});
 assert.equal((await persistence.readEntry('meta',entry.key)).value.additionalDetails,'Staff follow-up');
 assert.equal((await persistence.readEntry('meta',entry.key)).value.status,'Confirmed');
 await assert.rejects(()=>ingestWebsiteBooking('Booking0000000000002',actor,{...settings,persistence}),{status:404});
});

const uploadEnv={
 CLOUDINARY_CLOUD_NAME:' CLOUDINARY_CLOUD_NAME="test-vion" ',
 CLOUDINARY_API_KEY:'CLOUDINARY_API_KEY=123456789',
 CLOUDINARY_API_SECRET:'"synthetic-secret"',
};

test('A pasted Cloudinary assignment produces a clean endpoint and a signed request',async()=>{
 const db=fakeFirestore();
 const result=await beginUpload(actor,{type:'image/jpeg',size:120,fileName:'safari.jpg'},{
  provider:()=>cloud(uploadEnv),db,limit:async()=>{}
 });
 assert.equal(result.url,'https://api.cloudinary.com/v1_1/test-vion/image/upload');
 assert.equal(result.fields.api_key,'123456789');
 assert.match(result.fields.signature,/^[a-f0-9]{40,64}$/);
 assert.equal(result.fields.public_id,'vion-cms/'+result.uploadId);
 assert.ok(!('api_secret' in result.fields));
 assert.equal((await db.doc('cms_media_uploads/'+result.uploadId).get()).data().fileName,'safari.jpg');
});

test('An empty or malformed cloud name fails before reaching Cloudinary',()=>{
 assert.equal(cloudinaryConfig({...uploadEnv,CLOUDINARY_CLOUD_NAME:'CLOUDINARY_CLOUD_NAME='}),null);
 assert.throws(()=>cloud({...uploadEnv,CLOUDINARY_CLOUD_NAME:'https://some-cloud.example/path'}),{code:'cloudinary-configuration'});
});
