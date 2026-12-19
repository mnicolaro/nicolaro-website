/* Display a sanitized private mirror of external calendars, never editable records. */
(function(root){
'use strict';
var state=null,colors=['#376ab0','#8e448a','#39785e','#ad692a','#53628b','#a43a4c','#357b81','#737130'];
function validDay(s){return typeof s==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(s)}
function set(value){
 if(!value||value.version!==1||!Array.isArray(value.sources)){state=null;return}
 state={start:validDay(value.start)?value.start:'',end:validDay(value.end)?value.end:'',state:String(value.state||''),sources:value.sources.filter(function(s){return s&&Array.isArray(s.events)}).map(function(s,i){return {name:String(s.name||'Calendar'),status:String(s.status||''),color:colors[i%colors.length],events:s.events.filter(function(e){return e&&validDay(e.start)&&validDay(e.end)&&e.start<=e.end&&typeof e.text==='string'}).map(function(e){return {start:e.start,end:e.end,text:e.text,time:/^\d{2}:\d{2}$/.test(e.time)?e.time:''}})}})};
}
function forDay(day){if(!state)return [];var all=[];state.sources.forEach(function(s){s.events.forEach(function(e){if(day>=e.start&&day<=e.end){var time='';if(day===e.start&&e.time){var h=Number(e.time.slice(0,2));time=(h%12||12)+':'+e.time.slice(3)+(h<12?' AM':' PM')+' · '}all.push({text:time+e.text,name:s.name,color:s.color})}})});return all}
function summary(){if(!state)return 'Subscribed calendars: waiting for the updated Mac bridge.';if(!state.sources.length)return 'Subscribed calendars: '+(state.state==='Ready'?'none configured':state.state);return 'Subscribed calendars · '+state.sources.map(function(s){return s.name+': '+(s.status==='Ready'?s.events.length+' events':s.status)}).join(' · ')+(state.state!=='Ready'?' · '+state.state:'')}
root.BoardSubscribedEvents={set:set,forDay:forDay,summary:summary};
})(typeof window!=='undefined'?window:globalThis);
