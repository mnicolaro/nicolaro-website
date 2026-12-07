/**
 * 310 Doyle Gang Family Christmas — complete Google Apps Script.
 * Replace your existing script with this complete file and deploy a NEW VERSION
 * of the SAME existing web app (preserving its deployment URL).
 *
 * RSVP, Full Script Downloads, Individual Scene Downloads, Video Upload Emails.
 */
const SPREADSHEET_ID = "1pHBKdMRKl0i1kS5xK_CqE2-u0IK_Sw7ahkWF5rfE0OE";
const NOTIFY_EMAIL = "mike@nicolaro.com";
const SHEET_NAME = "RSVP Responses";
const OWNER_PORTAL = "https://www.nicolaro.com/clips/";
const PDF_URL = "https://www.nicolaro.com/310-Doyle-Gang-Christmas-Trail.pdf";
const HEADERS = [
  "Submitted At","Household","Primary Contact","Email","Phone",
  "Participating","Number of Participants","Babies, Pets or Special Consideration","Comments"
];

function setupSheet() {
  const book = SpreadsheetApp.openById(SPREADSHEET_ID);
  let sheet = book.getSheetByName(SHEET_NAME);
  if (!sheet) sheet = book.insertSheet(SHEET_NAME);
  if (sheet.getLastRow() === 0) {
    sheet.appendRow(HEADERS);
    sheet.setFrozenRows(1);
    sheet.getRange(1,1,1,HEADERS.length).setFontWeight("bold");
  }
}

function doGet() {
  return ContentService.createTextOutput("310 Doyle Gang Christmas service is running.");
}

function doPost(e) {
  if (!e || !e.parameter) return ContentService.createTextOutput("Invalid request.");
  const p = e.parameter;
  if (p.purpose === "script_download") return recordScriptDownload_(p);
  if (p.purpose === "scene_download") return recordSceneDownload_(p);
  if (p.purpose === "clip_upload_notice") return recordClipUploadNotice_(p);
  return recordRSVP_(p);
}

function clean_(value,max) {
  return String(value || "").trim().slice(0,max || 500);
}
function safeCell_(value,max) {
  const s = clean_(value,max || 2500);
  return /^[=+\\-@\\t\\r]/.test(s) ? "'" + s : s;
}
function isSpam_(p) {
  return String(p.company_website || "").trim() !== "";
}

function recordRSVP_(p) {
  if (isSpam_(p)) return ContentService.createTextOutput("RSVP received successfully.");
  const household = clean_(p.family,100);
  const contact = clean_(p.contact,100);
  const email = clean_(p.email,150);
  const participating = clean_(p.participation,10);
  const yes = participating === "Yes";
  const count = yes ? Number(p.count) : 0;
  if (!household || !contact || !/^[^\\s@]+@[^\\s@]+\\.[^\\s@]+$/.test(email)
    || !["Yes","No"].includes(participating)
    || (yes && (!Number.isInteger(count) || count < 1 || count > 100))) {
    return ContentService.createTextOutput("Invalid RSVP. Please check the required fields.");
  }
  const row = [
    new Date(),safeCell_(household),safeCell_(contact),safeCell_(email),
    safeCell_(p.phone),participating,count,safeCell_(p.notes),safeCell_(p.comments)
  ];
  const lock = LockService.getScriptLock();
  lock.waitLock(10000);
  try {
    setupSheet();
    SpreadsheetApp.openById(SPREADSHEET_ID).getSheetByName(SHEET_NAME).appendRow(row);
  } finally { lock.releaseLock(); }
  MailApp.sendEmail({
    to:NOTIFY_EMAIL,
    subject:"Christmas RSVP: "+household+" ("+participating+")",
    body:HEADERS.map((h,i)=>h+": "+row[i]).join("\n")
  });
  return ContentService.createTextOutput("RSVP received successfully.");
}

