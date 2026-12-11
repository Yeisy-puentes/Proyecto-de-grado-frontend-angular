import { bootstrapApplication } from '@angular/platform-browser';
import { appConfig } from './app/app.config';
import { OFFLINE_AVAILABLE } from './app/core/offline/offline-policy';
import { App } from './app/app';

bootstrapApplication(App, appConfig)
  .then(()=> {
    if (OFFLINE_AVAILABLE && 'serviceWorker' in navigator) {
      const register=()=>void navigator.serviceWorker.register('/offline-worker.js').catch(()=>{});
      if(document.readyState==='complete')register();
      else window.addEventListener('load',register,{once:true});
    }
  })
  .catch((err) => console.error(err));
