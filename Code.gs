/**
 * ISKCON Centre-17 — Book Distribution Tracker
 * Google Apps Script Web App backend (Google Sheets as DB + Google Drive for images)
 *
 * Deploy: Run setup() once, then Deploy > New deployment > Web app
 *         Execute as: Me | Who has access: Anyone
 */

var SPREADSHEET_ID = ''; // Leave blank: a new sheet is created/linked automatically by setup()

var DEFAULT_SUPER_ADMIN = {
  name: 'Super Admin',
  mobile: '+91 70423 59871',
  username: 'admin',
  password: 'Admin@123', // CHANGE THIS after first login
  role: 'super_admin',
  pledge: 1000
};

var SHEETS = {
  Users: ['UserID', 'Name', 'Mobile', 'Username', 'PasswordHash', 'Salt', 'Role', 'Pledge', 'Status', 'CreatedAt'],
  Distribution: ['EntryID', 'UserID', 'Date', 'Location', 'BooksSold', 'BooksSponsored', 'TotalBooks', 'AmountCollected', 'PaymentMode', 'PaymentScreenshotURL', 'Notes', 'AdminVerified', 'VerifiedBy', 'CreatedAt', 'BookDetails'],
  Buyers: ['BuyerID', 'UserID', 'DistributionEntryID', 'BuyerName', 'Mobile', 'AddressLocation', 'BooksTaken', 'Amount', 'PhotoURL', 'CreatedAt'],
  Sessions: ['Token', 'UserID', 'Expiry']
};

// ---------- Web App entry point ----------

function doPost(e) {
  var lock = LockService.getScriptLock();
  try {
    lock.waitLock(30000);
  } catch (err) {
    return jsonOut({ ok: false, error: 'The server is busy. Please try again.' });
  }
  try {
    var body = {};
    try {
      body = JSON.parse(e.postData.contents);
    } catch (err) {
      return jsonOut({ ok: false, error: 'Invalid request.' });
    }
    var action = String(body.action || '');
    var result = handleAction(action, body);
    return jsonOut(result);
  } catch (err) {
    return jsonOut({ ok: false, error: 'Server error: ' + err.message });
  } finally {
    lock.releaseLock();
  }
}

function doGet(e) {
  return jsonOut({ ok: true, data: { service: 'Book Distribution Tracker', status: 'running' } });
}

function handleAction(action, body) {
  switch (action) {
    case 'ping': return { ok: true, data: { pong: true } };

    // ---- Auth ----
    case 'register': return register(body);
    case 'login': return login(body);
    case 'logout': return logout(body);
    case 'me': return requireAuth(body, function (u) { return { ok: true, data: publicUser(u) }; });

    // ---- Devotee ----
    case 'addEntry': return requireAuth(body, function (u) { return addEntry(u, body); });
    case 'addBuyer': return requireAuth(body, function (u) { return addBuyer(u, body); });
    case 'myEntries': return requireAuth(body, function (u) { return myEntries(u); });
    case 'myBuyers': return requireAuth(body, function (u) { return myBuyers(u); });
    case 'myStats': return requireAuth(body, function (u) { return myStats(u); });
    case 'updateEntry': return requireAuth(body, function (u) { return updateEntry(u, body); });
    case 'deleteEntry': return requireAuth(body, function (u) { return deleteEntry(u, body); });

    // ---- Admin ----
    case 'adminOverview': return requireRole(body, ['admin', 'super_admin'], function (u) { return adminOverview(u); });
    case 'adminDevotees': return requireRole(body, ['admin', 'super_admin'], function (u) { return adminDevotees(u); });
    case 'adminAllEntries': return requireRole(body, ['admin', 'super_admin'], function (u) { return adminAllEntries(u); });
    case 'getImage': return requireAuth(body, function (u) { return getImage(body); });
    case 'adminCreateDevotee': return requireRole(body, ['admin', 'super_admin'], function (u) { return adminCreateDevotee(u, body); });
    case 'adminUpdateUser': return requireRole(body, ['admin', 'super_admin'], function (u) { return adminUpdateUser(u, body); });
    case 'adminAllBuyers': return requireRole(body, ['admin', 'super_admin'], function (u) { return adminAllBuyers(u); });
    case 'adminUserDetail': return requireRole(body, ['admin', 'super_admin'], function (u) { return adminUserDetail(u, body); });
    case 'setVerification': return requireRole(body, ['admin', 'super_admin'], function (u) { return setVerification(u, body); });
    case 'setUserStatus': return requireRole(body, ['admin', 'super_admin'], function (u) { return setUserStatus(u, body); });
    case 'resetPassword': return requireRole(body, ['admin', 'super_admin'], function (u) { return resetPassword(u, body); });
    case 'exportCSV': return requireRole(body, ['admin', 'super_admin'], function (u) { return exportCSV(u, body); });

    default: return { ok: false, error: 'Unknown action: ' + action };
  }
}

