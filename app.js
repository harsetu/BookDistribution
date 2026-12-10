/* ISKCON Centre-17 — Book Distribution Tracker (frontend) */
'use strict';

// ---------- Config / state ----------
var API = (typeof APPS_SCRIPT_URL !== 'undefined') ? APPS_SCRIPT_URL : '';
var TOKEN_KEY = 'bdt_token';
var USER_KEY = 'bdt_user';

var state = {
  user: null,
  myEntries: [],
  myBuyers: [],
  adminBuyers: [],
  statusFilter: '',
  adminDevotees: [],
  adminEntries: [],
  myChart: null, lbChart: null, pctChart: null, trendChart: null
};

// ---------- DOM helper ----------
function $(id) { return document.getElementById(id); }
function qsa(sel) { return Array.prototype.slice.call(document.querySelectorAll(sel)); }
function show(el) { el.classList.remove('hidden'); }
function hide(el) { el.classList.add('hidden'); }

function esc(s) {
  return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
    return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
  });
}
function fmtRs(n) { return '₹' + (Number(n) || 0).toLocaleString('en-IN'); }

// Agar Drive thumbnail load na ho (sharing blocked), to backend se image mangwao
var imgCache = {};
document.addEventListener('error', function (ev) {
  var img = ev.target;
  if (!img || img.tagName !== 'IMG' || img.dataset.fb) return;
  var m = String(img.src).match(/thumbnail\?id=([\w-]+)/);
  if (!m) return;
  img.dataset.fb = '1';
  var id = m[1];
  imgCache[id] = imgCache[id] || authed('getImage', { fileId: id });
  imgCache[id].then(function (r) {
    if (r && r.ok) { img.src = r.data.uri; if (img.dataset.full) img.dataset.full = r.data.uri; }
  });
}, true);

// ---------- Toast & spinner ----------
var toastTimer = null;
function toast(msg, type) {
  var t = $('globalToast');
  t.textContent = msg;
  t.className = 'toast toast-global ' + (type || 'success');
  show(t);
  clearTimeout(toastTimer);
  toastTimer = setTimeout(function () { hide(t); }, 3500);
}
function spinner(on) { on ? show($('spinner')) : hide($('spinner')); }

// Drive 'uc?export=view' links ab <img> mein nahi chalte -> thumbnail link use karo
function fixImgUrls(v) {
  if (typeof v === 'string') {
    var m = v.match(/drive\.google\.com\/(?:uc\?(?:export=view&)?id=|file\/d\/)([\w-]+)/);
    return m ? 'https://drive.google.com/thumbnail?id=' + m[1] + '&sz=w1000' : v;
  }
  if (Array.isArray(v)) return v.map(fixImgUrls);
  if (v && typeof v === 'object') { Object.keys(v).forEach(function (k) { v[k] = fixImgUrls(v[k]); }); }
  return v;
}

// ---------- API layer (text/plain POST to avoid CORS preflight) ----------
function api(action, payload) {
  return fetch(API, {
    method: 'POST',
    headers: { 'Content-Type': 'text/plain;charset=utf-8' },
    body: JSON.stringify(Object.assign({ action: action }, payload || {})),
    redirect: 'follow'
  }).then(function (r) { return r.json(); }).then(function (res) {
    if (res && res.needLogin) { clearSession(); showAuth('Your session has expired. Please log in again.', 'error'); }
    return fixImgUrls(res);
  }).catch(function () {
    return { ok: false, error: 'Network error. Please check your internet connection.' };
  });
}

function authed(action, payload) {
  return api(action, Object.assign({ token: getToken() }, payload || {}));
}

// ---------- Session ----------
function getToken() { return localStorage.getItem(TOKEN_KEY) || ''; }
function saveSession(token, user) {
  localStorage.setItem(TOKEN_KEY, token);
  localStorage.setItem(USER_KEY, JSON.stringify(user));
  state.user = user;
}
function clearSession() {
  localStorage.removeItem(TOKEN_KEY);
  localStorage.removeItem(USER_KEY);
  state.user = null;
}
function loadSession() {
  var t = localStorage.getItem(TOKEN_KEY), u = localStorage.getItem(USER_KEY);
  if (t && u) {
    try { state.user = JSON.parse(u); return true; } catch (e) { clearSession(); }
  }
  return false;
}

// ---------- Image compress (client-side, ~800px) ----------
function fileToCompressedDataUri(file, maxDim) {
  return new Promise(function (resolve, reject) {
    if (!file) return resolve('');
    if (file.size > 3 * 1024 * 1024) return reject(new Error('The image must be smaller than 3MB.'));
    var reader = new FileReader();
    reader.onload = function () {
      var img = new Image();
      img.onload = function () {
        var scale = Math.min(1, (maxDim || 800) / Math.max(img.width, img.height));
        var c = document.createElement('canvas');
        c.width = Math.round(img.width * scale);
        c.height = Math.round(img.height * scale);
        c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
        resolve(c.toDataURL('image/jpeg', 0.8));
      };
      img.onerror = function () { reject(new Error('The image could not be loaded.')); };
      img.src = reader.result;
    };
    reader.onerror = function () { reject(new Error('The file could not be read.')); };
    reader.readAsDataURL(file);
  });
}

function wirePreview(inputId, imgId, maxDim) {
  $(inputId).addEventListener('change', function () {
    var f = this.files && this.files[0];
    if (!f) return;
    fileToCompressedDataUri(f, maxDim || 800).then(function (uri) {
      var img = $(imgId);
      img.src = uri;
      img.dataset.uri = uri;
      show(img);
    }).catch(function (e) { toast(e.message, 'error'); $(inputId).value = ''; });
  });
}

// ---------- Auth screens ----------
function showAuth(msg, type) {
  hide($('appScreen'));
  show($('authScreen'));
  authTab(true);
  if (msg) { var t = $('authToast'); t.textContent = msg; t.className = 'toast ' + (type || 'success'); show(t); }
}
function showApp() {
  hide($('authScreen'));
  show($('appScreen'));
  $('userBadge').textContent = state.user.name + (state.user.role !== 'devotee' ? ' · ' + roleLabel(state.user.role) : '');
  var isAdmin = state.user.role === 'admin' || state.user.role === 'super_admin';
  qsa('.admin-only').forEach(function (el) { el.classList.toggle('hidden', !isAdmin); });
  if ($('greet')) $('greet').textContent = 'Hare Krishna, ' + state.user.name + ' 🙏';
  switchView('dashboard');
  refreshDevotee();
  if (isAdmin) loadAdmin();
}

// ---------- View switching ----------
function switchView(name) {
  qsa('.view').forEach(function (v) { v.classList.add('hidden'); });
  show($('view-' + name));
  qsa('.nav-tab').forEach(function (t) { t.classList.toggle('active', t.dataset.view === name); });
}
qsa('.nav-tab').forEach(function (t) {
  t.addEventListener('click', function () { switchView(t.dataset.view); });
});

