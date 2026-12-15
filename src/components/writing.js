import {composeBlogSection} from './blog-section.js';
import {button,h} from './dom.js';
import {confirmDialog,messageDialog,openDialog} from './dialog.js';
import {assetImage} from './media.js';

const richPrefix = '@vion-rich:';
const richTags = new Set(['p','div','h1','h2','h3','strong','b','em','i','u','s','strike','del','span','font','ol','ul','li','a','blockquote','br']);

const assetIdPattern = '[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}';
const safeColour = /^(?:#[\da-f]{3,8}|rgba?\([\d,. %]+\)|transparent)$/i;
const richStyleValues = {
  color: safeColour,
  backgroundColor: safeColour,
  fontWeight: /^(?:normal|bold|[1-9]00)$/,
  fontStyle: /^(?:normal|italic)$/,
  textDecorationLine: /^(?:none|underline|line-through|underline line-through)$/
};

export function writingAssetIds(text) {
  if (!String(text || '').startsWith(richPrefix)) return [];
  const figures = new RegExp('<figure data-asset-id="(' + assetIdPattern + ')"', 'gi');
  return [...new Set([...text.matchAll(figures)].map(match => match[1]))];
}

function richFragment(html, sectionLevel) {
  const template = document.createElement('template');
  template.innerHTML = html;
  let hasSection = false;
  function copy(node) {
    if (node.nodeType === Node.TEXT_NODE) return document.createTextNode(node.data);
    if (node.nodeType !== Node.ELEMENT_NODE) return null;
    if (node.hasAttribute('data-article-editor-controls')) return null;
    const tag = node.localName;
    if (['script','style','iframe','object','svg','math','template'].includes(tag)) return null;
    if (tag === 'figure') {
      const assetId = node.getAttribute('data-asset-id') || '';
      const alt = (node.getAttribute('data-alt') || '').trim().slice(0, 500);
      if (!new RegExp('^' + assetIdPattern + '$', 'i').test(assetId) || !alt) return null;
      const caption = node.querySelector(':scope > figcaption')?.textContent.trim().slice(0, 500);
      return h('figure', {'data-asset-id':assetId,'data-alt':alt},
        caption ? h('figcaption',null,caption) : null);
    }
    const children = [...node.childNodes].flatMap(child => copy(child) || []);
    if (!richTags.has(tag) || (tag === 'a' && !httpsLink(node.getAttribute('href') || ''))) return children;
    let outputTag = tag === 'font' ? 'span' : tag;
    if (sectionLevel && (tag === 'h2' || tag === 'h3')) {
      outputTag = 'h' + (sectionLevel + Number(tag === 'h3' && hasSection));
      hasSection = true;
    }
    const element = h(outputTag, tag === 'a' ? {href:node.getAttribute('href')} : null, children);
    if (tag === 'div') {
      for (const className of ['article-section','article-section-photos']) {
        if (node.classList.contains(className)) element.classList.add(className);
      }
    }
    if (['p','div','h1','h2','h3','li','blockquote'].includes(tag)) {
      const alignment = node.style.textAlign || node.getAttribute('align');
      if (['left','center','right','justify'].includes(alignment)) element.style.textAlign = alignment;
    }
    for (const [property, allowed] of Object.entries(richStyleValues)) {
      const value = property === 'color' && tag === 'font' ? node.getAttribute('color') : node.style[property];
      if (value && allowed.test(value)) element.style[property] = value;
    }
    return element;
  }
  const fragment = document.createDocumentFragment();
  fragment.append(...[...template.content.childNodes].flatMap(node => copy(node) || []));
  return fragment;
}

export function writingPlainText(text) {
  const value = String(text || '');
  if (!value.startsWith(richPrefix)) return value;
  const fragment = richFragment(value.slice(richPrefix.length));
  for (const block of fragment.querySelectorAll('p,div,h1,h2,h3,li,blockquote,br')) block.after(' ');
  return fragment.textContent.replace(/\s+/g, ' ').trim();
}

export function sectionHeadings(text, {allLevels = false} = {}) {
  if (String(text || '').startsWith(richPrefix)) {
    const headings = /<(h[1-3])(?:\s[^>]*)?>([\s\S]*?)<\/\1>/gi;
    return [...text.matchAll(headings)].filter(match=>allLevels || match[1].toLowerCase()==='h2')
      .map(match=>match[2].replace(/<[^>]*>/g,'').replace(/&nbsp;/g,' ').trim()).filter(Boolean);
  }
  const headings = allLevels ? /^ {0,3}#{1,3}[ \t]+(.+?)\s*$/ : /^ {0,3}##[ \t]+(.+?)\s*$/;
  return String(text || '').split(/\r?\n/).flatMap(line=>{
    const match = line.match(headings);
    return match ? [match[1].trim()] : [];
  }).filter(Boolean);
}

function httpsLink(value) {
  try {
    const url=new URL(value);
    return url.protocol==='https:'&&!url.username&&!url.password;
  } catch {
    return false;
  }
}

function inline(text) {
  const result=[];
  const pattern=/\*\*([^*]+)\*\*|\*([^*]+)\*|\[([^\]]+)\]\(([^\s)]+)\)/g;
  let cursor=0;
  for(const match of text.matchAll(pattern)){
    result.push(text.slice(cursor,match.index));
    if(match[1])result.push(h('strong',null,match[1]));
    else if(match[2])result.push(h('em',null,match[2]));
    else result.push(httpsLink(match[4])?h('a',{href:match[4]},match[3]):match[0]);
    cursor=match.index+match[0].length;
  }
  result.push(text.slice(cursor));
  return result;
}