// ---------- Helpers: JSON / sanitization / hashing ----------

function jsonOut(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj)).setMimeType(ContentService.MimeType.JSON);
}

// Formula injection guard: values starting with =,+,-,@ get a leading apostrophe
function sanitize(v) {
  if (v === null || v === undefined) return '';
  var s = String(v);
  if (/^[=+\-@\t\r]/.test(s)) s = "'" + s;
  s = s.replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, '');
  return s;
}

function sanitizeHtml(v) {
  var s = sanitize(v);
  return s.replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

function hashPassword(password, salt) {
  var raw = Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, password + salt, Utilities.Charset.UTF_8);
  return raw.map(function (b) { var h = (b < 0 ? b + 256 : b).toString(16); return h.length === 1 ? '0' + h : h; }).join('');
}

function randomToken() {
  return Utilities.getUuid() + Utilities.getUuid().replace(/-/g, '');
}

function nowStr() {
  return Utilities.formatDate(new Date(), 'Asia/Kolkata', 'yyyy-MM-dd HH:mm:ss');
}

function todayStr() {
  return Utilities.formatDate(new Date(), 'Asia/Kolkata', 'yyyy-MM-dd');
}

// ---------- Sheet helpers ----------

function ss() {
  if (SPREADSHEET_ID) {
    return SpreadsheetApp.openById(SPREADSHEET_ID);
  }
  var props = PropertiesService.getScriptProperties();
  var id = props.getProperty('TRACKER_SHEET_ID');
  if (id) return SpreadsheetApp.openById(id);
  var active = SpreadsheetApp.getActiveSpreadsheet();
  if (active) {
    props.setProperty('TRACKER_SHEET_ID', active.getId());
    return active;
  }
  var s = SpreadsheetApp.create('Book Distribution Tracker DB');
  props.setProperty('TRACKER_SHEET_ID', s.getId());
  return s;
}

function getSheet(name) {
  var s = ss().getSheetByName(name);
  if (!s) throw new Error('Sheet "' + name + '" missing. Run setup() once from the Apps Script editor.');
  return s;
}

function nextId(prefix, sheet, col) {
  var last = sheet.getLastRow();
  if (last < 2) return prefix + '001';
  var values = sheet.getRange(2, col, last - 1, 1).getValues();
  var max = 0;
  for (var i = 0; i < values.length; i++) {
    var m = String(values[i][0]).match(/(\d+)$/);
    if (m) max = Math.max(max, parseInt(m[1], 10));
  }
  return prefix + ('00' + (max + 1)).slice(-3);
}

function findRowByValue(sheet, col, value) {
  var last = sheet.getLastRow();
  if (last < 2) return -1;
  var values = sheet.getRange(2, col, last - 1, 1).getValues();
  for (var i = 0; i < values.length; i++) {
    if (String(values[i][0]) === String(value)) return i + 2;
  }
  return -1;
}

// ---------- Setup ----------

function setup() {
  var lock = LockService.getScriptLock();
  lock.waitLock(30000);
  try {
    var book = ss();
    var usersSheet = book.getSheetByName('Users');
    if (!usersSheet) {
      usersSheet = createTab(book, 'Users', SHEETS.Users);
    } else {
      ensureHeaders(usersSheet, SHEETS.Users);
    }
    ensureDefaultSuperAdmin(usersSheet);
    ['Distribution', 'Buyers', 'Sessions'].forEach(function (n) {
      if (!book.getSheetByName(n)) createTab(book, n, SHEETS[n]);
      else ensureHeaders(book.getSheetByName(n), SHEETS[n]);
    });
    var sessionsSheet = getSheet('Sessions');
    if (sessionsSheet.getLastRow() > 1) {
      sessionsSheet.getRange(2, 1, sessionsSheet.getLastRow() - 1, SHEETS.Sessions.length).clearContent();
    }
  } finally {
    lock.releaseLock();
  }
  Logger.log('Setup complete. Sheet ID: ' + ss().getId());
}

function createTab(book, name, headers) {
  var sh = book.insertSheet(name);
  sh.getRange(1, 1, 1, headers.length).setValues([headers]).setFontWeight('bold');
  sh.setFrozenRows(1);
  return sh;
}

function ensureHeaders(sheet, headers) {
  var row = sheet.getRange(1, 1, 1, headers.length).getValues()[0];
  for (var i = 0; i < headers.length; i++) {
    if (row[i] !== headers[i]) {
      // New trailing column added later (e.g. BookDetails): add the header automatically
      if (i === headers.length - 1 && (row[i] === '' || row[i] == null)) { sheet.getRange(1, i + 1).setValue(headers[i]); continue; }
      throw new Error('Header mismatch in sheet "' + sheet.getName() + '" column ' + (i + 1));
    }
  }
}

