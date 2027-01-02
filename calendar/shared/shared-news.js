/* Continuous shared-web RSS strip. News arrives through the existing private mirror.
   No additional feeds are fetched and no calendar or SMART Board settings are written. */
(function(root){
'use strict';
if(/(?:^|[?&])board=1(?:&|$)/.test(root.location.search))return;
var $=function(id){return document.getElementById(id)},box=$('newsHeadline'),pause=$('newsPause'),next=$('newsNext'),footer=$('calendarTickers');
var items=[],key='',index=0,track=null,groups=[],enabled=false,paused=!!(root.matchMedia&&root.matchMedia('(prefers-reduced-motion: reduce)').matches);
footer.insertBefore($('marketTicker'),$('newsTicker'));
$('sharedStockOptions').appendChild($('marketControls'));

function node(tag,cls,content){var e=document.createElement(tag);e.className=cls;if(content!==undefined)e.textContent=content;return e}
function clearTrack(){track=null;groups=[];box.textContent=''}
function controls(){pause.hidden=!enabled||!items.length;pause.textContent=paused?'Play':'Pause';pause.setAttribute('aria-label',paused?'Play scrolling news':'Pause scrolling news');next.hidden=!enabled||!paused||items.length<2}
function measure(){
 if(!track||!groups.length)return;
 var width=box.clientWidth;if(!width)return;
 groups.forEach(function(g){g.style.minWidth=Math.ceil(width)+'px'});
 // Two equally sized groups form a seamless loop. Give short lists a little
 // breathing room and use a constant reading speed for a long RSS playlist.
 var cycle=Math.max(1,groups[0].getBoundingClientRect().width);
 track.style.setProperty('--news-cycle-duration',Math.max(8,cycle/42)+'s');
}
function group(order,duplicate){
 var list=node('span','news-stream-group');
 if(duplicate)list.setAttribute('aria-hidden','true');
 order.forEach(function(title){list.appendChild(node('span','news-stream-item',title));list.appendChild(node('span','news-stream-divider','•'))});
 return list;
}
function render(){
 clearTrack();controls();if(!enabled||!items.length)return;
 if(paused){box.className='news-static';box.textContent=items[index%items.length];return}
 box.className='';var order=items.slice(index).concat(items.slice(0,index));
 track=node('span','news-stream-track');groups=[group(order,false),group(order,true)];groups.forEach(function(g){track.appendChild(g)});box.appendChild(track);measure();
 // Measure once layout is settled, including initial reveal of a signed-in calendar.
 if(root.requestAnimationFrame)root.requestAnimationFrame(measure);
}
function currentIndex(){
 if(!track||!groups.length)return index;
 var edge=box.getBoundingClientRect().left,entries=track.querySelectorAll('.news-stream-item');
 for(var i=0;i<entries.length;i++){if(entries[i].getBoundingClientRect().right>edge)return (index+i)%items.length}
 return index;
}
pause.onclick=function(){if(!enabled||!items.length)return;if(!paused)index=currentIndex();paused=!paused;render()};
next.onclick=function(){if(!enabled||!items.length)return;index=(index+1)%items.length;render()};
function update(incoming,status,isEnabled){
 var fresh=Array.from(new Set(incoming.filter(function(x){return typeof x==='string'&&x.trim()}).map(function(x){return x.trim().slice(0,350)}))).slice(0,60),signature=JSON.stringify(fresh),changed=key!==signature||enabled!==isEnabled;
 enabled=isEnabled;key=signature;
 if(!changed&&enabled&&fresh.length){controls();return} // Do not reset scroll on mirror heartbeat.
 items=fresh;index=0;
 if(!enabled||!items.length){clearTrack();box.className='news-static';box.textContent=enabled?status:'';controls();return}
 render();
}
function clear(){enabled=false;items=[];key='';index=0;clearTrack();box.className='';controls()}
if(root.ResizeObserver){var observer=new root.ResizeObserver(measure);observer.observe(box)}else root.addEventListener('resize',measure);
root.SharedNews={update:update,clear:clear};
})(window);
