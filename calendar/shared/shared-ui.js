(function(root){
'use strict';
var model=root.BoardSharedModel, $=function(id){return document.getElementById(id)}, data=null, rev=null, busy=false;
function el(tag,text,cls){var e=document.createElement(tag);if(text!==undefined)e.textContent=text;if(cls)e.className=cls;return e}
function button(text,fn,cls){var b=el('button',text,cls);b.type='button';b.onclick=fn;return b}
function clear(el){while(el.firstChild)el.removeChild(el.firstChild)}
function row(text){var r=el('div',undefined,'shared-row');r.appendChild(el('span',text));return r}
function status(s){$('editorStatus').textContent=s}
function show(title){if(busy)return false;$('editorTitle').textContent=title;clear($('editorFields'));clear($('editorActions'));status('');$('sharedEditor').hidden=false;return true}
function close(){if(!busy)$('sharedEditor').hidden=true}
function label(title,input){var l=el('label',title);l.appendChild(input);$('editorFields').appendChild(l);return input}
function input(title,value,type){var e=el('input');e.type=type||'text';e.value=value||'';return label(title,e)}
function area(title,value){var e=el('textarea');e.value=value||'';return label(title,e)}
function select(title,options,current){var e=el('select');options.forEach(function(p){var o=el('option',p[1]);o.value=p[0];e.appendChild(o)});e.value=current;return label(title,e)}
function required(v){v=String(v||'').trim();if(!v)throw Error('Please enter a value.');return v}
function date(v){if(!/^\d{4}-\d{2}-\d{2}$/.test(v))throw Error('Choose a date.');return v}
function actions(kind,record,getFields,expected,extra){
 var action=$('editorActions');var save=button('Save',function(){var fields;try{fields=getFields()}catch(e){status(e.message);return}submit(expected,{type:record?'update':'add',kind:kind,id:record?record.sharedId:model.id(),fields:fields})},'primary');action.appendChild(save);
 if(record)action.appendChild(button('Delete',function(){if(confirm('Delete this '+(kind==='stickers'&&record.repeat?'entire recurring series':'record')+' from the shared calendar? The original board is not changed.'))submit(expected,{type:'delete',kind:kind,id:record.sharedId})},'danger'));
 if(extra)action.appendChild(extra);action.appendChild(button('Cancel',close));
}
async function submit(expected,op){if(busy)return;busy=true;status('Saving…');Array.prototype.forEach.call($('editorActions').querySelectorAll('button'),function(b){b.disabled=true});try{await root.SharedCloud.change(expected,op);busy=false;close()}catch(e){status(e.message||'Save failed. Your draft is still here.')}finally{busy=false;Array.prototype.forEach.call($('editorActions').querySelectorAll('button'),function(b){b.disabled=false})}}
function appointment(day,record){if(!data||!show(record?'Edit appointment':'New appointment'))return;var expected=rev,when=input('Date',record?record.day:day,'date'),description=area('Appointment / note',record&&record.text);actions('notes',record,function(){return {day:date(when.value),text:required(description.value),created:record&&record.created||Date.now()}},expected)}
function sticker(day,preset,record,occurrence){
 if(!data||!show(record&&record.repeat?'Edit recurring sticker series':record?'Edit sticker':'New sticker'))return;
 var expected=rev,when=input('Series start date',record?record.day:day,'date'),emoji=input('Icon',record?record.emoji:(preset&&preset.emoji||'📅')),name=input('Category',record?record.name:(preset&&preset.name||'Appointment')),title=input('Label',record?record.label:(preset&&preset.name||''));
 var current=record&&record.repeat||'',special=current&&!['FREQ=DAILY','FREQ=WEEKLY','FREQ=MONTHLY','FREQ=YEARLY','FREQ=WEEKLY;INTERVAL=2'].includes(current);
 var opts=[['','Does not repeat'],['FREQ=DAILY','Every day'],['FREQ=WEEKLY','Every week'],['FREQ=WEEKLY;INTERVAL=2','Every two weeks'],['FREQ=MONTHLY','Every month'],['FREQ=YEARLY','Every year']];if(special)opts.push([current,'Keep existing recurrence and end date']);
 var repeat=select('Repeat',opts,current),extra=null;
 if(record&&record.repeat&&occurrence){extra=button('Skip '+occurrence,function(){if(confirm('Skip this occurrence only?'))submit(expected,{type:'skip',kind:'stickers',id:record.sharedId,day:occurrence})})}
 actions('stickers',record,function(){var rule=repeat.value,day=date(when.value);if(record&&record.skipped&&record.skipped.length&&(rule!==record.repeat||day!==record.day)&&!confirm('Changing the series start or rule clears its skipped dates. Continue?'))throw Error('No changes saved.');return {day:day,emoji:emoji.value.trim()||'📅',name:required(name.value),kind:record&&record.kind||'custom',label:required(title.value),repeat:rule,skipped:record&&rule===record.repeat&&day===record.day?(record.skipped||[]):[]}},expected,extra)
}
function notebook(record){if(!data||!show(record?'Edit notebook entry':'New notebook entry'))return;var expected=rev,title=input('Title',record&&record.title),body=area('Notebook text',record&&record.body);actions('notepad',record,function(){return {title:required(title.value),body:body.value}},expected)}
function task(record){if(!data||!show(record?'Edit to-do':'New to-do'))return;var expected=rev,detail=area('Task',record&&record.text),done=select('Status',[['false','Open'],['true','Completed']],String(!!(record&&record.done)));actions('todos',record,function(){return {text:required(detail.value),done:done.value==='true'}},expected)}
function todos(){if(!data||!show('To-do list'))return;data.todos.forEach(function(t){var r=row((t.done?'☑ ':'☐ ')+t.text);r.appendChild(button('Edit',function(){task(t)}));$('editorFields').appendChild(r)});if(!data.todos.length)$('editorFields').appendChild(el('p','No tasks.'));$('editorActions').appendChild(button('＋ Add task',function(){task()},'primary'));$('editorActions').appendChild(button('Close',close))}
function day(d){var e=$('details');clear(e);if(!data)return;var rows=model.records(data,d);var external=root.BoardSubscribedEvents.forDay(d);if(!rows.length&&!external.length)e.appendChild(el('p','No entries.'));rows.forEach(function(x){var r=row(x.text+(x.kind==='stickers'&&x.record.repeat?' · recurring':''));r.appendChild(button('Edit',function(){if(x.kind==='notes')appointment(d,x.record);else sticker(d,null,x.record,d)}));e.appendChild(r)});external.forEach(function(x){var r=row('● '+x.text+' · '+x.name);r.style.borderLeft='4px solid '+x.color;r.style.paddingLeft='8px';r.appendChild(el('small','Subscribed · read only'));e.appendChild(r)})}
function set(b,r){data=b;rev=r}
function reset(){data=null;rev=null;busy=false;$('sharedEditor').hidden=true;clear($('editorFields'));clear($('editorActions'));status('')}
root.SharedUI={set:set,reset:reset,day:day,appointment:appointment,sticker:sticker,notebook:notebook,todos:todos};
})(window);

