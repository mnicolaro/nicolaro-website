/* Shared web calendar media. Uses this browser's saved media and read-only access to the existing owner cloud inbox. */
(function(root){
'use strict';
if(/(?:^|[?&])board=1(?:&|$)/.test(root.location.search))return;
var $=function(id){return document.getElementById(id)},DB='BoardCalendarSharedMedia-v1',MAX=100*1024*1024,TOTAL=200*1024*1024,MAXCOUNT=20;
var active=false,auth=null,app=null,owner=null,epoch=0,seq=0,local=[],cloud=[],mode='auto',sdk=null,storage=null,current=null,timer=null,poll=null,url=null,busy=false,failed={},write=Promise.resolve(),cloudState='Checking cloud media…',localState='',loaded=false,selectionVersion=0;
function authorized(){return active&&auth&&auth.currentUser&&auth.currentUser.uid===owner}
function open(){return new Promise(function(resolve,reject){if(!root.indexedDB)return reject(Error('Device storage unavailable'));var r=indexedDB.open(DB,1);r.onupgradeneeded=function(){r.result.createObjectStore('media')};r.onsuccess=function(){resolve(r.result)};r.onerror=function(){reject(r.error)};r.onblocked=function(){reject(Error('Device storage busy'))}})}
async function access(mode,fn){var db=await open();return new Promise(function(resolve,reject){try{var tx=db.transaction('media',mode),req=fn(tx.objectStore('media'));tx.oncomplete=function(){db.close();resolve(req.result)};tx.onabort=tx.onerror=function(){db.close();reject(tx.error||Error('Storage failed'))}}catch(e){db.close();reject(e)}})}
function kind(f){var n=f.name||'',t=f.type||'';return t.indexOf('video/')===0||/\.(mp4|m4v|mov|webm)$/i.test(n)?'video':t.indexOf('image/')===0&&t!=='image/svg+xml'||/\.(jpg|jpeg|png|webp|gif|heic|heif)$/i.test(n)?'image':''}
function validRecord(r){return r&&r.blob instanceof Blob&&r.blob.size>0&&r.blob.size<=MAX&&(r.kind==='video'||r.kind==='image')&&typeof r.name==='string'}
function localKey(){return 'playlist:'+owner}
function selection(){if(mode==='cloud')return cloud;if(mode==='device')return local;return local.length?local:cloud}
function status(s){$('mediaStatus').textContent=s;$('sharedMediaCounts').textContent=local.length+' on this device · '+cloud.length+' in cloud';$('sharedCloudStatus').textContent=cloudState+(localState?' · '+localState:'')}
function button(label,fn){var b=document.createElement('button');b.type='button';b.textContent=label;b.onclick=fn;return b}
function clear(){
 clearTimeout(timer);timer=null;seq++;
 var box=$('media');while(box.firstChild){var p=box.firstChild;if(p.tagName==='VIDEO'){p.onended=p.onerror=p.onplaying=p.onloadeddata=p.onstalled=null;try{p.pause();p.removeAttribute('src');p.load()}catch(e){}}box.removeChild(p)}
 if(url){URL.revokeObjectURL(url);url=null}
}
function chooseFiles(){$('settingsOverlay').hidden=false;$('mediaFile').click()}
function placeholder(message){clear();var box=$('media'),card=document.createElement('div'),p=document.createElement('p');card.className='shared-media-empty';p.textContent=message;card.appendChild(p);card.appendChild(button('Choose media',chooseFiles));card.appendChild(button('Refresh cloud',function(){failed={};refresh(true)}));box.appendChild(card)}
function localItems(records){return records.filter(validRecord).slice(0,MAXCOUNT).map(function(r,i){return {id:'local:'+i,name:r.name,kind:r.kind,blob:r.blob}})}
function cloudItems(items){return items.filter(function(i){return /^bms-[a-f0-9]{32}-[A-Za-z0-9_-]{1,48}\.(jpg|jpeg|png|webp|mp4|m4v|mov|webm|heic|heif)$/i.test(i.name)}).map(function(i){return {id:'cloud:'+i.name,name:i.name.replace(/^bms-[a-f0-9]{32}-/,''),kind:/\.(mp4|m4v|mov|webm)$/i.test(i.name)?'video':'image',ref:i}})}
function next(){
 if(!authorized())return;
 var list=selection(),good=list.filter(function(x){return !failed[x.id]||Date.now()-failed[x.id]>60000});
 if(!good.length){current=null;placeholder(list.length?'Media could not play. Refresh or choose an MP4 or JPEG.':mode==='device'?'Choose photos or videos from this device.':!loaded?'Loading your media…':cloudState);status(list.length?'Media unavailable. Try again.':'Choose media or refresh the cloud library.');return}
 var at=current?good.findIndex(function(i){return i.id===current.id}):-1;show(good[(at+1)%good.length]);
}
async function show(item){
 if(!authorized())return;clear();current=item;var token=epoch,n=seq,box=$('media');
 function alive(){return authorized()&&epoch===token&&seq===n}
 function fail(){if(!alive())return;failed[item.id]=Date.now();next()}
 var loading=document.createElement('span');loading.textContent='Loading '+item.name+'…';box.appendChild(loading);timer=setTimeout(fail,30000);
 try{
  var src;
  if(item.blob){url=URL.createObjectURL(item.blob);src=url}else{src=await sdk.getDownloadURL(item.ref);if(!alive())return;var u=new URL(src);if(u.protocol!=='https:'||u.hostname!=='firebasestorage.googleapis.com')throw Error('Unexpected cloud media URL')}
  if(!alive())return;
  var e=document.createElement(item.kind==='video'?'video':'img');e.onerror=fail;
  if(item.kind==='video'){e.muted=e.defaultMuted=true;e.autoplay=true;e.playsInline=true;e.setAttribute('playsinline','');e.controls=true;e.preload='auto';e.onended=function(){if(alive())next()};e.onloadeddata=e.onplaying=function(){if(alive()){clearTimeout(timer);timer=null;status('Playing '+item.name)}};e.onstalled=function(){if(alive()){clearTimeout(timer);timer=setTimeout(fail,60000)}}}
  else{e.alt=item.name;e.onload=function(){if(alive()){clearTimeout(timer);timer=setTimeout(next,12000);status('Displaying '+item.name)}}}
  e.src=src;box.removeChild(loading);box.appendChild(e);
  var actions=document.createElement('div');actions.className='shared-media-actions';actions.appendChild(button('Next',next));actions.appendChild(button('Choose media',chooseFiles));box.appendChild(actions);
  if(item.kind==='video'){var p=e.play();if(p&&p.catch)p.catch(function(){if(alive())status('Tap play to start '+item.name)})}
 }catch(e){fail()}
}
function selectSource(force){if(!authorized())return;var list=selection();if(force||!current||!list.some(function(i){return i.id===current.id})){current=null;next()}else status('Displaying '+current.name)}
async function refresh(force){
 if(!authorized()||busy)return;busy=true;var token=epoch;
 try{
  if(!sdk){var module=await import('https://www.gstatic.com/firebasejs/13.4.0/firebase-storage.js');if(!authorized()||token!==epoch)return;sdk=module;storage=sdk.getStorage(app)}
  var result=await sdk.listAll(sdk.ref(storage,'board-media/inbox'));if(!authorized()||token!==epoch)return;
  cloud=cloudItems(result.items);cloudState=cloud.length?'Cloud library available':'No photos or videos currently saved in the cloud library.';
 }catch(e){if(token===epoch&&authorized()){cloudState='Cloud library unavailable ('+(e.code||'connection error')+'). Choose media on this device.'}}
 finally{if(token===epoch&&authorized()){busy=false;loaded=true;selectSource(!!force)}}
}
function saveMode(){try{localStorage.setItem('shared-media-source:'+owner,mode)}catch(e){}}
function setMode(v){mode=['auto','device','cloud'].includes(v)?v:'auto';$('sharedMediaSource').value=mode;saveMode();failed={};selectSource(true)}
async function start(a,p,o){
 stop();if(!a.currentUser||a.currentUser.uid!==o)return;active=true;auth=a;app=p;owner=o;var token=++epoch;loaded=false;cloudState='Checking cloud media…';localState='';
 try{mode=localStorage.getItem('shared-media-source:'+owner)||'auto'}catch(e){mode='auto'}if(!['auto','device','cloud'].includes(mode))mode='auto';
 $('sharedMediaOptions').hidden=false;$('sharedMediaSource').value=mode;$('mediaLabel').textContent='Choose photos or videos for this calendar';$('mediaFile').multiple=true;
 placeholder('Loading your media…');status('Checking saved media…');var k=localKey(),version=selectionVersion;
 try{await write;var saved=await access('readonly',function(s){return s.get(k)});if(saved===undefined){var old=await access('readonly',function(s){return s.get('selected')});saved=old?[old]:[]}if(token!==epoch||!authorized())return;if(version===selectionVersion&&Array.isArray(saved))local=localItems(saved)}
 catch(e){if(token!==epoch||!authorized())return;localState='Browser storage unavailable.'}
 if(token!==epoch||!authorized())return;selectSource(version===selectionVersion);refresh(false);poll=setInterval(function(){refresh(false)},60000);
}
function stop(){epoch++;selectionVersion++;active=false;clearInterval(poll);poll=null;busy=false;clear();local=[];cloud=[];current=null;failed={};sdk=null;storage=null;auth=null;app=null;owner=null;loaded=false;mode='auto';$('sharedMediaOptions').hidden=true;$('mediaFile').value='';$('mediaFile').multiple=false;$('mediaStatus').textContent='';var span=document.createElement('span');span.textContent='Photo / video display';$('media').appendChild(span)}
$('mediaFile').onchange=function(){
 var files=Array.from(this.files||[]);this.value='';if(!authorized()||!files.length)return;
 if(files.length>MAXCOUNT||files.some(function(f){return !kind(f)||!f.size||f.size>MAX})||files.reduce(function(n,f){return n+f.size},0)>TOTAL){status('Choose up to 20 photos or videos, 100 MB each and 200 MB total.');return}
 selectionVersion++;var token=epoch,k=localKey(),records=files.map(function(f){return {blob:f,kind:kind(f),name:f.name}});local=localItems(records);mode='device';$('sharedMediaSource').value=mode;saveMode();failed={};localState='Saving on this device…';selectSource(true);
 write=write.catch(function(){}).then(function(){return access('readwrite',function(s){return s.put(records,k)})}).then(function(){if(token===epoch&&authorized()){localState='Saved on this device.';status('Playlist saved.')}},function(){if(token===epoch&&authorized()){localState='Playing now, but browser storage could not save the playlist.';status(localState)}});
};
$('removeMedia').onclick=function(){if(!authorized()||!confirm('Remove this browser’s saved playlist? Cloud and SMART Board files will stay.'))return;selectionVersion++;var token=epoch,k=localKey();local=[];failed={};selectSource(true);write=write.catch(function(){}).then(function(){return access('readwrite',function(s){return s.put([],k)})}).then(function(){if(token===epoch&&authorized()){localState='Local playlist removed.';status(localState)}},function(){if(token===epoch&&authorized()){localState='Could not remove saved playlist.';status(localState)}})};
$('sharedMediaSource').onchange=function(){if(authorized())setMode(this.value)};
$('sharedMediaNext').onclick=next;$('sharedMediaRefresh').onclick=function(){failed={};refresh(true)};
$('sharedBoardUpload').onchange=function(){var f=this.files[0];this.value='';if(authorized()&&f&&root.BoardMediaCloud)root.BoardMediaCloud.enqueue(f)};
root.SharedMediaDisplay={start:start,stop:stop};
})(window);