function showPhotos(root, scope, {remove, replace} = {}) {
  for (const figure of root.querySelectorAll('figure[data-asset-id]')) {
    if (figure.querySelector('.writing-photo-image')) continue;
    const {assetId,alt} = figure.dataset;
    const image = scope ? assetImage(scope,assetId,{alt,className:'writing-photo-image'})
      : h('p',{class:'writing-photo-image'},alt);
    figure.prepend(image);
    if (remove) {
      figure.contentEditable = 'false';
      const removeButton = button('Remove photo',{'aria-label':'Remove photo: '+alt,onClick:()=>remove(figure)});
      figure.prepend(replace ? h('div',{class:'article-photo-actions'},
        button('Change photo',{'aria-label':'Change photo: '+alt,onClick:()=>replace(figure)}),
        removeButton) : removeButton);
    }
  }
}

export function writingPreview(text,{sectionLevel=2,scope,preserveHeadings=false}={}) {
  const result=h('div',{class:'prose formatted-writing'});
  function finish() {
    for (const link of result.querySelectorAll('a[href]')) {
      link.target = '_blank';
      link.rel = 'noopener';
      link.addEventListener('click',event=>{
        if (event.defaultPrevented || event.button !== 0 || event.ctrlKey || event.metaKey || event.shiftKey || event.altKey || link.isContentEditable) return;
        const tab = window.open('about:blank','_blank');
        if (!tab) return;
        event.preventDefault();
        tab.opener = null;
        tab.location.replace(link.href);
        tab.focus();
      });
    }
    return result;
  }
  if (String(text || '').startsWith(richPrefix)) {
    result.append(richFragment(text.slice(richPrefix.length), preserveHeadings ? undefined : sectionLevel));
    showPhotos(result,scope);
    return finish();
  }
  let paragraph=[],list=null,hasSection=false;
  const flush=()=>{
    if(paragraph.length)result.append(h('p',null,inline(paragraph.join(' '))));
    paragraph=[];list=null;
  };
  for(const raw of String(text||'').split(/\r?\n/)){
    const line=raw.trim();
    const heading=line.match(preserveHeadings ? /^(#{1,3})\s+(.+)$/ : /^(##|###)\s+(.+)$/);
    const item=line.match(/^(-|\d+\.)\s+(.+)$/);
    if(!line){flush();continue;}
    if(heading){
      flush();
      const nested=heading[1]==='###'&&hasSection;
      result.append(h('h'+(preserveHeadings ? heading[1].length : sectionLevel+Number(nested)),null,inline(heading[2])));
      hasSection=true;
    }else if(item){
      const tag=item[1]==='-'?'ul':'ol';
      if(list?.localName!==tag){flush();list=h(tag);result.append(list);}
      list.append(h('li',null,inline(item[2])));
    }else{
      list=null;paragraph.push(line);
    }
  }
  flush();
  return finish();
}

export function mountWritingEditor(control, {readOnly = false, scope, pickImage, imageSections = false} = {}) {
  const id = control.id;
  const editor = h('div', {
    id, class:'rich-writing-area', contenteditable: String(!readOnly),
    role:'textbox', 'aria-multiline':'true', 'aria-labelledby':id+'-label',
    'aria-describedby':control.getAttribute('aria-describedby'),
    'aria-readonly':String(readOnly), tabindex:0
  });
  if (control.value.startsWith(richPrefix)) editor.append(richFragment(control.value.slice(richPrefix.length)));
  else editor.append(...writingPreview(control.value,{preserveHeadings:imageSections}).childNodes);
  if (imageSections) groupExistingSections();
  refreshPhotos();
  const field = control.closest('.field');
  field.querySelector('label').id = id+'-label';
  control.removeAttribute('id');
  control.hidden = true;
  const toolbar = h('div', {class:'writing-toolbar', role:'group', 'aria-label':'Writing formatting', hidden:readOnly});
  control.before(h('div',{class:imageSections ? 'rich-writing-editor blog-writing-editor' : 'rich-writing-editor'},toolbar,editor));
  if (readOnly) return;

  let range;
  function rememberSelection() {
    const selection = window.getSelection();
    if (selection.rangeCount && editor.contains(selection.getRangeAt(0).commonAncestorContainer)) {
      range = selection.getRangeAt(0).cloneRange();
      const start = range.startContainer;
      const element = start.nodeType === Node.ELEMENT_NODE ? start : start.parentElement;
      styles.value = element.closest(imageSections ? 'h1,h2,h3' : 'h2,h3')?.localName || 'p';
    }
  }
  function sync() {
    const clean = document.createElement('div');
    clean.append(richFragment(editor.innerHTML));
    control.value = clean.textContent.trim() || clean.querySelector('figure') ? richPrefix+clean.innerHTML : '';
    control.dispatchEvent(new Event('input',{bubbles:true}));
    rememberSelection();
  }
  function refreshPhotos() {
    showPhotos(editor,scope,readOnly ? undefined : {
      remove:removePhoto,
      replace:imageSections && pickImage ? replacePhoto : undefined
    });
  }
  function placeCaret(node, {end = false} = {}) {
    editor.focus({preventScroll:true});
    const cursor = document.createRange();
    cursor.selectNodeContents(node);
    cursor.collapse(!end);
    const selection = window.getSelection();
    selection.removeAllRanges();
    selection.addRange(cursor);
    rememberSelection();
  }
  function decorateSection(section) {
    if (readOnly) return;
    const actions = h('div',{class:'article-section-actions',contenteditable:'false','data-article-editor-controls':''},
      button('Edit section',{onClick:()=>{
        const heading = section.querySelector('h1,h2,h3');
        placeCaret(heading || section.lastElementChild || section);
        (heading || section).scrollIntoView({block:'nearest'});
      }}),
      pickImage ? button('Add photo',{onClick:()=>addSectionPhoto(section)}) : null,
      button('Duplicate section',{onClick:()=>{
        const copy = richFragment(section.outerHTML).firstElementChild;
        section.after(copy);
        decorateSection(copy);
        refreshPhotos();
        placeCaret(copy.querySelector('h1,h2,h3') || copy.lastElementChild || copy);
        sync();
      }}),
      button('Delete section',{onClick:async()=>{
        const accepted = await confirmDialog({title:'Delete this article section?',
          body:'This removes the heading, text and photos from the draft.',
          confirmLabel:'Delete section',danger:true});
        if (!accepted || !editor.contains(section)) return;
        const neighbour = section.nextElementSibling || section.previousElementSibling;
        section.remove();
        if (neighbour?.matches('.article-section')) neighbour.querySelector('button')?.focus();
        else editor.focus();
        sync();
      }}));
    section.prepend(actions);
  }
  function groupExistingSections() {
    // Older drafts stored their sections as a flat sequence beginning with a heading.
    let current;
    for (const node of [...editor.childNodes]) {
      if (node.matches?.('.article-section')) {
        decorateSection(node);
        current = null;
        continue;
      }
      if (node.matches?.('h1,h2,h3')) {
        current = h('div',{class:'article-section'});
        node.before(current);
        decorateSection(current);
      }
      current?.append(node);
    }
  }
  async function addSectionPhoto(section) {
    const figure = await choosePhoto({title:'Choose a section photo',label:'Add photo'});
    if (!figure || !editor.contains(section)) return;
    let group = section.querySelector(':scope > .article-section-photos');
    if (!group) {
      group = h('div',{class:'article-section-photos'});
      section.append(group);
    }
    group.append(figure);
    refreshPhotos();
    figure.querySelector('button')?.focus();
    sync();
  }
  async function replacePhoto(figure) {
    const replacement = await choosePhoto({title:'Choose a replacement photo',label:'Change photo',previous:figure});
    if (!replacement || !editor.contains(figure)) return;
    figure.replaceWith(replacement);
    refreshPhotos();
    replacement.querySelector('button')?.focus();
    sync();
  }
  function removePhoto(figure) {
    const group = figure.parentElement?.closest('.article-section-photos');
    figure.remove();
    if (group && !group.querySelector('figure')) group.remove();
    editor.focus();
    sync();
  }
  function restoreSelection() {
    editor.focus();
    if (range && editor.contains(range.commonAncestorContainer)) {
      const selection = window.getSelection();
      selection.removeAllRanges();
      selection.addRange(range);
    }
  }
  function command(name, value = null) {
    restoreSelection();
    // Native colour commands can emit legacy <font> elements. Ask for CSS
    // instead so the chosen colour also works on a linked selection.
    const colourCommand = name === 'foreColor' || name === 'hiliteColor';
    if (colourCommand) document.execCommand('styleWithCSS', false, true);
    try {
      document.execCommand(name, false, value);
    } finally {
      if (colourCommand) document.execCommand('styleWithCSS', false, false);
    }
    if (imageSections && name === 'formatBlock' && ['h1','h2','h3'].includes(value)) {
      // Chromium sometimes retains explicit regular weight from a paragraph
      // inside a newly formatted heading. The heading itself should define it.
      const selection = window.getSelection();
      const selected = selection.rangeCount ? selection.getRangeAt(0) : null;
      for (const heading of editor.querySelectorAll('h1,h2,h3')) {
        if (!selected?.intersectsNode(heading)) continue;
        for (const node of [heading,...heading.querySelectorAll('[style]')]) {
          if (['normal','400'].includes(node.style.fontWeight)) node.style.removeProperty('font-weight');
        }
      }
    }
    sync();
  }
  for (const event of ['keyup','pointerup','blur']) editor.addEventListener(event,rememberSelection);
  editor.addEventListener('input',sync);
  editor.addEventListener('paste',event=>{
    event.preventDefault();
    const text = event.clipboardData?.getData('text/plain') || '';
    if (!text) return;
    rememberSelection();
    restoreSelection();
    if (imageSections) {
      // Plain-text paste must not inherit an active Bold toggle in a normal
      // paragraph. A heading retains its semantic heading weight.
      const selection = window.getSelection();
      const selected = selection.rangeCount ? selection.getRangeAt(0) : null;
      const start = selected?.startContainer;
      const element = start?.nodeType === Node.ELEMENT_NODE ? start : start?.parentElement;
      const heading = element?.closest('h1,h2,h3');
      const inHeading = heading && heading.contains(selected.endContainer);
      if (!inHeading) {
        // A mixed (bold + regular) selection does not report a uniform
        // queryCommandState. Remove the selection first and clear the
        // formatting at the actual insertion point.
        if (selected && !selected.collapsed) document.execCommand('delete', false, null);
        const current = window.getSelection().anchorNode;
        const currentElement = current?.nodeType === Node.ELEMENT_NODE ? current : current?.parentElement;
        if (currentElement?.closest('h1,h2,h3')) document.execCommand('formatBlock', false, 'p');
        if (document.queryCommandState('bold')) document.execCommand('bold', false, null);
      }
    }
    document.execCommand('insertText',false,text);
    sync();
  });
  editor.addEventListener('drop',event=>event.preventDefault());
  toolbar.addEventListener('pointerdown',rememberSelection,true);

  const styles = h('select',{'aria-label':'Paragraph style',on:{change:event=>command('formatBlock',event.target.value)}},
    h('option',{value:'p'},'Normal'),
    imageSections ? h('option',{value:'h1'},'H1') : null,
    h('option',{value:'h2'},imageSections ? 'H2' : 'Heading'),
    h('option',{value:'h3'},imageSections ? 'H3' : 'Subheading'));
  toolbar.append(styles);
  function tool(label, symbol, action, className = '') {
    const item = button(symbol,{'aria-label':label,title:label,class:className,onClick:action});
    item.addEventListener('mousedown',event=>event.preventDefault());
    toolbar.append(item);
  }
  for (const [label,symbol,name,className] of [
    ['Bold','B','bold','writing-bold'], ['Italic','I','italic','writing-italic'],
    ['Underline','U','underline','writing-underline'], ['Strikethrough','S','strikeThrough','writing-strike'],
    ['Numbered list','≡','insertOrderedList','writing-numbered'], ['Bulleted list','☷','insertUnorderedList','writing-bullets']
  ]) tool(label,symbol,()=>command(name),className);
  if (imageSections) {
    for (const [label,alignment] of [['Align left','Left'],['Center text','Center'],['Align right','Right'],['Justify text','Full']]) {
      tool(label,alignment === 'Full' ? 'Justify' : alignment,()=>command('justify'+alignment));
    }
  }
  tool('Link','↗',async()=>{
    const selected = range?.cloneRange();
    if (!selected || !editor.contains(selected.commonAncestorContainer) || !selected.toString().trim()) {
      await messageDialog({title:'Select text first',body:'Highlight the words you want to turn into a link, then choose Link.'});
      return;
    }
    const start = selected.startContainer;
    const element = start.nodeType === Node.ELEMENT_NODE ? start : start.parentElement;
    const existing = element.closest('a');
    const url = h('input',{class:'input',type:'url',required:true,value:existing?.getAttribute('href') || '',
      placeholder:'https://example.com',on:{input:()=>url.setCustomValidity('')}});
    const form = h('form',null,h('label',{class:'field'},'Link URL',url));
    function apply(close) {
      const address = url.value.trim();
      url.setCustomValidity(httpsLink(address) ? '' : 'Enter a valid HTTPS address.');
      if (url.reportValidity()) close(address);
    }
    const dialog = openDialog({title:'Link selected text',content:form,actions:[
      {label:'Cancel'},{label:'Apply link',variant:'primary',onClick:apply}
    ]});
    form.addEventListener('submit',event=>{event.preventDefault();apply(dialog.close);});
    url.focus();
    const address = await dialog.result;
    if (!address || !editor.isConnected || !editor.contains(selected.commonAncestorContainer) || selected.collapsed) return;
    range = selected;
    command('createLink',address);
  });
  tool('Block quote','❞',()=>command('formatBlock','blockquote'));
  for (const [label,name,className] of [
    ['Text colour','foreColor','writing-foreground'],
    ['Highlight colour','hiliteColor','writing-highlight']
  ]) {
    const input = h('input',{type:'color',value:name==='foreColor'?'#222222':'#f8df83',
      'aria-label':label,title:label,on:{change:event=>command(name,event.target.value)}});
    toolbar.append(h('label',{class:'writing-colour '+className,title:label},'A',input));
  }
  if (pickImage && imageSections) tool('Add article section','Add section',async()=>{
    const content = await composeBlogSection({pickImage,scope});
    if (!content || !editor.isConnected) return;
    if (!editor.textContent.trim() && !editor.querySelector('figure')) editor.replaceChildren();
    const section = h('div',{class:'article-section'},content);
    decorateSection(section);
    editor.append(section);
    refreshPhotos();
    placeCaret(section.lastElementChild,{end:true});
    sync();
  });
  async function choosePhoto({title,label,previous}) {
    const [asset] = await pickImage({title}) || [];
    if (!asset || !editor.isConnected) return null;
    const alt = h('input',{class:'input',type:'text',
      value:asset.id === previous?.dataset.assetId ? previous.dataset.alt : asset.alt || '',
      maxLength:500,required:true});
    const caption = h('input',{class:'input',type:'text',
      value:previous?.querySelector('figcaption')?.textContent || '',maxLength:500});
    const fields = h('div',null,h('label',{class:'field'},'Alt text',alt),
      h('label',{class:'field'},'Caption (optional)',caption));
    const placement = await openDialog({title:'Describe this photo',content:fields,actions:[
      {label:'Cancel'},
      {label,variant:'primary',onClick:close=>{
        alt.setCustomValidity(alt.value.trim() ? '' : 'Describe what the photo shows.');
        if (alt.reportValidity()) close({alt:alt.value.trim(),caption:caption.value.trim()});
      }}
    ]}).result;
    if (!placement || !editor.isConnected) return null;
    return h('figure',{'data-asset-id':asset.id,'data-alt':placement.alt},
      placement.caption ? h('figcaption',null,placement.caption) : null);
  }
  if (pickImage) tool('Insert photo','Photo',async()=>{
    const figure = await choosePhoto({title:'Choose an inline photo',label:'Insert photo'});
    if (!figure) return;
    restoreSelection();
    const selection = window.getSelection();
    if (!selection.rangeCount || !editor.contains(selection.anchorNode)) return;
    selection.collapseToEnd();
    document.execCommand('insertParagraph');
    const anchor = selection.anchorNode;
    const element = anchor.nodeType === Node.ELEMENT_NODE ? anchor : anchor.parentElement;
    const container = element.closest('.article-section') || editor;
    let block = anchor;
    while (block && block !== container && block.parentNode !== container) block = block.parentNode;
    if (block === container) container.insertBefore(figure,container.childNodes[selection.anchorOffset] || null);
    else container.insertBefore(figure,block || null);
    refreshPhotos();
    sync();
  });
  tool('Clear formatting','Tₓ',()=>{
    command('removeFormat');
    command('unlink');
    const tag = String(document.queryCommandValue('formatBlock')).toLowerCase();
    if (['h1','h2','h3','blockquote'].includes(tag)) command('formatBlock','p');
    for (const list of ['insertOrderedList','insertUnorderedList']) {
      if (document.queryCommandState(list)) command(list);
    }
  });
}
