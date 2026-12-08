# KwentaKo sa App Store: gabay sa pag-build at pag-upload

Nasa folder na ito ang iOS app ng KwentaKo, na ginawa gamit ang Capacitor. Ang app ay native na "shell" na nagbubukas ng **https://kwentako.magia.ph**. Dahil dito:

- **Hindi na kailangang mag-upload ulit** kapag may update sa website. Kusa nang lumalabas sa app ang mga pagbabago sa web.
- Kailangan lang ng bagong build kapag may binago sa `mobile/` (icon, pangalan, native code o bersyon).

Bubuoin ang app sa **GitHub Actions**, sa cloud Mac ng GitHub. Hindi kailangan ng sariling Mac. Halos lahat ng gawain sa App Store Connect ay ginagawa ng script na `asc.mjs` gamit ang API key ng Apple.

## Ano ang espesyal sa iOS app

| Bagay | Sa iOS app |
|---|---|
| Presyo, Upgrade, Plan & Billing, GCash | **Nakatago.** Bawal ito ng Apple kung hindi Apple In-App Purchase. Sa website pa rin magbabayad, at gumagana sa app ang plan na nabili roon. |
| Mensahe kapag naabot ang limit | "Not included in your plan", walang link papunta sa bayaran |
| Print | Bumubukas ang iOS print sheet (AirPrint, o i-pinch ang preview para i-save bilang PDF) |
| Export CSV, DAT files, Download data | Bumubukas ang share sheet ng iPhone (Save to Files, Mail, AirDrop) |
| Walang internet | Lumalabas ang page na "No internet connection" na may "Try again" |

Ang pagtukoy kung nasa iOS app ay nasa `public/app.js`, sa bahaging "inside the KwentaKo iOS app". Ang native print ay nasa `ios/App/App/CapacitorView.swift`.

---

## Isang beses lang na setup

Tatlong bagay lang ang hindi kayang gawin ng script, dahil kailangan ng sarili mong login sa Apple at GitHub.