function ensureDefaultSuperAdmin(usersSheet) {
  if (findRowByValue(usersSheet, 4, DEFAULT_SUPER_ADMIN.username) !== -1) return;
  var salt = Utilities.getUuid();
  usersSheet.appendRow([
    nextId('U', usersSheet, 1), DEFAULT_SUPER_ADMIN.name, DEFAULT_SUPER_ADMIN.mobile,
    DEFAULT_SUPER_ADMIN.username, hashPassword(DEFAULT_SUPER_ADMIN.password, salt), salt,
    DEFAULT_SUPER_ADMIN.role, DEFAULT_SUPER_ADMIN.pledge, 'Approved', nowStr()
  ]);
}

// ---------- Auth ----------

function register(body) {
  var name = sanitizeHtml(body.name || '').trim();
  var mobile = sanitize(body.mobile || '').trim();
  var username = sanitize(body.username || '').trim().toLowerCase();
  var password = String(body.password || '');
  var pledge = parseInt(body.pledge, 10) || 0;

  if (!name || !username || password.length < 6) {
    return { ok: false, error: 'Name, username, and a password with at least 6 characters are required.' };
  }
  if (!/^[0-9+\-\s]{7,15}$/.test(mobile)) {
    return { ok: false, error: 'Please enter a valid mobile number.' };
  }
  var users = getSheet('Users');
  if (findRowByValue(users, 4, username) !== -1) {
    return { ok: false, error: 'This username is already taken.' };
  }
  var salt = Utilities.getUuid();
  var photoUrl = saveBase64Image(body.photoData, 'user_' + username);
  users.appendRow([
    nextId('U', users, 1), name, mobile, username, hashPassword(password, salt), salt,
    'devotee', pledge, 'Pending', nowStr()
  ]);
  if (photoUrl) {
    // optional profile photo stored in Notes-like way: not a schema column, skip if absent
  }
  return { ok: true, data: { message: 'Registration submitted. Please wait for admin approval.', status: 'Pending' } };
}

function login(body) {
  var username = sanitize(body.username || '').trim().toLowerCase();
  var password = String(body.password || '');
  var users = getSheet('Users');
  var row = findRowByValue(users, 4, username);
  if (row === -1) return { ok: false, error: 'Invalid username or password.' };
  var vals = users.getRange(row, 1, 1, SHEETS.Users.length).getValues()[0];
  if (vals[8] !== 'Approved') return { ok: false, error: 'Your account is pending approval. Please contact an admin.' };
  if (hashPassword(password, vals[5]) !== vals[4]) return { ok: false, error: 'Invalid username or password.' };
  var token = randomToken();
  var expiry = Utilities.formatDate(new Date(Date.now() + 7 * 24 * 3600 * 1000), 'Asia/Kolkata', 'yyyy-MM-dd HH:mm:ss');
  getSheet('Sessions').appendRow([token, vals[0], expiry]);
  return { ok: true, data: { token: token, user: publicUser(vals) } };
}

function logout(body) {
  var sess = getSheet('Sessions');
  var row = findRowByValue(sess, 1, body.token || '');
  if (row !== -1) sess.deleteRow(row);
  return { ok: true, data: { message: 'Logged out' } };
}

function publicUser(vals) {
  return {
    userId: vals[0], name: vals[1], mobile: vals[2], username: vals[3],
    role: vals[6], pledge: Number(vals[7]) || 0, status: vals[8]
  };
}

// returns user row array or throws {authError}
function getUserFromToken(token) {
  if (!token) return null;
  var sess = getSheet('Sessions');
  var row = findRowByValue(sess, 1, token);
  if (row === -1) return null;
  var vals = sess.getRange(row, 1, 1, 3).getValues()[0];
  var expiry = new Date(String(vals[2]).replace(' ', 'T') + '+05:30');
  if (expiry.getTime() < Date.now()) { sess.deleteRow(row); return null; }
  var users = getSheet('Users');
  var uRow = findRowByValue(users, 1, vals[1]);
  if (uRow === -1) return null;
  return users.getRange(uRow, 1, 1, SHEETS.Users.length).getValues()[0];
}

function requireAuth(body, fn) {
  var u = getUserFromToken(body.token);
  if (!u) return { ok: false, error: 'unauthorized', needLogin: true };
  return fn(u);
}

function requireRole(body, roles, fn) {
  return requireAuth(body, function (u) {
    if (roles.indexOf(u[6]) === -1) return { ok: false, error: 'forbidden' };
    return fn(u);
  });
}

