# 310 Doyle Gang video upload portal — activation checklist

The video portal at https://www.nicolaro.com/clips/ is deployed, but **intentionally inactive until secure private storage is configured**.

## Why Firebase

GitHub Pages hosts the web form but cannot store large private family video files or perform secure owner-only downloads. Use a dedicated Firebase project with Cloud Storage, Cloud Firestore, and Firebase Authentication. **Storage may require upgrading to the Blaze billing plan. Set budget alerts and usage monitoring before launch.** Anonymous users can otherwise abuse a public upload endpoint.

## Setup

1. Create a **dedicated** Firebase project (avoid using production app projects). Enable Authentication: **Anonymous** for family submissions and **Google** for owner access. Add both `nicolaro.com` and `www.nicolaro.com` to Authentication authorized domains.
2. Create Firestore (production mode), Cloud Storage bucket, and register a web app. Copy the Firebase web app configuration into `firebase-config.js` and change the exported `firebaseConfig` from `null` to your object.
3. Sign into Firebase Authentication using your owner Google account and locate its UID in **Authentication → Users**. Temporarily you can authenticate via a small local test or use Firebase Console's Auth user list once you've signed in. Put that exact UID into `ownerUid` in `firebase-config.js` and into the **two** security rules files. Use UID, not an email string.
4. In Firebase Console, paste the contents of `firestore.rules` in **Firestore Database → Rules** and publish. Likewise paste `storage.rules` in **Storage → Rules** and publish. **Do not enable uploads with permissive test rules.** These rule examples should be tested in the Emulator Suite or Rules Playground first.
5. For owner download using `getBlob`, set bucket CORS for the site's two origins using `cors.json` and the Google Cloud CLI (example `gcloud storage buckets update gs://YOUR_BUCKET --cors-file=cors.json`). The correct bucket name comes from your Firebase config.
6. Deploy the `firebase-config.js` update on GitHub Pages. Check the actual website in a private tab, upload a small test MOV/MP4 as a visitor, then sign in as the owner and download it. Confirm it shows **Download recorded** on refresh.
7. Enable App Check (e.g., reCAPTCHA Enterprise for web), monitor storage and bandwidth costs, and consider invitations or rate limiting to prevent bots uploading large files. Current security rules cap individual files at 300 MiB but do **not** bound the number of submissions or files.

## Behavior

- Family members type a name, select scene 1–14, choose any number of video clips, use ↑ / ↓ to reorder, and submit them sequentially with progress.
- The site records scene, name, clip filenames, sequence numbers, size, and upload timestamp.
- Owner signs in with the designated Google identity; only that UID can list all family submissions and download them.
- Downloaded marker is updated **after the authenticated browser has fetched the file and initiated saving**, not after verifying the file exists in Finder/Downloads.
- These are public GitHub Pages HTML/JS files; no Firebase secrets or service account credentials should be put in them.
- Current prototype does not include recovering a failed partial upload or rearranging clips after pressing Submit. Families should finalize the order first.
- Videos are private in Firebase Security Rules; never commit them into the public GitHub repository.

## Security and operational cautions

* Firebase anonymous authentication makes signup easy but does not prevent determined bots. Turn on App Check and set budget alerts before opening uploads.
* Google sign-in through Firebase popup can be restricted by some browsers. If needed, use a redirect flow and test iPhone Safari.
* Some browsers block file downloads after long asynchronous operations. Download button uses `getBlob`; allow downloads and CORS as configured.
* Avoid adding participants' personal or private video data to GitHub.
