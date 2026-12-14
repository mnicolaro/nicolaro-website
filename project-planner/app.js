import {firebaseConfig,ownerUid} from './config.js';
import * as board from './board-sync.js?v=20261212-hybrid1';
const boardMode=new URLSearchParams(location.search).get('board')==='1';
if(boardMode)document.body.classList.add('board-mode');
const $=id=>document.getElementById(id), el=(tag,text,cls)=>{const e=document.createElement(tag);if(text!==undefined)e.textContent=text;if(cls)e.className=cls;return e};
const btn=(text,fn,cls)=>{const b=el('button',text,cls);b.type='button';b.onclick=fn;return b};
const fields={Timeline:['Milestone','Start date','End date'],Tasks:['Task','Due date','Status'],Budget:['Item','Estimated cost','Actual cost'],Materials:['Material','Quantity','Purchase status'],Permits:['Permit','Due date','Status'],Inspections:['Inspection','Date','Result'],Contractors:['Name','Contact','Scope'],Roadmap:['Feature','Target version','Status'],Versions:['Version / build','Platform','Changelog'],Testing:['Test case','Device / build','Result','Notes'],Bugs:['Issue','Severity','Status','Notes'],Releases:['Version','Store','Status','Date'],Features:['Feature','Status']};
const common=['Dashboard','Timeline','Tasks','Diary','Notebook','Diagrams','Documents'], extras={Construction:['Budget','Materials','Permits','Inspections','Contractors'],Software:['Roadmap','Testing','Bugs','Releases','Features'],General:[]};
let projects=new Map(),selected='',screen='Dashboard',mode='',uid='',api=null,unsub=null,epoch=0,editing=false,busy=false,localKey='nicolaro-projects-web-test-v1';
const uuid=()=>crypto.randomUUID(), pnow=()=>projects.get(selected), modules=p=>[...common,...(extras[p.type]||[]),'Settings'], complete=s=>/^(complete|completed|done|approved|pass|passed)$/i.test(s||''), records=(p,m)=>p.records?.[m]||[], done=(p,m)=>records(p,m).filter(r=>complete(r.values[m==='Features'?1:2])).length;
// Remember navigation only, isolated by account and device mode.
const resumeKey=()=>uid&&(mode==='cloud'||mode==='board')?'projects-last-view-v1:'+mode+':'+uid:null;
let recentProjects=[];
function rememberView(){const key=resumeKey(),p=pnow();if(p)recentProjects=[p.id,...recentProjects.filter(id=>id!==p.id&&projects.has(id))];if(!key)return;try{if(p)localStorage.setItem(key,JSON.stringify({projectId:p.id,screen,recentProjects}));else localStorage.removeItem(key)}catch(e){}}
function recentRank(id){const i=recentProjects.indexOf(id);return i<0?Infinity:i}
function restoreView(){let saved=null;try{const key=resumeKey();if(key)saved=JSON.parse(localStorage.getItem(key)||'null')}catch(e){}
 recentProjects=Array.isArray(saved?.recentProjects)?[...new Set(saved.recentProjects.filter(id=>typeof id==='string'&&projects.has(id)))]:[];
 const p=projects.get(saved?.projectId);if(p){selected=p.id;screen=saved.screen==='Versions'&&p.type==='Software'?'Releases':modules(p).includes(saved.screen)?saved.screen:'Dashboard'}else{selected=projects.keys().next().value||'';screen='Dashboard'}
 if(selected)$('filter').value=projects.get(selected).status;
}
const phone=matchMedia('(max-width: 900px)');
function setMenu(open){document.body.classList.toggle('collapsed',!open);$('menu').setAttribute('aria-expanded',String(open));if(open&&phone.matches){document.body.classList.remove('tools-open');$('toolsToggle').setAttribute('aria-expanded','false')}}
function closePhoneMenu(){if(phone.matches)setMenu(false)}
setMenu(!phone.matches);
phone.addEventListener('change',e=>setMenu(!e.matches));
function boardStatus(){if(mode==='board'&&uid)$('connection').textContent='SMART BOARD · MANUAL SYNC · '+board.pending(uid)+' pending'}
function notice(s=''){$('notice').textContent=s} function err(e){notice(e.message||String(e))} function gate(s){$('gate').hidden=false;$('workspace').hidden=true;$('gateMessage').textContent=s} function openWorkspace(){ $('gate').hidden=true;$('workspace').hidden=false;render() }
function render(){if(editing)return;const p=pnow();if(p&&!modules(p).includes(screen))screen='Dashboard';rememberView();renderList();$('nav').replaceChildren();$('projectTools').replaceChildren();const special=p?(extras[p.type]||[]):[];$('project-tools').hidden=!special.length;$('toolsToggle').hidden=!special.length;$('workspace').classList.toggle('has-tools',!!special.length);$('projectToolsTitle').textContent=p?.type==='Software'?'Software tools':p?.type==='Construction'?'Construction tools':'Project tools';const go=m=>{screen=m;closePhoneMenu();document.body.classList.remove('tools-open');$('toolsToggle').setAttribute('aria-expanded','false');render();$('workspace').querySelector('article').scrollTop=0;if(phone.matches)window.scrollTo(0,0)};if(p){for(const m of [...common,'Settings'])$('nav').append(btn(m,()=>go(m),m===screen?'active':''));for(const m of special)$('projectTools').append(btn(m==='Releases'?'Project Releases':m,()=>go(m),m===screen?'active':''));}const root=$('content');root.replaceChildren();if(!p){root.append(el('h1','My projects'),el('p','Create or select a project to begin.','muted'));return}const head=el('div',undefined,'top'),intro=el('div');intro.append(el('h1',p.name),el('div',`${p.type} · ${p.status}`, 'muted'));head.append(intro,btn('Project settings',()=>{screen='Settings';render()}));root.append(head);if(p.status==='Archived')root.append(el('p','Archived — restore to edit.','muted'));if(screen==='Dashboard')dashboard(root,p);else if(screen==='Settings')settings(root,p);else if(screen==='Diary')diaryView(root,p);else if(screen==='Notebook')notebook(root,p);else if(screen==='Diagrams')diagram(root,p);else if(screen==='Documents')documentsView(root,p);else if(fields[screen])recordView(root,p,screen);}
function renderList(){let q=$('search').value.toLowerCase(),f=$('filter').value;const list=$('projectList');list.replaceChildren();for(const p of [...projects.values()].sort((a,b)=>(recentRank(a.id)-recentRank(b.id))||Number(b.pinned)-Number(a.pinned)||a.name.localeCompare(b.name))){if(!p.name.toLowerCase().includes(q)||(f!=='All Projects'&&p.status!==f))continue;list.append(btn((p.pinned?'★ ':'')+p.name,()=>{selected=p.id;screen='Dashboard';if(boardMode&&!phone.matches)$('projectPicker').open=false;closePhoneMenu();render();if(phone.matches)window.scrollTo(0,0)},p.id===selected?'active':''));}}
function panel(title,...children){let s=el('section',undefined,'panel');s.append(el('h2',title),...children);return s}