// ---------- Devotee actions ----------

function isAdminRole(u) { return u[6] === 'admin' || u[6] === 'super_admin'; }

/** Admin kisi aur devotee ke liye data daal sakta hai (body.forUserId). Returns user row or null. */
function resolveTarget(u, body) {
  var forId = sanitize(body.forUserId || '');
  if (!forId || forId === String(u[0]) || !isAdminRole(u)) return u;
  var users = getSheet('Users');
  var row = findRowByValue(users, 1, forId);
  if (row === -1) return null;
  return users.getRange(row, 1, 1, SHEETS.Users.length).getValues()[0];
}

// ---------- Book categories ----------
var BOOK_CATEGORIES = ['gitaEn', 'gitaHi', 'krishnaEn', 'krishnaHi', 'other'];

// body.books = { gitaEn: {sold, sponsored, amount}, ... } -> totals + JSON string
function parseBooks(body) {
  var src = body.books;
  if (!src || typeof src !== 'object') return null;
  var out = {}, sold = 0, sponsored = 0, amount = 0;
  for (var i = 0; i < BOOK_CATEGORIES.length; i++) {
    var k = BOOK_CATEGORIES[i], c = src[k] || {};
    var s = parseInt(c.sold, 10) || 0, sp = parseInt(c.sponsored, 10) || 0, a = parseFloat(c.amount) || 0;
    if (s < 0 || sp < 0 || a < 0) return { error: 'Negative values are not allowed.' };
    out[k] = { sold: s, sponsored: sp, amount: a };
    sold += s; sponsored += sp; amount += a;
  }
  return { sold: sold, sponsored: sponsored, amount: amount, json: JSON.stringify(out) };
}

function parseBookJson(v) {
  try { return v ? JSON.parse(v) : null; } catch (e) { return null; }
}

function addEntry(u, body) {
  var admin = isAdminRole(u);
  var t = resolveTarget(u, body);
  if (!t) return { ok: false, error: 'Devotee not found.' };
  if (!admin && u[8] !== 'Approved') return { ok: false, error: 'Your account has not been approved yet.' };
  var pb = parseBooks(body);
  if (pb && pb.error) return { ok: false, error: pb.error };
  var sold = pb ? pb.sold : (parseInt(body.booksSold, 10) || 0);
  var sponsored = pb ? pb.sponsored : (parseInt(body.booksSponsored, 10) || 0);
  var amount = pb ? pb.amount : (parseFloat(body.amount) || 0);
  if (sold < 0 || sponsored < 0 || amount < 0) return { ok: false, error: 'Negative values are not allowed.' };
  if (sold + sponsored === 0) return { ok: false, error: 'Please count at least one book.' };
  var dist = getSheet('Distribution');
  var date = sanitize(body.date) || todayStr();
  // Admin ki daali entry auto-verified hoti hai
  dist.appendRow([
    nextId('D', dist, 1), t[0], date, sanitizeHtml(body.location || ''), sold, sponsored, sold + sponsored,
    amount, sanitize(body.paymentMode || 'Cash'), saveBase64Image(body.screenshotData, 'payment_' + t[0] + '_' + Date.now()),
    sanitizeHtml(body.notes || ''), admin ? 'Yes' : 'Pending', admin ? u[1] : '', nowStr(), pb ? pb.json : ''
  ]);
  return { ok: true, data: { message: admin && t[0] !== u[0] ? 'Entry added for ' + t[1] + ' (verified).' : 'Entry added successfully.' } };
}

function addBuyer(u, body) {
  var t = resolveTarget(u, body);
  if (!t) return { ok: false, error: 'Devotee not found.' };
  var dist = getSheet('Distribution');
  var entryId = sanitize(body.distributionEntryId || '');
  var entryRow = -1;
  if (entryId) entryRow = findRowByValue(dist, 1, entryId);
  if (entryRow !== -1 && String(dist.getRange(entryRow, 2).getValue()) !== String(t[0])) {
    return { ok: false, error: 'This entry does not belong to the selected devotee.' };
  }
  var buyers = getSheet('Buyers');
  buyers.appendRow([
    nextId('B', buyers, 1), t[0], entryId || '', sanitizeHtml(body.buyerName || ''), sanitize(body.mobile || ''),
    sanitizeHtml(body.addressLocation || ''), parseInt(body.booksTaken, 10) || 0, parseFloat(body.amount) || 0,
    saveBase64Image(body.photoData, 'buyer_' + Date.now()), nowStr()
  ]);
  return { ok: true, data: { message: 'New devotee added successfully.' } };
}

