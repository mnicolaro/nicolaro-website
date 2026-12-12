// Manual Smart Board project cache. Cloud is contacted only by explicit Sync.
const key=uid=>'nicolaro-board-v1:'+uid;
const copy=x=>JSON.parse(JSON.stringify(x));
function load(uid){const raw=localStorage.getItem(key(uid));if(!raw)return {};const data=JSON.parse(raw);if(!data||typeof data!=='object'||Array.isArray(data))throw Error('Board cache is invalid. Do not clear storage; use native workspace or recover backup.');return data;}
function persist(uid,data){localStorage.setItem(key(uid),JSON.stringify(data));}
const equal=(a,b)=>{const x=copy(a),y=copy(b);delete x.rev;delete y.rev;return JSON.stringify(x)===JSON.stringify(y)};
export function read(uid){return Object.values(load(uid)).map(r=>r.project);}
export function pending(uid){return Object.values(load(uid)).filter(r=>r.dirty).length;}
export function write(uid,p,expected){
 const data=load(uid),old=data[p.id];if((old?.project.rev??null)!==expected)throw Error('Local project changed. Reload before editing.');
 if(old?.missing)throw Error('This project no longer exists in cloud. Export the retained copy; use native workspace for recovery.');
 data[p.id]={project:copy(p),base:old?.base??null,dirty:true,missing:false};persist(uid,data);
}
export async function sync(uid,api,onProgress=()=>{}){
 const data=load(uid),cloud=new Map((await api.fetchProjects(uid)).map(p=>[p.id,p])),issues=[];let pushed=0,pulled=0;
 for(const [id,row] of Object.entries(data)){
  const remote=cloud.get(id);
  if(!row.dirty){
   if(remote){data[id]={project:remote,base:remote.rev,dirty:false};pulled++}
   else {row.missing=true;issues.push(row.project.name+': cloud project missing; local copy retained.')}
   persist(uid,data);continue;
  }
  if((remote?.rev??null)!==row.base){
   if(remote&&equal(remote,row.project)){data[id]={project:remote,base:remote.rev,dirty:false};persist(uid,data);continue;}
   issues.push(row.project.name+': both copies changed or cloud project deleted. Local changes retained.');continue;
  }
  if(row.base===null&&[...cloud.values()].some(p=>p.id!==id&&p.name.toLowerCase()===row.project.name.toLowerCase())){issues.push(row.project.name+': a cloud project with that name already exists; review both copies before publishing.');continue;}
  const next=copy(row.project);next.rev=row.base===null?0:row.base+1;
  try{onProgress('Sending '+next.name+'…');await api.write(uid,next,row.base);data[id]={project:next,base:next.rev,dirty:false};persist(uid,data);cloud.set(id,next);pushed++}
  catch(e){issues.push(next.name+': '+(e.message||e));}
 }
 for(const [id,p] of cloud)if(!data[id]){data[id]={project:p,base:p.rev,dirty:false};persist(uid,data);pulled++}
 return {pushed,pulled,issues};
}

export function hasCloudLink(uid,id){const row=load(uid)[id];return !!row&&row.base!==null&&!row.missing;}