// ---------- Init ----------
document.addEventListener('DOMContentLoaded', function () {
  // Auth tabs
  $('tabLogin').addEventListener('click', function () { authTab(true); });
  $('tabRegister').addEventListener('click', function () { authTab(false); });
  qsa('.pw-toggle').forEach(function (b) {
    b.addEventListener('click', function () {
      var i = $(b.dataset.target), showing = i.type === 'text';
      i.type = showing ? 'password' : 'text';
      b.textContent = showing ? '👁' : '🙈';
    });
  });
  $('loginForm').addEventListener('submit', onLogin);
  $('registerForm').addEventListener('submit', onRegister);
  wirePreview('regPhoto', 'regPhotoPreview', 300);
  wirePreview('entryScreenshot', 'entryShotPreview', 800);
  wirePreview('buyerPhoto', 'buyerPhotoPreview', 1000);

  $('logoutBtn').addEventListener('click', function () {
    authed('logout').finally(function () { clearSession(); showAuth(); });
  });

  $('entryForm').addEventListener('submit', onAddEntry);
  $('buyerForm').addEventListener('submit', onAddBuyer);
  $('buyerFor').addEventListener('change', fillBuyerEntries);
  $('addDevoteeBtn').addEventListener('click', openAddDevotee);
  $('toggleBuyerForm').addEventListener('click', function () { toggleBuyerForm(); });
  $('entryDate').valueAsDate = new Date();
  renderBookBox($('entryBooks'));

  $('detailClose').addEventListener('click', function () { hide($('detailModal')); });
  $('detailModal').addEventListener('click', function (e) { if (e.target === this) hide(this); });
  $('lightbox').addEventListener('click', function () { hide(this); });

  $('shareMyScreen').addEventListener('click', function () { shareScreenshot($('dashboardCapture'), 'My distribution score'); });
  $('shareHistory').addEventListener('click', function () { shareScreenshot($('historyCapture'), 'My distribution history'); });
  $('shareAdmin').addEventListener('click', function () { shareScreenshot($('adminCapture'), 'ISKCON Centre-17 admin summary'); });
  $('exportDevBtn').addEventListener('click', exportDevoteesCSV);
  $('exportBuyerBtn').addEventListener('click', exportBuyersCSV);
  $('shareDevBtn').addEventListener('click', shareDevoteesSheet);
  $('shareBuyerBtn').addEventListener('click', shareBuyersSheet);

  // Admin filters + sorting
  ['fName', 'fFrom', 'fTo', 'fLocation', 'fMode', 'fVerified', 'fMinBooks', 'fMaxBooks', 'fMinAmt', 'fMaxAmt'].forEach(function (id) {
    $(id).addEventListener('input', renderAdminTable);
  });
  $('clearFilters').addEventListener('click', function () {
    ['fName', 'fFrom', 'fTo', 'fLocation', 'fMinBooks', 'fMaxBooks', 'fMinAmt', 'fMaxAmt'].forEach(function (id) { $(id).value = ''; });
    $('fMode').value = ''; $('fVerified').value = '';
    renderAdminTable();
  });
  qsa('#statusChips .chip').forEach(function (c) {
    c.addEventListener('click', function () {
      state.statusFilter = c.dataset.status;
      qsa('#statusChips .chip').forEach(function (x) { x.classList.toggle('active', x === c); });
      renderAdminTable();
    });
  });
  $('devSort').addEventListener('change', function () {
    var p = this.value.split(':'); sortKey = p[0]; sortDir = parseInt(p[1], 10);
    qsa('#devoteeTable th').forEach(function (th) { th.classList.remove('sort-asc', 'sort-desc'); });
    renderAdminTable();
  });
  ['myBuyerSearch', 'myBuyerSort'].forEach(function (id) { $(id).addEventListener('input', renderMyBuyers); });
  ['adBuyerSearch', 'adBuyerSort'].forEach(function (id) { $(id).addEventListener('input', renderAdminBuyers); });
  qsa('#devoteeTable th[data-sort]').forEach(function (th) {
    th.addEventListener('click', function () { sortBy(th.dataset.sort); });
  });

  // Restore session
  if (API && API.indexOf('APPS_SCRIPT') === -1 && loadSession()) {
    authed('me').then(function (res) {
      // Sheet se taaza naam/role lo (login ke waqt ka purana naam na dikhe)
      if (res && res.ok) { saveSession(getToken(), res.data); showApp(); }
      else showAuth();
    });
  } else {
    showAuth(API ? '' : 'Add the Apps Script URL in config.js to continue.');
    if (!API || API.indexOf('APPS_SCRIPT') !== -1) toast('Setup incomplete: add the Apps Script URL in config.js.', 'error');
  }
});

function authTab(login) {
  $('tabLogin').classList.toggle('active', login);
  $('tabRegister').classList.toggle('active', !login);
  login ? show($('loginForm')) : show($('registerForm'));
  login ? hide($('registerForm')) : hide($('loginForm'));
  hide($('authToast'));
}

// ---------- Login / Register ----------
function onLogin(e) {
  e.preventDefault();
  var u = $('loginUsername').value.trim(), p = $('loginPassword').value;
  if (!u || !p) return toast('Please enter your username and password.', 'error');
  busyBtn($('loginBtn'), true, 'Logging in...');
  api('login', { username: u, password: p }).then(function (res) {
    if (res && res.ok) {
      saveSession(res.data.token, res.data.user);
      showApp();
      toast('Welcome, ' + res.data.user.name + '!');
    } else toast((res && res.error) || 'Login failed.', 'error');
  }).finally(function () { busyBtn($('loginBtn'), false); });
}

function onRegister(e) {
  e.preventDefault();
  var name = $('regName').value.trim(), mobile = $('regMobile').value.trim();
  var username = $('regUsername').value.trim(), pass = $('regPassword').value;
  var pledge = parseInt($('regPledge').value, 10) || 0;
  if (!name || !username || !mobile) return toast('Please fill in all required fields.', 'error');
  if (pass.length < 6) return toast('Password must contain at least 6 characters.', 'error');
  busyBtn($('registerBtn'), true, 'Registering...');
  api('register', {
    name: name, mobile: mobile, username: username, password: pass, pledge: pledge,
    photoData: $('regPhotoPreview').dataset.uri || ''
  }).then(function (res) {
    if (res && res.ok) {
      authTab(true);
      toast(res.data.message);
      $('registerForm').reset();
      hide($('regPhotoPreview'));
    } else toast((res && res.error) || 'Registration failed.', 'error');
  }).finally(function () { busyBtn($('registerBtn'), false); });
}

function busyBtn(btn, on, text) {
  btn.disabled = on;
  if (on) { btn.dataset.old = btn.textContent; btn.textContent = text || 'Please wait...'; }
  else btn.textContent = btn.dataset.old || btn.textContent;
}

// ---------- Devotee: stats & charts ----------
function refreshDevotee() {
  spinner(true);
  Promise.all([authed('myStats'), authed('myEntries'), authed('myBuyers')]).then(function (rs) {
    var st = rs[0], en = rs[1];
    if (rs[2] && rs[2].ok) { state.myBuyers = rs[2].data || []; renderMyBuyers(); }
    if (st.ok) renderMyStats(st.data);
    if (en.ok) { state.myEntries = en.data || []; renderHistory(); fillBuyerEntries(); }
  }).finally(function () { spinner(false); });
}

