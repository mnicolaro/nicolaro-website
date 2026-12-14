import {getApp} from 'https://www.gstatic.com/firebasejs/13.4.0/firebase-app.js';
import {getStorage,ref,list,getMetadata,uploadBytesResumable,getBlob,updateMetadata,deleteObject} from 'https://www.gstatic.com/firebasejs/13.4.0/firebase-storage.js';
const MAX=50*1024*1024;
const categories=['Permits','Plans & drawings','Estimates & proposals','Receipts & invoices','Progress photographs','Inspection reports','Images','Other documents'];
const directory=(uid,id)=>ref(getStorage(getApp()),'owners/'+uid+'/projects/'+id+'/documents');
const fileRef=(uid,id,key)=>ref(directory(uid,id),key);
function el(t,txt,cls){const e=document.createElement(t);if(txt!==undefined)e.textContent=txt;if(cls)e.className=cls;return e;}
function button(txt,fn,cls){const b=el('button',txt,cls);b.type='button';b.onclick=fn;return b;}
const safeName=s=>String(s||'Document').replace(/[\\/\x00-\x1f\x7f]/g,'_').slice(0,200);
const nameOf=m=>safeName(m.customMetadata?.displayName||m.name);
const catOf=m=>String(m.customMetadata?.category||'Other documents').slice(0,80);
const sizeText=n=>n>=1048576?(n/1048576).toFixed(1)+' MB':Math.max(1,Math.ceil(n/1024))+' KB';
export async function hasDocuments(uid,id){const page=await list(directory(uid,id),{maxResults:1});return page.items.length>0||page.prefixes.length>0;}
async function all(uid,id){
  let results=[],pageToken;
  do{const page=await list(directory(uid,id),{maxResults:100,...(pageToken?{pageToken}:{})});
    for(let i=0;i<page.items.length;i+=8)results.push(...await Promise.all(page.items.slice(i,i+8).map(getMetadata)));
    pageToken=page.nextPageToken;
  }while(pageToken);
  return results.sort((a,b)=>nameOf(a).localeCompare(nameOf(b)));
}
function download(blob,name){const u=URL.createObjectURL(new Blob([blob],{type:'application/octet-stream'}));const a=el('a');a.href=u;a.download=name;document.body.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(u),60000);}
function preview(blob,m){
  const type=m.contentType||'', allowedImage=/^image\/(png|jpeg|gif|webp|bmp|avif|heic|heif)$/i.test(type), pdf=type==='application/pdf';
  if(!allowedImage&&!pdf){download(blob,nameOf(m));return;}
  const url=URL.createObjectURL(new Blob([blob],{type})), d=el('dialog',undefined,'document-preview');
  d.append(el('h2',nameOf(m)));
  if(allowedImage){const image=el('img');image.src=url;image.alt=nameOf(m);d.append(image);}
  else{const frame=el('iframe');frame.title=nameOf(m);frame.src=url;frame.setAttribute('sandbox','');d.append(frame);}
  const actions=el('div',undefined,'actions');const link=el('a','Open in new tab');link.href=url;link.target='_blank';link.rel='noopener noreferrer';actions.append(link,button('Download',()=>download(blob,nameOf(m))),button('Close',()=>d.close()));d.append(actions);
  d.addEventListener('close',()=>{d.remove();setTimeout(()=>URL.revokeObjectURL(url),60000)},{once:true});document.body.append(d);d.showModal();
}
export function mount(root,uid,project,isCurrent,context={}){
  const section=el('section',undefined,'panel documents-panel'), head=el('div',undefined,'sectionhead'), title=el('h2',context.featureId?'Photos & files':context.notebook?'Notebook attachments':context.date?'Diary documents — '+context.date:'Documents'), status=el('p','Loading documents…','muted'), listBox=el('div');
  status.setAttribute('role','status');head.append(title);section.append(head,status);root.append(section);
  const live=()=>section.isConnected&&isCurrent();
  const validDate=v=>/^\d{4}-\d{2}-\d{2}$/.test(v||'');
  const dateOf=m=>m.customMetadata?.diaryDate||'';
  const entryOf=m=>m.customMetadata?.diaryEntryId||'';
  const matches=m=>context.featureId?m.customMetadata?.featureId===context.featureId:context.noteId?m.customMetadata?.notebookEntryId===context.noteId:context.entryId?entryOf(m)===context.entryId:context.date?linkedDate(m)===context.date:true;
  function localDay(t){const d=new Date(t);return d.getFullYear()+'-'+String(d.getMonth()+1).padStart(2,'0')+'-'+String(d.getDate()).padStart(2,'0')}
  const linkedDate=m=>{const entry=(project.diary||[]).find(e=>e.id===entryOf(m));return entry?localDay(entry.createdAt):dateOf(m)};
  if(context.notebook)section.append(el('p','Photos and files attached to this note. Also available in the project Documents workspace.','muted'));else if(context.date)section.append(el('p',context.entryId?'Files attached to this milestone. Also available in the project Documents workspace.':'Files associated with this date. Also available in the project Documents workspace.','muted'));
  let busy=false,files=[],loading=false;
  const showStatus=s=>{if(live())status.textContent=s;};
  const run=async fn=>{if(busy||!live())return;busy=true;section.querySelectorAll('button,input,select').forEach(b=>b.disabled=true);
    try{await fn()}catch(e){showStatus(e.message||String(e))}finally{busy=false;if(live())section.querySelectorAll('button,input,select').forEach(b=>b.disabled=false);}};
  const refresh=button('Refresh',()=>run(load));head.append(refresh);
  let category, picker, diaryDate;
  if(project.status!=='Archived'){
    const form=el('div',undefined,'document-upload');
    const label=el('label','Folder / category');category=el('select');category.setAttribute('aria-label','Folder / category');
    const software=project.type==='Software'||!!context.featureId;
    for(const c of (software?['Images']:categories)){const o=el('option',c);o.value=c;category.append(o)}
    category.value=software?'Images':'Other documents';label.append(category);
    const dateLabel=el('label','Diary date (optional)');diaryDate=el('input');diaryDate.type='date';diaryDate.value=context.date||'';dateLabel.append(diaryDate);if(context.date)diaryDate.readOnly=true;
    const fLabel=el('label','Select documents or photos (up to 50 MB each)');picker=el('input');picker.type='file';picker.multiple=true;fLabel.append(picker);
    if(context.featureId||context.notebook){
      if(context.featureId)category.value='Images';dateLabel.hidden=true;
      const photo=el('input');photo.type='file';photo.accept='image/*';photo.setAttribute('capture','environment');photo.hidden=true;
      photo.onchange=()=>{if(photo.files.length){picker.files=photo.files;upload.click()}};
      section.append(photo,button('Take or select a photo',()=>photo.click()));
    }
    const upload=button('Upload selected files',()=>run(async()=>{
      const chosen=Array.from(picker.files||[]), cat=category.value.trim()||((project.type==='Software'||context.featureId)?'Images':'Other documents');if(!chosen.length)throw Error('Choose at least one file.');
      if(chosen.some(f=>f.size>MAX))throw Error('Each file must be 50 MB or smaller.');
      for(let i=0;i<chosen.length;i++){
        if(!live())break;const f=chosen[i];const target=fileRef(uid,project.id,crypto.randomUUID());
        const task=uploadBytesResumable(target,f,{contentType:f.type||'application/octet-stream',cacheControl:'private, no-store',customMetadata:{...(context.featureId?{featureId:String(context.featureId)}:{}),displayName:safeName(f.name),category:cat,...(validDate(diaryDate.value)?{diaryDate:diaryDate.value}:{}),...(context.entryId?{diaryEntryId:context.entryId}:{}),...(context.noteId?{notebookEntryId:String(context.noteId)}:{})}});
        await new Promise((resolve,reject)=>task.on('state_changed',s=>showStatus('Uploading '+(i+1)+' of '+chosen.length+': '+Math.round(100*s.bytesTransferred/Math.max(1,s.totalBytes))+'%'),reject,resolve));
      }
      if(live()){picker.value='';await load('Upload complete.');}
    }),'primary');form.append(label,dateLabel,fLabel,upload);section.append(form);
  }
  section.append(listBox);
  async function load(message=''){
    if(!live()||loading)return;loading=true;showStatus('Loading documents…');
    try{files=(await all(uid,project.id)).filter(matches);if(!live())return;listBox.replaceChildren();
      const groups=new Map();for(const m of files){const c=catOf(m);if(!groups.has(c))groups.set(c,[]);groups.get(c).push(m);}
      if(category&&project.type!=='Software'&&!context.featureId){for(const c of groups.keys()){if(!Array.from(category.options).some(o=>o.value===c)){const o=el('option',c);o.value=c;category.append(o);}}}
      for(const [cat,items] of groups){const folder=el('details',undefined,'document-folder');folder.open=items.length>0;folder.append(el('summary',cat+' ('+items.length+')'));if(!items.length)folder.append(el('p','No files yet.','muted'));
        for(const m of items){const row=el('div',undefined,'record'),info=el('div',undefined,'info');info.append(el('strong',nameOf(m)),el('small',sizeText(m.size)));if(linkedDate(m))info.append(el('small','Diary date: '+linkedDate(m)+(entryOf(m)?' · Linked milestone':'')));row.append(info);
          row.append(button('View',()=>run(async()=>{showStatus('Retrieving '+nameOf(m)+'…');const b=await getBlob(fileRef(uid,project.id,m.name),MAX);if(live()){preview(b,m);showStatus('Ready.');}})),button('Download',()=>run(async()=>{showStatus('Downloading…');const b=await getBlob(fileRef(uid,project.id,m.name),MAX);if(live()){download(b,nameOf(m));showStatus('Download ready.');}})));
          if(project.status!=='Archived'){
            row.append(button('Diary date',()=>run(async()=>{const value=prompt('Diary date (YYYY-MM-DD), or leave blank to remove the association',linkedDate(m));if(value===null)return;if(value&&!validDate(value))throw Error('Use YYYY-MM-DD.');if(entryOf(m)&&!confirm('Changing the date will unlink this file from its milestone. Continue?'))return;await updateMetadata(fileRef(uid,project.id,m.name),{customMetadata:{...m.customMetadata,diaryDate:value,diaryEntryId:''}});await load('Diary date updated.');})),button('Rename / move',()=>run(async()=>{const name=prompt('Document name',nameOf(m));if(name===null)return;const category=prompt('Folder / category',catOf(m));if(category===null)return;if(!name.trim()||!category.trim())throw Error('Name and category cannot be blank.');await updateMetadata(fileRef(uid,project.id,m.name),{customMetadata:{...m.customMetadata,displayName:safeName(name.trim()),category:category.trim().slice(0,80)}});await load('Document updated.');})),button('Delete',()=>run(async()=>{if(!confirm('Are you sure you wish to delete "'+nameOf(m)+'"? This removes the cloud file permanently.'))return;await deleteObject(fileRef(uid,project.id,m.name));await load('Document deleted.');}),'danger'));
          }folder.append(row);
        }listBox.append(folder);
      }showStatus((message?message+' ':'')+files.length+' file'+(files.length===1?'':'s')+(context.date?' associated with this diary selection.':' stored in the cloud.'));
    }finally{loading=false;}
  }
  run(load);
}