// Public GitHub history: no credentials and no project data sent to GitHub.
const historySources=[
 ['Weather Wall / CAT Intelligence','mnicolaro/nicolaro-website','weather',['weather wall','weatherwall','cat intelligence','cat assessment','cat assessment wall','cat weather','weather wall cat intelligence']],
 ['Project Command Center','mnicolaro/nicolaro-website','project-planner',['project command center','project planner','projects','projects app','project command center project']]
];
const historyKey=x=>String(x||'').toLowerCase().replace(/[^a-z0-9]+/g,' ').trim();
const historySource=p=>{
 const name=historyKey(p.name);
 if(/story\s*sheet|photo\s*sheet/.test(name))return null;
 const direct=historySources.find(x=>x[3].includes(name))||(/weather\s*wall|cat assessment|cat intelligence/.test(name)?historySources[0]:/project command center|project planner/.test(name)?historySources[1]:null);
 return direct||historySources.find(x=>x[0]===p.githubHistorySource)||null;
};
const verifiedHistory={"weather":[{"sha":"35b959a78f841d7464e092c5be5ceebd989fd998","commit":{"committer":{"date":"2026-12-14T21:23:13Z"},"message":"Use graduated blue river flood severity and yellow wind gust markers"}},{"sha":"1c1191c6c9536848c2ac8ed18ba8928e22718623","commit":{"committer":{"date":"2026-12-14T21:22:48Z"},"message":"Separate tornado, winter weather and river flood severity colors in damage view"}},{"sha":"7ff5754b108f090d4780812580d1116ae2ac1aa8","commit":{"committer":{"date":"2026-12-14T21:22:33Z"},"message":"Distinguish wind damage from minor river flooding in damage layer"}},{"sha":"33c0e11c9e66b44190212f15c4c446e4347169f3","commit":{"committer":{"date":"2026-12-14T21:18:09Z"},"message":"Place developing threats before national map in briefing email"}},{"sha":"98ce7bab3ea5d666300d0e6e1d3f042e4f1db0be","commit":{"committer":{"date":"2026-12-14T21:17:18Z"},"message":"Use identical live national map in briefing email and PDF"}},{"sha":"5338041eee14ad590b412d4c4f1d657025bb325b","commit":{"committer":{"date":"2026-12-14T21:17:09Z"},"message":"Support original JPEG map images in CAT PDF exports"}},{"sha":"e0070311504eb2680833aaf7a880dc910b9aa89b","commit":{"committer":{"date":"2026-12-14T19:51:22Z"},"message":"Reset CAT to Lower 48 on entry, manual refresh and All Events"}},{"sha":"ae21d17d6d3fa82c15d07e1d25217eeba540d925","commit":{"committer":{"date":"2026-12-14T19:47:20Z"},"message":"Embed the CAT Lower 48 map and formatted outlook in daily email drafts"}},{"sha":"3d16ccff4fb08089172267a01560e973aa268f6d","commit":{"committer":{"date":"2026-12-14T17:58:53Z"},"message":"Keep the existing three Developing threats periods in every briefing format"}}],"projects":[{"sha":"7c24e6f40a351c2b3fa4af15c50131e38c089638","commit":{"committer":{"date":"2026-12-14T21:47:04Z"},"message":"Keep last opened project at top of project list"}},{"sha":"23727eab594b82afa43606d6b94f1a03625cbc31","commit":{"committer":{"date":"2026-12-14T21:45:28Z"},"message":"Show verified release build history even when live GitHub requests fail"}},{"sha":"845770e0e01a1964ea12a9475d349e1a74fc4ba2","commit":{"committer":{"date":"2026-12-14T21:45:03Z"},"message":"Consolidate project releases and scope automatic web build history"}},{"sha":"ee0d6d0ad53ef18cae36910ed10c7b8ec385acef","commit":{"committer":{"date":"2026-12-14T21:42:30Z"},"message":"Restore last selected project and screen per signed-in account on each device"}},{"sha":"5e41c09b7d3551aa3d2d78866ba2678970392238","commit":{"committer":{"date":"2026-12-14T21:40:58Z"},"message":"Add read-only automatic dated GitHub build history for software projects"}},{"sha":"79352e44ff2f8cb80f62d2547ffc6d2c0887ebac","commit":{"committer":{"date":"2026-12-14T21:32:06Z"},"message":"Add Documents to construction dashboard alongside milestones and notebook"}},{"sha":"174e0f8c3fe4c6e8bf8e6120739dee706a6ef96a","commit":{"committer":{"date":"2026-12-14T21:30:50Z"},"message":"Simplify software project dashboard to four focused sections"}},{"sha":"5775088ebde07b867d6427fc0f7f96248e512f82","commit":{"committer":{"date":"2026-12-12T16:27:26Z"},"message":"Add editable task start dates and transfer start and due dates to timeline"}}]};
const releaseNotes={"5338041":["Added support for embedding the original JPEG map capture into the PDF export."],"5775088":["Added editable task start dates.","Transferred task start and due dates when posting tasks to the project timeline."],"35b959a":["Minor, moderate and major river flooding now use light, medium and dark blue respectively.","Wind gusts now appear yellow; wind damage remains pink.","Map markers and legend share the same color definitions."],"1c1191c":["Separated tornado and moderate flood marker colors.","Changed snow and ice to pale ice blue to distinguish it from major flooding.","Intermediate flood palette was subsequently replaced by graduated blues."],"7ff5754":["Changed wind damage from orange to pink to distinguish it from minor river flooding.","Updated the shared storm report color used by the legend, markers and details."],"33c0e11":["Moved Developing Threats ahead of the embedded Lower 48 map in the email.","Preserved the three outlook periods and attached PDF."],"98ce7ba":["Reused the captured live Lower 48 map in both the email and national briefing PDF.","Updated standalone national PDF downloads to capture the same map style.","Preserved event-specific PDF reports."],"e007031":["Reset the CAT Assessment Wall to the Lower 48 on entry, refresh and All Events.","Preserved event selection as the trigger for zooming in."],"ae21d17":["Embedded the national map in the email body rather than attaching it separately.","Formatted the three forecast periods with bold labels and retained the full PDF attachment."],"3d16ccf":["Standardized Developing Threats to Next 24 hours, 24–48 hours and 48–72 hours across briefing formats."],"845770e":["Combined Versions and Releases under Project Releases.","Limited automatic GitHub build history to Weather Wall and Project Command Center; independent app releases remain separate records.","Preserved existing manually recorded versions and releases."],"ee0d6d0":["Remembered the last selected project and open section per signed-in account on each device.","Restored the saved location on return, with a dashboard fallback if unavailable.","Kept Smart Board manual sync unchanged."],"5e41c09":["Added dated GitHub build history with commit links and older-history pagination.","Removed manual Add Record from the automatic Versions view while preserving older records."],"79352e4":["Added a Documents shortcut to the construction dashboard alongside Daily Milestones and Project Notebook.","Left Software and General dashboards unchanged."],"174e0f8":["Reduced the software dashboard to Feature Checklist, Project Notebook, Feature Testing and Bugs, and Release Data.","Grouped testing and bugs together and versions and releases together; retained underlying records.","Left Construction and General dashboards unchanged."],"7c24e6f":["Moved the currently selected project to the top of the project list.","Kept pinned projects next and remaining projects alphabetical; respected existing filters."],"23727ea":["Added verified historical builds as a fallback when the live GitHub feed is unavailable.","Removed empty duplicate recorded-release sections for automatically tracked projects."]};
const historyCache=new Map();
async function githubHistory(source,page){
 const key=source[0]+':'+page,old=historyCache.get(key);
 if(old&&Date.now()-old.time<120000)return old.promise;
 const query=new URLSearchParams({per_page:'50',page:String(page)});
 if(source[2])query.set('path',source[2]);
 const promise=fetch('https://api.github.com/repos/'+source[1]+'/commits?'+query,{headers:{Accept:'application/vnd.github+json'},credentials:'omit'}).then(async r=>{if(!r.ok)throw Error(r.status===403||r.status===429?'GitHub request limit reached. Try again later.':'GitHub history unavailable ('+r.status+').');const a=await r.json();if(!Array.isArray(a))throw Error('Unexpected GitHub response');return {items:a,next:/rel="next"/.test(r.headers.get('link')||'')||a.length===50}}).catch(e=>{historyCache.delete(key);throw e});
 historyCache.set(key,{time:Date.now(),promise});return promise;
}
function versionHistory(root,p){
 const source=historySource(p),s=panel('Project Releases · automatic build history');
 s.append(el('p','Dated GitHub builds, newest first. A commit is not proof of a production or App Store release. Existing version records are preserved below.','muted'));
 if(!source){s.append(el('p','No public history source linked. Choose one in Project settings. Private repositories require an authenticated integration.','muted'));root.append(s);return}
 s.append(el('small',source[0]+' · '+source[1]+(source[2]?' / '+source[2]:'') ));
 const list=el('div'),status=el('p','Loading history…','muted');let page=1,seen=new Set(),loading=false;
 const more=btn('Load older history',()=>load());more.hidden=true;
 const show=items=>{for(const c of items){if(!/^[0-9a-f]{40}$/i.test(c.sha||'')||seen.has(c.sha))continue;seen.add(c.sha);const row=el('div',undefined,'record'),info=el('div',undefined,'info'),date=new Date(c.commit?.committer?.date||c.commit?.author?.date);info.append(el('strong','Build '+c.sha.slice(0,7)),el('small',Number.isNaN(date.getTime())?'Date unavailable':date.toLocaleString()),el('p',String(c.commit?.message||'').split('\n')[0]));
 const notes=releaseNotes[c.sha.slice(0,7)],body=String(c.commit?.message||'').split('\n').slice(1).join('\n').trim();
 if(notes?.length){const ul=el('ul');for(const note of notes)ul.append(el('li',note));info.append(ul)}
 else if(body){const detail=el('p',body);detail.style.whiteSpace='pre-wrap';info.append(detail)}
 else info.append(el('small','No additional release notes recorded; see commit for code changes.','muted'));
 const a=el('a','View commit');a.href='https://github.com/'+source[1]+'/commit/'+c.sha;a.target='_blank';a.rel='noopener noreferrer';row.append(info,a);list.append(row)}
 };
 const fallback=verifiedHistory[source[2]==='weather'?'weather':'projects']||[];
 const load=async()=>{if(loading)return;loading=true;more.disabled=true;status.textContent='Loading history…';try{const result=await githubHistory(source,page);if(!s.isConnected)return;
 if(page===1){list.replaceChildren();seen.clear()}show(result.items);if(!seen.size)show(fallback);
 status.textContent=seen.size?seen.size+' updates shown':'No GitHub updates found.';more.textContent='Load older history';more.hidden=!result.next;page++;
 }catch(e){if(!seen.size)show(fallback);status.textContent=seen.size?'Showing verified saved builds; live refresh unavailable. '+e.message:e.message;more.textContent='Retry history';more.hidden=false}finally{loading=false;more.disabled=false}};
 show(fallback);
 s.append(status,list,more);root.append(s);load();
}
function savedVersions(root,p){const s=panel('Previously recorded versions');const rs=records(p,'Versions');if(!rs.length)s.append(el('p','No manually recorded versions.','muted'));for(const r of rs){const info=el('div',undefined,'record');info.append(el('strong',r.values[0]||'Version'),el('small',r.values.slice(1).filter(Boolean).join(' · ')));s.append(info)}root.append(s)}