function renderMyStats(d) {
  var pct = d.pledge > 0 ? Math.min(100, Math.round(d.totals.total / d.pledge * 100)) : 0;
  $('pledgeBar').style.width = pct + '%';
  $('pledgeText').textContent = pct + '%';
  $('pledgeDetail').textContent = d.pledge > 0
    ? 'Target: ' + d.pledge + ' | Achieved: ' + d.totals.total + ' books'
    : 'No pledge set. You can add one from the registration form.';
  $('stSold').textContent = d.totals.sold;
  $('stSponsored').textContent = d.totals.sponsored;
  $('stTotal').textContent = d.totals.total;
  $('stAmount').textContent = fmtRs(d.totals.amount);
  $('stToday').textContent = d.totals.today;

  if (state.myChart) state.myChart.destroy();
  state.myChart = new Chart($('myChart7'), {
    type: 'bar',
    data: {
      labels: d.last7.map(function (x) { return x.date.slice(5); }),
      datasets: [{ label: 'Books', data: d.last7.map(function (x) { return x.books; }), backgroundColor: '#E8A04B', borderRadius: 6 }]
    },
    options: { plugins: { legend: { display: false } }, scales: { y: { beginAtZero: true, ticks: { precision: 0 } } } }
  });
}

// ---------- Book categories ----------
var BOOK_CATS = [
  { key: 'gitaEn', label: 'English Bhagavad Gita' },
  { key: 'gitaHi', label: 'Hindi Bhagavad Gita' },
  { key: 'krishnaEn', label: 'English Krishna Book' },
  { key: 'krishnaHi', label: 'Hindi Krishna Book' },
  { key: 'other', label: 'Other language / book' }
];

function bookTableHtml(vals) {
  vals = vals || {};
  var rows = BOOK_CATS.map(function (c) {
    var v = vals[c.key] || {};
    return '<tr data-bk="' + c.key + '"><td class="bk-name">' + c.label + '</td>' +
      '<td><input type="number" min="0" data-f="sold" placeholder="0" value="' + (v.sold || '') + '" /></td>' +
      '<td><input type="number" min="0" data-f="sponsored" placeholder="0" value="' + (v.sponsored || '') + '" /></td>' +
      '<td><input type="number" min="0" step="0.01" data-f="amount" placeholder="0" value="' + (v.amount || '') + '" /></td></tr>';
  }).join('');
  return '<div class="book-wrap"><table class="book-table"><thead><tr><th>Category</th><th>Distribution (qty)</th><th>Sponsored (qty)</th><th>Amount (₹)</th></tr></thead>' +
    '<tbody>' + rows + '</tbody>' +
    '<tfoot><tr><td>Total</td><td class="bk-tsold">0</td><td class="bk-tspon">0</td><td class="bk-tamt">₹0</td></tr></tfoot></table>' +
    '<div class="book-grand">Total books: <b class="bk-tbooks">0</b> &nbsp;·&nbsp; Total amount: <b class="bk-grand">₹0</b></div></div>';
}

function readBooks(box) {
  var out = {}, sold = 0, spon = 0, amt = 0;
  BOOK_CATS.forEach(function (c) {
    var tr = box.querySelector('tr[data-bk="' + c.key + '"]');
    var g = function (f) { return tr.querySelector('[data-f="' + f + '"]').value; };
    var s = parseInt(g('sold'), 10) || 0, sp = parseInt(g('sponsored'), 10) || 0, a = parseFloat(g('amount')) || 0;
    out[c.key] = { sold: s, sponsored: sp, amount: a };
    sold += s; spon += sp; amt += a;
  });
  return { books: out, sold: sold, sponsored: spon, amount: amt };
}

function updateBookTotals(box) {
  var r = readBooks(box);
  box.querySelector('.bk-tsold').textContent = r.sold;
  box.querySelector('.bk-tspon').textContent = r.sponsored;
  box.querySelector('.bk-tamt').textContent = fmtRs(r.amount);
  box.querySelector('.bk-tbooks').textContent = r.sold + r.sponsored;
  box.querySelector('.bk-grand').textContent = fmtRs(r.amount);
}

function renderBookBox(box, vals) {
  box.innerHTML = bookTableHtml(vals);
  box.oninput = function () { updateBookTotals(box); };
  updateBookTotals(box);
}

// Entries saved before categories existed show up under "Other"
function entryBookVals(e2) {
  if (e2.books) return e2.books;
  return { other: { sold: e2.booksSold, sponsored: e2.booksSponsored, amount: e2.amount } };
}

function bookSummary(e2) {
  if (!e2.books) return '';
  var parts = [];
  BOOK_CATS.forEach(function (c) {
    var v = e2.books[c.key];
    if (v && (v.sold || v.sponsored)) parts.push(c.label + ': ' + ((v.sold || 0) + (v.sponsored || 0)));
  });
  return parts.length ? '<div class="muted bk-sum">' + esc(parts.join(' · ')) + '</div>' : '';
}

// ---------- Devotee: add entry / buyer ----------
function onAddEntry(e) {
  e.preventDefault();
  var bk = readBooks($('entryBooks'));
  var sold = bk.sold, sponsored = bk.sponsored;
  if (!$('entryDate').value || !$('entryLocation').value.trim()) return toast('Please enter the date and location.', 'error');
  if (sold + sponsored < 1) return toast('Please enter at least one book.', 'error');
  busyBtn($('entrySubmitBtn'), true, 'Saving...');
  authed('addEntry', {
    date: $('entryDate').value, location: $('entryLocation').value.trim(),
    books: bk.books,
    paymentMode: $('entryMode').value,
    notes: $('entryNotes').value.trim(),
    screenshotData: $('entryShotPreview').dataset.uri || '',
    forUserId: $('entryFor').value
  }).then(function (res) {
    if (res && res.ok) {
      var forOther = !!$('entryFor').value;
      toast(res.data.message);
      $('entryForm').reset();
      renderBookBox($('entryBooks'));
      $('entryDate').valueAsDate = new Date();
      hide($('entryShotPreview'));
      delete $('entryShotPreview').dataset.uri;
      if (isAdminUser()) loadAdmin();
      if (forOther) switchView('admin'); else { switchView('history'); refreshDevotee(); }
    } else toast((res && res.error) || 'The entry could not be saved.', 'error');
  }).finally(function () { busyBtn($('entrySubmitBtn'), false); });
}

function toggleBuyerForm(open) {
  var f = $('buyerForm');
  var willOpen = (typeof open === 'boolean') ? open : f.classList.contains('hidden');
  f.classList.toggle('hidden', !willOpen);
  $('toggleBuyerForm').textContent = willOpen ? '✕ Close' : '+ Add New Devotee';
  $('toggleBuyerForm').classList.toggle('btn-ghost', willOpen);
  $('toggleBuyerForm').classList.toggle('btn-primary', !willOpen);
  if (willOpen) f.scrollIntoView({ behavior: 'smooth', block: 'start' });
}

function onAddBuyer(e) {
  e.preventDefault();
  var name = $('buyerName').value.trim(), books = parseInt($('buyerBooks').value, 10) || 0;
  if (!name || books < 1) return toast('Please enter the name and number of books.', 'error');
  busyBtn($('buyerSubmitBtn'), true, 'Saving...');
  authed('addBuyer', {
    distributionEntryId: $('buyerEntry').value,
    buyerName: name, mobile: $('buyerMobile').value.trim(),
    addressLocation: $('buyerAddress').value.trim(),
    booksTaken: books, amount: parseFloat($('buyerAmount').value) || 0,
    photoData: $('buyerPhotoPreview').dataset.uri || '',
    forUserId: $('buyerFor').value
  }).then(function (res) {
    if (res && res.ok) {
      toast(res.data.message);
      $('buyerForm').reset();
      hide($('buyerPhotoPreview'));
      delete $('buyerPhotoPreview').dataset.uri;
      toggleBuyerForm(false);
      refreshDevotee();
      if (isAdminUser()) loadAdmin();
    } else toast((res && res.error) || 'The new devotee could not be saved.', 'error');
  }).finally(function () { busyBtn($('buyerSubmitBtn'), false); });
}

