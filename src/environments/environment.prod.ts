export const environment = {
  production: true,
  firebase: {
    apiKey: 'AIzaSyACwe4MHPqEmerx1ZC3xa71O25uj919NUQ',
    // Sign-in must round-trip through the same domain the app is served from: browsers that
    // partition third-party storage (Chrome, Safari, Firefox) otherwise drop the redirect
    // result, and you land back signed out. Every domain we serve from (07.leyport.io,
    // app-50cb9.web.app, app-50cb9.firebaseapp.com) is Firebase Hosting, which provides
    // the /__/auth/handler endpoint, so the current host always works.
    authDomain: typeof location !== 'undefined' ? location.host : 'app-50cb9.web.app',
    projectId: 'app-50cb9',
    storageBucket: 'app-50cb9.firebasestorage.app',
    messagingSenderId: '100743146316',
    appId: '1:100743146316:web:15959a5aa3a6ed4ef33de9'
  },
  recaptchaSiteKey: '6LeuFMctAAAAAKZeHNRGjlpW2yaicTUZymri_ybH'
};
