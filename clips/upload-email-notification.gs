/**
 * 310 Doyle Gang upload-email notifications — no paid SMS provider.
 * Deploy as a NEW Google Apps Script web app (do not replace the existing
 * RSVP/script-download script). Execute as: Me. Access: Anyone.
 * Use the deployed /exec URL as uploadNotificationUrl in clips/firebase-config.js.
 *
 * NOTE: Public web apps can be called by people other than your video portal.
 * This script limits repeated requests, but these notifications are not
 * independently authenticated proof of a completed Firebase upload.
 */
const DESTINATION_EMAIL = 'mike@nicolaro.com';
const OWNER_PORTAL = 'https://www.nicolaro.com/clips/';
const MAX_NOTIFICATIONS_PER_HOUR = 30;

function doPost(e) {
  try {
    const p = (e && e.parameter) || {};
    if (p.purpose !== 'clip_upload_notice' || p.company_website) return reply_('ignored');
    const name = String(p.actor_name || '').trim().slice(0,100);
    const scene = Number(p.scene);
    const clips = Number(p.clip_count);
    const id = String(p.submission_id || '').trim();
    if (name.length < 2 || !Number.isInteger(scene) || scene < 1 || scene > 14
      || !Number.isInteger(clips) || clips < 1 || clips > 100
      || !/^[A-Za-z0-9]{12,80}$/.test(id)) return reply_('invalid');

    const lock = LockService.getScriptLock();
    lock.waitLock(5000);
    try {
      const cache = CacheService.getScriptCache();
      const dedupeKey = 'sent_' + id;
      if (cache.get(dedupeKey)) return reply_('duplicate');
      const hourKey = 'hour_' + Utilities.formatDate(new Date(), 'UTC', 'yyyyMMddHH');
      const used = Number(cache.get(hourKey) || 0);
      if (used >= MAX_NOTIFICATIONS_PER_HOUR) return reply_('rate_limited');
      // Mark before sending so parallel requests cannot flood the inbox.
      cache.put(dedupeKey, '1', 21600);
      cache.put(hourKey, String(used + 1), 3600);
    } finally { lock.releaseLock(); }

    const safeName = name.replace(/[\r\n\t]+/g, ' ').replace(/[<>]/g, '');
    MailApp.sendEmail({
      to: DESTINATION_EMAIL,
      subject: '310 Doyle Gang: New scene recording — Scene ' + scene,
      body: 'A new video submission was reported by the Christmas upload portal.\n\n'
        + 'Actor / family: ' + safeName + '\n'
        + 'Scene: ' + scene + '\n'
        + 'Number of clips: ' + clips + '\n'
        + 'Submission ID: ' + id + '\n\n'
        + 'Open your Owner\'s Download Desk: ' + OWNER_PORTAL + '\n\n'
        + 'This is a website-generated notification. Check the owner portal '
        + 'to verify the actual files were uploaded.'
    });
    return reply_('ok');
  } catch (error) {
    console.error('Upload notice failed:', error);
    return reply_('error');
  }
}
function reply_(value) {
  return ContentService.createTextOutput(value).setMimeType(ContentService.MimeType.TEXT);
}
