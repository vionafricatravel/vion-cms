import {createSchemaValidator} from './src/modules/shared/schema-validator.js';import {encode,decode} from './wire.mjs';import {optimizeForUpload} from './src/storage/media-validation.js';
export async function openWorkspace(){const schemas=Promise.all(['content','site'].map(async n=>{const response=await fetch('/approved/schemas/'+n+'.schema.json');if(!response.ok)throw Error('Unable to load the workspace schema. Please retry.');return response.json();}));schemas.catch(()=>{});const status=await fetch('/api/auth/session',{cache:'no-store'});if(!status.ok){location.assign('/login');throw Error('Please sign in.');}const {actor}=await status.json();const [schema,siteSchema]=await schemas;const validator=createSchemaValidator(schema),siteValidator=createSchemaValidator(siteSchema),listeners=new Set();const events={emit(e){listeners.forEach(fn=>fn(e));},on(fn){listeners.add(fn);return()=>listeners.delete(fn)},close(){listeners.clear()}};
async function rpc(service,method,args){const response=await fetch('/api/rpc',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({service,method,args:encode(args)}),cache:'no-store'});const data=await response.json();if(!response.ok){if(response.status===401)location.assign('/login');throw Object.assign(Error(data.error),{code:data.code,issues:data.issues});}const value=decode(data.value);if(service==='content'&&method==='loadContext')Object.assign(value,{validator,siteValidator});return value;}
const ws={remote:{},actor,validator,siteValidator,events,faults:{check(){}},close(){events.close()},dbName:'Firebase shared workspace'};
for(const service of ['accommodationInline','content','site','taxonomies','defaults','review','bookings','operations','media','backup','summaries']){ws.remote[service]=new Proxy({},{get(_,method){if(method==='then')return undefined;return async(...args)=>{const value=await rpc(service,method,args);if(!['list','get','getPublished','loadContext','dependents','getSettings','getPublishedSettings','getMember','listMembers','getPublishedMember','getLineup','getPublishedLineup','getPublication','getDayTripDefaults','activity','profile','usage','changes','listRedirects','getBlob','exportData','exportMedia','previewImport','dashboard','cataloguePage','bookingPage','mediaPage','editorialPage'].includes(method))events.emit({type:service+'-'+method});return value;}}});ws[service]=ws.remote[service];}
// Uploads go straight to Cloudinary. Several files can upload at once, but their finalize steps run one at a
// time because each one commits a workspace revision. Large photos are resized in the browser first.
let finalizing=Promise.resolve();
async function addImage(original,metadata={}){
 const inspected=await optimizeForUpload(original);
 const signed=await fetch('/api/media/signature',{
  method:'POST',headers:{'Content-Type':'application/json'},
  body:JSON.stringify({fileName:inspected.info.fileName,type:inspected.info.type,size:inspected.blob.size,metadata})
 });
 const upload=await signed.json().catch(()=>({}));
 if(!signed.ok){
  if(upload.code==='cloudinary-configuration')throw Error('Cloudinary upload settings are missing or invalid. Ask a CMS administrator to check them.');
  throw Error(upload.error||'The CMS could not start the upload.');
 }
 const form=new FormData();
 form.set('file',inspected.blob,inspected.info.fileName);
 for(const [key,value] of Object.entries(upload.fields))form.set(key,String(value));
 const provider=await fetch(upload.url,{method:'POST',body:form});
 if(!provider.ok){
  const response=await provider.json().catch(()=>null);
  if(/^Invalid cloud_name\b/i.test(response?.error?.message||''))throw Error('Cloudinary did not recognize the configured cloud name. Ask a CMS administrator to check it.');
  throw Error('Cloudinary rejected the image upload. Please try again.');
 }
 const finish=finalizing.then(()=>fetch('/api/media/finalize',{
  method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({uploadId:upload.uploadId})
 }));
 finalizing=finish.catch(()=>{});
 const final=await finish,data=await final.json().catch(()=>({}));
 if(!final.ok)throw Error(data.error||'The CMS could not verify the uploaded image.');
 return data.asset;
}
ws.media=new Proxy(ws.remote.media,{get(target,method){if(method==='add')return addImage;if(method==='displayUrl')return (id,width)=>'/api/media/'+encodeURIComponent(id)+(width?'?w='+Math.round(width):'');if(method==='getBlob')return async id=>{const response=await fetch('/api/media/'+encodeURIComponent(id));if(response.status===404)return null;if(!response.ok)throw Error('Image could not be loaded.');return response.blob();};return target[method];}});
ws.loadContext=()=>ws.content.loadContext();return ws;
}
export async function storageEstimate(){return {usage:null,quota:null,persisted:null};}
export function createEvents(){return {emit(){},on(){return()=>{}},close(){}};}
export const DEFAULT_DB_NAME='Firebase';