function entriesAsObjects(sheet, filterUserId) {
  var last = sheet.getLastRow();
  if (last < 2) return [];
  var vals = sheet.getRange(2, 1, last - 1, SHEETS.Distribution.length).getValues();
  var out = [];
  for (var i = 0; i < vals.length; i++) {
    if (filterUserId && String(vals[i][1]) !== String(filterUserId)) continue;
    out.push({
      entryId: vals[i][0], userId: vals[i][1], date: Utilities.formatDate(new Date(vals[i][2]), 'Asia/Kolkata', 'yyyy-MM-dd'),
      location: vals[i][3], booksSold: Number(vals[i][4]) || 0, booksSponsored: Number(vals[i][5]) || 0,
      totalBooks: Number(vals[i][6]) || 0, amount: Number(vals[i][7]) || 0, paymentMode: vals[i][8],
      screenshotUrl: vals[i][9], notes: vals[i][10], adminVerified: vals[i][11] || 'Pending', verifiedBy: vals[i][12],
      createdAt: vals[i][13], books: parseBookJson(vals[i][14])
    });
  }
  return out;
}

function myEntries(u) {
  return { ok: true, data: entriesAsObjects(getSheet('Distribution'), u[0]) };
}

function myBuyers(u) {
  var sheet = getSheet('Buyers');
  var last = sheet.getLastRow();
  var out = [];
  if (last >= 2) {
    var vals = sheet.getRange(2, 1, last - 1, SHEETS.Buyers.length).getValues();
    for (var i = 0; i < vals.length; i++) {
      if (String(vals[i][1]) !== String(u[0])) continue;
      out.push({
        buyerId: vals[i][0], userId: vals[i][1], distributionEntryId: vals[i][2], buyerName: vals[i][3],
        mobile: vals[i][4], addressLocation: vals[i][5], booksTaken: Number(vals[i][6]) || 0,
        amount: Number(vals[i][7]) || 0, photoUrl: vals[i][8], createdAt: vals[i][9]
      });
    }
  }
  return { ok: true, data: out };
}

function myStats(u) {
  var entries = entriesAsObjects(getSheet('Distribution'), u[0]);
  var today = todayStr();
  var totals = entries.reduce(function (a, e) {
    a.sold += e.booksSold; a.sponsored += e.booksSponsored; a.total += e.totalBooks; a.amount += e.amount;
    if (e.date === today) a.today += e.totalBooks;
    return a;
  }, { sold: 0, sponsored: 0, total: 0, amount: 0, today: 0 });
  // last 7 days chart data
  var days = [];
  for (var i = 6; i >= 0; i--) {
    var d = new Date(Date.now() - i * 86400000);
    var key = Utilities.formatDate(d, 'Asia/Kolkata', 'yyyy-MM-dd');
    days.push({ date: key, books: entries.filter(function (e) { return e.date === key; }).reduce(function (s, e) { return s + e.totalBooks; }, 0) });
  }
  var pledge = Number(u[7]) || 0;
  return { ok: true, data: { pledge: pledge, totals: totals, last7: days } };
}

function updateEntry(u, body) {
  var dist = getSheet('Distribution');
  var row = findRowByValue(dist, 1, body.entryId || '');
  if (row === -1) return { ok: false, error: 'Entry not found.' };
  var vals = dist.getRange(row, 1, 1, SHEETS.Distribution.length).getValues()[0];
  if (String(vals[1]) !== String(u[0])) return { ok: false, error: 'This entry does not belong to you.' };
  if (vals[11] === 'Yes') return { ok: false, error: 'A verified entry cannot be edited.' };
  var pb = parseBooks(body);
  if (pb && pb.error) return { ok: false, error: pb.error };
  var sold = pb ? pb.sold : (parseInt(body.booksSold, 10) || 0);
  var sponsored = pb ? pb.sponsored : (parseInt(body.booksSponsored, 10) || 0);
  var amount = pb ? pb.amount : (parseFloat(body.amount) || 0);
  if (pb) dist.getRange(row, 15).setValue(pb.json);
  dist.getRange(row, 3, 1, 8).setValues([[
    sanitize(body.date) || vals[2], sanitizeHtml(body.location !== undefined ? body.location : vals[3]),
    sold, sponsored, sold + sponsored, amount,
    sanitize(body.paymentMode || vals[8]), body.screenshotData ? saveBase64Image(body.screenshotData, 'payment_' + u[0] + '_' + Date.now()) : vals[9]
  ]]);
  if (body.notes !== undefined) dist.getRange(row, 11).setValue(sanitizeHtml(body.notes));
  return { ok: true, data: { message: 'Entry updated successfully.' } };
}