function recordScriptDownload_(p) {
  if (isSpam_(p)) return ContentService.createTextOutput("Request received.");
  const name = clean_(p.download_name,100).replace(/\\s+/g," ");
  if (name.length < 2) return ContentService.createTextOutput("Please enter your name.");
  const lock = LockService.getScriptLock();
  lock.waitLock(10000);
  try {
    const book = SpreadsheetApp.openById(SPREADSHEET_ID);
    let sheet = book.getSheetByName("Script Downloads");
    if (!sheet) {
      sheet = book.insertSheet("Script Downloads");
      sheet.appendRow(["Requested At","Name"]);
      sheet.setFrozenRows(1);
    }
    sheet.appendRow([new Date(),safeCell_(name,100)]);
  } finally { lock.releaseLock(); }

  return HtmlService.createHtmlOutput(
    '<div style="font-family:Georgia,serif;text-align:center;padding:40px;background:#fff2d6">'+
    '<h2>Howdy, Partner!</h2><p>Your name has been recorded.</p>'+
    '<p><a href="'+PDF_URL+'" target="_blank" rel="noopener" style="font-size:20px">'+
    'Open the Complete Christmas Script (PDF)</a></p></div>'
  ).setTitle("310 Doyle Gang Christmas Script");
}

/**
 * Individual scene PDF downloads:
 * Writes into "Scene Downloads" (not the RSVP or "Script Downloads" sheets).
 * Recording is requested via a hidden form after the PDF is prepared.
 */
function recordSceneDownload_(p) {
  if (isSpam_(p)) return ContentService.createTextOutput("ignored");
  const first = clean_(p.first_name,60).replace(/\\s+/g," ");
  const last = clean_(p.last_name,60).replace(/\\s+/g," ");
  const scene = Number(p.scene);
  const title = clean_(p.scene_title,180).replace(/[\\r\\n\\t]/g," ");
  if (!first || !last || !Number.isInteger(scene) || scene < 1 || scene > 14) {
    return ContentService.createTextOutput("invalid");
  }
  const lock = LockService.getScriptLock();
  lock.waitLock(10000);
  try {
    const book = SpreadsheetApp.openById(SPREADSHEET_ID);
    let sheet = book.getSheetByName("Scene Downloads");
    if (!sheet) {
      sheet = book.insertSheet("Scene Downloads");
      sheet.appendRow(["Downloaded At","First Name","Last Name","Scene Number","Scene Title"]);
      sheet.setFrozenRows(1);
      sheet.getRange(1,1,1,5).setFontWeight("bold");
    }
    sheet.appendRow([
      new Date(),safeCell_(first,60),safeCell_(last,60),scene,safeCell_(title,180)
    ]);
  } finally { lock.releaseLock(); }
  return ContentService.createTextOutput("Scene download recorded.");
}

function recordClipUploadNotice_(p) {
  if (isSpam_(p)) return ContentService.createTextOutput("ignored");
  const name = clean_(p.actor_name,100).replace(/[\\r\\n\\t]+/g," ");
  const scene = Number(p.scene);
  const clipCount = Number(p.clip_count);
  const submissionId = clean_(p.submission_id,80);
  if (name.length < 2 || !Number.isInteger(scene) || scene < 1 || scene > 14
    || !Number.isInteger(clipCount) || clipCount < 1 || clipCount > 100
    || !/^[A-Za-z0-9]{12,80}$/.test(submissionId)) {
    return ContentService.createTextOutput("invalid");
  }
  const lock = LockService.getScriptLock();
  lock.waitLock(10000);
  try {
    const cache = CacheService.getScriptCache();
    const key = "clip_notice_" + submissionId;
    if (cache.get(key)) return ContentService.createTextOutput("duplicate");
    MailApp.sendEmail({
      to:NOTIFY_EMAIL,
      subject:"310 Doyle Gang: New Video Upload — Scene "+scene,
      body:"A new Christmas video submission has been reported.\n\n"+
        "Actor / Family: "+name+"\n"+
        "Scene: "+scene+"\n"+
        "Number of clips: "+clipCount+"\n"+
        "Submission ID: "+submissionId+"\n\n"+
        "Open your Owner's Download Desk:\n"+OWNER_PORTAL+"\n\n"+
        "Please check the portal to verify the uploaded files."
    });
    cache.put(key,"sent",21600);
    return ContentService.createTextOutput("sent");
  } finally { lock.releaseLock(); }
}
