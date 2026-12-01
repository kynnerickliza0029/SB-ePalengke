# Firebase setup

The browser app is configured for the existing Firebase project, but Firebase services and provider credentials must be enabled in that project's console before live sign-in, data access, or email delivery can work.

## Enable services

1. In **Firebase Console > Authentication > Sign-in method**, enable **Email/Password**, **Google**, and **Facebook**. For Facebook, add the App ID and App Secret from Meta for Developers and register the Firebase OAuth redirect URI shown by Firebase. Add your development and production website domains under Authentication authorized domains.
2. Create the project's **Cloud Firestore** database and **Firebase Storage** bucket. Deploy the included rules from the project root using Firebase CLI:

   ```powershell
   npm install --global firebase-tools
   firebase login
   firebase use --add
   # Select sb-epalengke as the default project
   firebase deploy --only firestore:rules,storage
   ```

3. Install and deploy the callable/order and email event functions:

   ```powershell
   cd functions
   npm install
   cd ..
   firebase deploy --only functions
   ```

   The callable `placeOrder` validates product prices and stock, groups a checkout by vendor, decreases inventory, and writes orders. Cloud Functions deployment requires the Firebase Blaze billing plan. The authentication, profile, and Firestore rules changes in this task use Spark-eligible services, but the existing callable checkout and email notifications still require Blaze. A Spark-only deployment cannot complete checkout through the current placeOrder function; do not replace it with an unvalidated client order write.

## Configure the administrator securely

The Admin Dashboard accepts a trusted users/{uid} Firestore profile with role: "admin", as well as an Auth custom claim. Create or edit administrator profiles only through the Firebase Console or a trusted Admin SDK environment; normal account registration cannot grant the admin role. The reserved admin@sbepalengke.com address must be email-verified before the app can create its admin profile automatically.

A custom claim is still useful for administrative Storage access to vendor documents. Set it in a trusted Admin SDK environment, never from browser code:

    await getAuth().setCustomUserClaims("AUTH_UID_FROM_FIREBASE_CONSOLE", { admin: true });

After changing a claim, sign out and sign in again to refresh the ID token. Firestore rules also recognize the admin role stored on the signed-in user's profile.

## Configure email delivery

Install Firebase's **Trigger Email from Firestore** extension, set its watched collection to **mail**, and configure valid SMTP credentials and the sender address. The Cloud Functions write welcome, vendor-decision, new-order, and order-status messages to that collection. Until the extension and SMTP service are configured, the app can save orders and vendor decisions but emails will not be sent. Never put SMTP credentials in `firebase.js` or browser code.

## Run the site

Serve the project from localhost or a hosted HTTPS origin; do not open the HTML files using `file://`. Firebase Auth redirects and browser modules require a web origin. Existing localStorage demo accounts/passwords are not migrated; users must register again with Firebase Authentication. Payments and delivery-address collection are not configured, so order completion currently represents vendor confirmation in the dashboard, not a payment settlement.