function deleteEntry(u, body) {
  var dist = getSheet('Distribution');
  var row = findRowByValue(dist, 1, body.entryId || '');
  if (row === -1) return { ok: false, error: 'Entry not found.' };
  var vals = dist.getRange(row, 1, 1, SHEETS.Distribution.length).getValues()[0];
  if (String(vals[1]) !== String(u[0])) return { ok: false, error: 'This entry does not belong to you.' };
  if (vals[11] === 'Yes') return { ok: false, error: 'A verified entry cannot be deleted.' };
  dist.deleteRow(row);
  return { ok: true, data: { message: 'Entry deleted successfully.' } };
}

// ---------- Admin actions ----------

function adminOverview(u) {
  var users = getSheet('Users');
  var dist = entriesAsObjects(getSheet('Distribution'), null);
  var last = users.getLastRow();
  var devotees = [], verifiedCount = 0, pendingVer = 0;
  if (last >= 2) {
    var uVals = users.getRange(2, 1, last - 1, SHEETS.Users.length).getValues();
    uVals.forEach(function (v) {
      devotees.push(v); // devotee + admin + super_admin: sabka distribution count hoga
    });
  }
  dist.forEach(function (e) {
    if (e.adminVerified === 'Yes') verifiedCount++;
    else if (e.adminVerified === 'Pending') pendingVer++;
  });
  var totalPledge = devotees.reduce(function (s, v) { return s + (Number(v[7]) || 0); }, 0);
  var totalBooks = dist.reduce(function (s, e) { return s + e.totalBooks; }, 0);
  var totalAmount = dist.reduce(function (s, e) { return s + e.amount; }, 0);
  // leaderboard top 5
  var byUser = {};
  dist.forEach(function (e) { byUser[e.userId] = (byUser[e.userId] || 0) + e.totalBooks; });
  var leaderboard = devotees.map(function (v) {
    return { name: v[1], books: byUser[v[0]] || 0, pledge: Number(v[7]) || 0 };
  }).sort(function (a, b) { return b.books - a.books; }).slice(0, 5);
  // date trend
  var byDate = {};
  dist.forEach(function (e) { byDate[e.date] = (byDate[e.date] || 0) + e.totalBooks; });
  var trend = Object.keys(byDate).sort().map(function (d) { return { date: d, books: byDate[d] }; });
  return {
    ok: true,
    data: {
      totalDevotees: devotees.length, totalPledge: totalPledge, totalBooks: totalBooks,
      totalAmount: totalAmount, pendingVerification: pendingVer, verifiedEntries: verifiedCount,
      leaderboard: leaderboard, trend: trend
    }
  };
}

function adminDevotees(u) {
  var users = getSheet('Users');
  var dist = entriesAsObjects(getSheet('Distribution'), null);
  var last = users.getLastRow();
  var out = [];
  var buyerCount = {};
  var bs = getSheet('Buyers');
  if (bs.getLastRow() >= 2) {
    bs.getRange(2, 2, bs.getLastRow() - 1, 1).getValues().forEach(function (r) { buyerCount[String(r[0])] = (buyerCount[String(r[0])] || 0) + 1; });
  }
  if (last >= 2) {
    users.getRange(2, 1, last - 1, SHEETS.Users.length).getValues().forEach(function (v) {
      var mine = dist.filter(function (e) { return String(e.userId) === String(v[0]); });
      var sold = mine.reduce(function (s, e) { return s + e.booksSold; }, 0);
      var sponsored = mine.reduce(function (s, e) { return s + e.booksSponsored; }, 0);
      var total = mine.reduce(function (s, e) { return s + e.totalBooks; }, 0);
      var amount = mine.reduce(function (s, e) { return s + e.amount; }, 0);
      var pledge = Number(v[7]) || 0;
      out.push({
        userId: v[0], name: v[1], mobile: v[2], username: v[3], role: v[6], status: v[8], pledge: pledge,
        joinedAt: v[9] ? String(v[9]) : '',
        sold: sold, sponsored: sponsored, total: total, amount: amount,
        pctComplete: pledge > 0 ? Math.round(total / pledge * 100) : 0,
        lastActive: mine.length ? mine.map(function (e) { return e.date; }).sort().pop() : '',
        entries: mine.length,
        buyers: buyerCount[String(v[0])] || 0
      });
    });
  }
  return { ok: true, data: out };
}

function adminAllBuyers(u) {
  var names = {};
  var users = getSheet('Users');
  if (users.getLastRow() >= 2) {
    users.getRange(2, 1, users.getLastRow() - 1, 2).getValues().forEach(function (r) { names[String(r[0])] = r[1]; });
  }
  var sheet = getSheet('Buyers');
  var out = [];
  if (sheet.getLastRow() >= 2) {
    sheet.getRange(2, 1, sheet.getLastRow() - 1, SHEETS.Buyers.length).getValues().forEach(function (v) {
      out.push({
        buyerId: v[0], userId: v[1], devoteeName: names[String(v[1])] || v[1], distributionEntryId: v[2],
        buyerName: v[3], mobile: v[4], addressLocation: v[5], booksTaken: Number(v[6]) || 0,
        amount: Number(v[7]) || 0, photoUrl: v[8], createdAt: String(v[9])
      });
    });
  }
  return { ok: true, data: out };
}