function dashboard(root,p){if(p.type==='Software'){
 const open=m=>{screen=m;render()};
 const features=panel('Feature Checklist',btn('Open feature checklist',()=>open('Features')));
 if(p.status!=='Archived')features.append(btn('+ Add item',()=>editRecord(p,'Features')));
 appendRows(features,p,'Features',true);root.append(features);
 root.append(panel('Project Notebook',btn('Open notebook',()=>open('Notebook'))));
 const testing=panel('Feature Testing and Bugs');
 for(const m of ['Testing','Bugs']){testing.append(el('h3',m==='Testing'?'Feature testing':'Bugs'),btn('Open '+m.toLowerCase(),()=>open(m)));appendRows(testing,p,m,false,4)}
 root.append(testing);
 const release=panel('Project Releases');
 release.append(btn('Open project releases',()=>open('Releases')));
 root.append(release);return;
}const mods=p.type==='Construction'?['Tasks','Permits','Inspections']:p.type==='Software'?['Tasks','Features','Testing','Roadmap']:['Tasks'];const n=mods.reduce((a,m)=>a+records(p,m).length,0),d=mods.reduce((a,m)=>a+done(p,m),0);let metrics=el('div',undefined,'metrics');for(const [label,value,target] of [['Project progress',n?Math.round(100*d/n)+'%':'—','Progress'],['Open tasks',records(p,'Tasks').length-done(p,'Tasks'),'Tasks'],p.type==='Construction'?['Inspections',records(p,'Inspections').length,'Inspections']:p.type==='Software'?['Open features',records(p,'Features').length-done(p,'Features'),'Features']:['Timeline',records(p,'Timeline').length,'Timeline'],p.type==='Construction'?['Permits pending',records(p,'Permits').length-done(p,'Permits'),'Permits']:['Milestones',records(p,'Timeline').length,'Timeline']]){let b=btn('',()=>{if(target==='Progress'){screen='Tasks'}else screen=target;render()});b.append(el('span',String(value),'metricvalue'),el('span',label));metrics.append(b)}root.append(metrics);let t=panel('Project timeline',btn('Open timeline',()=>{screen='Timeline';render()}));timeline(t,p);root.append(t);let todo=panel(p.type==='Software'?'Feature checklist':'To-do list');let m=p.type==='Software'?'Features':'Tasks';if(p.status!=='Archived')todo.append(btn('+ Add item',()=>editRecord(p,m)));appendRows(todo,p,m,true);root.append(todo);let grid=el('div',undefined,'grid');for(const m of mods.filter(x=>x!=='Tasks'&&x!=='Features')){const s=panel(m,btn('Open '+m.toLowerCase(),()=>{screen=m;render()}));appendRows(s,p,m,true,4);grid.append(s)}root.append(grid);root.append(panel('Daily milestones',el('p',(p.diary||[]).length+' diary entries','muted'),btn('Open Diary',()=>{screen='Diary';render()},'primary')));root.append(panel('Project notebook',btn('Open notebook',()=>{screen='Notebook';render()})));if(p.type==='Construction')root.append(panel('Documents',btn('Open documents',()=>{screen='Documents';render()},'primary')));}
function timeline(root,p){const rs=records(p,'Timeline');if(!rs.length){root.append(el('p','No milestones yet.','muted'));return}const valid=rs.map(r=>({r,a:Date.parse(r.values[1]),b:Date.parse(r.values[2])})).filter(x=>Number.isFinite(x.a)&&Number.isFinite(x.b)&&x.a<=x.b);if(!valid.length)return;const lo=Math.min(...valid.map(x=>x.a)),hi=Math.max(...valid.map(x=>x.b))+86400000;for(const {r,a,b} of valid){root.append(el('small',`${r.values[0]} · ${r.values[1]} – ${r.values[2]}`));if(r.handwritingOnly&&r.handwritingStrokeData?.length){const c=el('canvas',undefined,'timeline-ink-preview');c.setAttribute('aria-label','Handwritten milestone');root.append(c);drawTaskInk(c,r.handwritingStrokeData)}let tr=el('div',undefined,'track'),bar=el('div',undefined,'bar');bar.style.left=((a-lo)/(hi-lo)*100)+'%';bar.style.width=((b-a+86400000)/(hi-lo)*100)+'%';tr.append(bar);root.append(tr)}}
function recordView(root,p,m){if(m==='Releases'&&p.type==='Software'){const source=historySource(p);if(source)versionHistory(root,p);const r=panel(source?'Recorded releases':'Project Releases');if(!source)r.append(el('p','Record actual releases from Xcode, the App Store or your own release process.','muted'));if(!source&&p.status!=='Archived')r.append(btn('+ Add release',()=>editRecord(p,'Releases'),'primary'));if(!source||records(p,'Releases').length){appendRows(r,p,'Releases');root.append(r)}if(records(p,'Versions').length)savedVersions(root,p);return}const s=panel(m);if(p.status!=='Archived')s.append(btn('+ Add '+(m==='Features'?'feature':m==='Tasks'?'task':m==='Timeline'?'milestone':'record'),()=>editRecord(p,m),'primary'));if(m==='Features')s.append(btn('Export open features',async event=>{
 const b=event.currentTarget,open=records(p,m).filter(r=>!complete(r.values[1]));
 if(!open.length)return notice('No open features.');
 if(!uid||mode==='board'&&!board.hasCloudLink(uid,p.id))return notice('Sign in and sync before exporting attachments.');
 const account=uid;
 b.disabled=true;b.textContent='Preparing report…';
 try{await (await loadDocumentsModule()).featureReport(account,p,open,()=>uid===account&&selected===p.id&&b.isConnected)}
 catch(err){notice('Export stopped. '+err.message)}
 finally{b.disabled=false;b.textContent='Export open features'}
}));if(m==='Timeline')timeline(s,p);appendRows(s,p,m);if(m==='Budget'){const sum=i=>records(p,m).reduce((a,r)=>a+(Number(String(r.values[i]||'').replace(/[$,]/g,''))||0),0),fmt=n=>n.toLocaleString('en-US',{style:'currency',currency:'USD'});s.append(el('p',`Estimated ${fmt(sum(1))} · Actual ${fmt(sum(2))} · Remaining ${fmt(sum(1)-sum(2))}`))}root.append(s)}
function appendRows(root,p,m,hideDone=false,limit=Infinity){let rs=records(p,m),check=m==='Tasks'||m==='Features';if(check&&(hideDone||p.status!=='Archived')&&rs.some(r=>complete(r.values[m==='Features'?1:2]))){root.append(btn(hideDone?'Show completed / manage':'Clear completed',()=>{if(hideDone){screen=m;render()}else if(p.status!=='Archived'&&confirm('Permanently remove completed items?'))mutate(p.id,p.rev,n=>{n.records[m]=records(n,m).filter(r=>!complete(r.values[m==='Features'?1:2]))})}));}let visible=rs.filter(r=>!(hideDone&&check&&complete(r.values[m==='Features'?1:2]))).slice(0,limit);if(!visible.length)root.append(el('p','No open records.','muted'));for(const r of visible){const statusIndex=m==='Features'?1:2,finished=check&&complete(r.values[statusIndex]);const row=el('div',undefined,'record'+(finished?' completed':''));if(check){let c=el('input');c.type='checkbox';c.checked=finished;c.disabled=p.status==='Archived';c.setAttribute('aria-label','Complete '+r.values[0]);c.onchange=()=>mutate(p.id,p.rev,n=>{let item=records(n,m).find(x=>x.id===r.id);item.values[statusIndex]=c.checked?'Completed':'To do'});row.append(c)}const info=el('div',undefined,'info');info.append(el('strong',r.values[0]||'Untitled'));if(m==='Tasks')info.append(el('small','Start date: '+(r.startDate||'Not set')));for(let i=1;i<fields[m].length;i++)if(r.values[i])info.append(el('small',fields[m][i]+': '+r.values[i]));if((m==='Tasks'||m==='Timeline')&&r.handwritingStrokeData?.length){const ink=el('canvas',undefined,'task-ink-preview');ink.setAttribute('aria-label','Saved handwritten '+(m==='Tasks'?'task':'milestone'));info.append(ink);drawTaskInk(ink,r.handwritingStrokeData)}if(m==='Tasks'&&records(p,'Timeline').some(t=>t.sourceTaskId===r.id))info.append(el('small','Posted to timeline'));if((m==='Tasks'||m==='Timeline')&&r.notes)info.append(el('p',r.notes,'task-notes'));row.append(info);if(m==='Features')info.append(btn('Photos & files',()=>openDiaryDocuments(p,{featureId:r.id,title:r.values[0]})));if(p.status!=='Archived'){if(m==='Tasks')row.append(btn(records(p,'Timeline').some(t=>t.sourceTaskId===r.id)?'Update Timeline':'Post to Timeline',()=>postTask(p,r),'primary'));row.append(btn('Edit',()=>editRecord(p,m,r)),btn('Delete',()=>{if(confirm('Delete this record?'))mutate(p.id,p.rev,n=>{n.records[m]=records(n,m).filter(x=>x.id!==r.id)})}))}root.append(row)}}
function form(title,descriptors,save,setup){if(editing||busy)return;editing=true;$('editTitle').textContent=title;$('editForm').querySelector('button[type=submit]').textContent=title==='Post to Timeline'?'Post to Timeline':title==='Update Timeline'?'Update Timeline':'Save';$('editor').classList.toggle('wide-task-editor',/^(Add|Edit) (Tasks|Timeline)$/.test(title)||title==='Post to Timeline'||title==='Update Timeline');$('fields').replaceChildren();for(const d of descriptors){let label=el('label',d.label),f=d.options?el('select'):d.multiline?el('textarea'):el('input');f.name=d.name;if(d.options){for(const o of d.options)f.append(el('option',o))}else if(!d.multiline)f.type=d.type||'text';f.value=d.value||'';f.required=!!d.required;label.append(f);$('fields').append(label)}if(setup)setup($('fields'));$('editForm').onsubmit=async ev=>{ev.preventDefault();if(busy)return;let values=Object.fromEntries(new FormData(ev.target));try{const result=await save(values);if(result!==false)$('editor').close()}catch(e){alert(e.message||String(e))}};$('editor').showModal()}
// Normalized vector strokes keep handwritten tasks editable on all devices.
function drawTaskInk(canvas,strokes){
 canvas.width=1000;canvas.height=340;const ctx=canvas.getContext('2d');if(!ctx)return;
 ctx.lineWidth=4;ctx.lineCap='round';ctx.lineJoin='round';ctx.strokeStyle='#263b50';
 for(const line of strokes){if(!line.length)continue;ctx.beginPath();ctx.moveTo(line[0][0]*1000,line[0][1]*340);for(const q of line)ctx.lineTo(q[0]*1000,q[1]*340);if(line.length===1)ctx.lineTo(line[0][0]*1000+0.5,line[0][1]*340);ctx.stroke()}
}
function taskInkEditor(root,initial,onConvert){
 const strokes=JSON.parse(JSON.stringify(initial||[])),box=el('section',undefined,'task-ink-box'),canvas=el('canvas',undefined,'task-ink-canvas'),tools=el('div',undefined,'task-ink-tools'),status=el('p','','muted');
 canvas.setAttribute('aria-label','Handwriting area. Write with a pen, finger or mouse.');
 box.append(el('strong','Handwriting / pen input'),el('p',onConvert?'Write the title on the first line and notes on separate lines. Convert to text to review.':'Write your milestone here. A typed title is optional.','muted'),canvas,tools,status);root.append(box);
 let recognizing=false,erase=false,active=null,count=strokes.reduce((n,line)=>n+line.length,0),undo=[];
 const draw=()=>drawTaskInk(canvas,strokes);
 const point=e=>{const b=canvas.getBoundingClientRect();return [Math.max(0,Math.min(1,(e.clientX-b.left)/b.width)),Math.max(0,Math.min(1,(e.clientY-b.top)/b.height))].map(x=>Math.round(x*1000)/1000)};
 function snapshot(){undo.push(JSON.stringify(strokes));if(undo.length>12)undo.shift()}
 function eraseAt(q){for(let i=strokes.length-1;i>=0;i--){if(strokes[i].some(p=>Math.hypot((p[0]-q[0])*1000,(p[1]-q[1])*340)<26)){count-=strokes[i].length;strokes.splice(i,1)}}}
 function add(q){if(count>=2500){status.textContent='Handwriting limit reached. Erase strokes or create another task.';return;}const line=strokes[strokes.length-1];if(!line)return;const prev=line[line.length-1];if(!prev||Math.hypot((prev[0]-q[0])*1000,(prev[1]-q[1])*340)>=2){line.push(q);count++}}
 const pen=btn('Pen',()=>{erase=false;pen.classList.add('active');eraser.classList.remove('active')},'active'),eraser=btn('Eraser',()=>{erase=true;eraser.classList.add('active');pen.classList.remove('active')});
 tools.append(pen,eraser,btn('Undo',()=>{if(!undo.length)return;strokes.splice(0,strokes.length,...JSON.parse(undo.pop()));count=strokes.reduce((n,line)=>n+line.length,0);status.textContent='';draw()}),btn('Clear',()=>{if(confirm('Clear all handwriting?')){snapshot();strokes.length=0;count=0;status.textContent='';draw()}}));
 canvas.onpointerdown=e=>{if(active!==null||e.button===2||recognizing)return;e.preventDefault();if(!erase&&count>=2500){status.textContent='Handwriting limit reached.';return;}snapshot();active=e.pointerId;canvas.setPointerCapture(e.pointerId);const q=point(e);if(erase)eraseAt(q);else{strokes.push([]);add(q)}draw()};
 canvas.onpointermove=e=>{if(active!==e.pointerId)return;e.preventDefault();const q=point(e);if(erase)eraseAt(q);else add(q);draw()};
 canvas.onpointerup=canvas.onpointercancel=canvas.onlostpointercapture=()=>{active=null};draw();
 const read=()=>strokes.filter(line=>line.length).map(line=>line.map(q=>q.slice()));
 if(onConvert){
  const convert=btn('Convert to Text',()=>read.convert(),'primary');
  read.convert=async()=>{
   if(recognizing)return false;
   const ink=read();if(!ink.length){status.textContent='Write something first.';return false;}
   if(!api?.recognizeInk){status.textContent='Handwriting recognition needs an authenticated internet connection.';return false;}
   const editor=$('editor'),account=uid;recognizing=true;const controls=[...editor.querySelectorAll('button,input,textarea,select')],disabled=controls.map(x=>x.disabled);
   controls.forEach(x=>x.disabled=true);status.textContent='Converting handwriting…';
   try{
    const image=document.createElement('canvas');drawTaskInk(image,ink);const ctx=image.getContext('2d');ctx.globalCompositeOperation='destination-over';ctx.fillStyle='#ffffff';ctx.fillRect(0,0,image.width,image.height);
    const text=await api.recognizeInk(image.toDataURL('image/png').split(',')[1]);
    if(!box.isConnected||!editor.open||uid!==account)return false;
    const lines=text.split(/\r?\n/).map(x=>x.trim()).filter(Boolean);
    if(!lines.length)throw Error('No readable text was found.');
    onConvert(lines[0],lines.slice(1).join('\n'),ink);
    status.textContent='Converted. Check the title and notes before saving.';return true;
   }catch(e){if(box.isConnected)status.textContent='Could not convert handwriting: '+(e.message||'Try again online.')+' Your ink is preserved.';return false}
   finally{recognizing=false;controls.forEach((x,i)=>x.disabled=disabled[i])}
  };
  read.isRecognizing=()=>recognizing;
  tools.append(convert);
 }
 return read;
}
function todayLocal(){const d=new Date();return d.getFullYear()+'-'+String(d.getMonth()+1).padStart(2,'0')+'-'+String(d.getDate()).padStart(2,'0')}
function taskTitle(r){return r.handwritingOnly?'':r.values[0]||''}
function editRecord(p,m,r){
 const supportsInk=m==='Tasks'||m==='Timeline';
 const ds=fields[m].map((label,i)=>({label:i===0&&supportsInk?label+' title (optional with handwriting)':label,name:'v'+i,value:i===0&&supportsInk&&r?taskTitle(r):r?.values[i]??'',required:i===0?!supportsInk:m==='Timeline',type:/date/i.test(label)?'date':'text'}));
 if(m==='Tasks'||m==='Features'){let i=m==='Features'?1:2;ds[i].options=['To do','In progress','Completed'];ds[i].value=r?.values[i]||'To do';if(!ds[i].options.includes(ds[i].value))ds[i].options.push(ds[i].value)}
 if(m==='Tasks')ds.splice(1,0,{label:'Start date',name:'taskStart',type:'date',value:r?.startDate||todayLocal(),required:true});
 let readInk=()=>[],recognizedInk=JSON.stringify(r?.handwritingStrokeData||[]);if(r?.handwritingOnly)recognizedInk='';
 form((r?'Edit ':'Add ')+m,ds,async v=>{
  const vs=fields[m].map((_,i)=>String(v['v'+i]||'').trim()),ink=readInk(),handwritingOnly=!vs[0]&&ink.length>0;
  if(m==='Tasks'&&(!v.taskStart||(vs[1]&&v.taskStart>vs[1])))throw Error('Task due date must be on or after the start date.');
  if(m==='Tasks'&&readInk.isRecognizing?.())return false;
  if(m==='Tasks'&&ink.length&&(JSON.stringify(ink)!==recognizedInk||!vs[0])){
   if(!vs[0]||confirm('Convert the new handwriting into the task title and notes?')){const converted=await readInk.convert();if(converted)return false;if(!$('editor').open||!confirm('Conversion was unavailable. Save this task with its original handwriting and any typed text instead?'))return false;}
  }
  if(!vs[0]&&!ink.length)throw Error('Enter a name'+(supportsInk?' or write with the pen.':'.'));
  if(handwritingOnly)vs[0]=m==='Tasks'?'Handwritten task':'Handwritten milestone';
  if(m==='Timeline'&&(!vs[1]||!vs[2]||vs[1]>vs[2]))throw Error('End date must be on or after start date.');
  await mutate(p.id,p.rev,n=>{if(n.status==='Archived')throw Error('Restore archived project first.');const a=n.records[m]??=[];let x;if(r){x=a.find(x=>x.id===r.id);if(!x)throw Error('Record changed.');x.values=vs}else{x={id:uuid(),values:vs};a.push(x)}if(supportsInk){x.handwritingStrokeData=ink;x.handwritingOnly=handwritingOnly;x.notes=String(v.notes||'').trim()}if(m==='Tasks')x.startDate=v.taskStart;},true);
 },supportsInk?root=>{const notes=el('textarea');notes.name='notes';notes.value=r?.notes||'';notes.placeholder='Additional task details';const label=el('label','Notes');label.append(notes);root.append(label);const titleField=root.querySelector('[name=v0]');readInk=taskInkEditor(root,r?.handwritingStrokeData,m==='Tasks'?(title,body,ink)=>{titleField.value=title;notes.value=body;recognizedInk=JSON.stringify(ink)}:undefined)}:undefined);
}
function postTask(p,task){
 const existing=records(p,'Timeline').find(t=>t.sourceTaskId===task.id),today=todayLocal();
 const start=task.startDate||today;
 const due=task.values[1]||existing?.values[2]||start;
 const ds=[{label:'Timeline title (optional with handwriting)',name:'title',value:existing&&!existing.handwritingOnly?existing.values[0]:taskTitle(task)},{label:'Start date',name:'start',type:'date',value:start,required:true},{label:'End date',name:'end',type:'date',value:due,required:true}];
 form(existing?'Update Timeline':'Post to Timeline',ds,async v=>{
  const ink=JSON.parse(JSON.stringify(task.handwritingStrokeData||[])),title=v.title.trim();
  if(!title&&!ink.length)throw Error('Enter a timeline title.');
  if(!v.start||!v.end||v.start>v.end)throw Error('End date must be on or after start date.');
  await mutate(p.id,p.rev,n=>{if(n.status==='Archived')throw Error('Restore archived project first.');const source=records(n,'Tasks').find(t=>t.id===task.id);if(!source)throw Error('Task no longer exists.');const a=n.records.Timeline??=[];let x=a.find(t=>t.sourceTaskId===task.id);if(!x){x={id:uuid(),sourceTaskId:task.id};a.push(x)}x.values=[title||'Handwritten milestone',v.start,v.end];x.handwritingStrokeData=ink;x.handwritingOnly=!title;x.notes=task.notes||'';},true);
  notice(existing?'Timeline updated. Original task retained.':'Posted to Timeline. Original task retained.');
 },root=>{root.append(el('p','The original task stays in Tasks. The timeline receives a copy of its handwriting and notes. Review the dates, then post. Dates changed here apply only to the timeline.','muted'));if(!task.startDate)root.append(el('p','This older task has no saved start date. Today is suggested; change it as needed, or edit the original task to save its start date.','muted'));if(task.handwritingStrokeData?.length){const c=el('canvas',undefined,'task-ink-preview');root.append(c);drawTaskInk(c,task.handwritingStrokeData)}});
}

