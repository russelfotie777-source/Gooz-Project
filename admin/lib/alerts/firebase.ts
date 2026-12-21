// Firebase Web app config (project "shopitechmessage"), the same one the
// shop uses — see frontend/lib/firebase/config.ts. Not a secret: it's
// exposed in any client bundle that talks to Firebase. Duplicated in
// public/firebase-messaging-sw.js (static, can't import this).
export const firebaseConfig = {
  apiKey: "AIzaSyCYmmBzE0Ao8pmRkA5MWrEMl9KjXf9WmmM",
  authDomain: "shopitechmessage.firebaseapp.com",
  projectId: "shopitechmessage",
  storageBucket: "shopitechmessage.firebasestorage.app",
  messagingSenderId: "590203958596",
  appId: "1:590203958596:web:0c369225620c9f1d0cd311",
};

// Web Push certificate public key (Firebase Console > Cloud Messaging).
export const FIREBASE_VAPID_KEY =
  "BG3SDHxwS4APJsOc3222nRghlUBj868iMMAQrLsweLLnL-y2YNob89nehI5pA-Sq6xD1IowbSGrexk-XdCTJaRg";