// A standalone, offline report. Never put cloud URLs or account tokens in the file.
export async function featureReport(uid,project,records,current){
  const ids=new Set(records.map(r=>String(r.id)));
  const files=(await all(uid,project.id)).filter(m=>ids.has(m.customMetadata?.featureId));
  const main=el('main');
  main.append(el('h1',project.name+' · Open features'),el('p',new Date().toLocaleString()+' · '+records.length+' open · '+files.length+' attachments'));
  for(const r of records){
    const section=el('section');
    section.append(el('h2',r.values[0]),el('strong',r.values[1]||'To do'));
    if(r.notes)section.append(el('p',r.notes));
    for(const m of files.filter(f=>f.customMetadata.featureId===String(r.id))){
      if(!current())throw Error('Project changed.');
      const blob=await getBlob(fileRef(uid,project.id,m.name),MAX);
      const link=el('a',nameOf(m)+' · '+sizeText(blob.size));
      link.download=nameOf(m);
      link.href=await new Promise((resolve,reject)=>{
        const reader=new FileReader();
        reader.onload=()=>resolve(reader.result);
        reader.onerror=()=>reject(reader.error);
        reader.readAsDataURL(new Blob([blob],{type:/^image\/(jpeg|png|gif|webp)$/i.test(m.contentType)?m.contentType:'application/octet-stream'}));
      });
      if(link.href.startsWith('data:image/')){
        const img=el('img');img.src=link.href;img.alt=nameOf(m);link.append(img);
      }
      section.append(link);
    }
    main.append(section);
  }
  if(current())download(new Blob(['<!doctype html><meta charset=utf-8><meta name=viewport content="width=device-width"><title>Open features</title><style>body{max-width:850px;margin:auto;padding:24px;font:16px system-ui;color:#16334a;overflow-wrap:anywhere}section{border-top:1px solid #abc;margin:24px 0;break-inside:avoid}h2{white-space:pre-wrap}strong{color:#086859}a,img{display:block;margin:12px 0;max-width:100%;max-height:420px}</style>',main.outerHTML]),'Open-features.html');
}
