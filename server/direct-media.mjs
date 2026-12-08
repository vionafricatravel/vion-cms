import {randomUUID} from 'node:crypto';import {admin} from './firebase.mjs';import {inspectImage} from './image-inspect.mjs';import {cloud} from './media.mjs';import {rateLimit} from './rate-limit.mjs';import {snapshot,commit} from './persistence.mjs';import {domain} from './domain.mjs';function editor(actor){if(!['admin','editor','publisher','reservations'].includes(actor.role))throw Object.assign(Error('Image upload is not permitted.'),{status:403});}
export async function beginUpload(actor,input,{db,limit=rateLimit,provider=cloud}={}){
 editor(actor);
 await limit('media:'+actor.uid,60);
 if(!['image/jpeg','image/png','image/webp'].includes(input?.type)
  ||!Number.isInteger(input.size)||input.size<1||input.size>10*1024*1024){
  throw Object.assign(Error('Choose a JPEG, PNG or WebP up to 10 MB.'),{status:422});
 }
 const metadata={};
 for(const key of ['alt','credit','caption']){
  const value=input.metadata?.[key];
  if(value!==undefined&&(typeof value!=='string'||value.length>2000)){
   throw Object.assign(Error('Invalid image metadata.'),{status:422});
  }
  metadata[key]=value||'';
 }
 const client=provider(),settings=client.config();
 const id=randomUUID(),publicId='vion-cms/'+id,now=Date.now();
 const params={public_id:publicId,timestamp:Math.floor(now/1000),overwrite:false,allowed_formats:'jpg,png,webp'};
 const signature=client.utils.api_sign_request(params,settings.api_secret);
 await (db??admin().db).collection('cms_media_uploads').doc(id).create({
  id,uid:actor.uid,publicId,fileName:String(input.fileName||'image').slice(0,200),
  metadata,expiresAt:now+15*60*1000,status:'pending'
 });
 return {
  uploadId:id,
  url:'https://api.cloudinary.com/v1_1/'+settings.cloud_name+'/image/upload',
  fields:{...params,api_key:settings.api_key,signature}
 };
}
// Cloudinary checks: the stored file must be a single-frame JPEG, PNG or WebP within the limits.
export async function verifyRemote(publicId,{provider=cloud(),fetcher=fetch}={}){const remote=await provider.api.resource(publicId,{resource_type:'image',type:'upload'});if(remote.bytes>10*1024*1024||!['jpg','png','webp'].includes(remote.format)||remote.width*remote.height>40000000)throw Object.assign(Error('Uploaded image exceeds the supported format or size.'),{status:422});const url=new URL(remote.secure_url);if(url.protocol!=='https:'||url.hostname!=='res.cloudinary.com')throw Error('Unexpected image delivery host.');const response=await fetcher(url,{signal:AbortSignal.timeout(20000)});if(!response.ok)throw Error('Uploaded image could not be verified.');const reader=response.body.getReader(),chunks=[];let size=0;while(true){const part=await reader.read();if(part.done)break;size+=part.value.length;if(size>10*1024*1024){await reader.cancel();throw Object.assign(Error('Uploaded image is too large.'),{status:422});}chunks.push(part.value);}const buffer=Buffer.concat(chunks),dimensions=await inspectImage(buffer);return {remote,buffer,type:dimensions.type,dimensions};}
export async function finishUpload(actor,id){editor(actor);if(!/^[0-9a-f-]{36}$/i.test(id))throw Object.assign(Error('Invalid upload reference.'),{status:400});const pending=(await admin().db.collection('cms_media_uploads').doc(id).get()).data();if(!pending||pending.uid!==actor.uid)throw Object.assign(Error('Upload not found.'),{status:404});
// The workspace snapshot and the Cloudinary verification are independent, so they run at the same time.
const verifying=pending.expiresAt<Date.now()?null:verifyRemote(pending.publicId).then(value=>({value}),error=>({error}));const before=await snapshot(),existing=before.entries.find(e=>e.store==='assets'&&e.key===id);if(existing)return {...existing.value,hasBlob:true};if(!verifying)throw Object.assign(Error('Upload expired. Choose the image again.'),{status:422});const verified=await verifying;if(verified.error)throw verified.error;const {remote,buffer,type,dimensions}=verified.value;const context=await domain(before.entries,actor);try{const created=await context.ws.media.add({ok:true,blob:new Blob([buffer],{type}),info:{fileName:pending.fileName,type,size:buffer.length,width:dimensions.width,height:dimensions.height}},pending.metadata);const after=(await context.dump()).map(e=>e.store==='assets'&&e.key===created.id?{store:e.store,key:id,value:{...e.value,id}}:e.store==='assetBlobs'&&e.key===created.id?{store:e.store,key:id,value:{id,url:remote.secure_url,publicId:pending.publicId,provider:'cloudinary',bytes:remote.bytes}}:e);await commit(before,after,actor,'media.upload',[{path:'cms_media_uploads/'+id,value:{...pending,status:'complete',assetId:id}}]);return {...created,id,hasBlob:true};}finally{context.close();}}
