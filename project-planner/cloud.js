import {initializeApp} from 'https://www.gstatic.com/firebasejs/13.4.0/firebase-app.js';
import {getAuth,onAuthStateChanged,signInWithEmailAndPassword,signOut} from 'https://www.gstatic.com/firebasejs/13.4.0/firebase-auth.js';
import {getFirestore,collection,doc,onSnapshot,runTransaction,getDocsFromServer} from 'https://www.gstatic.com/firebasejs/13.4.0/firebase-firestore.js';
let auth,db;
export function start(config,changed){const a=initializeApp(config);auth=getAuth(a);db=getFirestore(a);onAuthStateChanged(auth,changed)}
export function login(email,password){return signInWithEmailAndPassword(auth,email,password)}
export function logout(){return signOut(auth)}
const ref=(uid,id)=>doc(db,'owners',uid,'projects',id);
export function listen(uid,changed,failed){return onSnapshot(collection(db,'owners',uid,'projects'),{includeMetadataChanges:true},s=>{if(s.metadata.fromCache)return;try{changed(s.docs.map(d=>{const x=JSON.parse(d.data().payload);if(x.id!==d.id||x.rev!==d.data().rev)throw Error('Invalid project record');return x}))}catch(e){failed(e)}},failed)}
export async function write(uid,p,expected){const r=ref(uid,p.id);return runTransaction(db,async t=>{const d=await t.get(r);if((d.exists()?d.data().rev:null)!==expected)throw Error('Project changed on another device. Reopen the record before saving.');t.set(r,{rev:p.rev,payload:JSON.stringify(p)})})}

// Delete only the exact revision shown to the owner at confirmation.
export async function remove(uid,id,expected){const r=ref(uid,id);return runTransaction(db,async t=>{const d=await t.get(r);if(!d.exists())return;if(d.data().rev!==expected)throw Error('Project changed on another device. Review the latest version and confirm deletion again.');t.delete(r)})}

export async function fetchProjects(uid){const s=await getDocsFromServer(collection(db,'owners',uid,'projects'));return s.docs.map(d=>{const p=JSON.parse(d.data().payload);if(p.id!==d.id||p.rev!==d.data().rev)throw Error('Invalid project record');return p});}

export async function recognizeInk(image){
 if(!auth?.currentUser)throw Error('Sign in before converting handwriting.');
 const {getFunctions,httpsCallable}=await import('https://www.gstatic.com/firebasejs/13.4.0/firebase-functions.js');
 const fn=httpsCallable(getFunctions(auth.app,'us-east1'),'recognizeTaskInk',{timeout:60000});
 const result=await fn({image});return result.data?.text||'';
}