function isSuperAdmin() { return state.user && state.user.role === 'super_admin'; }
function roleLabel(r) { return r === 'super_admin' ? 'Super Admin' : (r === 'admin' ? 'Admin' : 'Devotee'); }
function isAdminUser() { return state.user && (state.user.role === 'admin' || state.user.role === 'super_admin'); }

// Admin ke forms mein devotee chunne ka dropdown
function fillDevoteePickers() {
  var me = state.user ? state.user.userId : '';
  var meName = state.user ? state.user.name + ' (me)' : 'Me';
  var opts = '<option value="">' + esc(meName) + '</option>' + state.adminDevotees
    .filter(function (d) { return d.userId !== me && d.status !== 'Rejected'; })
    .slice().sort(function (a, b) { return String(a.name).localeCompare(String(b.name)); })
    .map(function (d) {
      var tag = d.role === 'super_admin' ? ' · Super Admin' : (d.role === 'admin' ? ' · Admin' : '');
      return '<option value="' + esc(d.userId) + '">' + esc(d.name) + tag + (d.status !== 'Approved' ? ' (' + esc(d.status) + ')' : '') + '</option>';
    }).join('');
  qsa('.devotee-picker').forEach(function (sel) { var v = sel.value; sel.innerHTML = opts; sel.value = v; });
}

function openAddDevotee() {
  $('detailTitle').textContent = 'Add Devotee';
  $('detailBody').innerHTML =
    '<form id="newDevForm" class="form" novalidate>' +
    '<p class="muted" style="margin-bottom:12px">The account is approved immediately — no approval needed.</p>' +
    '<div class="grid-2">' +
    '<label class="field"><span>Full Name *</span><input id="ndName" maxlength="60" /></label>' +
    '<label class="field"><span>Mobile</span><input id="ndMobile" type="tel" maxlength="15" /></label>' +
    '<label class="field"><span>Username *</span><input id="ndUser" maxlength="30" autocapitalize="none" autocomplete="off" /></label>' +
    '<label class="field"><span>Password (6+ chars) *</span><input id="ndPass" type="text" autocomplete="off" /></label>' +
    '<label class="field"><span>Pledge (books)</span><input id="ndPledge" type="number" min="0" placeholder="e.g. 108" /></label>' +
    (isSuperAdmin() ? '<label class="field"><span>Role</span><select id="ndRole"><option value="devotee">Devotee</option><option value="admin">Admin</option><option value="super_admin">Super Admin</option></select></label>' : '') +
    '</div><button class="btn btn-primary btn-block" id="ndSave" type="submit">Create &amp; Approve</button></form>';
  show($('detailModal'));
  $('newDevForm').onsubmit = function (e) {
    e.preventDefault();
    busyBtn($('ndSave'), true, 'Saving...');
    authed('adminCreateDevotee', {
      name: $('ndName').value.trim(), mobile: $('ndMobile').value.trim(),
      username: $('ndUser').value.trim(), password: $('ndPass').value, pledge: $('ndPledge').value,
      role: $('ndRole') ? $('ndRole').value : 'devotee'
    }).then(function (r) {
      toast(r.ok ? r.data.message : r.error, r.ok ? 'success' : 'error');
      if (r.ok) { hide($('detailModal')); loadAdmin(); }
    }).finally(function () { if ($('ndSave')) busyBtn($('ndSave'), false); });
  };
}

function fillBuyerEntries() {
  var sel = $('buyerEntry');
  var current = sel.value;
  var forId = $('buyerFor') ? $('buyerFor').value : '';
  var list = forId ? state.adminEntries.filter(function (e2) { return String(e2.userId) === String(forId); }) : state.myEntries;
  sel.innerHTML = '<option value="">— No specific entry —</option>' + list.map(function (e2) {
    return '<option value="' + esc(e2.entryId) + '">' + esc(e2.date) + ' — ' + esc(e2.location) + ' (' + e2.totalBooks + ' books)</option>';
  }).join('');
  sel.value = current;
}

// ---------- Devotee: history ----------
function renderHistory() {
  var body = $('historyBody');
  body.innerHTML = state.myEntries.map(function (e2) {
    var editable = e2.adminVerified !== 'Yes';
    return '<tr>' +
      '<td>' + esc(e2.date) + '</td>' +
      '<td>' + esc(e2.location) + bookSummary(e2) + '</td>' +
      '<td>' + e2.booksSold + '</td><td>' + e2.booksSponsored + '</td><td><strong>' + e2.totalBooks + '</strong></td>' +
      '<td>' + fmtRs(e2.amount) + '</td>' +
      '<td>' + esc(e2.paymentMode) + '</td>' +
      '<td><span class="badge ' + badgeClass(e2.adminVerified) + '">' + esc(e2.adminVerified) + '</span></td>' +
      '<td>' +
      (e2.screenshotUrl ? '<img class="entry-shot" src="' + esc(e2.screenshotUrl) + '" data-full="' + esc(e2.screenshotUrl) + '" alt="shot" />' : '') +
      (editable ? '<button class="mini-link" data-edit="' + esc(e2.entryId) + '">Edit</button>' +
        '<button class="mini-link danger" data-del="' + esc(e2.entryId) + '">Delete</button>' : '') +
      '</td></tr>';
  }).join('') || '';
  hide($('historyEmpty'));
  if (!state.myEntries.length) show($('historyEmpty'));

  body.onclick = function (ev) {
    var t = ev.target;
    if (t.classList.contains('entry-shot')) return openLightbox(t.dataset.full);
    var editId = t.getAttribute('data-edit'), delId = t.getAttribute('data-del');
    if (delId) {
      if (confirm('Delete this entry?')) {
        authed('deleteEntry', { entryId: delId }).then(function (r) {
          toast(r.ok ? r.data.message : r.error, r.ok ? 'success' : 'error');
          if (r.ok) refreshDevotee();
        });
      }
    }
    if (editId) {
      var entry = state.myEntries.filter(function (x) { return x.entryId === editId; })[0];
      if (entry) openEditModal(entry);
    }
  };
}

function openEditModal(entry) {
  var html = '<div class="form">' +
    '<label class="field"><span>Date</span><input id="edDate" type="date" value="' + esc(entry.date) + '" /></label>' +
    '<label class="field"><span>Location</span><input id="edLoc" type="text" value="' + esc(entry.location) + '" /></label>' +
    '<div class="field"><span>Books by category</span><div id="edBooks"></div></div>' +
    '<label class="field"><span>Payment Mode</span><select id="edMode"><option>Cash</option><option>UPI</option><option>Card</option></select></label>' +
    '<label class="field"><span>Notes</span><textarea id="edNotes" rows="2">' + esc(entry.notes) + '</textarea></label>' +
    '<button class="btn btn-primary btn-block" id="edSave">Save Changes</button></div>';
  $('detailBody').innerHTML = html;
  $('detailTitle').textContent = 'Edit Entry ' + entry.entryId;
  renderBookBox($('edBooks'), entryBookVals(entry));
  $('edMode').value = ['Cash', 'UPI', 'Card'].indexOf(entry.paymentMode) !== -1 ? entry.paymentMode : 'Cash';
  show($('detailModal'));
  $('edSave').onclick = function () {
    busyBtn($('edSave'), true, 'Saving...');
    authed('updateEntry', {
      entryId: entry.entryId, date: $('edDate').value, location: $('edLoc').value.trim(),
      books: readBooks($('edBooks')).books, paymentMode: $('edMode').value, notes: $('edNotes').value.trim()
    }).then(function (r) {
      if (r.ok) { hide($('detailModal')); toast('Entry updated successfully.'); refreshDevotee(); }
      else toast(r.error, 'error');
    }).finally(function () { busyBtn($('edSave'), false); });
  };
}

