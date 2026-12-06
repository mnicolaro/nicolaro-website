import { firebaseConfig, ownerUid, appCheckSiteKey, uploadNotificationUrl } from "./firebase-config.js?v=original-appscript-20261206";
const el = id => document.getElementById(id);
const names = [
"Ride Out with the 310 Doyle Gang","The Stagecoach Breakdown","High Noon at the Espresso Saloon",
"The Great Reindeer Rustle","The Best Man’s Campfire Toast","The Telegraph of Doom (Airport Delays)",
"The Customs & Passport Check","Border Patrol & Lost Luggage","The Olive Oil & Vino Saloon",
"The Watering Hole Mirage","Tuxedos in the Swimming Hole","The Midnight Sleigh Fix",
"The Final Ambush (Gift Wrap Chaos)","Christmas Eve with the 310 Doyle Gang"];
names.forEach((name, i) => { const opt=document.createElement("option"); opt.value=String(i+1); opt.textContent=`Scene ${i+1} — ${name}`; el("scene-select").append(opt); });
let selected=[], busy=false;
const status=(message,error=false)=>{el("status").textContent=message;el("status").className=error?"status-error":"status-ok";};
const size=n=>n<1024*1024?`${Math.round(n/1024)} KB`:`${(n/1024/1024).toFixed(1)} MB`;
function render(){
  const list=el("clip-list");list.replaceChildren();el("clip-count").textContent=`(${selected.length})`;
  selected.forEach((clip,i)=>{
    const card=document.createElement("div");card.className="file-card";
    const video=document.createElement("video");video.muted=true;video.playsInline=true;video.preload="metadata";video.src=clip.preview;video.title="Preview "+clip.file.name;video.controls=true;
    const info=document.createElement("div");const name=document.createElement("div");name.className="name";name.textContent=`${i+1}. ${clip.file.name}`;
    const small=document.createElement("small");small.textContent=size(clip.file.size);info.append(name,small);
    const actions=document.createElement("div");actions.className="actions";
    [["↑","Move earlier",()=>move(i,-1)],["↓","Move later",()=>move(i,1)],["Remove","Remove clip",()=>remove(i)]].forEach(([label,title,action],j)=>{
      const b=document.createElement("button");b.type="button";b.className="secondary";b.textContent=label;b.title=title;b.disabled=busy||(j===0&&i===0)||(j===1&&i===selected.length-1);b.addEventListener("click",action);actions.append(b);
    });
    card.append(video,info,actions);list.append(card);
  });
}
function move(i,delta){const next=i+delta;if(next<0||next>=selected.length||busy)return;[selected[i],selected[next]]=[selected[next],selected[i]];render();}
function remove(i){if(busy)return;URL.revokeObjectURL(selected[i].preview);selected.splice(i,1);render();}
el("video-files").addEventListener("change",event=>{
  if(busy)return;
  for(const file of event.target.files){
    if(!file.type.startsWith("video/")&&!/\.(mov|mp4|m4v)$/i.test(file.name)){status(`Skipped unsupported file: ${file.name}`,true);continue;}
    if(file.size>300*1024*1024){status(`Clip is over the 300 MB per-file limit: ${file.name}`,true);continue;}
    selected.push({file,preview:URL.createObjectURL(file)});
  }
  event.target.value="";render();
});
render();
const backendReady=!!(firebaseConfig && firebaseConfig.apiKey && firebaseConfig.projectId && firebaseConfig.storageBucket);
const ownerReady=!!(ownerUid && !ownerUid.includes("REPLACE"));
// Family uploading enabled after controlled owner tests and App Check verification.
// Firebase Storage and Firestore rules remain the source of access control.
const uploadsEnabled=true;
const configured=backendReady && ownerReady;
const isOwnerSignedIn=()=>!!(auth && auth.currentUser && auth.currentUser.uid===ownerUid);
function syncUploadAccess(){
  el("send").disabled=!configured || busy;
  if(configured){
    el("setup-notice").textContent="🎬 The 310 Doyle Gang editing room is open! Enter your name, choose your scene, arrange your clips in order, and submit them. No Google sign-in is needed for actors.";
  }
}
let auth,db,storage,api,store,fs,liveUser=null;
if(backendReady){
  try {
    [api,fs,store]=await Promise.all([
      import("https://www.gstatic.com/firebasejs/12.6.0/firebase-app.js"),
      import("https://www.gstatic.com/firebasejs/12.6.0/firebase-firestore.js"),
      import("https://www.gstatic.com/firebasejs/12.6.0/firebase-storage.js")
    ]);
    const authApi=await import("https://www.gstatic.com/firebasejs/12.6.0/firebase-auth.js");
    const application=api.initializeApp(firebaseConfig);
    // Initialize App Check before connecting Firestore or Storage.
    // Enforcement remains OFF in Firebase until metrics and real visitors are tested.
    if(appCheckSiteKey){
      const appCheckApi=await import("https://www.gstatic.com/firebasejs/12.6.0/firebase-app-check.js");
      appCheckApi.initializeAppCheck(application,{
        provider:new appCheckApi.ReCaptchaEnterpriseProvider(appCheckSiteKey),
        isTokenAutoRefreshEnabled:true
      });
    }
    auth=authApi.getAuth(application);db=fs.getFirestore(application);storage=store.getStorage(application);
    if(configured && uploadsEnabled){
      el("setup-notice").textContent="Private clip storage is connected. Complete your information, arrange your clips and submit.";
    } else if(ownerReady) {
      el("setup-notice").textContent="Family uploads are paused. Sign in as the owner below to run a controlled test with a small video.";
    } else {
      el("setup-notice").textContent="Firebase is connected. Uploads stay closed until the owner's account and private security rules are configured. Please keep your recordings safe.";
      el("owner-login").textContent="Register owner Google sign-in";
    }
    authApi.onAuthStateChanged(auth,user=>{
      liveUser=user;
      syncUploadAccess();
      if(user?.uid===ownerUid && configured) {
        el("owner-login").textContent="Owner signed in ✓";
        ownerView();
      } else {
        el("owner-login").textContent="Owner sign-in";
        if(user) {
          el("owner-tools").classList.remove("hidden");
          el("owner-status").textContent="A Google account is signed in, but its Firebase UID does not match the registered owner. Please use the same account you used for owner registration.";
        }
      }
    });
    el("owner-login").addEventListener("click",async()=>{
      try{
        const result=await authApi.signInWithPopup(auth,new authApi.GoogleAuthProvider());
        if(!ownerReady){
          el("owner-tools").classList.remove("hidden");
          el("owner-refresh").disabled=true;
          const output=el("owner-status");
          output.textContent="Owner registration complete. Firebase UID for this signed-in Google account: "+result.user.uid+". Copy this UID to configure the owner-only security rules. No family videos are accessible yet.";
          return;
        }
        if(result.user.uid!==ownerUid){
          el("owner-tools").classList.remove("hidden");
          el("owner-status").textContent="This Google account is not the designated owner. No video submissions are accessible.";
          return;
        }
        syncUploadAccess();
        if(configured) await ownerView();
        else { el("owner-tools").classList.remove("hidden"); el("owner-refresh").disabled=true; el("owner-status").textContent="Owner account verified. We are finishing the secure storage setup before opening downloads."; }
      }catch(e){
        el("owner-status").textContent="Unable to sign in: "+e.message;
        el("owner-tools").classList.remove("hidden");
      }
    });
    el("owner-logout").addEventListener("click",async()=>{
      await authApi.signOut(auth);
      el("owner-tools").classList.add("hidden");
    });
  }catch(error){
    el("setup-notice").textContent="Upload service unavailable. Please try again later.";
    status(error.message,true);
    el("owner-login").disabled=true;
  }
} else {
  el("setup-notice").textContent="Private video storage is not connected yet. You can select and arrange your clips, but submissions are not open.";
  el("owner-login").disabled=true;
}
el("upload-form").addEventListener("submit",async(event)=>{
  event.preventDefault();
  if(!configured||!uploadsEnabled||busy){
    status("Video uploads are currently unavailable.",true);return;
  }
  const name=el("actor-name").value.trim(),scene=Number(el("scene-select").value);
  if(name.length<2||!Number.isInteger(scene)||scene<1||scene>14||!selected.length){status("Enter your name, scene number and at least one clip.",true);return;}
  busy=true;el("send").disabled=true;el("progress").classList.remove("hidden");render();
  try {
    const authApi=await import("https://www.gstatic.com/firebasejs/12.6.0/firebase-auth.js");
    if(!auth.currentUser && uploadsEnabled)await authApi.signInAnonymously(auth);
    if(!auth.currentUser)throw Error("Could not establish a secure upload session.");
    const uid=auth.currentUser.uid;
    const submissionRef=fs.doc(fs.collection(db,"submissions"));
    await fs.setDoc(submissionRef,{uploaderUid:uid,name,scene,clipCount:selected.length,createdAt:fs.serverTimestamp()});
    for(let i=0;i<selected.length;i++){
      const entry=selected[i],clipRef=fs.doc(fs.collection(submissionRef,"clips"));
      const path=`submissions/${uid}/${submissionRef.id}/${clipRef.id}`;
      const fileType=entry.file.type.startsWith("video/")?entry.file.type:(/\.mov$/i.test(entry.file.name)?"video/quicktime":"video/mp4");
      status(`Uploading clip ${i+1} of ${selected.length}: ${entry.file.name}`);
      const task=store.uploadBytesResumable(store.ref(storage,path),entry.file,{contentType:fileType,customMetadata:{fileName:entry.file.name}});
      await new Promise((resolve,reject)=>task.on("state_changed",snap=>{
        el("progress").value=Math.round(((i+(snap.bytesTransferred/snap.totalBytes))/selected.length)*100);
      },reject,resolve));
      await fs.setDoc(clipRef,{name:entry.file.name,order:i+1,size:entry.file.size,path,createdAt:fs.serverTimestamp(),downloadedAt:null});
    }
    // Only notify after all video objects AND their Firestore clip records exist.
    // Email is best-effort and never changes the success state of the upload.
    sendEmailNotice({
      name,scene,clipCount:selected.length,submissionId:submissionRef.id
    });
    status(`Success! All ${selected.length} clips have been submitted in your chosen order. Thank you, ${name}!`);
    selected.forEach(x=>URL.revokeObjectURL(x.preview));selected=[];render();el("video-files").value="";el("progress").value=100;
  }catch(error){status("Upload did not finish. "+error.message+" Please contact the organizer before trying again to prevent duplicate clips.",true);}
  finally{busy=false;syncUploadAccess();render();}
});