### 1. Gumawa ng App Store Connect API key (ikaw)
1. https://appstoreconnect.apple.com → **Users and Access** → **Integrations** → **App Store Connect API** → **Team Keys** → **+**.
2. Name: `KwentaKo`. Access: **Admin** (kailangan ito para makagawa ng certificate at Bundle ID) → **Generate**.
3. Kopyahin ang **Issuer ID** (nasa itaas ng listahan) at ang **Key ID**.
4. I-download ang `AuthKey_XXXXXXXXXX.p8`. **Isang beses lang ito mada-download.** Itago sa folder na wala sa repo, halimbawa `C:\Users\kurai\apple-keys\`. Huwag i-paste ang laman nito sa chat o sa GitHub repo.

### 2. I-register ang Bundle ID (script)
```powershell
cd C:\Users\kurai\kwentako-fix\mobile
$env:ASC_KEY_ID = 'ang Key ID'; $env:ASC_ISSUER_ID = 'ang Issuer ID'; $env:ASC_KEY_PATH = 'C:\Users\kurai\apple-keys\AuthKey_XXXXXXXXXX.p8'
node asc.mjs check     # tingnan kung gumagana ang key
node asc.mjs bundle    # irerehistro ang ph.magia.kwentako
```

### 3. Gumawa ng app record (ikaw, isang form lang)
Hindi pinapayagan ng Apple na gawin ito sa API.
1. App Store Connect → **Apps** → **+** → **New App**.
2. Platform: **iOS**. Name: `KwentaKo` (kung kinuha na: `KwentaKo: Books & BIR Tax`). Primary language: **English (U.S.)**. Bundle ID: `ph.magia.kwentako`. SKU: `kwentako-ios`. User Access: **Full Access**.

### 4. Ilagay ang key sa GitHub (ikaw, tatlong paste)
https://github.com/carlosghufanoiii/kwentako → **Settings** → **Secrets and variables** → **Actions** → **New repository secret**:

| Name | Value |
|---|---|
| `ASC_KEY_ID` | ang Key ID |
| `ASC_ISSUER_ID` | ang Issuer ID |
| `ASC_KEY_P8` | ang buong laman ng `.p8` file (buksan sa Notepad, kopyahin lahat) |

Ang mga secret ay hindi nababasa ng iba, kahit public ang repo.

---

## Pag-build at pag-upload (gawin ito sa bawat bagong bersyon)

1. GitHub → repo → **Actions** → **iOS App Store build** → **Run workflow** → **Run workflow**. (O palitan ang laman ng `mobile/build-request.txt` at i-push; ganoon din ang epekto.)
2. Mga 15 hanggang 25 minuto. Kapag berde na, nasa App Store Connect na ang build. Mga 15 hanggang 30 minuto pa itong "Processing". Tingnan gamit ang `node asc.mjs builds`.
3. Kung pula, buksan ang hakbang na pumula at kopyahin ang error.

Bagong bersyon: palitan ang `MARKETING_VERSION = 1.0;` sa `ios/App/App.xcodeproj/project.pbxproj` (dalawang lugar), halimbawa `1.1`. Kusang tumataas ang build number.

Kapalit na daan: may `codemagic.yaml` din sa repo kung mas gusto ang Codemagic kaysa GitHub Actions.

## Ang listing, sa isang utos

```powershell
$env:REVIEW_EMAIL = 'email ng demo account'; $env:REVIEW_PASSWORD = 'password nito'
$env:CONTACT_FIRST = 'Pangalan'; $env:CONTACT_LAST = 'Apelyido'; $env:CONTACT_PHONE = '+639XXXXXXXXX'; $env:CONTACT_EMAIL = 'email mo'
node asc.mjs listing   # category, age rating, presyo (Free), description, keywords, 6 na screenshot, review details
node asc.mjs submit    # ikakabit ang pinakabagong build at isusumite sa App Review
```

Ang natitirang mano-mano sa App Store Connect: ang mga sagot sa **App Privacy** (nasa ibaba ang mga sagot; walang API para dito).

### Subukan muna sa iPhone mo (TestFlight)
App Store Connect → app → **TestFlight** → **Internal Testing** → **+** → idagdag ang sarili mo. I-install ang **TestFlight** app sa iPhone, tapos buksan ang invite. Subukan ang sign in, Forgot password, Print, Export CSV at ang walang internet (airplane mode).

---

## Ang App Store listing

Nasa `store/` ang mga handang file:
- `store/app-icon-1024.png`: ang icon (nasa build na rin)
- `store/screenshots/*.png`: 6 na App Store image (1320×2868, iPhone 6.9"), may berdeng background, headline at phone frame, at walang presyo. I-upload sa **iPhone 6.9" Display**; tatanggapin ito ng Apple para sa lahat ng laki ng iPhone. Ayon sa pagkakasunod: Clients, Client overview, Financial reports, BIR tax, Dashboard, Calculators.
- Kung gusto mo ng bago: `node store-shots.mjs` (kukunan ang app), `node store-frames.mjs` (lalagyan ng background at headline; ang mga headline ay nasa itaas ng file na ito), tapos `powershell -File flatten-png.ps1 store/screenshots/*.png`.

**App Information**
- Category: **Finance**. Secondary: **Business**.
- Content rights: walang third-party content. Age rating: sagutin ng "None" ang lahat, kaya 4+.
- Privacy Policy URL: `https://kwentako.magia.ph/privacy.html`
- Support URL: `https://kwentako.magia.ph`

**Promotional text (170 characters)**
> Books, BIR forms, DAT files and deadlines for every client, in one app. Built for Filipino accountants and bookkeepers.

**Description**
> KwentaKo is the accounting and BIR tax workspace for Filipino accountants, bookkeepers and their firms.
>
> • One sign-in for all your clients, each with its own double-entry books
> • Record sales and expenses; the journal, VAT and withholding tax follow automatically
> • Income statement, balance sheet, trial balance, general ledger, AR and AP aging
> • BIR worksheets for 2550Q, 2551Q, 1601-EQ, 1701Q, 1702Q and more
> • RELIEF (SLSP), QAP and SAWT DAT files and 2307 certificates
> • A deadline tracker for every client so nothing gets filed late
> • BIR calculators: income tax (8% vs graduated), VAT, percentage tax, EWT, payroll with SSS, PhilHealth and Pag-IBIG, 13th month, CGT, DST and penalties
> • Payroll, fixed assets with depreciation, a work tracker and client billing for your firm
> • International clients in their own currency, with VAT / GST for 23 countries
> • Team access, an activity log, books lock and a full data download
>
> KwentaKo prepares the figures and files; you file through the BIR's eBIRForms or eFPS. KwentaKo is not a BIR-registered Computerized Accounting System.

**Keywords (100 characters)**
> BIR,accounting,bookkeeping,tax,VAT,payroll,accountant,CPA,2307,eBIRForms,Philippines,books

**App Privacy** (App Store Connect → App Privacy → Get Started)
- Do you collect data? **Yes**
- **Contact Info**: Name, Email Address, Phone Number (optional). Purpose: **App Functionality**. Linked to user: **Yes**. Tracking: **No**.
- **Financial Info**: Other Financial Info (the books the user records). App Functionality, linked, no tracking.
- **User Content**: Other User Content. App Functionality, linked, no tracking.
- **Identifiers**: User ID. App Functionality, linked, no tracking.
- Walang ads, analytics o tracking.

**App Review Information** (mahalaga: kailangan ng Apple ng demo account)
1. Sa website, gumawa ng account para sa reviewer, halimbawa firm na `Apple Review` at email na hawak mo. Pumunta sa Clients at i-load ang **sample client** para may laman.
2. Ilagay ang email at password sa **Sign-in required**.
3. Notes (kopyahin):
> KwentaKo is a professional accounting tool for accountants in the Philippines. Sign in with the demo account above; it has a sample client with books, reports and BIR tax worksheets. Printing uses the iOS print sheet; exports open the share sheet. Accounts can be deleted in the app under Menu > Team > Delete firm account. The app offers no purchases; firms that subscribe do so outside the app, and the app contains no prices, purchase buttons or links to buy.

Pagkatapos: `node asc.mjs submit`, o sa App Store Connect: **Add for Review** → **Submit to App Review**. Karaniwang 1 hanggang 3 araw ang review.

---

## Mga posibleng dahilan ng rejection, at ang gagawin

- **Guideline 4.2 (Minimum Functionality)**: minsan tinatanggihan ng Apple ang app na "website lang". Kasama na sa build ang native print, share sheet para sa files at offline page. Kung ma-reject pa rin, sabihin mo at magdadagdag tayo ng mas maraming native na feature, gaya ng Face ID lock o push notifications para sa BIR deadlines.
- **Guideline 3.1.1 (In-App Purchase)**: kung sabihin ng Apple na kailangang mabili ang plan sa loob ng app, Apple In-App Purchase na ang solusyon. Kukunin ng Apple ang 15 hanggang 30%, at kailangan ng dagdag na code sa server.
- **Guideline 5.1.1 (Account deletion)**: nasa Team page na ito: Delete firm account.

## Mga file

| File | Para saan |
|---|---|
| `capacitor.config.json` | App ID `ph.magia.kwentako`, pangalan, URL ng site, offline page, user agent na `KwentaKoApp/1.0 (iOS)` |
| `www/offline.html` | Page kapag walang internet |
| `ios/` | Ang Xcode project; ang native print plugin ay nasa `ios/App/App/CapacitorView.swift` |
| `make-icons.mjs`, `flatten-png.ps1` | Gumagawa ng icon at splash mula sa `public/logo.svg` |
| `store-shots.mjs` | Gumagawa ng App Store screenshots |
| `asc.mjs` | App Store Connect sa command line: Bundle ID, listing, screenshots, submit |
| `../.github/workflows/ios.yml` | Ang build sa GitHub Actions (cloud Mac) |
| `../codemagic.yaml` | Kapalit na build sa Codemagic |

Sa Windows, palaging may lalabas na symlink error sa `npx cap sync ios`. Normal iyon; sa cloud Mac ito tumatakbo nang buo.