function openLightbox(url) {
  if (!url) return;
  $('lightboxImg').src = url;
  show($('lightbox'));
}

function badgeClass(v) {
  return v === 'Yes' ? 'yes' : (v === 'No' ? 'no' : 'pending');
}

// ---------- Admin ----------
function loadAdmin() {
  spinner(true);
  Promise.all([authed('adminOverview'), authed('adminDevotees'), authed('adminAllEntries'), authed('adminAllBuyers')]).then(function (rs) {
    if (rs[3] && rs[3].ok) { state.adminBuyers = rs[3].data || []; renderAdminBuyers(); }
    if (rs[0].ok) renderAdminOverview(rs[0].data);
    if (rs[1].ok) { state.adminDevotees = rs[1].data || []; renderAdminTable(); fillDevoteePickers(); }
    if (rs[2].ok) { state.adminEntries = rs[2].data || []; renderAllEntries(); }
  }).finally(function () { spinner(false); });
}

function renderAdminOverview(d) {
  $('adDevotees').textContent = d.totalDevotees;
  $('adPledge').textContent = d.totalPledge;
  $('adBooks').textContent = d.totalBooks;
  $('adAmount').textContent = fmtRs(d.totalAmount);
  $('adPending').textContent = d.pendingVerification;
  $('adVerified').textContent = d.verifiedEntries;

  var medals = ['🥇', '🥈', '🥉', '4.', '5.'];
  $('lbList').innerHTML = d.leaderboard.map(function (p, i) {
    return '<li><span><span class="medal">' + medals[i] + '</span>' + esc(p.name) + '</span><strong>' + p.books + ' books</strong></li>';
  }).join('');

  if (state.lbChart) state.lbChart.destroy();
  state.lbChart = new Chart($('lbChart'), {
    type: 'bar',
    data: {
      labels: d.leaderboard.map(function (p) { return p.name; }),
      datasets: [{ label: 'Books', data: d.leaderboard.map(function (p) { return p.books; }), backgroundColor: '#4A7FA8', borderRadius: 6 }]
    },
    options: { indexAxis: 'y', plugins: { legend: { display: false } } }
  });

  if (state.pctChart) state.pctChart.destroy();
  var devs = state.adminDevotees.filter(function (x) { return x.pledge > 0; }).slice(0, 10);
  state.pctChart = new Chart($('pctChart'), {
    type: 'bar',
    data: {
      labels: devs.map(function (x) { return x.name; }),
      datasets: [{ label: '% Complete', data: devs.map(function (x) { return x.pctComplete; }), backgroundColor: '#E8A04B', borderRadius: 6 }]
    },
    options: { plugins: { legend: { display: false } }, scales: { y: { beginAtZero: true, max: 100 } } }
  });

  if (state.trendChart) state.trendChart.destroy();
  state.trendChart = new Chart($('trendChart'), {
    type: 'line',
    data: {
      labels: d.trend.map(function (t) { return t.date; }),
      datasets: [{ label: 'Books per day', data: d.trend.map(function (t) { return t.books; }), borderColor: '#14213D', backgroundColor: 'rgba(74,127,168,0.2)', fill: true, cubicInterpolationMode: 'monotone', pointRadius: 4 }]
    },
    options: { maintainAspectRatio: false, plugins: { legend: { display: false } }, scales: { y: { beginAtZero: true, ticks: { precision: 0 } } } }
  });
}

var sortKey = 'total', sortDir = -1;
function sortBy(key) {
  if (sortKey === key) sortDir = -sortDir; else { sortKey = key; sortDir = 1; }
  qsa('#devoteeTable th').forEach(function (th) { th.classList.remove('sort-asc', 'sort-desc'); });
  var th = document.querySelector('#devoteeTable th[data-sort="' + key + '"]');
  if (th) th.classList.add(sortDir === 1 ? 'sort-asc' : 'sort-desc');
  renderAdminTable();
}

function applyFilters() {
  var name = $('fName').value.trim().toLowerCase();
  var from = $('fFrom').value, to = $('fTo').value;
  var loc = $('fLocation').value.trim().toLowerCase();
  var mode = $('fMode').value, ver = $('fVerified').value;
  var minB = parseInt($('fMinBooks').value, 10), maxB = parseInt($('fMaxBooks').value, 10);
  var minA = parseFloat($('fMinAmt').value), maxA = parseFloat($('fMaxAmt').value);

  var rows = state.adminDevotees.filter(function (d) {
    if (state.statusFilter && d.status !== state.statusFilter) return false;
    if (name && d.name.toLowerCase().indexOf(name) === -1) return false;
    if (from && d.lastActive && d.lastActive < from) return false;
    if (to && d.lastActive && d.lastActive > to) return false;
    return true;
  });
  if (!loc && !mode && !ver && isNaN(minB) && isNaN(maxB) && isNaN(minA) && isNaN(maxA)) return rows;

  // entry-level filters -> keep devotees having at least one matching entry
  var matched = {};
  state.adminEntries.forEach(function (e2) {
    if (loc && String(e2.location).toLowerCase().indexOf(loc) === -1) return;
    if (mode && e2.paymentMode !== mode) return;
    if (ver && e2.adminVerified !== ver) return;
    if (!isNaN(minB) && e2.totalBooks < minB) return;
    if (!isNaN(maxB) && e2.totalBooks > maxB) return;
    if (!isNaN(minA) && e2.amount < minA) return;
    if (!isNaN(maxA) && e2.amount > maxA) return;
    matched[e2.userId] = true;
  });
  return rows.filter(function (d) { return matched[d.userId]; });
}

function sumBy(arr, k) { return arr.reduce(function (s, x) { return s + (Number(x[k]) || 0); }, 0); }
function sumStrip(el, items) {
  el.innerHTML = items.map(function (i) { return '<div class="sum-item"><b>' + i[1] + '</b><span>' + i[0] + '</span></div>'; }).join('');
}

