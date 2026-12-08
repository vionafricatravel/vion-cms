
import {failure,jsonBody} from '../../../../server/auth.mjs';
import {authorizeWebsiteBooking} from '../../../../server/booking-ingest.mjs';
import {ingestWebsiteBooking} from '../../../../server/booking-sync.mjs';

export const runtime='nodejs';
export const maxDuration=30;

const websiteActor={uid:'website-bookings',role:'reservations',name:'Website booking service',email:''};

export async function POST(req:Request){
 try{
  const signed=await jsonBody(req,1024);
  const {bookingId,projectId}=authorizeWebsiteBooking(signed,req.headers.get('x-vion-booking-signature'));
  const {added,skipped}=await ingestWebsiteBooking(bookingId,websiteActor,{projectId});
  return Response.json({ok:true,added,skipped});
 }catch(error){
  return failure(error);
 }
}
