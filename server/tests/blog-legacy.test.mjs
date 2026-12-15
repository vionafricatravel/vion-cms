import test from 'node:test';
import assert from 'node:assert/strict';
import { domain } from '../domain.mjs';
import { CURRENT_BLOG_CATEGORIES, DEFAULT_BLOG_CATEGORIES, blogCategoriesForEditor, DEFINITIONS, newDocument, validateDocument, reviewBackupIssues } from '../../src/review/model.js';

test('Blog category choices match the journal and preserve previously assigned category IDs', async () => {
  const expected=['Tourism','Safari','Kilimanjaro','Zanzibar','Culture','Community Impact','Travel Guides'];
  assert.deepEqual(CURRENT_BLOG_CATEGORIES.map(category=>category.title),expected);
  assert.deepEqual(blogCategoriesForEditor('').map(category=>category.title),expected);
  assert.equal(blogCategoriesForEditor('default-blog-wildlife').at(-1).title,'Wildlife (legacy)');
  assert.equal(new Set(DEFAULT_BLOG_CATEGORIES.map(category=>category.id)).size,DEFAULT_BLOG_CATEGORIES.length);
  const actor={uid:'category-editor',name:'Editor',email:'editor@example.com',role:'admin'};
  const env=await domain([],actor);
  try {
    for (const title of ['Kilimanjaro','Zanzibar','Travel Guides','Wildlife']) {
      const category=DEFAULT_BLOG_CATEGORIES.find(entry=>entry.title===title);
      const record=newDocument('blogs');
      Object.assign(record,{title: title+' guide',slug: category.id,categoryId:category.id});
      const saved=await env.ws.review.save(record,0);
      assert.equal(saved.record.categoryId,category.id);
    }
  } finally { env.close(); }
});

test('An older blog draft retains its excerpt after reopening and passes publication and backup validation', async () => {
  const actor = {uid:'legacy-blog-editor',name:'Editor',email:'editor@example.com',role:'admin'};
  const original = newDocument('blogs');
  Object.assign(original, {
    title:'Safari guide', slug:'safari-guide', excerpt:'An existing article summary.',
    categoryId:'default-blog-safari', publishDate:'2026-11-17',
    body:'@vion-rich:<h2>Wildlife</h2><p>Wildlife information.</p><h2>Seasons</h2><p>Season information.</p><h2>Planning</h2><p>Planning information.</p>',
    coverAssetId:crypto.randomUUID(), imageAlt:'Savannah landscape'
  });
  assert.deepEqual(validateDocument(original, {publish:true}), []);
  assert(!DEFINITIONS.blogs.fields.some(field => field.key === 'excerpt'));
  // Save without media first so this test needs no external image service.
  const draft = {...original, coverAssetId:''};
  const first = await domain([], actor);
  let entries;
  try {
    await first.ws.review.save(draft, 0);
    entries = await first.dump();
  } finally { first.close(); }
  const reopened = await domain(entries, actor);
  try {
    const saved = await reopened.ws.review.get(draft.id);
    assert.equal(saved.record.excerpt, original.excerpt);
    const edited = await reopened.ws.review.save({...saved.record,title:'Updated safari guide'}, saved.version);
    assert.equal(edited.record.excerpt, original.excerpt);
    assert.deepEqual(reviewBackupIssues([edited]), []);
    assert.deepEqual(validateDocument({...edited.record,coverAssetId:original.coverAssetId}, {publish:true}), []);
  } finally { reopened.close(); }
  assert(validateDocument({...original, excerpt:{invalid:true}}).includes('Excerpt must be text.'));
  assert(validateDocument({...original, unexpected:'value'}).includes('Unexpected field: unexpected'));
});
