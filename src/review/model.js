import {sectionHeadings,writingAssetIds} from '../components/writing.js';
// Remaining local review modules. Definitions describe the replacement, not the unseen original admin.
const f=(key,label,type='text',extra={})=>({key,label,type,...extra});
const blogCategories = titles => titles.map(title=>({
 id:'default-blog-'+title.toLowerCase().replaceAll(' ','-'),title
}));
export const CURRENT_BLOG_CATEGORIES = blogCategories(['Tourism','Safari','Kilimanjaro','Zanzibar','Culture','Community Impact','Travel Guides']);
const LEGACY_BLOG_CATEGORIES = blogCategories(['Wildlife','Empowering','Healthy','Education','Entertainment']);
// Retain the legacy IDs in validation and the publication feed. Existing
// articles keep their category and remain discoverable in the All filter.
export const DEFAULT_BLOG_CATEGORIES = [...CURRENT_BLOG_CATEGORIES,...LEGACY_BLOG_CATEGORIES];
export function blogCategoriesForEditor(currentId) {
 const legacy = LEGACY_BLOG_CATEGORIES.find(category=>category.id===currentId);
 return legacy ? [...CURRENT_BLOG_CATEGORIES,{...legacy,title:legacy.title+' (legacy)'}] : CURRENT_BLOG_CATEGORIES;
}
export const DEFINITIONS={
 blogs:{kind:'blog',label:'Blog posts',single:'Blog post',group:'Blogs',nav:'Blog Posts',prefix:'/blog/',fields:[f('title','Title'),f('subtitle','Supporting subheading','text',{optional:true}),f('slug','Slug'),f('categoryId','Category','category'),f('topics','Blog tags (one per line)','lines'),f('coverAssetId','Cover image','image'),f('imageAlt','Cover alt text'),f('gallery','Additional images','gallery',{optional:true}),f('author','Author'),f('seoTitle','SEO title'),f('seoDescription','Meta description','textarea'),f('publishDate','Publication date','date'),f('body','Article','textarea')]},
 categories:{kind:'blogCategory',label:'Blog categories',single:'Blog category',group:'Blogs',nav:'Categories',fields:[f('title','Category name'),f('description','Description','textarea'),f('order','Display order','number')]},
 migration:{kind:'migration',label:'Migration',single:'Migration phase',group:'Migration',nav:'Migration Posts',prefix:'/tanzania-migration/',fields:[f('title','Phase name'),f('slug','Slug'),f('months','Months (1–12, one per line)','lines'),f('area','Area'),f('body','Overview','textarea'),f('whatHappens','What happens','textarea'),f('safariExperience','Safari experience','textarea'),f('guideNotes','Where guides will take you','textarea'),f('latitude','Latitude','decimal'),f('longitude','Longitude','decimal'),f('coverAssetId','Image','image'),f('imageAlt','Image alt text'),f('order','Display order','number')]},
 impact:{kind:'impact',label:'Impact stories',single:'Impact story',group:'Giving Back',nav:'Charity',prefix:'/give-back/stories/',fields:[f('title','Title'),f('subtitle','Supporting subheading','text',{optional:true}),f('slug','Slug'),f('programme','Programme'),f('excerpt','Summary','textarea'),f('body','Story','textarea'),f('publishDate','Publication date','date'),f('coverAssetId','Cover image','image'),f('imageAlt','Image alt text'),f('seoTitle','SEO title'),f('seoDescription','Meta description','textarea')]},
 foundations:{kind:'foundation',label:'Foundation profiles',single:'Foundation profile',group:'Giving Back',nav:'Profiles',prefix:'/give-back/',fields:[f('title','Foundation name'),f('subtitle','Supporting subheading','text',{optional:true}),f('slug','Slug'),f('excerpt','Summary','textarea'),f('body','About the foundation','textarea'),f('impactId','Related impact story','impact',{optional:true}),f('mission','Mission','textarea'),f('programmes','Programmes (one per line)','lines'),f('website','Website','url'),f('coverAssetId','Image','image'),f('imageAlt','Image alt text'),f('seoTitle','SEO title'),f('seoDescription','Meta description','textarea')]},
 faqs:{kind:'faq',label:'FAQs',single:'FAQ',group:'Content',nav:'FAQs',fields:[f('title','Question'),f('body','Answer','textarea'),f('placements','Page placements (one path per line)','lines'),f('order','Display order','number')]},
 experiences:{kind:'experience',label:'Experiences',single:'Experience',group:'Content',nav:'Experiences',prefix:'/experiences/',fields:[f('title','Title'),f('slug','Slug'),f('excerpt','Summary','textarea'),f('body','Overview','textarea'),f('location','Location'),f('format','Visit format'),f('pace','Pace'),f('seasons','Seasons'),f('sections','Visit stages','sections'),f('inclusions','Inclusions','lines'),f('exclusions','Exclusions','lines'),f('whatToBring','What to bring','lines'),f('coverAssetId','Cover image','image'),f('imageAlt','Image alt text'),f('seoTitle','SEO title'),f('seoDescription','Meta description','textarea')]},
 pages:{kind:'page',label:'Website pages',single:'Page',group:'Content',nav:'Website pages',fields:[f('title','Page title'),f('path','Public path'),f('excerpt','Introduction','textarea'),f('sections','Page sections','sections'),f('coverAssetId','Hero image','image'),f('imageAlt','Hero alt text'),f('seoTitle','SEO title'),f('seoDescription','Meta description','textarea'),f('noindex','Exclude from search engines','checkbox')]},
 menus:{kind:'menu',label:'Navigation',single:'Menu group',group:'Content',nav:'Navigation',fields:[f('title','Group name'),f('placement','Placement','select',{options:['Header','Footer','Planning']}),f('links','Menu links','links'),f('order','Display order','number')]},
 users:{kind:'staff',label:'Staff directory',single:'Staff entry',group:'Users',nav:'Users List',private:true,fields:[f('title','Full name'),f('email','Email','email'),f('phone','Phone'),f('role','Role description','select',{options:['Administrator','Editor','Publisher','Sales','Guide']}),f('notes','Internal notes','textarea'),f('active','Active','checkbox')]}
};
export const slugify=s=>String(s||'').normalize('NFKD').replace(/[\u0300-\u036f]/g,'').toLowerCase().replace(/[^a-z0-9]+/g,'-').replace(/^-|-$/g,'').slice(0,96);
export const keyOf=kind=>Object.keys(DEFINITIONS).find(k=>DEFINITIONS[k].kind===kind);
export const routeOf=(kind,r)=>{const d=DEFINITIONS[keyOf(kind)];return kind==='page'?r.path:d?.prefix&&r.slug?d.prefix+r.slug:null;};
export function newDocument(key){const def=DEFINITIONS[key],r={id:crypto.randomUUID(),kind:def.kind};for(const field of def.fields)r[field.key]=['lines','sections','links','gallery'].includes(field.type)?[]:field.type==='checkbox'?false:'';if(key==='users'){r.active=true;r.role='Editor';}if(key==='menus')r.placement='Header';return r;}
export function documentAssets(r){return [...new Set([r?.coverAssetId,...(Array.isArray(r?.gallery)?r.gallery.map(image=>image?.assetId):[]),...writingAssetIds(r?.body)].filter(Boolean))];}
export function validateDocument(r,{publish=false,existingSnapshot=false}={}){
 const key=keyOf(r.kind),d=DEFINITIONS[key],errors=[];if(!d)return ['Unknown module.'];
 // Older blog drafts and backups retain their summary even though the editor no longer asks for it.
 const allowed=new Set(['id','kind',...d.fields.map(f=>f.key)]);
 if(r.kind==='blog'){
  allowed.add('excerpt');
  if(r.excerpt!==undefined&&typeof r.excerpt!=='string')errors.push('Excerpt must be text.');
 }
 for(const name of Object.keys(r))if(!allowed.has(name))errors.push('Unexpected field: '+name);
 if(!/^[0-9a-f-]{36}$/i.test(r.id))errors.push('Invalid record ID.');
 for(const field of d.fields){const v=r[field.key];if(field.optional&&v===undefined)continue;if(field.type==='gallery'){if(!Array.isArray(v)||v.length>30||v.some(image=>!image||typeof image.assetId!=='string'||!image.assetId||typeof image.alt!=='string'||(publish&&!image.alt.trim())))errors.push('Additional images need a valid placement and alt text to publish.');continue;}if(['lines','sections','links'].includes(field.type)){if(!Array.isArray(v))errors.push(field.label+' must be a list.');else if(field.type==='lines'&&v.some(x=>typeof x!=='string'))errors.push(field.label+' must contain text only.');}else if(field.type==='checkbox'){if(typeof v!=='boolean')errors.push(field.label+' must be true or false.');}else if(typeof v!=='string')errors.push(field.label+' must be text.');}
 for(const field of d.fields.filter(x=>x.type==='select'))if(!field.options.includes(r[field.key]))errors.push('Choose a valid '+field.label.toLowerCase()+'.');
 if(errors.length)return errors;
 if(!r.title.trim())errors.push((key==='faqs'?'Question':'Title')+' is required.');
 if('slug'in r&&r.slug&&!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(r.slug))errors.push('Use lowercase letters, numbers and single hyphens for the slug.');
 if(d.prefix&&publish&&!r.slug)errors.push('Slug is required to publish.');
 if('path'in r&&r.path&&(!/^\/(?:[a-z0-9-]+\/?)*$/.test(r.path)||['/api','/admin','/login'].some(x=>r.path===x||r.path.startsWith(x+'/'))))errors.push('Use a safe public path starting with /.');
 if(r.kind==='page'&&publish&&!r.path)errors.push('Public path is required.');
 if(r.email&&!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(r.email))errors.push('Enter a valid email.');
 for(const field of d.fields.filter(f=>['number','decimal'].includes(f.type))){const v=r[field.key];if(v!==''&&(!Number.isFinite(Number(v))||(field.type==='number'&&!Number.isInteger(Number(v)))))errors.push(field.label+' must be '+(field.type==='number'?'a whole number.':'a number.'));}
 if(r.latitude&&Math.abs(Number(r.latitude))>90)errors.push('Latitude is outside -90 to 90.');if(r.longitude&&Math.abs(Number(r.longitude))>180)errors.push('Longitude is outside -180 to 180.');if(Boolean(r.latitude)!==Boolean(r.longitude))errors.push('Enter both map coordinates.');
 if(r.months?.some(x=>!/^([1-9]|1[0-2])$/.test(x))||new Set(r.months||[]).size!==(r.months||[]).length)errors.push('Months must be unique whole numbers from 1 to 12.');
 if(r.publishDate&&(!/^\d{4}-\d{2}-\d{2}$/.test(r.publishDate)||Number.isNaN(Date.parse(r.publishDate))||new Date(r.publishDate).toISOString().slice(0,10)!==r.publishDate))errors.push('Invalid publication date.');
 const safeLink=v=>{if(v.startsWith('/')&&!v.startsWith('//')&&!/[\s\\]/.test(v))return true;try{return new URL(v).protocol==='https:';}catch{return false;}};
 if(r.website){try{if(new URL(r.website).protocol!=='https:')errors.push('Website must use HTTPS.');}catch{errors.push('Website must use HTTPS.');}}
 for(const section of r.sections||[]){if(!section||!['text','hero','cta','facts','faq'].includes(section.type)||typeof section.title!=='string'||typeof section.body!=='string'||typeof section.href!=='string')errors.push('A page section is invalid.');else if(section.href&&!safeLink(section.href))errors.push('Section links must be a public path or HTTPS URL.');}
 for(const link of r.links||[])if(!link||typeof link.label!=='string'||typeof link.href!=='string'||!link.label.trim()||!safeLink(link.href))errors.push('Each menu link needs a label and safe path or HTTPS URL.');
 if(publish&&!existingSnapshot&&['blog','impact','foundation'].includes(r.kind)){
  if(new Set(sectionHeadings(r.body,{allLevels:r.kind==='blog'}).map(heading=>heading.toLowerCase())).size<3)errors.push('Add at least three distinct section headings before publishing.');
 }
 if(publish){if(['blog','impact','experience','migration','foundation','faq'].includes(r.kind)&&!r.body.trim())errors.push('Main content is required to publish.');if(r.kind==='blog'&&!r.publishDate)errors.push('Choose a publication date.');if(r.kind==='blog'&&!r.categoryId)errors.push('Choose a blog category.');if(r.coverAssetId&&!r.imageAlt.trim())errors.push('Selected images need alt text.');if(['blog','impact','experience'].includes(r.kind)&&!r.coverAssetId)errors.push('Choose a cover image.');if(r.kind==='page'&&!r.excerpt.trim()&&!r.sections.length)errors.push('Add introductory text or a page section.');if(r.kind==='migration'&&!r.months.length)errors.push('Choose at least one month.');if(r.kind==='menu'&&!r.links.length)errors.push('Add at least one menu link.');}
 return [...new Set(errors)];
}
export const REVIEW_PREFIX='review-document:';
export function reviewBackupIssues(rows,assetIds=null){const errors=[],ids=new Set(),routes=new Set();if(!Array.isArray(rows))return ['Review records must be a list.'];for(const env of rows){if(!env||!env.record||!DEFINITIONS[keyOf(env.kind)]||!Array.isArray(env.routeHistory)||typeof env.updatedAt!=='string'||!Number.isFinite(Date.parse(env.updatedAt))||!['draft','published','archived'].includes(env.status)||!Number.isInteger(env.version)||env.version<1){errors.push('Invalid review record envelope.');continue;}if(env.id!==env.record.id||env.kind!==env.record.kind||ids.has(env.id))errors.push('Duplicate or inconsistent review ID.');ids.add(env.id);errors.push(...validateDocument(env.record));if(env.published){errors.push(...validateDocument(env.published,{publish:true,existingSnapshot:true}));if(env.published.id!==env.id||env.published.kind!==env.kind||env.status!=='published'||DEFINITIONS[keyOf(env.kind)]?.private)errors.push('Invalid publication snapshot.');}else if(env.status==='published')errors.push('Missing publication snapshot.');for(const r of [env.record,env.published].filter(Boolean)){if(assetIds)for(const id of documentAssets(r))if(!assetIds.has(id))errors.push('Review record references a missing image.');}const route=routeOf(env.kind,env.record);for(const value of new Set([route,...(env.routeHistory||[])].filter(Boolean))){if(routes.has(value))errors.push('Review route is duplicated: '+value);routes.add(value);}}return [...new Set(errors)];}
