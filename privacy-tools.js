/* مُعين — أدوات الخصوصية: تصدير البيانات وحذف الحساب وربط سياسة الخصوصية.
   طبقة إضافية مستقلة؛ لا تغيّر سلوك التطبيق الحالي. */
(function () {
  'use strict';

  function el(tag, cls, text) {
    var e = document.createElement(tag);
    if (cls) e.className = cls;
    if (text) e.textContent = text;
    return e;
  }

  function exportData() {
    var data = {
      app: 'مُعين',
      exportedAt: new Date().toISOString(),
      account: null,
      items: [],
      chat: []
    };
    try { data.items = JSON.parse(localStorage.getItem('mueen_v1_items') || '[]'); } catch (e) {}
    try { data.chat = JSON.parse(localStorage.getItem('mueen_v1_chat') || '[]'); } catch (e) {}
    var user = window.MueenFirebase && window.MueenFirebase.user;
    if (user) data.account = { uid: user.uid, name: user.displayName || '', email: user.email || '' };

    var blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
    var a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = 'mueen-data-' + new Date().toISOString().slice(0, 10) + '.json';
    document.body.appendChild(a);
    a.click();
    setTimeout(function () { URL.revokeObjectURL(a.href); a.remove(); }, 500);
  }

  async function deleteAccount() {
    if (!window.MueenFirebase || !window.MueenFirebase.user) {
      alert('حذف الحساب متاح بعد تسجيل الدخول. بياناتك المحلية على هذا الجهاز يمكنك مسحها من إعدادات المتصفح/التطبيق.');
      return;
    }
    if (!confirm('سيُحذف حسابك وكل بياناتك نهائيًا ولا يمكن التراجع. هل أنت متأكد؟')) return;
    if (!confirm('تأكيد أخير: حذف الحساب والبيانات الآن؟')) return;
    try {
      await window.MueenFirebase.deleteAccount();
      ['mueen_v1_items', 'mueen_v1_chat', 'mueen_logged_in', 'mueen_push_enabled'].forEach(function (k) {
        try { localStorage.removeItem(k); } catch (e) {}
      });
      alert('تم حذف حسابك وبياناتك.');
      location.reload();
    } catch (e) {
      if (e && e.code === 'auth/requires-recent-login') {
        alert('لأسباب أمنية، سجّل خروجك ثم دخولك من جديد، وبعدها أعد حذف الحساب.');
      } else {
        alert('تعذّر حذف الحساب الآن. حاول مرة أخرى، أو تواصل مع المطوّر.');
      }
    }
  }

  function mount() {
    var userBox = document.querySelector('#userBox');
    var loginBox = document.querySelector('#loginBox');
    if (!userBox || document.querySelector('#privacyTools')) return;

    var box = el('div');
    box.id = 'privacyTools';
    box.style.cssText = 'margin-top:14px;border-top:1px solid rgba(0,0,0,.08);padding-top:12px;display:grid;gap:8px';

    var exportBtn = el('button', 'ghost', 'تصدير بياناتي (JSON)');
    exportBtn.type = 'button';
    exportBtn.style.width = '100%';
    exportBtn.onclick = exportData;

    var deleteBtn = el('button', 'danger', 'حذف حسابي وبياناتي نهائيًا');
    deleteBtn.type = 'button';
    deleteBtn.style.width = '100%';
    deleteBtn.onclick = deleteAccount;

    var link = el('a', null, 'سياسة الخصوصية');
    link.href = 'privacy.html';
    link.target = '_blank';
    link.rel = 'noopener';
    link.style.cssText = 'text-align:center;font-size:13px;opacity:.75';

    box.appendChild(exportBtn);
    box.appendChild(deleteBtn);
    box.appendChild(link);
    userBox.appendChild(box);

    if (loginBox && !document.querySelector('#privacyLinkLogin')) {
      var p = el('p', 'auth-note');
      p.id = 'privacyLinkLogin';
      p.style.textAlign = 'center';
      var a = el('a', null, 'سياسة الخصوصية');
      a.href = 'privacy.html';
      a.target = '_blank';
      a.rel = 'noopener';
      p.appendChild(a);
      loginBox.appendChild(p);
    }
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', mount);
  else mount();
})();