let diaryModule;
function diaryView(root,p){
 const holder=el('div');root.append(holder);const account=uid||'local';
 holder.append(el('p','Loading Diary…','muted'));
 (diaryModule??=import('./diary.js?v=20261214-files').catch(e=>{diaryModule=null;throw e})).then(m=>{
 if(!holder.isConnected||selected!==p.id||screen!=='Diary')return;holder.replaceChildren();
 m.mount(holder,p,account,async (entry,expected)=>{if(busy)throw Error('Another save is pending. Retry.');if(!pnow()||pnow().id!==p.id||(uid||'local')!==account)throw Error('Project or session changed. Reopen the diary.');await mutate(p.id,p.rev,n=>{if(n.status==='Archived')throw Error('Restore archived project first.');const a=n.diary??=[];const ix=a.findIndex(x=>x.id===entry.id);if((ix>=0?a[ix].updatedAt:null)!==expected)throw Error('This milestone changed or was deleted. Draft preserved; review the latest entry.');if(ix>=0)a[ix]=entry;else a.push(entry)},true)},async id=>{await mutate(p.id,p.rev,n=>{if(n.status==='Archived')throw Error('Restore archived project first.');n.diary=(n.diary||[]).filter(e=>e.id!==id)},true)},s=>notice(s),context=>openDiaryDocuments(p,context));
 }).catch(e=>{if(holder.isConnected)holder.replaceChildren(el('p','Diary could not load: '+e.message,'muted'))});
}
let docsModule;
function loadDocumentsModule(){return docsModule??=import('./documents.js?v=20261214-images').catch(e=>{docsModule=null;throw e});}
function openDiaryDocuments(p,context){
 if((mode!=='board'&&mode!=='cloud')||!uid){notice('Sign in to access cloud documents.');return;}
 if(mode==='board'&&!board.hasCloudLink(uid,p.id)){notice('Sync this project before adding documents.');return;}
 if(selected!==p.id)return;
 const account=uid,d=el('dialog',undefined,'diary-documents'),head=el('div',undefined,'sectionhead'),holder=el('div');head.append(el('strong',context.featureId?'Feature · '+context.title:'Daily Milestones · '+context.date),btn(context.featureId?'Back to Features':'Back to Diary',()=>d.close()));d.append(head,holder);document.body.append(d);d.addEventListener('close',()=>d.remove(),{once:true});d.showModal();holder.append(el('p','Connecting to private storage…','muted'));
 const current=()=>d.open&&d.isConnected&&uid===account&&selected===p.id;
 loadDocumentsModule().then(m=>{if(current()){holder.replaceChildren();m.mount(holder,account,projects.get(p.id)||p,current,context)}}).catch(e=>{if(current())holder.replaceChildren(el('p','Documents could not load: '+e.message,'muted'))});
}
function documentsView(root,p){
  if((mode!=='cloud'&&mode!=='board')||!uid){root.append(panel('Documents',el('p','Sign in to access private cloud documents.')));return;}
  if(mode==='board'&&!board.hasCloudLink(uid,p.id)){root.append(panel('Documents',el('p','Sync this project before opening its cloud document folder. Use Native Workspace for local-only documents.','muted')));return;}
  const account=uid, projectId=p.id, holder=el('div');root.append(holder);
  const current=()=>holder.isConnected&&(mode==='cloud'||mode==='board')&&uid===account&&screen==='Documents'&&selected===projectId;
  if(mode==='board')root.append(el('p','Files are accessed directly when you upload or download. For offline document copies and manual document transfer use the Native Workspace.','muted'));holder.append(el('p','Connecting to private storage…','muted'));
  loadDocumentsModule().then(m=>{if(current()){holder.replaceChildren();m.mount(holder,account,p,current)}}).catch(e=>{if(current())holder.replaceChildren(el('p','Could not open Documents: '+(e.message||e),'muted'))});
}
function settings(root,p){if(p.type==='Software'){const h=panel('GitHub version history'),select=el('select');for(const [value,label] of [['','Automatic match'],['none','Not linked'],...historySources.map(x=>[x[0],x[0]])]){const o=el('option',label);o.value=value;select.append(o)}select.value=historySource(p)?.[0]||'';select.disabled=p.status==='Archived';h.append(el('p','Link a public repository or website folder for automatic dated build history.','muted'),select);if(p.status!=='Archived')h.append(btn('Save history source',()=>mutate(p.id,p.rev,n=>{if(select.value==='')delete n.githubHistorySource;else n.githubHistorySource=select.value==='none'?null:select.value})));root.append(h)}const s=panel('Project status');for(const st of p.status==='Archived'?['Active']:['Active','On Hold','Completed','Archived'])s.append(btn(st==='Archived'?'Archive project':st==='Active'&&p.status==='Archived'?'Restore to active':'Mark '+st,()=>{if(st==='Archived'&&!confirm('Archive this project?'))return;mutate(p.id,p.rev,n=>{n.status=st})}));if(p.status!=='Archived')s.append(btn(p.pinned?'Unpin project':'Pin project',()=>mutate(p.id,p.rev,n=>{n.pinned=!n.pinned})));if(mode==='board')s.append(el('p','To permanently delete a project, use the signed-in desktop web workspace. Manual sync retains local copies rather than deleting them.','muted'));else s.append(btn('Delete Project',()=>deleteProject(p),'danger'));root.append(s)}
const notebookSelection=new Map();
function notebook(root,p){
 const entries=Array.isArray(p.notebookEntries)?p.notebookEntries:[];
 const legacy=String(p.notes||'').trim()?{id:'legacy',body:p.notes,createdAt:null}:null;
 const all=[...entries].sort((a,b)=>String(b.createdAt).localeCompare(String(a.createdAt)));if(legacy)all.push(legacy);
 const section=panel('Project Notebook'),tabs=el('div',undefined,'notebook-tabs'),body=el('div',undefined,'notebook-body');
 const archived=p.status==='Archived';
 let active=notebookSelection.get(p.id);if(!all.some(n=>n.id===active))active=all[0]?.id;
 const label=n=>{if(!n.createdAt)return 'Previous notes';const d=new Date(n.createdAt);return Number.isNaN(d.getTime())?'Undated':d.toLocaleDateString(undefined,{month:'short',day:'numeric',year:'numeric'})};
 function draw(){const priorScroll=tabs.scrollTop;tabs.replaceChildren();body.replaceChildren();for(const n of all){const t=btn(label(n),()=>{active=n.id;notebookSelection.set(p.id,active);draw()},n.id===active?'active':'');t.setAttribute('aria-pressed',String(n.id===active));if(n.createdAt)t.title=new Date(n.createdAt).toLocaleString();tabs.append(t)}tabs.scrollTop=priorScroll;
 const n=all.find(x=>x.id===active);if(!n){body.append(el('p','No notebook entries yet.','muted'));return}
 const ta=el('textarea');ta.value=n.body||'';ta.readOnly=true;ta.className='notebook-reading';body.append(el('h3',label(n)),ta);if(!archived){const actions=el('div',undefined,'notebook-note-actions');actions.append(btn('Edit note',()=>edit(n)),btn('Delete note',async()=>{if(!confirm('Permanently delete this notebook entry? This cannot be undone.'))return;try{await mutate(p.id,p.rev,next=>{if(n.id==='legacy')next.notes='';else next.notebookEntries=(next.notebookEntries||[]).filter(x=>x.id!==n.id)},true)}catch(e){notice(e.message||String(e))}},'danger'));body.append(actions)}
 }
 function edit(n){
 if(archived)return;
 const d=el('dialog',undefined,'notebook-editor'),ta=el('textarea');ta.value=n?.body||'';ta.placeholder='Enter notebook notes…';ta.setAttribute('aria-label','Notebook notes');
 const actions=el('div',undefined,'notebook-actions'),save=btn('Save note',async()=>{const value=ta.value.trim();if(!value){ta.focus();return}save.disabled=true;
 const id=n?.id==='legacy'?uuid():n?.id||uuid(),now=new Date().toISOString();
 try{await mutate(p.id,p.rev,next=>{const list=Array.isArray(next.notebookEntries)?next.notebookEntries:[];if(n?.id==='legacy'){next.notes='';list.push({id,body:value,createdAt:null,updatedAt:now})}else if(n){const old=list.find(x=>x.id===id);if(!old)throw Error('Note no longer exists.');old.body=value;old.updatedAt=now}else list.push({id,body:value,createdAt:now,updatedAt:now});next.notebookEntries=list},true);notebookSelection.set(p.id,id);d.close();}catch(e){save.disabled=false;error.textContent=e.message||String(e)}
 },'primary'),error=el('p',undefined,'muted');
 actions.append(btn('Cancel',()=>{if(ta.value!==(n?.body||'')&&!confirm('Discard unsaved note changes?'))return;d.close()}),save);d.append(el('h2',n?'Edit notebook entry':'New notebook entry'),ta,error,actions);
 d.addEventListener('cancel',e=>{if(ta.value!==(n?.body||'')&&!confirm('Discard unsaved note changes?'))e.preventDefault()});d.addEventListener('close',()=>{d.remove();editing=false;render()},{once:true});document.body.append(d);editing=true;d.showModal();ta.focus();
 }
 if(!archived)section.append(btn('+ New note',()=>edit(null),'primary'));const spread=el('div',undefined,'notebook-spread');spread.append(body,tabs);section.append(spread);root.append(section);draw();const selectedTab=tabs.querySelector('button.active');if(selectedTab)tabs.scrollTop=Math.max(0,selectedTab.offsetTop-tabs.offsetTop-tabs.clientHeight+selectedTab.offsetHeight);
}
function diagram(root,p){let c=el('canvas'),s=panel('Diagram / quick ink',c);c.width=1200;c.height=600;let strokes=structuredClone(p.ink||[]),active=null,ctx=c.getContext('2d');function draw(){ctx.clearRect(0,0,c.width,c.height);ctx.lineWidth=4;ctx.lineCap='round';ctx.lineJoin='round';ctx.strokeStyle='#263b50';for(const a of strokes){if(!a.length)continue;ctx.beginPath();ctx.moveTo(a[0][0]*c.width,a[0][1]*c.height);for(const q of a)ctx.lineTo(q[0]*c.width,q[1]*c.height);ctx.stroke()}}draw();if(p.status!=='Archived'){const point=e=>{let b=c.getBoundingClientRect();return [(e.clientX-b.left)/b.width,(e.clientY-b.top)/b.height].map(x=>Math.max(0,Math.min(1,x)))};c.onpointerdown=e=>{if(active)return;c.setPointerCapture(e.pointerId);active=[point(e)];strokes.push(active)};c.onpointermove=e=>{if(active&&c.hasPointerCapture(e.pointerId)){active.push(point(e));draw()}};c.onpointerup=c.onpointercancel=()=>{active=null};s.append(btn('Undo',()=>{strokes.pop();draw()}),btn('Clear',()=>{if(confirm('Clear drawing?')){strokes=[];draw()}}),btn('Save drawing',()=>mutate(p.id,p.rev,n=>{n.ink=strokes}),'primary'))}root.append(s)}
function blank(name,type){return {id:uuid(),name,type,status:'Active',pinned:false,records:{},notes:'',ink:[],rev:0}}
async function mutate(id,rev,change,rethrow=false){if(busy){if(rethrow)throw Error('Another save is pending.');return}busy=true;try{const old=projects.get(id);if(!old||old.rev!==rev)throw Error('Project changed on another device. Reopen and try again.');const n=structuredClone(old);change(n);n.rev=rev+1;await write(n,rev);projects.set(id,n);notice('Saved.');if(!editing)render()}catch(e){err(e);if(rethrow)throw e;render()}finally{busy=false}}
async function deleteProject(p){
  if(busy||editing)return;
  if(!confirm('Are you sure you wish to delete "'+p.name+'"?\n\nThis permanently removes the project and its records from '+(mode==='cloud'?'the cloud and web workspace. If it is linked to the Smart Board, remove its local copy there separately.':'this local test workspace.')+' This cannot be undone.'))return;
  busy=true;
  try{
    const current=projects.get(p.id);
    if(!current||current.rev!==p.rev)throw Error('Project changed. Review and confirm again.');
    if(mode==='local'){
      const all=JSON.parse(localStorage.getItem(localKey)||'[]'),old=all.find(x=>x.id===p.id);
      if(!old||old.rev!==p.rev)throw Error('Project changed in another tab.');
      localStorage.setItem(localKey,JSON.stringify(all.filter(x=>x.id!==p.id)));
    }else if(mode==='cloud'&&uid){const docs=await loadDocumentsModule();if(await docs.hasDocuments(uid,p.id))throw Error('This project contains cloud documents. Download or remove them in Documents before permanently deleting the project.');await api.remove(uid,p.id,p.rev);}
    else throw Error('Sign in first.');
    projects.delete(p.id);
    if(selected===p.id||!projects.has(selected)){selected=projects.keys().next().value||'';screen='Dashboard';}
    if(selected)$('filter').value=projects.get(selected).status;
    notice('Project deleted.');render();
  }catch(e){err(e);render()}finally{busy=false}
}
async function write(p,expected){const payload=JSON.stringify(p);if(new TextEncoder().encode(payload).length>800000)throw Error('Project exceeds this test version’s size limit. Export a backup.');if(mode==='board'){board.write(uid,p,expected);boardStatus();return}if(mode==='local'){let all=JSON.parse(localStorage.getItem(localKey)||'[]');const current=all.find(x=>x.id===p.id);if((current?.rev??null)!==expected)throw Error('Local project changed in another tab. Reload.');all=all.filter(x=>x.id!==p.id);all.push(p);localStorage.setItem(localKey,JSON.stringify(all));return}if(mode!=='cloud'||!uid)throw Error('Not signed in.');await api.write(uid,p,expected)}
$('newProject').onclick=()=>form('New project',[{label:'Project name',name:'name',required:true},{label:'Type',name:'type',options:['Construction','Software','General'],value:'General'}],async v=>{const name=v.name.trim();if(!name)throw Error('Enter a project name.');if([...projects.values()].some(p=>p.name.toLowerCase()===name.toLowerCase()))throw Error('Project already exists.');const p=blank(name,v.type);await write(p,null);projects.set(p.id,p);selected=p.id;screen='Dashboard';closePhoneMenu();$('filter').value='Active';notice('Project created.');});
$('editor').onclose=()=>{editing=false;render()};$('cancel').onclick=()=>$('editor').close();$('home').onclick=()=>{screen='Dashboard';closePhoneMenu();render();if(phone.matches)window.scrollTo(0,0)};$('search').oninput=renderList;$('filter').onchange=renderList;$('menu').onclick=()=>setMenu(document.body.classList.contains('collapsed'));$('toolsToggle').onclick=()=>{const open=document.body.classList.toggle('tools-open');$('toolsToggle').setAttribute('aria-expanded',String(open));if(open&&matchMedia('(max-width: 900px)').matches){setMenu(false);$('project-tools').scrollIntoView({block:'nearest'})}};$('export').onclick=()=>{const b=new Blob([JSON.stringify({format:'nicolaro-projects-web-test-v1',projects:[...projects.values()]},null,2)],{type:'application/json'}),u=URL.createObjectURL(b),a=el('a');a.href=u;a.download='Projects-web-records.json';a.click();setTimeout(()=>URL.revokeObjectURL(u),1000)};
$('demo').onclick=()=>{try{mode='local';recentProjects=[];screen='Dashboard';projects=new Map(JSON.parse(localStorage.getItem(localKey)||'[]').map(p=>[p.id,p]));selected=projects.keys().next().value||'';$('connection').textContent='LOCAL TEST · NO SYNC';openWorkspace();notice('Test data only. This browser’s local records do not sync.')}catch(e){gate('Cannot open local storage: '+e.message)}};
$('boardSync').onclick=async()=>{
 if(mode!=='board'||!uid||busy||editing||document.querySelector('dialog[open]'))return;
 if(!confirm('Synchronize local project changes and retrieve current cloud projects? Conflicts will retain the local copy.'))return;
 const account=uid;busy=true;$('boardSync').disabled=true;$('logout').disabled=true;
 try{notice('Synchronizing…');const result=await board.sync(account,api,notice);if(uid!==account)return;projects=new Map(board.read(account).map(p=>[p.id,p]));if(!projects.has(selected)){selected=projects.keys().next().value||'';screen='Dashboard';if(selected)$('filter').value=projects.get(selected).status;}boardStatus();render();notice('Sync complete. Sent '+result.pushed+'; received '+result.pulled+'. '+result.issues.join(' | '));if(result.issues.length)alert(result.issues.join('\n'));}
 catch(e){err(e);if(uid===account){try{projects=new Map(board.read(account).map(p=>[p.id,p]));boardStatus();render()}catch(ignore){}}}
 finally{busy=false;$('boardSync').disabled=false;$('logout').disabled=false}
};
async function start(){if(!firebaseConfig||!ownerUid){gate('Firebase is not configured. Use the local workspace only to test the interface. Do not enter irreplaceable or private records.');$('connection').textContent='SETUP REQUIRED';$('demo').hidden=false;return}try{api=await import('./cloud.js?v=20261212-ocr1');api.start(firebaseConfig,async user=>{const token=++epoch;if(unsub)unsub();unsub=null;projects.clear();recentProjects=[];selected='';screen='Dashboard';let initialLoad=true;$('logout').hidden=!user;if(!user){$('boardSync').hidden=true;uid='';mode='';$('login').hidden=false;$('connection').textContent='SIGNED OUT';gate('Sign in to your private workspace.');return}if(user.uid!==ownerUid){uid='';gate('This account is not authorized.');$('login').hidden=true;return}uid=user.uid;if(boardMode){mode='board';$('login').hidden=true;$('boardSync').hidden=false;try{projects=new Map(board.read(uid).map(p=>[p.id,p]));restoreView();boardStatus();openWorkspace();notice('Manual mode: select Cloud Sync to retrieve or send project records.');}catch(e){gate(e.message)}return}mode='cloud';$('login').hidden=true;$('connection').textContent='CONNECTING';gate('Loading project records…');unsub=api.listen(uid,items=>{if(token!==epoch)return;projects=new Map(items.map(p=>[p.id,p]));if(initialLoad){initialLoad=false;restoreView()}else if(!selected||!projects.has(selected)){selected=projects.keys().next().value||'';screen='Dashboard';if(selected)$('filter').value=projects.get(selected).status;}$('connection').textContent='CLOUD · SIGNED IN';openWorkspace()},e=>{if(token!==epoch)return;$('connection').textContent='CLOUD ERROR';gate('Unable to load project records: '+e.message)})});$('login').onsubmit=async e=>{e.preventDefault();const f=new FormData(e.target);try{await api.login(f.get('email'),f.get('password'));e.target.reset()}catch(err){$('gateMessage').textContent='Sign-in failed. Check credentials and Firebase setup.'}};$('logout').onclick=()=>{if(busy)return;if(mode==='board'&&board.pending(uid)&&!confirm('Unsynced changes are retained on this device. Sign out anyway?'))return;api.logout()}}catch(e){gate('Cloud initialization failed: '+e.message)}}start();
if(boardMode&&'serviceWorker' in navigator)navigator.serviceWorker.register('./board-worker.js?v=20261214-notedelete').catch(()=>{});
