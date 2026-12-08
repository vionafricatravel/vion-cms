
import {createHmac,timingSafeEqual} from 'node:crypto';
import {databaseId} from './firebase.mjs';

const MAX_AGE_MS = 5 * 60 * 1000;
const BOOKING_ID = /^[A-Za-z0-9]{20}$/;
const SIGNATURE = /^[a-f0-9]{64}$/;

function reject(message,status,code) {
 return Object.assign(Error(message),{status,code});
}

export function authorizeWebsiteBooking(input,signature,{env=process.env,now=Date.now()}={}) {
 const secret=env.CMS_BOOKING_SYNC_SECRET?.trim();
 if(!secret||secret.length<32)throw reject('Website booking delivery is not configured.',503,'booking-sync-unconfigured');

 const {bookingId,projectId,timestamp}=input??{};
 if(typeof bookingId!=='string'||!BOOKING_ID.test(bookingId)
  ||typeof projectId!=='string'||!/^[a-z0-9-]{3,64}$/.test(projectId)
  ||!Number.isSafeInteger(timestamp)||Math.abs(now-timestamp)>MAX_AGE_MS
  ||typeof signature!=='string'||!SIGNATURE.test(signature)){
  throw reject('Invalid website booking signature.',401,'booking-sync-signature');
 }

 const signed=JSON.stringify([bookingId,projectId,timestamp]);
 const expected=createHmac('sha256',secret).update(signed).digest();
 if(!timingSafeEqual(expected,Buffer.from(signature,'hex'))){
  throw reject('Invalid website booking signature.',401,'booking-sync-signature');
 }
 if(projectId!==env.FIREBASE_PROJECT_ID?.trim()||databaseId(env)){
  throw reject('The website and CMS must use the same Firestore source.',409,'booking-sync-source');
 }
 return {bookingId,projectId};
}