function adminAllEntries(u) {
  var names = {};
  var users = getSheet('Users');
  if (users.getLastRow() >= 2) {
    users.getRange(2, 1, users.getLastRow() - 1, 2).getValues().forEach(function (r) { names[String(r[0])] = r[1]; });
  }
  var list = entriesAsObjects(getSheet('Distribution'), null);
  list.forEach(function (e) { e.userName = names[String(e.userId)] || e.userId; });
  return { ok: true, data: list };
}

function adminUserDetail(u, body) {
  var userId = body.userId;
  var users = getSheet('Users');
  var row = findRowByValue(users, 1, userId);
  if (row === -1) return { ok: false, error: 'Devotee not found.' };
  var vals = users.getRange(row, 1, 1, SHEETS.Users.length).getValues()[0];
  var buyers = [];
  var bSheet = getSheet('Buyers');
  if (bSheet.getLastRow() >= 2) {
    bSheet.getRange(2, 1, bSheet.getLastRow() - 1, SHEETS.Buyers.length).getValues().forEach(function (v) {
      if (String(v[1]) === String(userId)) {
        buyers.push({ buyerId: v[0], buyerName: v[3], mobile: v[4], addressLocation: v[5], booksTaken: Number(v[6]) || 0, amount: Number(v[7]) || 0, photoUrl: v[8], createdAt: v[9] });
      }
    });
  }
  return { ok: true, data: { user: publicUser(vals), entries: entriesAsObjects(getSheet('Distribution'), userId), buyers: buyers } };
}

function setVerification(u, body) {
  var allowed = ['Yes', 'No', 'Pending'];
  var v = allowed.indexOf(body.adminVerified) !== -1 ? body.adminVerified : 'Pending';
  var dist = getSheet('Distribution');
  var row = findRowByValue(dist, 1, body.entryId || '');
  if (row === -1) return { ok: false, error: 'Entry not found.' };
  dist.getRange(row, 12).setValue(v);
  dist.getRange(row, 13).setValue(u[1]);
  return { ok: true, data: { message: 'Verification updated to: ' + v } };
}

/** Admin seedha devotee account bana sakta hai — status turant Approved */
function adminCreateDevotee(u, body) {
  var name = sanitizeHtml(body.name || '').trim();
  var mobile = sanitize(body.mobile || '').trim();
  var username = sanitize(body.username || '').trim().toLowerCase();
  var password = String(body.password || '');
  var pledge = parseInt(body.pledge, 10) || 0;
  if (!name || !username || password.length < 6) {
    return { ok: false, error: 'Name, username, and a password with at least 6 characters are required.' };
  }
  if (mobile && !/^[0-9+\-\s]{7,15}$/.test(mobile)) return { ok: false, error: 'Please enter a valid mobile number.' };
  var users = getSheet('Users');
  if (findRowByValue(users, 4, username) !== -1) return { ok: false, error: 'This username is already taken.' };
  // Sirf super admin naye admin / super admin bana sakta hai
  var role = 'devotee';
  if (u[6] === 'super_admin' && ['devotee', 'admin', 'super_admin'].indexOf(body.role) !== -1) role = body.role;
  var salt = Utilities.getUuid();
  var id = nextId('U', users, 1);
  users.appendRow([id, name, mobile, username, hashPassword(password, salt), salt, role, pledge, 'Approved', nowStr()]);
  return { ok: true, data: { message: name + ' added and approved.', userId: id } };
}

/** Naam / mobile / pledge / role badlo. Role sirf super admin badal sakta hai. */
function adminUpdateUser(u, body) {
  var users = getSheet('Users');
  var row = findRowByValue(users, 1, body.userId || '');
  if (row === -1) return { ok: false, error: 'Devotee not found.' };
  var vals = users.getRange(row, 1, 1, SHEETS.Users.length).getValues()[0];
  if (vals[6] === 'super_admin' && u[6] !== 'super_admin') return { ok: false, error: 'Only a super admin can edit a super admin.' };
  var name = sanitizeHtml(body.name || '').trim();
  if (!name) return { ok: false, error: 'Name is required.' };
  var mobile = sanitize(body.mobile || '').trim();
  if (mobile && !/^[0-9+\-\s]{7,15}$/.test(mobile)) return { ok: false, error: 'Please enter a valid mobile number.' };
  users.getRange(row, 2).setValue(name);
  users.getRange(row, 3).setValue(mobile);
  users.getRange(row, 8).setValue(parseInt(body.pledge, 10) || 0);
  if (body.role && u[6] === 'super_admin' && ['devotee', 'admin', 'super_admin'].indexOf(body.role) !== -1) {
    if (String(vals[0]) === String(u[0]) && body.role !== 'super_admin') return { ok: false, error: 'You cannot remove your own super admin role.' };
    users.getRange(row, 7).setValue(body.role);
  }
  return { ok: true, data: { message: 'Details updated.' } };
}

