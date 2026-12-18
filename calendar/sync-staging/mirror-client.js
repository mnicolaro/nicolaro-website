import {initializeApp} from 'https://www.gstatic.com/firebasejs/13.4.0/firebase-app.js';
import {getAuth,onAuthStateChanged,signInWithEmailAndPassword,signOut} from 'https://www.gstatic.com/firebasejs/13.4.0/firebase-auth.js';
import {getFirestore,doc,onSnapshot,getDocFromServer} from 'https://www.gstatic.com/firebasejs/13.4.0/firebase-firestore.js';
const app=initializeApp({"apiKey":"AIzaSyAPJssoRY1fCUAIFZ5h69_oCAWqMDJSy4A","authDomain":"nicolaro-calendar.firebaseapp.com","projectId":"nicolaro-calendar","storageBucket":"nicolaro-calendar.firebasestorage.app","messagingSenderId":"1030339446835","appId":"1:1030339446835:web:abb1107daeb1b712843b46"}),auth=getAuth(app),db=getFirestore(app),owner="jhbA18GAZdY5dkGduOsaXcxWDJq1";
const $=id=>document.getElementById(id);
const view=window.BoardMirrorView, model=window.BoardMirrorModel;
const ref=doc(db,'calendarMirrors',owner,'snapshots','current');
let cancel=null,generation=0,shown=false;
function reset(){view.clear();shown=false;$('mirrorMain').hidden=true;$('syncGate').hidden=false;}
function gate(message){$('syncMessage').textContent=message;}
function open(){ $('syncGate').hidden=true;$('mirrorMain').hidden=false;shown=true; }
function render(s){if(!s.exists()){reset();gate('Signed in. Waiting for the first board snapshot. Start the Mac sync bridge, then this page will update automatically.');return;}
 const x=s.data(),b=model.validate(JSON.parse(x.payload));view.apply(b);open();const date=x.updatedAt?.toDate();$('syncStatus').textContent='Board → web · read-only · '+(date?'Last changed '+date.toLocaleString():'Snapshot loaded');}
function error(e){reset();gate('Unable to read the private calendar. Check Firestore rules and connection. ('+(e.code||'sync error')+')');}
onAuthStateChanged(auth,user=>{const rev=++generation;if(cancel)cancel();cancel=null;reset();$('syncLogin').hidden=!!user;$('gateLogout').hidden=!user;
 if(!user){gate('Sign in to view your calendar.');return}
 if(user.uid!==owner){gate('This account is not authorized.');return}
 gate('Signed in. Connecting to your private calendar…');
 cancel=onSnapshot(ref,{includeMetadataChanges:true},s=>{if(rev!==generation)return;if(s.metadata.fromCache){if(shown)$('syncStatus').textContent='Offline · showing last received snapshot';return;}try{render(s)}catch(e){error(e)}},e=>{if(rev===generation)error(e)});
});
$('syncLogin').onsubmit=async e=>{e.preventDefault();gate('Signing in…');try{await signInWithEmailAndPassword(auth,$('syncEmail').value.trim(),$('syncPassword').value);$('syncPassword').value=''}catch(e){gate('Sign-in failed. Check your email and password.');}};
$('syncLogout').onclick=$('gateLogout').onclick=()=>{signOut(auth).catch(()=>gate('Sign-out failed; try again.'));};
$('syncRefresh').onclick=async()=>{if(auth.currentUser?.uid!==owner)return;const rev=generation;try{const s=await getDocFromServer(ref);if(rev===generation)render(s)}catch(e){if(rev===generation)error(e)}};
