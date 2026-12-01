import { initializeApp } from "https://www.gstatic.com/firebasejs/11.10.0/firebase-app.js";
import { getAuth } from "https://www.gstatic.com/firebasejs/11.10.0/firebase-auth.js";
import { getFirestore } from "https://www.gstatic.com/firebasejs/11.10.0/firebase-firestore.js";
import { getStorage } from "https://www.gstatic.com/firebasejs/11.10.0/firebase-storage.js";
import { getFunctions } from "https://www.gstatic.com/firebasejs/11.10.0/firebase-functions.js";

const firebaseConfig = {
  apiKey: "AIzaSyDlVaAByUOGDdhx1119rVvz407RPwiqBL4",
  authDomain: "sb-epalengke.firebaseapp.com",
  projectId: "sb-epalengke",
  storageBucket: "sb-epalengke.firebasestorage.app",
  messagingSenderId: "282578908878",
  appId: "1:282578908878:web:c2093e889c4708c316c29f",
  measurementId: "G-PV04XG4RGQ"
};

export const app = initializeApp(firebaseConfig);
export const auth = getAuth(app);
export const db = getFirestore(app);
export const storage = getStorage(app);
export const functions = getFunctions(app);
