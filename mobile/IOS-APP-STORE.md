# KwentaKo sa App Store: gabay sa pag-build at pag-upload

Nasa folder na ito ang iOS app ng KwentaKo, na ginawa gamit ang Capacitor. Ang app ay native na "shell" na nagbubukas ng **https://kwentako.magia.ph**. Dahil dito:

- **Hindi na kailangang mag-upload ulit** kapag may update sa website. Kusa nang lumalabas sa app ang mga pagbabago sa web.
- Kailangan lang ng bagong build kapag may binago sa `mobile/` (icon, pangalan, native code o bersyon).

Bubuoin ang app sa **Codemagic**, isang cloud Mac na may libreng minutes bawat buwan. Hindi kailangan ng sariling Mac.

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

### 1. Apple Developer Program ($99 bawat taon)
1. Pumunta sa https://developer.apple.com/programs/enroll/ at mag-sign in gamit ang Apple ID mo.
2. Pumili ng **Individual** (pangalan mo ang lalabas bilang seller) o **Organization** (pangalan ng kumpanya, pero kailangan ng D-U-N-S number).
3. Hintayin ang approval. Karaniwang 1 hanggang 2 araw.

### 2. I-register ang Bundle ID
1. https://developer.apple.com/account/resources/identifiers/list → **+** → **App IDs** → **App**.
2. Description: `KwentaKo`. Bundle ID: **Explicit**, `ph.magia.kwentako`.
3. Walang kailangang i-tick na capability. **Continue** → **Register**.

### 3. Gumawa ng app record sa App Store Connect
1. https://appstoreconnect.apple.com → **Apps** → **+** → **New App**.
2. Platform: **iOS**. Name: `KwentaKo` (kung kinuha na, gamitin ang `KwentaKo: Books & BIR Tax`). Primary language: **English (U.S.)**. Bundle ID: `ph.magia.kwentako`. SKU: `kwentako-ios`. User Access: **Full Access**.

### 4. App Store Connect API key (para makapag-upload ang Codemagic)
1. App Store Connect → **Users and Access** → **Integrations** → **App Store Connect API** → **Team Keys** → **+**.
2. Name: `Codemagic`. Access: **App Manager** → **Generate**.
3. Isulat ang **Issuer ID** at **Key ID**, at i-download ang `.p8` file. **Isang beses lang ito mada-download**, kaya itago nang maigi. Huwag itong ilagay sa GitHub.

### 5. Codemagic
1. https://codemagic.io/signup → **Sign up with GitHub** → piliin ang repo na **kwentako** (bigyan ng access kung private).
2. **Team settings** → **Integrations** → **Developer Portal** → **Connect**:
   - App Store Connect API key name: **`KwentaKo ASC`** (dapat eksakto, dahil ito ang nakasulat sa `codemagic.yaml`)
   - Ilagay ang Issuer ID, Key ID at ang `.p8` file → **Save**.
3. **Team settings** → **Code signing identities**:
   - **iOS certificates** → **Generate certificate** → type **Apple Distribution**, gamit ang `KwentaKo ASC`. I-download at itago ang `.p12` at ang password na ibibigay nito.
   - **iOS provisioning profiles** → **Fetch profiles**. Kung walang lumabas para sa `ph.magia.kwentako`, gumawa muna nito sa https://developer.apple.com/account/resources/profiles/list → **+** → **App Store Connect** → App ID `ph.magia.kwentako` → piliin ang certificate na ginawa ng Codemagic → pangalan `KwentaKo App Store` → **Generate**. Bumalik sa Codemagic at **Fetch profiles** ulit.

---

## Pag-build at pag-upload (gawin ito sa bawat bagong bersyon)

1. Codemagic → app na **kwentako** → **Start new build**.
2. Branch: **main**. Workflow: **KwentaKo iOS - App Store** → **Start new build**.
3. Mga 10 hanggang 20 minuto. Kapag berde na, nasa App Store Connect na ang build. Mga 15 hanggang 30 minuto pa itong "Processing" bago magamit.
4. Kung pula, buksan ang build log. Ang mga log file ng Xcode ay nasa **Artifacts**.

Bagong bersyon: palitan ang `MARKETING_VERSION = 1.0;` sa `ios/App/App.xcodeproj/project.pbxproj` (dalawang lugar), halimbawa `1.1`. Kusang tumataas ang build number.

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

Pagkatapos: **Add for Review** → **Submit to App Review**. Karaniwang 1 hanggang 3 araw ang review.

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
| `../codemagic.yaml` | Ang build sa Codemagic |

Sa Windows, palaging may lalabas na symlink error sa `npx cap sync ios`. Normal iyon; sa Codemagic (Mac) ito tumatakbo nang buo.
