(function(){
  const firebaseConfig={
    apiKey:"AIzaSyDZ5MYN5z1FiSVe9LoYXmER4NUUkW6C0us",
    authDomain:"fitness-coach-21b40.firebaseapp.com",
    databaseURL:"https://fitness-coach-21b40-default-rtdb.europe-west1.firebasedatabase.app",
    projectId:"fitness-coach-21b40",
    storageBucket:"fitness-coach-21b40.firebasestorage.app",
    messagingSenderId:"162393884721",
    appId:"1:162393884721:web:d0d5768c827b997c322d10"
  };
  const CLOUDFLARE_WORKER="https://mueen-reminders.turki-k69.workers.dev";
  let app,auth,db,currentUser=null,onRemote=null,onShortcut=null,onAccount=null,started=false,siriPollTimer=null,siriSyncing=false;
  const qs=s=>document.querySelector(s);
  function state(text,ok=false){const e=qs('#cloudState');if(e){e.textContent=text;e.dataset.ok=ok?'1':'0'}}
  function safe(v){return JSON.parse(JSON.stringify(v||[]))}

  async function init(localItems,remoteCb,shortcutCb,accountCb){
    onRemote=remoteCb;onShortcut=shortcutCb;onAccount=accountCb;
    try{
      if(!window.firebase){state('وضع محلي');return;}
      app=firebase.apps.length?firebase.app():firebase.initializeApp(firebaseConfig);
      auth=firebase.auth(); db=firebase.database();
      try{await auth.setPersistence(firebase.auth.Auth.Persistence.LOCAL)}catch(e){console.warn('auth persistence',e)}
      auth.onAuthStateChanged(async user=>{
        currentUser=user||null; updateAccountUI();if(onAccount)onAccount(currentUser);
        if(user){
          state('متصل بالسحابة',true); localStorage.setItem('mueen_logged_in','1');
          await mergeInitial(JSON.parse(localStorage.getItem('mueen_v1_items')||'[]')); subscribeRemote();
          try{await syncCloudItems()}catch(e){console.warn('cloud items sync',e)} startSiriPolling();
          try{
            const snap=await db.ref('mueen/users/'+user.uid+'/items').once('value');
            const latest=Array.isArray(snap.val())?snap.val():[];
            await syncReminderSchedule(latest);
          }catch(e){console.warn('initial reminder schedule sync',e)}
          await restorePushIfGranted();
        }else{
          stopSiriPolling(); localStorage.removeItem('mueen_logged_in'); state('غير مسجل');
        }
      });
      started=true; updateAccountUI();
    }catch(e){console.error(e);state('وضع محلي')}
  }

  async function mergeInitial(localItems){
    if(!currentUser)return;
    const ref=db.ref('mueen/users/'+currentUser.uid+'/items');
    const snap=await ref.once('value');
    const remote=snap.val();
    if(remote && Array.isArray(remote)){ if(onRemote)onRemote(remote); }
    else if(localItems.length){ await ref.set(safe(localItems)); }
  }
  function subscribeRemote(){
    if(!currentUser)return;
    db.ref('mueen/users/'+currentUser.uid+'/items').off();
    db.ref('mueen/users/'+currentUser.uid+'/items').on('value',s=>{
      const v=s.val(); if((v===null||Array.isArray(v))&&onRemote)onRemote(v||[]);
    });
  }

  async function getShortcutSetup(){
    if(!currentUser)throw new Error('LOGIN_REQUIRED');
    const idToken=await currentUser.getIdToken();
    const res=await fetch(CLOUDFLARE_WORKER+'/api/link',{
      method:'POST',
      headers:{'authorization':'Bearer '+idToken}
    });
    if(!res.ok)throw new Error('SHORTCUT_LINK_FAILED');
    const data=await res.json();
    return {uid:currentUser.uid,endpoint:data.endpoint,token:''};
  }

  async function rotateShortcutLink(){
    if(!currentUser)throw new Error('LOGIN_REQUIRED');
    const idToken=await currentUser.getIdToken();
    const res=await fetch(CLOUDFLARE_WORKER+'/api/link/rotate',{
      method:'POST',
      headers:{'authorization':'Bearer '+idToken}
    });
    if(!res.ok)throw new Error('SHORTCUT_ROTATE_FAILED');
    const data=await res.json();
    return {uid:currentUser.uid,endpoint:data.endpoint,token:''};
  }

  async function getAccountState(){
    if(!currentUser)return {loggedIn:false,pushEnabled:false};
    return {loggedIn:true,pushEnabled:window.MueenNative?.isNative?await MueenNative.notificationState():localStorage.getItem('mueen_push_enabled')==='1',user:currentUser};
  }

  // مزامنة دورية خفيفة لأوامر Siri أثناء فتح التطبيق، حتى تظهر المهمة
  // فورًا دون إغلاق التطبيق وإعادة فتحه. تتوقف عند تسجيل الخروج.
  function startSiriPolling(){
    stopSiriPolling();
    const tick=async()=>{
      if(!currentUser||siriSyncing||document.hidden)return;
      siriSyncing=true;
      try{await syncCloudItems()}catch(e){console.warn('siri poll',e)}
      siriSyncing=false;
    };
    siriPollTimer=setInterval(tick,20000);
    document.addEventListener('visibilitychange',tick);
    window.addEventListener('focus',tick);
  }
  function stopSiriPolling(){
    if(siriPollTimer){clearInterval(siriPollTimer);siriPollTimer=null}
  }
  async function syncCloudItems(){
    if(!currentUser)return {ok:false,error:'LOGIN_REQUIRED'};
    const idToken=await currentUser.getIdToken();
    const res=await fetch(CLOUDFLARE_WORKER+'/api/items',{
      method:'POST',
      headers:{'content-type':'application/json','authorization':'Bearer '+idToken},
      body:'{}'
    });
    if(!res.ok){
      if(res.status===401)throw new Error('CLOUD_AUTH_FAILED');
      throw new Error('CLOUD_SYNC_FAILED');
    }
    const data=await res.json();
    const incoming=Array.isArray(data.items)?data.items:[];
    const ref=db.ref('mueen/users/'+currentUser.uid+'/items');
    const snap=await ref.once('value');
    const current=Array.isArray(snap.val())?snap.val():[];
    const byId=new Map(current.filter(Boolean).map(x=>[String(x.id),x]));
    let changed=false;
    for(const x of incoming){
      if(!x||!x.id)continue;
      const key=String(x.id);
      if(!byId.has(key)){byId.set(key,x);changed=true}
      else{const cur=byId.get(key);let touched=false;
        if(x.originalText&&!cur.originalText){cur.originalText=x.originalText;touched=true}
        if(x.source&&!cur.source){cur.source=x.source;touched=true}
        if(touched)changed=true}
    }
    const merged=[...byId.values()];
    if(changed)await ref.set(safe(merged));
    if(onRemote)onRemote(merged);
    // تنبيه فوري داخل التطبيق عند وصول أمر Siri جديد لم يُرَ من قبل على هذا الجهاز
    try{
      const seen=new Set(JSON.parse(localStorage.getItem('mueen_siri_seen')||'[]'));
      const fresh=incoming.filter(x=>x&&x.id&&!seen.has(String(x.id)));
      incoming.forEach(x=>{if(x&&x.id)seen.add(String(x.id))});
      localStorage.setItem('mueen_siri_seen',JSON.stringify([...seen].slice(-200)));
      if(fresh.length&&onShortcut)onShortcut(fresh[fresh.length-1],fresh.length);
    }catch(e){console.warn('siri seen',e)}
    return {ok:true,count:incoming.length,added:changed};
  }

  // يزامن تذكيرات التطبيق العادية مع جدولة الإرسال بالـ Worker — بدون هذا
  // أي تذكير تسوّينه من داخل مُعين نفسه ما يوصله Push وقت إغلاق التطبيق.
  // لا ننتظر نتيجتها من save() عشان ما نوقف الحفظ المحلي لو تأخر الـ Worker.
  async function syncReminderSchedule(items){
    if(!currentUser)return;
    try{
      const idToken=await currentUser.getIdToken();
      const res=await fetch(CLOUDFLARE_WORKER+'/api/reminders/sync',{
        method:'POST',
        keepalive:true,
        headers:{'content-type':'application/json','authorization':'Bearer '+idToken},
        body:JSON.stringify({items:safe(items)})
      });
      if(!res.ok){
        const d=await res.json().catch(()=>null);
        throw new Error((d&&d.error)||('REMINDER_SYNC_HTTP_'+res.status));
      }
      return await res.json().catch(()=>({ok:true}));
    }catch(e){console.warn('reminder schedule sync',e)}
  }

  async function syncItems(items){
    if(!started||!currentUser)return false;
    try{
      await syncReminderSchedule(items);
      await db.ref('mueen/users/'+currentUser.uid+'/items').set(safe(items));
      return true;
    }catch(e){console.error('syncItems',e);throw e}
  }

  async function login(email,password){return auth.signInWithEmailAndPassword(email,password)}
  async function register(name,email,password){
    const c=await auth.createUserWithEmailAndPassword(email,password);
    if(name)await c.user.updateProfile({displayName:name});
    currentUser=c.user;
    await db.ref('mueen/users/'+c.user.uid+'/profile').update({name:name||'',email,createdAt:Date.now()});
    updateAccountUI();if(onAccount)onAccount(currentUser);
    return c;
  }
  async function logout(){if(window.MueenNative?.isNative)await MueenNative.clearReminders();if(auth)await auth.signOut()}
  async function reset(email){return auth.sendPasswordResetEmail(email)}

  function updateAccountUI(){
    const b=qs('#accountBtn'),name=qs('#accountName'),email=qs('#accountEmail'),loginBox=qs('#loginBox'),userBox=qs('#userBox');
    if(currentUser){
      if(b)b.textContent='👤';
      if(name)name.textContent=currentUser.displayName||'مستخدم مُعين';
      if(email)email.textContent=currentUser.email||'';
      if(loginBox)loginBox.hidden=true;if(userBox)userBox.hidden=false;
    }else{
      if(b)b.textContent='◎'; if(loginBox)loginBox.hidden=false;if(userBox)userBox.hidden=true;
    }
  }

  function b64ToUint8Array(base64String){
    const padding='='.repeat((4-base64String.length%4)%4);
    const base64=(base64String+padding).replace(/-/g,'+').replace(/_/g,'/');
    const raw=atob(base64);const out=new Uint8Array(raw.length);
    for(let i=0;i<raw.length;i++)out[i]=raw.charCodeAt(i);
    return out;
  }

  async function savePushToken(showTest=false){
    if(!currentUser)throw new Error('LOGIN_REQUIRED');
    if(!('Notification' in window))throw new Error('NO_NOTIFICATION');
    if(!('serviceWorker' in navigator))throw new Error('NO_SW');
    if(!('PushManager' in window))throw new Error('NO_PUSH_MANAGER');

    let reg,ready,cfg,sub,idToken,response;
    try{
      reg=await navigator.serviceWorker.register('./sw.js',{scope:'./',updateViaCache:'none'});
      await reg.update().catch(()=>{});
      ready=await navigator.serviceWorker.ready;
    }catch(e){
      console.error('PUSH_STAGE_SW',e);
      throw new Error('PUSH_STAGE_SW: '+String(e&&e.message||e));
    }

    try{
      const cfgRes=await fetch(CLOUDFLARE_WORKER+'/api/config',{cache:'no-store',mode:'cors'});
      if(!cfgRes.ok)throw new Error('HTTP_'+cfgRes.status);
      cfg=await cfgRes.json();
      if(!cfg.vapidPublicKey)throw new Error('VAPID_REQUIRED');
    }catch(e){
      console.error('PUSH_STAGE_CONFIG',e);
      throw new Error('PUSH_STAGE_CONFIG: '+String(e&&e.message||e));
    }

    try{
      sub=await ready.pushManager.getSubscription();
      if(showTest&&sub){
        await sub.unsubscribe().catch(()=>{});
        sub=null;
        await new Promise(r=>setTimeout(r,350));
      }
      if(sub){
        const currentKey=sub.options&&sub.options.applicationServerKey;
        const desired=b64ToUint8Array(cfg.vapidPublicKey);
        let same=!!currentKey&&currentKey.byteLength===desired.byteLength;
        if(same){
          const a=new Uint8Array(currentKey);
          for(let i=0;i<a.length;i++){if(a[i]!==desired[i]){same=false;break}}
        }
        if(!same){
          await sub.unsubscribe().catch(()=>{});
          sub=null;
          await new Promise(r=>setTimeout(r,350));
        }
      }
      if(!sub){
        const appKey=b64ToUint8Array(cfg.vapidPublicKey);
        sub=await ready.pushManager.subscribe({userVisibleOnly:true,applicationServerKey:appKey});
      }
    }catch(e){
      console.error('PUSH_STAGE_SUBSCRIBE',e);
      throw new Error('PUSH_STAGE_SUBSCRIBE: '+String(e&&e.message||e));
    }

    try{
      idToken=await currentUser.getIdToken(true);
      response=await fetch(CLOUDFLARE_WORKER+'/api/subscribe',{
        method:'POST',
        mode:'cors',
        headers:{'content-type':'application/json','authorization':'Bearer '+idToken},
        body:JSON.stringify({subscription:sub.toJSON()})
      });
      if(!response.ok){
        const ed=await response.json().catch(()=>null);
        throw new Error((ed&&ed.error)||('HTTP_'+response.status));
      }
    }catch(e){
      console.error('PUSH_STAGE_REGISTER',e);
      throw new Error('PUSH_STAGE_REGISTER: '+String(e&&e.message||e));
    }

    localStorage.setItem('mueen_push_enabled','1');
    updatePushUI(true);

    if(showTest){
      try{
        const tr=await fetch(CLOUDFLARE_WORKER+'/api/test-me',{
          method:'POST',
          mode:'cors',
          headers:{'authorization':'Bearer '+idToken}
        });
        const td=await tr.json().catch(()=>null);
        if(!tr.ok){
          const detail=td&&td.result&&td.result.lastError?('_'+td.result.lastError):'';
          throw new Error(((td&&td.error)||('HTTP_'+tr.status))+detail);
        }
        if(!td||!td.result||Number(td.result.ok)<1)throw new Error('NO_ACTIVE_PUSH');
      }catch(e){
        console.error('PUSH_STAGE_TEST',e);
        throw new Error('PUSH_STAGE_TEST: '+String(e&&e.message||e));
      }
    }
    return sub;
  }

  function updatePushUI(on){
    const b=qs('#enablePush');
    if(!b)return;
    b.textContent=on?'الإشعارات مفعلة':'تفعيل الإشعارات';
    b.disabled=!!on;
  }

  async function restorePushIfGranted(){
    if(window.MueenNative?.isNative){updatePushUI(await MueenNative.notificationState());return;}
    try{
      const granted=('Notification' in window)&&Notification.permission==='granted';
      if(granted){updatePushUI(false);await savePushToken(false);}
      else{localStorage.removeItem('mueen_push_enabled');updatePushUI(false);}
    }catch(e){
      console.warn('restore push',e);
      localStorage.removeItem('mueen_push_enabled');
      updatePushUI(false);
    }
  }

  async function enablePush(){
    if(window.MueenNative?.isNative)return MueenNative.enableNotifications();
    if(!currentUser)throw new Error('LOGIN_REQUIRED');
    if(!('Notification' in window))throw new Error('NO_NOTIFICATION');
    const permission=await Notification.requestPermission();
    if(permission!=='granted')throw new Error('DENIED');
    return savePushToken(true);
  }

  
  async function deleteAccount(){
    if(!currentUser)throw new Error('LOGIN_REQUIRED');
    const uid=currentUser.uid;
    if(window.MueenNative?.isNative)await MueenNative.clearReminders();
    // حذف بيانات خادم التذكيرات (العناصر والاشتراكات ورابط Siri) أولًا،
    // حتى لا تستمر التذكيرات بعد حذف الحساب. إن فشل الخادم نتوقف قبل
    // حذف الحساب نفسه حتى يمكن إعادة المحاولة.
    const idToken=await currentUser.getIdToken();
    const purge=await fetch(CLOUDFLARE_WORKER+'/api/account/delete',{
      method:'POST',
      headers:{'authorization':'Bearer '+idToken}
    });
    if(!purge.ok)throw new Error('WORKER_PURGE_FAILED');
    // حذف كل بيانات المستخدم من قاعدة البيانات، ثم الحساب نفسه
    await db.ref('mueen/users/'+uid).remove();
    await currentUser.delete();
    currentUser=null; updateAccountUI();
  }

  window.MueenFirebase={init,syncItems,login,register,logout,reset,enablePush,getShortcutSetup,rotateShortcutLink,getAccountState,syncCloudItems,deleteAccount,get user(){return currentUser}};
})();