function renderMyBuyers() {
  var q = $('myBuyerSearch').value.trim().toLowerCase(), s = $('myBuyerSort').value;
  var all = state.myBuyers;
  var rows = all.filter(function (b) {
    return !q || (b.buyerName + ' ' + b.mobile + ' ' + b.addressLocation).toLowerCase().indexOf(q) !== -1;
  });
  rows.sort(function (a, b) {
    if (s === 'books') return b.booksTaken - a.booksTaken;
    if (s === 'amount') return b.amount - a.amount;
    if (s === 'name') return String(a.buyerName).localeCompare(String(b.buyerName));
    var c = String(b.createdAt).localeCompare(String(a.createdAt));
    return s === 'old' ? -c : c;
  });
  $('myBuyerCount').textContent = all.length;
  sumStrip($('myBuyerSum'), [['New Devotees', rows.length], ['Books', sumBy(rows, 'booksTaken')], ['Amount', fmtRs(sumBy(rows, 'amount'))]]);
  $('myBuyerList').innerHTML = rows.map(function (b) {
    return '<div class="card buyer-card">' +
      (b.photoUrl ? '<img class="entry-shot buyer-pic" src="' + esc(b.photoUrl) + '" data-full="' + esc(b.photoUrl) + '" alt="buyer" />' : '<div class="buyer-pic ph">👤</div>') +
      '<div class="buyer-info"><div class="buyer-name">' + esc(b.buyerName) + '</div>' +
      '<div class="muted">' + (b.mobile ? '📞 ' + esc(b.mobile) : '') + (b.addressLocation ? ' · 📍 ' + esc(b.addressLocation) : '') + '</div>' +
      '<div class="muted">' + esc(String(b.createdAt).slice(0, 10)) + '</div></div>' +
      '<div class="buyer-num"><b>' + b.booksTaken + '</b><span>books</span><em>' + fmtRs(b.amount) + '</em></div></div>';
  }).join('');
  $('myBuyerList').onclick = function (ev) { if (ev.target.classList.contains('entry-shot')) openLightbox(ev.target.dataset.full); };
  $('myBuyerEmpty').classList.toggle('hidden', rows.length > 0);
}

function renderAdminBuyers() {
  var q = $('adBuyerSearch').value.trim().toLowerCase(), s = $('adBuyerSort').value;
  var all = state.adminBuyers;
  var rows = all.filter(function (b) {
    return !q || (b.buyerName + ' ' + b.mobile + ' ' + b.addressLocation + ' ' + b.devoteeName).toLowerCase().indexOf(q) !== -1;
  });
  rows.sort(function (a, b) {
    if (s === 'books') return b.booksTaken - a.booksTaken;
    if (s === 'amount') return b.amount - a.amount;
    if (s === 'name') return String(a.buyerName).localeCompare(String(b.buyerName));
    if (s === 'devotee') return String(a.devoteeName).localeCompare(String(b.devoteeName));
    return String(b.createdAt).localeCompare(String(a.createdAt));
  });
  $('adBuyerCount').textContent = all.length;
  sumStrip($('adBuyerSum'), [['New Devotees', rows.length], ['Books', sumBy(rows, 'booksTaken')], ['Amount', fmtRs(sumBy(rows, 'amount'))]]);
  state.viewBuyers = rows;
  $('adBuyerBody').innerHTML = rows.map(function (b) {
    return '<tr><td><strong>' + esc(b.buyerName) + '</strong></td><td>' + esc(b.mobile || '—') + '</td><td>' + esc(b.addressLocation || '—') + '</td>' +
      '<td>' + b.booksTaken + '</td><td>' + fmtRs(b.amount) + '</td><td>' + esc(b.devoteeName) + '</td><td>' + esc(String(b.createdAt).slice(0, 10)) + '</td>' +
      '<td>' + (b.photoUrl ? '<img class="entry-shot" src="' + esc(b.photoUrl) + '" data-full="' + esc(b.photoUrl) + '" alt="buyer" />' : '—') + '</td></tr>';
  }).join('');
  $('adBuyerBody').onclick = function (ev) { if (ev.target.classList.contains('entry-shot')) openLightbox(ev.target.dataset.full); };
  $('adBuyerEmpty').classList.toggle('hidden', rows.length > 0);
}

// Pledge ke kitne paas hai uske hisaab se rang
function pledgeClass(d) {
  if (!d.pledge) return 'pc-none';
  var p = d.total / d.pledge * 100;
  return p >= 100 ? 'pc-done' : p >= 75 ? 'pc-near' : p >= 40 ? 'pc-mid' : 'pc-low';
}

