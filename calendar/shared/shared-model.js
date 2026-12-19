/* Shared web calendar data, isolated from the native backup mirror. */
(function(root){
'use strict';
var base=root.BoardMirrorModel, kinds=['notes','stickers','todos','notepad'];
function copy(x){return JSON.parse(JSON.stringify(x))}
function id(){var bytes=new Uint8Array(16);root.crypto.getRandomValues(bytes);return Array.prototype.map.call(bytes,function(b){return ('0'+b.toString(16)).slice(-2)}).join('')}
function validate(b){base.validate(b);kinds.forEach(function(k){var ids={};b[k].forEach(function(r){if(!r||typeof r!=='object'||typeof r.sharedId!=='string'||!r.sharedId||ids[r.sharedId])throw Error('Invalid shared record identity');ids[r.sharedId]=true})});return b}
function seed(b){base.validate(b);var n=copy(b);delete n.externalSubscriptions;kinds.forEach(function(k){n[k].forEach(function(r,i){r.sharedId=k+'-'+i})});return validate(n)}
function records(b,day){return b.notes.filter(function(r){return r.day===day}).map(function(r){return {kind:'notes',record:r,text:r.text||''}}).concat(b.stickers.filter(function(r){return base.repeats(r,day)}).map(function(r){return {kind:'stickers',record:r,text:[r.emoji,r.label||r.name].filter(Boolean).join(' ')}}))}
function mutate(b,operation){var n=copy(validate(b)),k=operation.kind;if(kinds.indexOf(k)===-1)throw Error('Invalid collection');var list=n[k],index=list.findIndex(function(r){return r.sharedId===operation.id});
 if(operation.type==='add'){if(index!==-1)throw Error('Record already exists');list.push(Object.assign({},operation.fields,{sharedId:operation.id||id()}))}
 else if(index===-1)throw Error('Record no longer exists');
 else if(operation.type==='update'){list[index]=Object.assign({},list[index],operation.fields,{sharedId:list[index].sharedId})}
 else if(operation.type==='delete'){list.splice(index,1)}
 else if(operation.type==='skip'&&k==='stickers'){var r=list[index];if(!r.repeat||!base.repeats(r,operation.day))throw Error('Not a recurring occurrence');r.skipped=Array.from(new Set((r.skipped||[]).concat([operation.day])))}
 else throw Error('Unknown change');
 return validate(n)}
root.BoardSharedModel={seed:seed,validate:validate,records:records,mutate:mutate,id:id,copy:copy};
})(typeof window!=='undefined'?window:globalThis);

