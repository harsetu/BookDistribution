# Setup Guide (Hinglish) — Book Distribution Tracker

## Step 0: Files samajhein

Aapke paas ye files hain:
- `Code.gs` — Google Apps Script backend (Google Sheet = database, Drive = photo storage)
- `index.html`, `style.css`, `app.js`, `config.js`, `logo.png` — frontend website
- `netlify.toml` — Netlify settings

---

## (a) Google Sheet + Drive folder banana

1. [sheets.new](https://sheets.new) par jaakar nayi Google Sheet banayein. Naam dein: **Book Distribution Tracker DB**
2. Sheet ke URL me jo ID hoti hai ( `/d/` ke baad se `/edit` tak wali lambi string ), usse copy kar lein. Example:
   `https://docs.google.com/spreadsheets/d/1AbC...xyz/edit` → ID = `1AbC...xyz`
   Agar Apps Script isi Sheet ke **Extensions → Apps Script** se khola hai, to `SPREADSHEET_ID` blank bhi chhod sakte hain — setup automatically isi active Sheet ko use karega.
3. [drive.google.com](https://drive.google.com) par ek nayi folder banayein: **Book Distribution Photos**
4. Folder ke URL me se Folder ID copy karein: `https://drive.google.com/drive/folders/FOLDER_ID` → `FOLDER_ID` wali string.

## (b) Apps Script me code paste karna

1. Apni Google Sheet kholein → menu me **Extensions → Apps Script**
2. Wahan already jo default code hai usse delete karein aur poora `Code.gs` ka content paste kar dein.
3. Agar script Sheet ke Extensions menu se khola hai to `SPREADSHEET_ID = ''` blank rehne dein. Agar standalone Apps Script project hai, to top par apni Sheet ki ID daal dein:
   ```js
   var SPREADSHEET_ID = '1AbC...xyz';
   ```
4. `DEFAULT_SUPER_ADMIN.password` change kar lein (koi strong password). Ye pehla login admin ke liye hoga. Username `admin` hi rahega.
5. Editor me **setup** function select karke **Run** karein. Permission maangega → **Allow** karein (aapke account se).
   - Ye 4 tabs (Users, Distribution, Buyers, Sessions) khud bana dega aur default super admin seed karega.
   - Agar setup pehle error ki wajah se ruk gaya tha, code update karne ke baad `setup()` ko dobara Run karein. Ye missing tabs/admin ko safely complete karega.
6. Drive folder ki ID set karna recommended hai:
   - Drive folder kholein aur URL me `/folders/` ke baad wali ID copy karein.
   - Apps Script me left side **Project Settings** (gear icon) kholein.
   - **Script Properties** me **Add script property** dabayein.
   - Property name: `DRIVE_FOLDER_ID`
   - Value: apni copied Folder ID
   - Save karein.
   Iske baad saari uploaded photos isi folder me jayengi.

   Agar `DRIVE_FOLDER_ID` set nahi karte, to pehli photo upload ke waqt code Drive me **Book Distribution Photos** naam ka folder automatically banakar uski ID save kar dega. Isliye folder ID dena optional hai, lekin apna existing folder use karna ho to property set karein.
7. **Deploy → New deployment → Web app** select karein:
   - Description: `Book Distribution Tracker v1`
   - Execute as: **Me**
   - Who has access: **Anyone**
8. **Deploy** dabayein → Web App URL copy karein (aisa dikhega: `https://script.google.com/macros/s/AKfy.../exec`)

## (c) URL ko config.js me daalna

1. `config.js` file kholein.
2. `APPS_SCRIPT_URL` me wahi URL paste kar dein:
   ```js
   var APPS_SCRIPT_URL = 'https://script.google.com/macros/s/AKfy.../exec';
   ```
3. File save kar lein. Bas! Ab website usi backend se baat karegi.

> Baad me Code.gs me kabhi bhi change karein to **Deploy → Manage deployments → Edit (✏️) → Version: New version → Deploy** karein, URL same rahega.

## (d) Netlify pe deploy

**Option 1 — Drag & Drop (sabse aasan):**
1. Apne computer par ek folder banayein: `book-tracker`
2. Usme ye files rakhein: `index.html`, `style.css`, `app.js`, `config.js`, `logo.png`, `netlify.toml`
3. [app.netlify.com/drop](https://app.netlify.com/drop) par folder drag-and-drop kar dein.
4. Site live ho jayegi — URL milega jaise `https://your-site.netlify.app`

**Option 2 — GitHub se:**
1. Ye files GitHub repo me push karein.
2. Netlify → **Add new site → Import from Git** → repo select karein.
3. Build command: *(blank)* | Publish directory: `.` → **Deploy**

## (e) Testing Checklist

- [ ] Website khulti hai, header me logo + "ISKCON Centre - 17" dikh raha hai
- [ ] Register form se naya devotee banayein → "Pending" message aaye
- [ ] `admin` / aapka set kiya password se login karein
- [ ] Admin → us devotee pe click karke **Approve** karein
- [ ] Devotee login karke "Add Daily Entry" bharein (books sold, amount, payment mode)
- [ ] Payment screenshot upload karein (3MB se choti) — preview dikhna chahiye
- [ ] Google Sheet me Distribution tab me row check karein
- [ ] Google Drive folder me photo check karein
- [ ] Dashboard par progress bar, totals aur 7-din chart dikh rahe hain
- [ ] History me entry Edit/Delete karke dekhein (verify hone se pehle)
- [ ] Admin tab me Top-5 leaderboard, trend chart, filters, CSV export test karein
- [ ] Kisi entry ke dropdown se Verify: Yes/No karein → Sheet me "AdminVerified" update ho
- [ ] "Share on WhatsApp" button se screenshot share/download ho
- [ ] Mobile phone par sab kuch sahi dikh raha hai (devotees phone use karenge)

## Kuch Important Notes

- **Pehli baar me hi setup() run karein** — tabhi tabs banenge aur admin banega.
- **Admin password turant change kar dein** login hote hi (Code.gs me default password se).
- Ek se zyada log ek saath data dal rahe hon to bhi data safe hai (LockService lagaya gaya hai).
- Photo Drive me store hoti hai aur Sheet me link save hota hai. Folder public "Anyone with link can view" hona chahiye (code khud set kar deta hai).
- Admin jab tak registration approve nahi karega, devotee login nahi kar sakta.