function setUserStatus(u, body) {
  if (['Approved', 'Pending', 'Rejected'].indexOf(body.status) === -1) return { ok: false, error: 'Invalid status.' };
  var users = getSheet('Users');
  var row = findRowByValue(users, 1, body.userId || '');
  if (row === -1) return { ok: false, error: 'Devotee not found.' };
  users.getRange(row, 9).setValue(body.status);
  return { ok: true, data: { message: 'Status updated to: ' + body.status } };
}

function resetPassword(u, body) {
  var users = getSheet('Users');
  var row = findRowByValue(users, 1, body.userId || '');
  if (row === -1) return { ok: false, error: 'Devotee not found.' };
  var newPass = String(body.newPassword || '');
  if (newPass.length < 6) return { ok: false, error: 'Password must contain at least 6 characters.' };
  var salt = Utilities.getUuid();
  users.getRange(row, 5, 1, 2).setValues([[hashPassword(newPass, salt), salt]]);
  return { ok: true, data: { message: 'Password reset successfully.' } };
}

function exportCSV(u, body) {
  var entries = entriesAsObjects(getSheet('Distribution'), null);
  var head = ['EntryID', 'UserID', 'Date', 'Location', 'BooksDistributed', 'BooksSponsored', 'TotalBooks', 'Amount', 'PaymentMode', 'AdminVerified'];
  var lines = [head.join(',')];
  entries.forEach(function (e) {
    lines.push([e.entryId, e.userId, e.date, '"' + String(e.location).replace(/"/g, '""') + '"', e.booksSold, e.booksSponsored, e.totalBooks, e.amount, e.paymentMode, e.adminVerified].join(','));
  });
  return { ok: true, data: { csv: lines.join('\n') } };
}

// ---------- Google Drive image upload ----------

/** Drive file ko base64 data-URI ke roop mein deta hai (sharing off ho tab bhi photo dikhe) */
function getImage(body) {
  var id = String(body.fileId || '').replace(/[^\w-]/g, '');
  if (!id) return { ok: false, error: 'Invalid file.' };
  try {
    var file = DriveApp.getFileById(id);
    var folderId = getDriveFolder().getId();
    var parents = file.getParents(), inFolder = false;
    while (parents.hasNext()) { if (parents.next().getId() === folderId) { inFolder = true; break; } }
    if (!inFolder) return { ok: false, error: 'Not allowed.' };
    var blob = file.getBlob();
    return { ok: true, data: { uri: 'data:' + blob.getContentType() + ';base64,' + Utilities.base64Encode(blob.getBytes()) } };
  } catch (err) {
    return { ok: false, error: 'Image not found.' };
  }
}

function getDriveFolder() {
  var props = PropertiesService.getScriptProperties();
  var folderId = props.getProperty('DRIVE_FOLDER_ID');
  if (folderId) return DriveApp.getFolderById(folderId);
  // Fallback: create a folder
  var it = DriveApp.getFoldersByName('Book Distribution Photos');
  var f = it.hasNext() ? it.next() : DriveApp.createFolder('Book Distribution Photos');
  props.setProperty('DRIVE_FOLDER_ID', f.getId());
  return f;
}

/** base64 like "data:image/jpeg;base64,...." -> Drive shareable link or '' */
function saveBase64Image(dataUri, baseName) {
  if (!dataUri || typeof dataUri !== 'string') return '';
  var m = dataUri.match(/^data:(image\/(?:png|jpeg|jpg|webp));base64,(.+)$/);
  if (!m) return '';
  var mime = m[1], b64 = m[2];
  var bytes = Utilities.base64Decode(b64);
  if (bytes.length > 3 * 1024 * 1024) throw new Error('The image must be smaller than 3MB.');
  var ext = mime === 'image/png' ? 'png' : (mime === 'image/webp' ? 'webp' : 'jpg');
  var blob = Utilities.newBlob(bytes, mime, (baseName || 'img') + '_' + Date.now() + '.' + ext);
  var file = getDriveFolder().createFile(blob);
  try { file.setSharing(DriveApp.Access.ANYONE_WITH_LINK, DriveApp.Permission.VIEW); } catch (err) {}
  return 'https://drive.google.com/thumbnail?id=' + file.getId() + '&sz=w1000';
}
