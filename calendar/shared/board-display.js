/* SMART Board display mode: reads the owner's existing cloud media library. */
(function(root){
'use strict';
if(!/(?:^|[?&])board=1(?:&|$)/.test(root.location.search))return;
var cloud=root.BoardMediaCloud, $=function(id){return document.getElementById(id)}, active=false, epoch=0, auth=null, app=null, owner=null, sdk=null, storage=null, poll=null, clockTimer=null, playbackTimer=null, busy=false, items=[], current=null, displaying=null, serial=0, failed={}, clock=null, queue=[];
var oldStart=cloud.start, oldStop=cloud.stop;
function authorized(){return active&&auth&&auth.currentUser&&auth.currentUser.uid===owner}
function status(s){$('mediaStatus').textContent=s}
function clear(){
 clearTimeout(playbackTimer);playbackTimer=null;
 var box=$('media');while(box.firstChild){var child=box.firstChild;if(child.tagName==='VIDEO'){child.onended=child.onerror=null;child.pause();child.removeAttribute('src');child.load()}box.removeChild(child)}
 displaying=null;
}
function placeholder(t){clear();var span=document.createElement('span');span.textContent=t; $('media').appendChild(span)}
function valid(item){return /^bms-[a-f0-9]{32}-[A-Za-z0-9_-]{1,48}\.(jpg|jpeg|png|webp|mp4|m4v|mov|webm|heic|heif)$/i.test(item.name)}
function video(item){return /\.(mp4|m4v|mov|webm)$/i.test(item.name)}
function label(item){return item.name.replace(/^bms-[a-f0-9]{32}-/,'')}
function shuffle(a){for(var i=a.length-1;i>0;i--){var j=Math.floor(Math.random()*(i+1));var x=a[i];a[i]=a[j];a[j]=x}return a}
function next(){
 if(!authorized())return;
 var now=Date.now(),good=items.filter(function(x){return !failed[x.name]||now-failed[x.name]>60000});
 if(!good.length){current=null;placeholder(items.length?'Waiting to retry media…':'Upload a photo or video from your phone or computer.');return}
 queue=queue.filter(function(x){return good.some(function(y){return y.name===x.name})});
 if(!queue.length){queue=shuffle(good.slice());if(queue.length>1&&current&&queue[0].name===current.name)queue.push(queue.shift())}
 show(queue.shift())
}
async function show(item){
 if(!authorized()||!item)return;var token=epoch,seq=++serial;current=item;clear();
 function alive(){return authorized()&&token===epoch&&seq===serial}
 function fail(){if(!alive())return;failed[item.name]=Date.now();status('Cannot play '+label(item)+' on this board. Try MP4 (H.264) or JPEG/PNG.');next()}
 var box=$('media');var loading=document.createElement('span');loading.textContent='Loading '+label(item)+'…';box.appendChild(loading);
 playbackTimer=setTimeout(fail,30000);
 try{
  var url=await sdk.getDownloadURL(item);if(!alive())return;
  var e=document.createElement(video(item)?'video':'img');displaying=e;
  e.onerror=fail;
  if(video(item)){
   e.muted=true;e.defaultMuted=true;e.autoplay=true;e.playsInline=true;e.controls=true;e.preload='auto';e.onended=function(){if(alive())next()};
   e.onplaying=function(){if(alive()){clearTimeout(playbackTimer);playbackTimer=null;status('Playing from private Firebase: '+label(item))}};
   e.onloadeddata=function(){if(alive()){clearTimeout(playbackTimer);playbackTimer=null;status('Video ready: '+label(item))}};
   e.onstalled=function(){if(alive()){clearTimeout(playbackTimer);playbackTimer=setTimeout(fail,60000)}};
  }else{
   e.alt=label(item);e.onload=function(){if(!alive())return;clearTimeout(playbackTimer);playbackTimer=setTimeout(next,12000);status('Displaying from private Firebase: '+label(item))}
  }
  e.src=url;while(box.firstChild)box.removeChild(box.firstChild);box.appendChild(e);
  var b=document.createElement('button');b.type='button';b.textContent='Next';b.setAttribute('aria-label','Next photo or video');b.style.cssText='position:absolute;z-index:1;right:6px;top:6px;font-size:12px;padding:6px 9px;background:#eef3fa;color:#243746';b.onclick=next;box.appendChild(b);
  if(video(item)){var p=e.play();if(p&&p.catch)p.catch(function(){if(alive())status('Tap play if automatic playback is blocked.')})}
 }catch(e){fail()}
}
async function refresh(){
 if(!authorized()||busy)return;busy=true;var token=epoch;
 try{
  if(!sdk){var loaded=await import('https://www.gstatic.com/firebasejs/13.4.0/firebase-storage.js');if(!authorized()||token!==epoch)return;sdk=loaded;storage=sdk.getStorage(app)}
  var result=await sdk.listAll(sdk.ref(storage,'board-media/inbox'));if(!authorized()||token!==epoch)return;
  var updated=result.items.filter(valid),previous={};items.forEach(function(x){previous[x.name]=true});
  var newItems=updated.filter(function(x){return !previous[x.name]});var hadItems=items.length>0;items=updated;
  if(!items.length){queue=[];current=null;placeholder('Upload a photo or video from your phone or computer.');status('Waiting for private cloud media.');return}
  if(hadItems&&newItems.length){queue=[];show(newItems[newItems.length-1]);return}
  if(!current||!items.some(function(x){return x.name===current.name}))next();
 }catch(e){if(token===epoch&&authorized()){status('Private media library unavailable: '+(e.code||'connection error'));if(!current)placeholder('Media unavailable — retrying…')}}
 finally{if(token===epoch)busy=false}
}
function tick(){if(clock)clock.textContent=new Date().toLocaleTimeString('en-US',{hour:'numeric',minute:'2-digit'})}
function stop(){
 epoch++;serial++;active=false;clearInterval(poll);clearInterval(clockTimer);clearTimeout(playbackTimer);busy=false;queue=[];items=[];current=null;failed={};sdk=null;storage=null;auth=null;
 if(clock){clock.remove();clock=null}
 if(displaying||$('media').querySelector('button'))placeholder('Photo / video display');
 $('mediaFile').disabled=false;$('removeMedia').hidden=false;
}
cloud.start=function(a,p,o){
 oldStart(a,p,o);if(!a.currentUser||a.currentUser.uid!==o)return;
 stop();auth=a;app=p;owner=o;active=true;
 root.BoardLocalMedia.stop();
 $('mediaFile').disabled=true;$('removeMedia').hidden=true;$('mediaLabel').textContent='SMART Board cloud playback — upload from your phone or computer';
 clock=document.createElement('div');clock.id='clock';$('dateLine').parentNode.insertBefore(clock,$('dateLine'));tick();clockTimer=setInterval(tick,15000);
 placeholder('Checking private media library…');refresh();poll=setInterval(refresh,12000)
};
cloud.stop=function(){stop();oldStop()};
})(window);