function downloadCSV(name, head, rows) {
  var cell = function (v) {
    var s = String(v == null ? '' : v);
    if (/^[=+\-@]/.test(s)) s = "'" + s; // spreadsheet formula guard
    return '"' + s.replace(/"/g, '""') + '"';
  };
  var csv = [head].concat(rows).map(function (r) { return r.map(cell).join(','); }).join('\r\n');
  var blob = new Blob(['\ufeff' + csv], { type: 'text/csv;charset=utf-8' });
  var a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = name + '-' + new Date().toISOString().slice(0, 10) + '.csv';
  a.click();
  setTimeout(function () { URL.revokeObjectURL(a.href); }, 1000);
  toast('CSV downloaded (' + rows.length + ' rows).');
}

// Jo list screen par dikh rahi hai (filter + sort ke saath) wahi export hoti hai
function exportDevoteesCSV() {
  var rows = state.viewDevotees || [];
  if (!rows.length) return toast('Nothing to export.', 'error');
  downloadCSV('devotees', ['Name', 'Role', 'Mobile', 'Username', 'Pledge', 'Distribution', 'Sponsored', 'Total Books', 'Amount', '% Complete', 'Last Active', 'New Devotees', 'Status'],
    rows.map(function (d) {
      return [d.name, roleLabel(d.role), d.mobile, d.username, d.pledge, d.sold, d.sponsored, d.total, d.amount, d.pctComplete + '%', d.lastActive || '', d.buyers || 0, d.status];
    }));
}
function exportBuyersCSV() {
  var rows = state.viewBuyers || [];
  if (!rows.length) return toast('Nothing to export.', 'error');
  downloadCSV('new-devotees', ['Name', 'Mobile', 'Address', 'Books', 'Amount', 'Added by', 'Date'],
    rows.map(function (b) { return [b.buyerName, b.mobile, b.addressLocation, b.booksTaken, b.amount, b.devoteeName, String(b.createdAt).slice(0, 10)]; }));
}

// Excel jaisi rangeen sheet banakar uska screenshot WhatsApp par share karo
function shareSheet(title, subtitle, head, rowsHtml, totals) {
  var box = document.createElement('div');
  box.className = 'share-sheet';
  box.innerHTML =
    '<div class="ss-head"><img src="logo.png" alt="" /><div><b>ISKCON Centre-17 · ' + esc(title) + '</b>' +
    '<span>' + esc(subtitle) + ' · ' + new Date().toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' }) + '</span></div></div>' +
    '<table><thead><tr><th>#</th>' + head.map(function (x) { return '<th>' + esc(x) + '</th>'; }).join('') + '</tr></thead><tbody>' +
    rowsHtml.map(function (r, i) { return '<tr><td>' + (i + 1) + '</td>' + r + '</tr>'; }).join('') +
    '</tbody>' + (totals ? '<tfoot><tr><td></td>' + totals.map(function (x) { return '<td>' + x + '</td>'; }).join('') + '</tr></tfoot>' : '') + '</table>';
  document.body.appendChild(box);
  var p = shareScreenshot(box, title);
  var done = function () { box.remove(); };
  if (p && p.then) p.then(done, done); else setTimeout(done, 3000);
}

function activeFilterText() {
  var parts = [];
  if (state.statusFilter) parts.push(state.statusFilter);
  if ($('fName').value.trim()) parts.push('Name: ' + $('fName').value.trim());
  if ($('fFrom').value || $('fTo').value) parts.push(($('fFrom').value || '…') + ' → ' + ($('fTo').value || '…'));
  if ($('fLocation').value.trim()) parts.push('Location: ' + $('fLocation').value.trim());
  if ($('fMode').value) parts.push($('fMode').value);
  if ($('fVerified').value) parts.push('Verified: ' + $('fVerified').value);
  return parts.length ? 'Filter: ' + parts.join(', ') : 'All devotees';
}

function shareDevoteesSheet() {
  var rows = state.viewDevotees || [];
  if (!rows.length) return toast('Nothing to share.', 'error');
  var stCls = function (s) { return s === 'Approved' ? 'yes' : s === 'Rejected' ? 'no' : 'pending'; };
  shareSheet('Devotees Report', activeFilterText(),
    ['Name', 'Pledge', 'Distribution', 'Sponsored', 'Total', 'Amount', '% Done', 'New Devotees', 'Status'],
    rows.map(function (d) {
      return '<td class="ss-name">' + esc(d.name) + (d.role && d.role !== 'devotee' ? ' <small>(' + roleLabel(d.role) + ')</small>' : '') + '</td>' +
        '<td>' + d.pledge + '</td><td>' + d.sold + '</td><td>' + d.sponsored + '</td>' +
        '<td><span class="total-pill ' + pledgeClass(d) + '">' + d.total + '</span></td>' +
        '<td>' + fmtRs(d.amount) + '</td><td class="' + pledgeClass(d) + '">' + (d.pledge ? d.pctComplete + '%' : '—') + '</td>' +
        '<td>' + (d.buyers || 0) + '</td><td><span class="badge ' + stCls(d.status) + '">' + esc(d.status) + '</span></td>';
    }),
    ['<b>Total</b>', sumBy(rows, 'pledge'), sumBy(rows, 'sold'), sumBy(rows, 'sponsored'), '<b>' + sumBy(rows, 'total') + '</b>', fmtRs(sumBy(rows, 'amount')), '', sumBy(rows, 'buyers'), '']);
}

function shareBuyersSheet() {
  var rows = state.viewBuyers || [];
  if (!rows.length) return toast('Nothing to share.', 'error');
  var q = $('adBuyerSearch').value.trim();
  shareSheet('New Devotees', q ? 'Search: ' + q : 'All new devotees',
    ['Name', 'Mobile', 'Address', 'Books', 'Amount', 'Added by', 'Date'],
    rows.map(function (b) {
      return '<td class="ss-name">' + esc(b.buyerName) + '</td><td>' + esc(b.mobile || '—') + '</td><td>' + esc(b.addressLocation || '—') + '</td>' +
        '<td><b>' + b.booksTaken + '</b></td><td>' + fmtRs(b.amount) + '</td><td>' + esc(b.devoteeName) + '</td><td>' + esc(String(b.createdAt).slice(0, 10)) + '</td>';
    }),
    ['<b>Total</b>', '', '', '<b>' + sumBy(rows, 'booksTaken') + '</b>', fmtRs(sumBy(rows, 'amount')), '', '']);
}

function renderAdminTable() {
  var allD = state.adminDevotees;
  $('cAll').textContent = allD.length;
  ['Approved', 'Pending', 'Rejected'].forEach(function (st) {
    $('c' + st).textContent = allD.filter(function (d) { return d.status === st; }).length;
  });
  $('devCount').textContent = allD.length;
  var rows = applyFilters();
  sumStrip($('devSum'), [['Showing', rows.length], ['Pledge', sumBy(rows, 'pledge')], ['Distribution', sumBy(rows, 'sold')], ['Sponsored', sumBy(rows, 'sponsored')],
    ['Total Books', sumBy(rows, 'total')], ['Amount', fmtRs(sumBy(rows, 'amount'))]]);
  if (sortKey) {
    rows = rows.slice().sort(function (a, b) {
      var va = a[sortKey], vb = b[sortKey];
      if (typeof va === 'number') return (va - vb) * sortDir;
      return String(va).localeCompare(String(vb)) * sortDir;
    });
  }
  state.viewDevotees = rows;
  $('devoteeBody').innerHTML = rows.map(function (d) {
    return '<tr data-user="' + esc(d.userId) + '" class="clickable-row">' +
      '<td><strong>' + esc(d.name) + '</strong>' + (d.role && d.role !== 'devotee' ? ' <span class="badge status">' + roleLabel(d.role) + '</span>' : '') + '<br><small class="muted">' + esc(d.mobile) + '</small></td>' +
      '<td>' + d.pledge + '</td><td>' + d.sold + '</td><td>' + d.sponsored + '</td>' +
      '<td><span class="total-pill ' + pledgeClass(d) + '" title="' + (d.pledge ? d.pctComplete + '% of pledge' : 'No pledge set') + '">' + d.total + '</span></td><td>' + fmtRs(d.amount) + '</td>' +
      '<td>' + d.pctComplete + '%</td><td>' + esc(d.lastActive || '—') + '</td><td>' + (d.buyers || 0) + '</td>' +
      '<td><span class="badge ' + (d.status === 'Approved' ? 'yes' : d.status === 'Rejected' ? 'no' : 'pending') + '">' + esc(d.status) + '</span></td></tr>';
  }).join('') || '';
  hide($('devoteeEmpty'));
  if (!rows.length) show($('devoteeEmpty'));

  $('devoteeBody').onclick = function (ev) {
    var tr = ev.target.closest('tr[data-user]');
    if (tr) openDevoteeDetail(tr.dataset.user);
  };
}

function renderAllEntries() {
  var users = {};
  state.adminDevotees.forEach(function (d) { users[d.userId] = d.name; });
  if (state.user) users[state.user.userId] = users[state.user.userId] || state.user.name;
  // Pending pehle, phir No, phir Yes; har group mein nayi date upar
  var order = { Pending: 0, No: 1, Yes: 2 };
  var rank = function (v) { return order[v] == null ? 0 : order[v]; };
  var sorted = state.adminEntries.slice().sort(function (a, b) {
    return (rank(a.adminVerified) - rank(b.adminVerified)) || String(b.date).localeCompare(String(a.date));
  });
  $('pendingCount').textContent = sorted.filter(function (e2) { return e2.adminVerified === 'Pending'; }).length;
  $('allEntriesBody').innerHTML = sorted.map(function (e2) {
    return '<tr class="' + (e2.adminVerified === 'Pending' ? 'row-pending' : '') + '">' +
      '<td>' + esc(e2.date) + '</td>' +
      '<td>' + esc(e2.userName || users[e2.userId] || e2.userId) + '</td>' +
      '<td>' + esc(e2.location) + bookSummary(e2) + '</td>' +
      '<td>' + e2.totalBooks + '</td><td>' + fmtRs(e2.amount) + '</td><td>' + esc(e2.paymentMode) + '</td>' +
      '<td>' + (e2.screenshotUrl ? '<img class="entry-shot" src="' + esc(e2.screenshotUrl) + '" data-full="' + esc(e2.screenshotUrl) + '" alt="shot" />' : '—') + '</td>' +
      '<td><select class="verify-select v-' + esc(e2.adminVerified) + '" data-verify="' + esc(e2.entryId) + '">' +
        ['Pending', 'Yes', 'No'].map(function (o) {
          return '<option' + (e2.adminVerified === o ? ' selected' : '') + '>' + o + '</option>';
        }).join('') + '</select></td></tr>';
  }).join('');

  $('allEntriesBody').onchange = function (ev) {
    var sel = ev.target;
    if (sel.dataset.verify) {
      authed('setVerification', { entryId: sel.dataset.verify, adminVerified: sel.value }).then(function (r) {
        toast(r.ok ? r.data.message : r.error, r.ok ? 'success' : 'error');
        if (r.ok) loadAdmin();
      });
    }
  };
  $('allEntriesBody').onclick = function (ev) {
    if (ev.target.classList.contains('entry-shot')) openLightbox(ev.target.dataset.full);
  };
}

function openDevoteeDetail(userId) {
  spinner(true);
  authed('adminUserDetail', { userId: userId }).then(function (r) {
    if (!r.ok) return toast(r.error, 'error');
    var d = r.data;
    $('detailTitle').textContent = d.user.name + ' (' + d.user.username + ')';
    var html = '<p class="muted">Role: ' + roleLabel(d.user.role) + ' | Pledge: ' + d.user.pledge + ' | Status: ' + esc(d.user.status) + ' | Mobile: ' + esc(d.user.mobile) + '</p>';
    html += '<details class="edit-box"><summary>✏️ Edit details</summary><div class="grid-2">' +
      '<label class="field"><span>Name *</span><input id="edName" maxlength="60" value="' + esc(d.user.name) + '" /></label>' +
      '<label class="field"><span>Mobile</span><input id="edMobile" type="tel" maxlength="15" value="' + esc(d.user.mobile) + '" /></label>' +
      '<label class="field"><span>Pledge (books)</span><input id="edPledge" type="number" min="0" value="' + (d.user.pledge || 0) + '" /></label>' +
      (isSuperAdmin() ? '<label class="field"><span>Role</span><select id="edRole">' + ['devotee', 'admin', 'super_admin'].map(function (r) {
        return '<option value="' + r + '"' + (d.user.role === r ? ' selected' : '') + '>' + roleLabel(r) + '</option>'; }).join('') + '</select></label>' : '') +
      '</div><button class="btn btn-primary btn-sm" id="btnSaveUser" type="button">Save details</button></details>';

    html += '<h4>Entries (' + d.entries.length + ')</h4><div class="table-wrap"><table class="data-table"><thead><tr><th>Date</th><th>Location</th><th>Total</th><th>₹</th><th>Verified</th><th>Screenshot</th></tr></thead><tbody>' +
      d.entries.map(function (e2) {
        return '<tr><td>' + esc(e2.date) + '</td><td>' + esc(e2.location) + bookSummary(e2) + '</td><td>' + e2.totalBooks + '</td><td>' + fmtRs(e2.amount) + '</td><td>' + esc(e2.adminVerified) + '</td><td>' +
          (e2.screenshotUrl ? '<img class="entry-shot" src="' + esc(e2.screenshotUrl) + '" data-full="' + esc(e2.screenshotUrl) + '" alt="shot" />' : '—') + '</td></tr>';
      }).join('') + '</tbody></table></div>';

    html += '<h4>New Devotees (' + d.buyers.length + ')</h4><div class="photo-grid">' +
      d.buyers.map(function (b) {
        return '<div class="card" style="padding:10px;min-width:150px">' +
          (b.photoUrl ? '<img src="' + esc(b.photoUrl) + '" data-full="' + esc(b.photoUrl) + '" class="entry-shot" style="width:80px;height:80px" alt="buyer" />' : '') +
          '<div style="font-weight:700;margin-top:6px">' + esc(b.buyerName) + '</div>' +
          '<div class="muted">' + esc(b.mobile || '') + '</div>' +
          '<div class="muted">' + b.booksTaken + ' books · ' + fmtRs(b.amount) + '</div></div>';
      }).join('') + '</div>';

    html += '<h4>Admin Actions</h4><div class="btn-row">' +
      '<button class="btn btn-sm ' + (d.user.status === 'Approved' ? 'btn-ghost' : 'btn-primary') + '" id="btnApprove">' + (d.user.status === 'Approved' ? 'Already approved' : 'Approve') + '</button>' +
      '<button class="btn btn-sm btn-ghost" id="btnResetPass">Password Reset</button>' +
      '<button class="btn btn-sm btn-accent" id="btnEntryFor">+ Add Entry</button></div>';

    $('detailBody').innerHTML = html;
    show($('detailModal'));

    $('btnApprove').onclick = function () {
      authed('setUserStatus', { userId: userId, status: 'Approved' }).then(function (r2) {
        toast(r2.ok ? r2.data.message : r2.error, r2.ok ? 'success' : 'error');
        if (r2.ok) { hide($('detailModal')); loadAdmin(); }
      });
    };
    $('btnSaveUser').onclick = function () {
      authed('adminUpdateUser', {
        userId: userId, name: $('edName').value.trim(), mobile: $('edMobile').value.trim(),
        pledge: $('edPledge').value, role: $('edRole') ? $('edRole').value : ''
      }).then(function (r2) {
        toast(r2.ok ? r2.data.message : r2.error, r2.ok ? 'success' : 'error');
        if (!r2.ok) return;
        if (state.user && userId === state.user.userId) {
          state.user.name = $('edName').value.trim();
          saveSession(getToken(), state.user);
          $('userBadge').textContent = state.user.name + ' · ' + roleLabel(state.user.role);
          if ($('greet')) $('greet').textContent = 'Hare Krishna, ' + state.user.name + ' 🙏';
        }
        hide($('detailModal')); loadAdmin();
      });
    };
    $('btnEntryFor').onclick = function () {
      hide($('detailModal'));
      $('entryFor').value = userId;
      switchView('addEntry');
    };
    $('btnResetPass').onclick = function () {
      var np = prompt('New password (6+ characters):');
      if (!np) return;
      authed('resetPassword', { userId: userId, newPassword: np }).then(function (r2) {
        toast(r2.ok ? r2.data.message : r2.error, r2.ok ? 'success' : 'error');
      });
    };
    $('detailBody').querySelectorAll('.entry-shot').forEach(function (img) {
      img.addEventListener('click', function () { openLightbox(img.dataset.full); });
    });
  }).finally(function () { spinner(false); });
}

// ---------- WhatsApp screenshot share ----------
function shareScreenshot(el, title) {
  if (!el || !window.html2canvas) return toast('The screenshot library could not be loaded.', 'error');
  toast('Preparing screenshot...');
  return html2canvas(el, { backgroundColor: '#FDF9F3', scale: 2 }).then(function (canvas) {
    canvas.toBlob(function (blob) {
      if (!blob) return toast('The screenshot could not be created.', 'error');
      var file = new File([blob], 'iskcon17-distribution.png', { type: 'image/png' });
      var text = title + ' — ISKCON Centre-17, Gurgaon';
      if (navigator.canShare && navigator.canShare({ files: [file] })) {
        navigator.share({ files: [file], title: text, text: text }).catch(function () {});
      } else {
        // Fallback: download image + open wa.me
        var a = document.createElement('a');
        a.href = URL.createObjectURL(blob);
        a.download = file.name;
        a.click();
        URL.revokeObjectURL(a.href);
        window.open('https://wa.me/?text=' + encodeURIComponent(text + ' (the screenshot was downloaded; attach it in WhatsApp)'), '_blank');
      }
    }, 'image/png');
  }).catch(function () { toast('The screenshot could not be created.', 'error'); });
}
