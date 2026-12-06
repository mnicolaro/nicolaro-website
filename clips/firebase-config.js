// Firebase web configuration for DoyleGangChristmas2026.
// This is public client configuration, not a service-account key.
// Access to private family videos is enforced by Firebase security rules.
export const firebaseConfig = {
  apiKey: "AIzaSyDKw54BL33fyp0urCCJ4JWzn4q_HIFP3wI",
  authDomain: "doylegangchristmas2026.firebaseapp.com",
  projectId: "doylegangchristmas2026",
  storageBucket: "doylegangchristmas2026.firebasestorage.app",
  messagingSenderId: "549916599411",
  appId: "1:549916599411:web:ea13f34915009ef5bff606"
};

// Until the owner Google account is registered, video uploads remain disabled.
// This UID must match the secure Firestore and Storage rules.
export const ownerUid = "eiSGl8yBhFZiyArQ3ZTmVv8Ab8C2";

// Public reCAPTCHA Enterprise site key, registered with Firebase App Check.
export const appCheckSiteKey = "6Lf_XUAuAAAAAHouv3ksbvrJkg0wZp36CUbFnUMc";

// Google Apps Script /exec URL for free owner upload-email alerts.
// Reuses the existing Christmas RSVP / script-download deployment.
export const uploadNotificationUrl = "https://script.google.com/macros/s/AKfycbx4KhMeanpM5ycrFAsWa2eGNjVFX5SBm0k17e-iuSHe2Sd5azSZ2G5VWx7l5K_TUjBc/exec";