// This form intentionally doesn't claim delivery: Apps Script is cross-origin.
// The owner can trigger a harmless diagnostic without uploading a new video.
function sendEmailNotice({name,scene,clipCount,submissionId}){
  if(!uploadNotificationUrl || !/^https:\/\/script\.google\.com\/macros\/s\//.test(uploadNotificationUrl))return false;
  const frame=document.createElement("iframe");
  frame.name="doyle-email-"+submissionId;
  frame.title="Upload email notification response";
  frame.style.display="none";
  const form=document.createElement("form");
  form.action=uploadNotificationUrl;
  form.method="POST";
  form.target=frame.name;
  form.style.display="none";
  const fields={
    purpose:"clip_upload_notice",
    actor_name:name,
    scene:String(scene),
    clip_count:String(clipCount),
    submission_id:submissionId,
    company_website:""
  };
  for(const [key,value] of Object.entries(fields)){
    const input=document.createElement("input");
    input.type="hidden";
    input.name=key;
    input.value=value;
    form.append(input);
  }
  document.body.append(frame,form);
  form.submit();
  setTimeout(()=>{form.remove();frame.remove();},120000);
  return true;
}
el("owner-email-test").addEventListener("click",()=>{
  if(auth?.currentUser?.uid!==ownerUid){
    el("owner-status").textContent="Sign in as the owner to test email notifications.";
    return;
  }
  const diagnosticId="EmailTest"+Date.now();
  const sent=sendEmailNotice({name:"Owner Email Test",scene:1,clipCount:1,submissionId:diagnosticId});
  el("owner-status").textContent=sent
    ?"Test email request submitted to Google Apps Script. Check mike@nicolaro.com and Apps Script → Executions; this does not confirm delivery."
    :"Email notifications are not configured. Refresh the website and retry.";
});
async function ownerView(){
  if(!auth.currentUser||auth.currentUser.uid!==ownerUid)return;
  el("owner-tools").classList.remove("hidden");el("owner-status").textContent="Loading family submissions…";
  await refreshOwner();
}
el("owner-refresh").addEventListener("click",refreshOwner);
async function refreshOwner(){
  if(!configured||auth.currentUser?.uid!==ownerUid)return;
  const target=el("submissions");target.replaceChildren();
  try {
    const subs=await fs.getDocs(fs.query(fs.collection(db,"submissions"),fs.orderBy("createdAt","desc")));
    if(subs.empty){el("owner-status").textContent="No submissions yet.";return;}
    let clipsTotal=0,downloaded=0;
    for(const submissionDoc of subs.docs){
      const data=submissionDoc.data(),files=await fs.getDocs(fs.query(fs.collection(submissionDoc.ref,"clips"),fs.orderBy("order")));
      const box=document.createElement("article");box.className="owner-row";
      const title=document.createElement("h3");title.textContent=`Scene ${data.scene} — ${data.name}`;box.append(title);
      // Explicit, owner-only destructive action. Deletes Storage objects first,
      // then clip records, and finally the parent submission record.
      const deleteButton=document.createElement("button");
      deleteButton.type="button";
      deleteButton.className="secondary delete-submission";
      deleteButton.textContent="Delete submission";
      deleteButton.title="Permanently remove this submission and all of its uploaded videos";
      deleteButton.addEventListener("click",async()=>{
        if(!auth.currentUser || auth.currentUser.uid!==ownerUid)return;
        const confirmation=window.prompt(
          `Permanently delete Scene ${data.scene} — ${data.name} and all ${files.size} clip(s)? This cannot be undone. Type DELETE to confirm:`
        );
        if(confirmation!=="DELETE")return;
        deleteButton.disabled=true;
        deleteButton.textContent="Deleting…";
        deleteError.textContent="";
        let deleted=0,step="starting deletion";
        try{
          for(const clip of files.docs){
            const item=clip.data();
            if(item.path){
              step="deleting video from Storage";
              try{
                await store.deleteObject(store.ref(storage,item.path));
              }catch(error){
                // Storage may already have been cleaned manually. In that
                // case we can safely remove the stale Firestore metadata.
                if(error.code!=="storage/object-not-found")throw error;
              }
            }
            step="deleting clip record from Firestore";
            await fs.deleteDoc(clip.ref);
            deleted++;
            el("owner-status").textContent=`Deleting ${deleted} of ${files.size} clips from ${data.name}…`;
          }
          step="deleting submission record from Firestore";
          await fs.deleteDoc(submissionDoc.ref);
          el("owner-status").textContent=`Submission for ${data.name} deleted from Storage and Firestore.`;
          await refreshOwner();
        }catch(error){
          deleteButton.disabled=false;
          deleteButton.textContent="Retry deletion";
          const message=`Deletion failed while ${step}. Error: ${error.code||"unknown"} — ${error.message}. ${deleted} of ${files.size} clip records deleted.`;
          deleteError.textContent=message;
          el("owner-status").textContent=message;
        }
      });
      const deleteError=document.createElement("p");
      deleteError.className="delete-error";
      deleteError.setAttribute("role","alert");
      box.append(deleteButton,deleteError);
      for(const clip of files.docs){
        clipsTotal++;const item=clip.data();if(item.downloadedAt)downloaded++;
        const row=document.createElement("div");row.className="owner-file";
        const details=document.createElement("div"),label=document.createElement("strong");label.textContent=`${item.order}. ${item.name}`;
        const state=document.createElement("small");state.className=item.downloadedAt?"downloaded":"pending";state.textContent=item.downloadedAt?"✓ Download recorded":"○ Not downloaded";
        details.append(label,state);
        const button=document.createElement("button");button.type="button";button.className="secondary";button.textContent=item.downloadedAt?"Download again":"Download clip";
        button.addEventListener("click",async()=>{
          if(button.disabled)return;
          button.disabled=true;
          button.textContent="Downloading clip…";
          el("owner-status").textContent="Retrieving the video from private Firebase Storage. The download has not been marked as completed.";
          try{
            // Keep the file private: fetch using Firebase Authentication and Storage Rules.
            // Direct browser reads require bucket CORS for https://www.nicolaro.com.
            const downloadTask=store.getBlob(store.ref(storage,item.path));
            let timer;
            const deadline=new Promise((_,reject)=>{
              timer=setTimeout(()=>reject(new Error("The download request timed out. The Storage bucket may need its CORS policy configured for www.nicolaro.com.")),90000);
            });
            let blob;
            try { blob=await Promise.race([downloadTask,deadline]); }
            finally { clearTimeout(timer); }
            const url=URL.createObjectURL(blob);
            const anchor=document.createElement("a");
            anchor.href=url;
            anchor.download=`Scene-${data.scene}-${String(item.order).padStart(2,"0")}-${item.name.replace(/[^a-zA-Z0-9._-]/g,"_")}`;
            document.body.append(anchor);anchor.click();anchor.remove();
            setTimeout(()=>URL.revokeObjectURL(url),60000);
            // This marks browser-initiated saving, not a verified Finder/Downloads file.
            if(!item.downloadedAt)await fs.updateDoc(clip.ref,{downloadedAt:fs.serverTimestamp()});
            state.textContent="✓ Download recorded";
            state.className="downloaded";
            button.textContent="Download again";
            el("owner-status").textContent="The browser started saving the video. Check your Downloads folder.";
          }catch(e){
            button.textContent="Retry download";
            el("owner-status").textContent="Download failed: "+e.message+" The clip remains stored privately in Firebase; it has not been marked downloaded.";
          }finally{button.disabled=false;}
        });
        row.append(details,button);box.append(row);
      }
      target.append(box);
    }
    el("owner-status").textContent=`${subs.size} submission(s) · ${clipsTotal} clips · ${downloaded} downloads previously recorded. Download status means the browser initiated a save, not verification that the file was saved to disk.`;
  }catch(error){el("owner-status").textContent="Unable to display submissions: "+error.message;}
}
