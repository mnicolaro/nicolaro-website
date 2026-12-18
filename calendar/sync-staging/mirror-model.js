/* BoardCalendar native backup reader. Date-only recurrence, no timezone shifts. */
(function(root){
'use strict';
var kinds=['notes','stickers','notepad','todos'];
function dayDate(s){if(typeof s!=='string'||!/^\d{4}-\d{2}-\d{2}$/.test(s))return null;var d=new Date(s+'T00:00:00Z');return !isNaN(d.getTime())&&d.toISOString().slice(0,10)===s?d:null;}
function validate(b){
 if(!b||b.app!=='Board Calendar')throw Error('Not a BoardCalendar export');
 kinds.forEach(function(k){if(!Array.isArray(b[k]))throw Error('Missing backup collection: '+k);if(b[k].length>50000)throw Error('Too many records');});
 ['notes','stickers'].forEach(function(k){b[k].forEach(function(x){if(!x||!dayDate(x.day))throw Error('Invalid calendar date');});});
 return b;
}
function repeats(s,day){
 var a=dayDate(s.day),b=dayDate(day);
 if(!a||!b||day<s.day||(Array.isArray(s.skipped)&&s.skipped.indexOf(day)!==-1))return false;
 if(day===s.day)return true;
 if(!s.repeat)return false;
 var rule={};String(s.repeat).replace(/^RRULE:/,'').split(';').forEach(function(x){var i=x.indexOf('=');if(i>0)rule[x.slice(0,i)]=x.slice(i+1);});
 var allowed=['FREQ','INTERVAL','UNTIL'];if(Object.keys(rule).some(function(k){return allowed.indexOf(k)===-1;}))return false;
 if(rule.UNTIL){var until=rule.UNTIL.match(/^(\d{4})(\d{2})(\d{2})$/);var cutoff=until?until[1]+'-'+until[2]+'-'+until[3]:rule.UNTIL;if(!dayDate(cutoff)||day>cutoff)return false;}
 var int=rule.INTERVAL===undefined?1:Number(rule.INTERVAL);
 if(!Number.isInteger(int)||int<1)return false;
 var days=(b-a)/86400000;
 if(rule.FREQ==='WEEKLY')return days%(7*int)===0;
 if(rule.FREQ==='DAILY')return days%int===0;
 if(rule.FREQ==='YEARLY')return (b.getUTCFullYear()-a.getUTCFullYear())%int===0&&b.getUTCMonth()===a.getUTCMonth()&&b.getUTCDate()===a.getUTCDate();
 if(rule.FREQ==='MONTHLY')return ((b.getUTCFullYear()-a.getUTCFullYear())*12+b.getUTCMonth()-a.getUTCMonth())%int===0&&b.getUTCDate()===a.getUTCDate();
 return false;
}
function entries(b,day){var out=b.notes.filter(function(n){return n.day===day}).map(function(n){return {day:day,text:String(n.text||'')};});b.stickers.forEach(function(s){if(repeats(s,day))out.push({day:day,text:[s.emoji,s.label||s.name].filter(Boolean).join(' ')});});return out;}
root.BoardMirrorModel={validate:validate,repeats:repeats,entries:entries};
})(typeof window!=='undefined'?window:globalThis);
