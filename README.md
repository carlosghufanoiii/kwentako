# KwentaKo

Accounting at BIR tax SaaS para sa mga Filipino accountant at bookkeeper. Isang login, maraming client; bawat client ay may sariling books.

## Paano patakbuhin

Kailangan lang ng Node 22.13 pataas (Node 24 ang inirerekomenda). Walang `npm install` (zero dependencies).

```
node server.js        (o i-double-click ang start.bat)
```

Buksan ang http://localhost:4620. **Ang unang account na mag-sign up ang nagiging platform owner** (may Owner Console).

- Data: `data/kwentako.db` (SQLite). I-backup ang buong `data` folder.
- Test: `node test.js` (gumagamit ng pansamantalang database, hindi ginagalaw ang totoong data).
- Ibang port: `set PORT=5000`. Kapag naka-HTTPS na sa production: `set KWENTAKO_SECURE=1` para Secure ang cookie.

## Mga plan

| | Free | Pro ₱499/buwan | Firm ₱1,299/buwan |
|---|---|---|---|
| Clients | 3 | 10 | Walang limit |
| Users | 1 | 3 | 15 |
| Transactions bawat buwan | 30 | Walang limit | Walang limit |
| 2307, SLSP, CSV export | Wala | Meron | Meron |
| Payroll: aktibong empleyado bawat client | 2 (trial) | 25 | Walang limit |
| Fixed assets na ginagamit bawat client | 3 (trial) | 100 | Walang limit |
| Work Tracker: bukas na task ng firm | 10 (trial) | 300 | Walang limit |
| Client Billing: statement bawat buwan | 3 (trial) | 100 | Walang limit |

Bayad na 12 buwan = singil ng 10 buwan. Ang presyo at limit ay nasa `PLANS` sa itaas ng `server.js` (ang limit ng Pro tools ay nasa `quota`).

### Daloy ng subscription (manual GCash)

1. Owner Console: ilagay ang GCash number at pangalan.
2. Customer: Plan & Billing, pumili ng plan at term, magbayad sa GCash, ilagay ang reference number.
3. Owner Console: i-verify sa GCash, tapos Approve o Reject. Pag-approve, aktibo agad ang plan hanggang sa expiry date.
4. Pag-expire, babalik sa Free ang firm. Hindi nabubura ang data; hindi lang makakapag-record hangga't lampas sa limit ng Free.

Pwede ring i-set nang mano-mano ng owner ang plan ng kahit anong firm ("Set plan").

## Ano ang laman

**Bawat client**
- Sales at Purchases/Expenses: awtomatikong nagpo-post ng journal entry (VAT, EWT, tax withheld ng customer, cash o on account).
- Collections at payments laban sa invoice/bill; AR at AP aging.
- Books of accounts: General Journal, Sales Journal, Purchase Journal, Cash Receipts Book, Cash Disbursements Book.
- Reports: Income Statement, Balance Sheet, Trial Balance, General Ledger.
- BIR Tax mula sa books: Income Tax (1701Q/1701/1702Q/1702-RT, may paghahambing ng Itemized, OSD at 8%), VAT 2550Q, Percentage Tax 2551Q, EWT 1601-EQ at QAP, SAWT, SLSP, at 2307 data sheet bawat supplier.
- Compliance tracker: mga deadline na galing sa tax profile ng client; mamarkahan na filed na may petsa, halaga at reference.

**BIR Calculators** (kahit walang client): Income tax ng individual at corporation, VAT, percentage tax, payroll at withholding on compensation (kasama SSS, PhilHealth, Pag-IBIG), EWT, penalties, 13th month, CGT at DST sa real property.

**Filing Center** (bawat PH client, bawat quarter)
- Worksheet ng bawat return na naka-ayos ayon sa hinihingi ng form: 2550Q, 2551Q, 1701Q/1701/1701A, 1702Q/1702-RT, 0619-E, 1601-EQ. May "Copy figures", "How to file", at "Mark as filed" (naka-link sa Compliance tracker).
- DAT attachments (Pro at Firm): RELIEF sales at purchases (buwanan), QAP para sa 1601-EQ (buwanan), SAWT (bawat quarter). May babala kapag kulang ang TIN, address o ATC.
- Hindi ito direktang nagsa-submit sa BIR: walang public filing API ang BIR. Ang huling hakbang ay sa eBIRForms/eFPS, at ang DAT files ay dadaan sa BIR validation module bago i-email sa esubmission@bir.gov.ph.
- Pinagbatayan ng layout: SAWT mula sa BIR RMC 3-2006 Annex A; RELIEF mula sa layout ng BIR RELIEF module (via open-source na bir-slsp-dat-generator-csv); **QAP ay mula sa alaala at hindi pa nabe-verify**, kaya naka-tag na "check in module".
- Wala pang 1601-C (walang payroll register) at walang hati ng pangalan (last/first/middle) para sa individual na payee.

**eBIRForms connector**
- Binabasa ang naka-install na Offline eBIRForms Package sa `C:\eBIRForms` (ibang folder: `set KWENTAKO_EBIR=...`).
- Kinukuha roon ang opisyal na ATC codes ng 1601-EQ (para sa dropdown ng purchases) at listahan ng RDO (para sa check ng client profile). May kopya sa `ebir-ref.json` (katabi ng `server.js`) para gumana kahit sa PC o cloud host na walang eBIRForms.
- Filing Center: status ng eBIRForms, bilang ng profiles at saved forms, at "Open eBIRForms" button. Gumagana lang ang button kapag binuksan ang KwentaKo sa mismong PC (localhost), hindi sa tunnel o ibang device.
- Wala pang "Send to eBIRForms" (pag-prefill ng form): kailangan muna ng totoong naka-save na form mula sa eBIRForms para makuha ang field names. Naka-encrypt ang mga form sa loob ng `BIRForms.exe`, kaya hindi ito mababasa nang direkta.
- Hindi kasama sa KwentaKo ang installer ng eBIRForms; pag-aari ito ng BIR at dina-download sa bir.gov.ph.

**Help** (sa Firm menu)
- 27 tanong-sagot sa anim na seksyon, may search. Kasama ang hakbang-hakbang na pag-file at pag-install ng eBIRForms. Ang laman ay nasa `HELP` sa `public/app.js`.
- Download link ng eBIRForms: `https://www.bir.gov.ph/ebirforms` (nasa `EBIR_URL` sa `public/app.js`), makikita sa Filing Center at sa Help.

**International** (hiwalay na tab)
- International Tools: VAT/GST/sales tax ng 23 bansa (napapalitan ang rate), currency conversion at FX gain/loss, progressive income tax na custom ang brackets, cross-border payments mula Pilipinas (final withholding tax at withholding VAT), at depreciation schedule.
- International client: sa Clients, "Add international client". Sariling currency at sales tax rate ang books; parehong sales, purchases, journal at reports. Walang BIR forms at deadlines para sa kanila. Hindi na napapalitan ang region ng client kapag nagawa na.

Logo: `public/logo.svg` (ginagamit din bilang favicon).

## Mga rate

Lahat ng rate at table ay nasa `public/tax.js` (TRAIN 2023+, CREATE, EOPT, RR 11-2018, SSS 2025, PhilHealth 5%, Pag-IBIG 2024). Doon lang babaguhin kapag may bagong issuance.

## Mga limitasyon sa ngayon

- Calendar year lang ang income tax at compliance calendar (walang fiscal year).
- Ang mga deadline ay regular na BIR calendar (manual/eBIRForms); walang eFPS staggered dates. Inililipat sa Lunes ang tumatapat sa Sabado o Linggo, pero hindi pa kasama ang holidays at BIR extensions.
- Ang 2307 ay data sheet, hindi ang opisyal na BIR form layout. Walang DAT export para sa taunang Alphalist (1604-C at 1604-E); deadline lang nila ang nasa tracker.
- Buwanan lang ang payroll (walang semi-monthly o weekly run), walang 13th month run, at walang DAT file ng alphalist. Walang inventory module.
- Walang email verification sa sign-up. Ang "Forgot password?" sa email ay gumagana lang kapag naka-set ang mailbox (tingnan ang **Email codes para sa password**); kung wala, ang firm admin o ang owner ang nagre-reset ng password.
- Ang online payment sa Ganap ay hindi pa nasusubok sa totoong bayad; laging gumagana ang GCash reference + manual approval.
- Isang server at isang SQLite file lang ang takbo nito (walang maraming instance). Sa cloud, kailangan ng persistent disk; tingnan ang "Pag-deploy".

## Mga ad (reels at explainer)

Nasa `ads/`. Ang mga tapos na video ay nasa `ads/out/` (MP4, H.264 + AAC):

- `reel-deadline.mp4`, `reel-8percent.mp4`, `reel-excel.mp4`: 1080x1920, mga 26-30 segundo.
- `explainer.mp4`: 1920x1080, mga 80 segundo, may subtitle.

Paano baguhin: i-edit ang script sa `ads/ads.mjs` (`vo` = sinasabi ng boses, `cap` = text sa screen), tapos:

```
cd ads
set ELEVENLABS_API_KEY=...     (hindi sine-save ang key sa kahit anong file)
node voice.mjs                 (boses; ang mga linyang nabago lang ang binabayaran)
node shots.mjs                 (bagong kuha ng screens mula sa sample data)
node render.mjs --stills       (mabilis na preview sa ads/out/stills)
node render.mjs                (lahat ng MP4; o: node render.mjs reel-excel)
node verify.mjs                (tsine-check na tumutugtog ang bawat MP4)
```

Walang ffmpeg: ang Edge mismo ang nag-e-encode (WebCodecs) at `mp4-muxer` ang nagsusulat ng file. Para lumabas ang website sa huling eksena, ilagay ito sa `CTA_URL` sa `ads/ads.mjs`. Walang background music ang mga video.

## Online payment sa Ganap (awtomatikong plan)

Gumagamit ng **Portal** project sa Ganap ("Magia Payment"): ang KwentaKo ang gumagawa ng checkout, at sa branded page ng Ganap (QR Ph) nagbabayad ang customer. Pagkabayad, ibinabalik siya ng Ganap sa Plan & Billing (`successRedirectUrl`).

1. Dapat naka-deploy ang KwentaKo sa public HTTPS. Hindi aabot ang abiso ng Ganap sa `localhost`.
2. Sa Ganap webhook project: **Endpoint URL** = `https://<domain mo>/api/ganap/webhook` (hal. `https://kwentako.magia.ph/api/ganap/webhook`).
3. Sa Owner Console, "Ganap online payments": ilagay ang **Project UUID** (default na ang UUID ng "Magia Payment" portal project) at ang **Secret key**, tapos i-Save. O itakda sa server ang `KWENTAKO_GANAP_SECRET` (at `KWENTAKO_GANAP_PROJECT` kung iba ang project). Hindi na ibinabalik ng server ang secret kapag na-save.
4. Sa Plan & Billing ng customer, sa ilalim ng bawat plan, may **"Pay ₱… online"** para sa napiling term (1, 3 o 12 buwan).

Paano gumagana:
- Gumagawa ang server ng checkout sa `POST https://convex-top-api.ganap.net/v1/checkout` (pirmado: HMAC-SHA256 ng eksaktong body, `X-Ganap-Signature`), kasama ang firm, plan at term; ang `idempotencyKey` at `externalReference` ay `kk-<id>-<random>`. Ang parehong pili sa loob ng 45 minuto ay bumabalik sa parehong Ganap page.
- Pagkabayad, ina-activate ng webhook ang **eksaktong** plan at term ng checkout na iyon (kahit ibang email ang itinype sa Ganap). Kapag lumipat ng plan, dala ang halaga ng hindi nagamit na araw, gaya sa GCash.
- Pagbalik ng customer mula sa Ganap, tinatanong ng Billing page ang Status API (`/v1/transactions/status`), kaya aktibo pa rin ang plan kahit hindi dumating ang webhook. Isang beses lang binibilang ang bawat bayad.
- Kapag iba ang halagang binayaran sa presyo ng checkout, walang ina-activate; lalabas ito sa Owner Console na may Match at Dismiss.
- Ang mga abisong hindi galing sa checkout ng KwentaKo ay tinutugma pa rin sa email at halaga (499 = Pro 1 buwan, 4,990 = 12 buwan, 1,299 = Firm 1 buwan, ...).

Pagsubok nang walang totoong bayad: gumawa ng test webhook project sa Ganap (Test mode), ilagay ang UUID at secret nito sa Owner Console, magbayad mula sa Plan & Billing at pindutin ang "Simulate successful payment" sa page ng Ganap. Ibalik ang live UUID at secret pagkatapos. Simulated na Ganap API at webhook ang nasa `test.js` (group 12 at 20).

Kapag naka-set ang Ganap, online na lang ang bayad sa "Subscribe" form (Name, Billing term, Total, **Pay online**). Lumalabas lang ulit ang GCash reference form kapag walang Ganap secret.

## Vouchers

Code na nag-a-activate ng Pro o Firm nang walang bayad (promo, partner, refund, test account).

- Owner Console → **Vouchers**: piliin ang plan, ilang buwan, ilang code (1–50), optional na expiry at note, tapos **Generate vouchers**. Lalabas ang mga code (hal. `KK-ABCD-EFGH-JKLM`) na may **Copy all**.
- Sa customer: Plan & Billing → **Have a voucher?** (o sa loob ng Subscribe form) → ilagay ang code → **Redeem**. Firm admin lang ang puwedeng mag-redeem.
- Isang beses lang magagamit ang bawat code. Puwedeng i-**Disable** ang hindi pa nagagamit. Gaya ng bayad ang pag-activate: dinudugtong sa natitirang araw, at dala ang halaga ng hindi nagamit na araw kapag ibang plan.
- Lumalabas sa payment history bilang "Voucher" na ₱0, kaya hindi nadadagdag sa revenue. Limitado ang subok bawat firm at bawat IP para hindi mahulaan ang code (`test.js` group 21).

## Pro lang: CSV import at bank reconciliation

Naka-lock sa Free (402 + "Upgrade needed"); bukas sa Pro at Firm. Ang mga feature key ay `import` at `bankrec` sa `PLANS`.

**CSV import** (Sales at Purchases & Expenses, "Import CSV")
- May template na mada-download. Column: `date, invoice_no/ref_no, customer/supplier, ..._tin, description, amount, vat_class, vat_inclusive, terms, account_code`, at `cwt_rate, cwt_atc` (sales) o `category, ewt_rate, atc` (purchases).
- Petsa: `YYYY-MM-DD` o `MM/DD/YYYY`. Hanggang 500 row bawat file.
- Tsine-check muna ang lahat ng row (dry run) at inililista ang mali ayon sa row number. Walang nase-save hangga't may isang mali. Bawat row ay nagpo-post ng sariling journal entry, gaya ng mano-manong entry.

**Bank reconciliation** (Client books, "Bank Reconciliation")
- Piliin ang cash/bank account at statement date, ilagay ang ending balance ng statement, i-tick ang mga lumabas sa statement. Mafi-finish lang kapag zero ang difference.
- Ang hindi na-tick ay deposits in transit o outstanding checks. Ang bank charges at interest ay ire-record muna bilang gastos o journal entry.
- Hindi mabubura ang entry na kasama sa tapos nang reconciliation; i-Undo muna ang reconciliation (pinakabago muna).
- Wala pang import ng bank statement file; mano-mano ang pag-tick.

## Pro tools: Payroll, Fixed Assets, Work Tracker, Client Billing

May maliit na gold na **PRO** tag ang mga ito sa menu at sa pamagat ng page. Sa Free, may maliit na trial (tingnan ang talaan sa "Mga plan"); sa Pro mas mataas ang limit; sa Firm walang limit. Bawat page ay may bar na nagpapakita kung ilan na ang nagamit, at "Upgrade needed" (402) kapag lumampas. Ang mga limit ay nasa `quota` ng bawat plan sa `PLANS`.

**Payroll** (Client books, para sa Philippine clients lang)
- Listahan ng empleyado: buwanang basic, non-taxable allowance (de minimis), at kung minimum wage earner (walang withholding).
- "Run payroll" bawat buwan: ilalagay ang overtime at absences. Kinukwenta ang SSS, PhilHealth, Pag-IBIG (employee at employer share) at withholding tax gamit ang `Tax.payroll` sa `public/tax.js`.
- Isang journal entry bawat run sa Cash Disbursements Book: Salaries and Wages (6000) + employer share (6010) laban sa 2150, 2130 at cash. Isang run lang bawat buwan; burahin ang run para ulitin.
- May payroll register at payslips na maipi-print, taunang summary para sa 2316/alphalist, at 1601-C worksheet sa Filing Center mula sa run ng buwang iyon.

**Fixed Assets** (Client books)
- Asset register: cost, residual value, useful life (buwan), petsa ng pagbili at ng disposal.
- Straight-line bawat buwan; buong buwan ang buwan ng pagbili. "Post depreciation" ay isang run bawat buwan, sunod-sunod, at hinahabol ang mga buwang nalaktawan. Entry: Depreciation Expense (6090) laban sa Accumulated Depreciation (1510), petsa ay huling araw ng buwan.
- Hindi na mababago ang cost/life ng asset na may na-post nang depreciation; i-undo muna ang mga run (pinakabago muna).

**Work Tracker** (Firm)
- To-do list ng firm sa lahat ng client: client, assigned to, due date, status, at umuulit (buwanan o quarterly). Kapag na-done ang umuulit, idinadagdag ang susunod.
- "Month-end checklist": 5 hanggang 8 task para sa pagsasara ng buwan ng isang client (may payroll/1601-C kung may empleyado, 0619-E kung nagwi-withhold ng EWT).

**Client Billing** (Firm)
- Statement of account ng firm sa sariling professional fees: mga linya, 12% VAT kung VAT-registered, at withholding (1, 2, 5, 10 o 15%). Numero: `SOA-taon-0001`.
- Mark paid / unpaid at buod ng unpaid, billed at collected ngayong buwan. Hindi ito ipinapasok sa books ng client.

## Leads (Owner Console)

Sa menu ng owner, **Platform → Leads**: lahat ng nag-sign up (maliban sa owner) kasama ang pangalan, email, mobile, position, firm, plan, ilang client, saan nila nalaman ang KwentaKo, kung pumayag sila sa offers, kailan nag-sign up at huling aktibo. May search, filter (hal. "Agreed to offers", "No client yet") at **Download CSV**; nakatala sa Activity Log ng owner ang bawat download.

- Sa sign-up, optional ang mobile number at ang "How did you hear about KwentaKo?". Hiwalay at hindi naka-tick ang "Send me tips, updates and offers" (pahintulot sa marketing, Data Privacy Act). Mababago ito ng user sa My Profile.
- Promotions at offers ay para lang sa may **Offers: Yes**. Ang iba ay puwedeng padalhan ng service notice tungkol sa sarili nilang account.

## Email codes para sa password (Purelymail o ibang SMTP)

Kapag naka-set ang mailbox sa host:

- **Change my password** (Team): bukod sa current password, kailangan ang 6-digit code na ipinadala sa email ng account.
- **Forgot password?** sa sign-in: email lang ang ilalagay, may code na darating, tapos bagong password at naka-sign in na. Pareho ang sagot kahit walang account ang email, kaya hindi malalaman ng iba kung sino ang naka-register.
- Ang code ay 10 minuto lang, isang beses lang magagamit, at patay na pagkatapos ng 5 maling subok. Hanggang 3 code bawat email sa loob ng 15 minuto. Hash lang ng code ang naka-save.
- Pagkatapos ng palit o reset: tapos lahat ng ibang sign-in, at may notice sa email ng account ("Your KwentaKo password was changed").
- Owner Console → **Email (password codes)**: status at **Send me a test email**.

Mga env sa host:

| Env | Kailangan | Default |
|---|---|---|
| `KWENTAKO_SMTP_USER` | oo | — (ang mailbox, hal. `noreply@magia.ph`) |
| `KWENTAKO_SMTP_PASS` | oo | — (password ng mailbox) |
| `KWENTAKO_SMTP_HOST` | hindi | `smtp.purelymail.com` |
| `KWENTAKO_SMTP_PORT` | hindi | `465` (TLS); `587` ay STARTTLS |
| `KWENTAKO_MAIL_FROM` | hindi | kapareho ng `KWENTAKO_SMTP_USER` |

Kung wala ang user at pass, gumagana pa rin ang lahat gaya ng dati (current password lang, walang "Forgot password?"). Ilagay ang password ng mailbox sa env ng host lang, hindi sa code o sa repo. Sa Purelymail, i-set ang SPF/DKIM/DMARC ng domain para hindi mapunta sa spam ang mga code. May mga libreng hosting na hinaharang ang outbound SMTP (465/587); kung pumalya ang test email doon, kailangan ng bayad na instance.

## Compliance (Pilipinas)

Mga naka-built in para sa Data Privacy Act (RA 10173) at maayos na bookkeeping:

- **Pahintulot sa sign-up** – kailangang i-check ang "I agree to the Terms of Service and the Privacy Policy"; naka-save ang oras (`users.agreed_at`).
- **Terms at Privacy pages** – `/terms.html` at `/privacy.html`. Ang pangalan, address, email at Data Protection Officer ay galing sa **Owner Console → Operator details**. Punan bago mag-live.
- **Activity Log** (firm admin) – bawat pagbabago: sino, kailan, aling client. Table `audit`.
- **Books lock** – sa Journal & Books, i-lock ang period na na-file na; hindi na madadagdagan o mabubura ang entries na may petsang sakop nito hanggang i-unlock ng admin.
- **Password** – Team → Change my password (may code sa email kapag naka-set ang mailbox), "Forgot password?" sa sign-in; admin ang nagre-reset ng staff; ang owner ang nagre-reset ng admin ng isang firm (Owner Console → Reset password, isang beses lang ipinapakita ang temporary password).
- **Data ng firm** – Team → Download all data (JSON) at Delete firm account (kailangan ang pangalan ng firm at password).
- **Sign-in** – may limit ang maling password bawat IP at bawat account (20 mali sa loob ng 15 minuto bago ma-pause ang account; hindi apektado ang IP na dati nang naka-sign in nang tama). Naka-log sa Activity Log ang bawat sign-in mula sa internet kasama ang IP. Ang password ng platform owner ay dapat 12 character o higit pa.
- **Backup** – awtomatiko sa `data/backups/kwentako-YYYY-MM-DD.db`, itinatago ang pinakabagong 14 at binubura ang lampas 30 araw. Kopyahin din sa ibang lugar (ibang drive o cloud) dahil nasa iisang PC lang ito.
- **Deadlines** – ang tumatapat sa Sabado o Linggo ay inililipat sa Lunes. Hindi pa kasama ang holidays at BIR extensions.
- **Security headers** – `X-Frame-Options`, `Referrer-Policy`, at HSTS kapag may `KWENTAKO_SECURE=1` (gamitin kapag naka-HTTPS na).

Hindi kayang gawin ng code, trabaho ng may-ari:

1. Ipa-review sa abogado ang Terms at Privacy Policy (draft lang ang nakasulat).
2. Magtalaga ng Data Protection Officer at alamin sa NPC (privacy.gov.ph) kung kailangang mag-register.
3. Ipa-check sa CPA ang tax rates at forms bago ibenta.
4. Hindi BIR-registered CAS ang KwentaKo at hindi ito nagfa-file sa BIR; nakasaad ito sa Terms at sa Help.

## Pag-deploy

May dalawang paraan. Pareho ang code; ang pagkakaiba ay kung saan tumatakbo ang server.

### A. Online mula sa PC na ito (Tailscale Funnel)

Libre at agad-agad, pero online lang habang bukas ang PC at tumatakbo ang server.

1. I-double-click ang **KwentaKo Server (online).bat**. Pinapatakbo nito ang server at kusa itong ibinabalik kapag huminto. Huwag isara ang window.
2. I-double-click ang **Go online.bat**. Binubuksan nito ang tunnel sa sariling port (10000), kaya hindi nagagalaw ang iba mong Tailscale link. Ipapakita nito ang address: `https://<pangalan-ng-PC>.<tailnet>.ts.net:10000`.
3. Para alisin sa internet: **Go offline.bat**. Gumagana pa rin ang `http://localhost:4620` sa PC.
4. Opsyonal: **Start with Windows (optional).bat** para kusang bumalik ang server pagka-restart ng PC (kailangan pa ring mag-sign in sa Windows).

Paano ito ligtas: ang mga bisita mula sa internet ay pumapasok sa hiwalay na "public door" (`KWENTAKO_PUBLIC_PORT`, port 4630, loopback lang). Sa pintong iyon: Secure ang cookie, ang tunay na IP ng bisita ang binibilang sa limit ng sign-up at login, at sarado ang eBIRForms connector, kaya walang makakakita o makakapagbukas ng anuman sa PC. Sarado rin sa pintong iyon ang Owner Console: buksan ito sa `http://localhost:4620` sa PC. Ang `http://localhost:4620` ay gaya ng dati.

Log ng server: `data/logs/server.log`.

### B. Cloud host (Render, Railway, Fly.io o VPS)

Para sa tuloy-tuloy na serbisyo kahit patay ang PC. Kailangan ng **Node 24** at **persistent disk**. Hindi puwede sa Vercel o anumang serverless dahil SQLite file ang database.

May `Dockerfile` at `render.yaml` na sa repo. Mga hakbang sa Render:

1. Buksan ang `https://render.com/deploy?repo=https://github.com/<user>/<repo>` at mag-sign in gamit ang GitHub. Para sa private repo, bigyan ng access ang Render GitHub App sa repo na ito.
2. Sa `KWENTAKO_OWNER_EMAIL`, ilagay ang email na gagamitin mo sa pag-register. Ang account lang na iyon ang magiging platform owner.
3. I-apply ang Blueprint. Isang web service ito sa Singapore na may 1 GB na permanenteng disk sa `/data` (kailangan ng bayad na instance para sa disk).

Tandaan:

- Bawat push sa `main` ay kusang dine-deploy ng Render. Dahil may disk, ilang segundong offline ang site sa bawat deploy.
- Sa cloud, bukas ang Owner Console sa address ng site, kaya mahalaga ang mahabang password ng owner (12+ character).
- Backup: araw-araw na kopya sa `/data/backups` (pinakabagong 14, walang lampas 30 araw), at may sariling araw-araw na snapshot ng disk ang Render (7 araw).
- Para dalhin ang data mula sa PC: kopyahin ang pinakabagong file sa `data/backups` papunta sa disk ng host bilang `/data/kwentako.db` habang nakahinto ang server doon (sa Render: `scp`, gamit ang SSH key na naka-save sa account mo).

### Mga environment variable

| Variable | Halaga | Para saan |
|---|---|---|
| `PORT` | default `4620` | port ng server |
| `KWENTAKO_DATA` | path, hal. `/data` | dito ang database, backups at logs; sa cloud dapat persistent disk ito, kung hindi mabubura ang lahat sa bawat deploy |
| `KWENTAKO_PUBLIC_PORT` | hal. `4630` | (PC) pangalawang pinto para sa HTTPS tunnel; loopback lang |
| `KWENTAKO_SECURE` | `1` | (cloud) buong server ay nasa likod ng HTTPS: Secure cookie, HSTS, IP ng bisita mula sa proxy |
| `KWENTAKO_OWNER_EMAIL` | email mo | (cloud) ang account lang na may email na ito ang nagiging platform owner; kapag wala ito, ang unang account |
| `KWENTAKO_IP_HEADER` | hal. `cf-connecting-ip` | (cloud) header na inilalagay ng host na may tunay na IP ng bisita; sa Render ay `cf-connecting-ip` |
| `KWENTAKO_GANAP_SECRET` | signing secret ng Ganap project | online payment na kusang nag-a-activate ng plan (puwede ring ilagay sa Owner Console) |
| `KWENTAKO_GANAP_PROJECT` | UUID ng Ganap project | kapag iba sa naka-default na "Magia Payment" project (puwede ring ilagay sa Owner Console) |
| `KWENTAKO_TURNSTILE_SITEKEY` | Site Key mula sa Cloudflare Turnstile | (cloud) "I am human" check sa sign-up at sign-in; kailangan kasama ang secret |
| `KWENTAKO_TURNSTILE_SECRET` | Secret Key mula sa Cloudflare Turnstile | (cloud) sinusuri ng server ang check; kapag walang dalawang key, walang captcha |
| `TZ` | default `Asia/Manila` | Philippine time ang petsa, deadlines at plan expiry kahit UTC ang host |

Health check: `GET /api/health` → `{"ok":true,"db":true}`.

### Pagkatapos mag-online

1. Sa bagong database, mag-register gamit ang email na inilagay mo sa `KWENTAKO_OWNER_EMAIL`: iyon ang nagiging platform owner (Owner Console). Ang password ay dapat 12 character o higit pa. Kapag walang `KWENTAKO_OWNER_EMAIL`, ang unang account ang owner, kaya ikaw dapat ang unang mag-register.
2. Sa Owner Console: punan ang GCash details at ang Operator details (lumalabas ang mga ito sa Terms at Privacy pages).
3. Sa Ganap: ituro ang webhook sa `https://<address>/api/ganap/webhook` at i-save ang webhook secret sa Owner Console.
4. Captcha laban sa spam (Cloudflare Turnstile, libre): sa Cloudflare dashboard, **Turnstile → Add widget**. Ilagay ang hostname ng site (hal. ang subdomain mo at ang `...onrender.com`), Widget mode **Managed**. Kopyahin ang Site Key at Secret Key sa Render → Environment bilang `KWENTAKO_TURNSTILE_SITEKEY` at `KWENTAKO_TURNSTILE_SECRET`, tapos i-save (magre-redeploy). Kapag hindi maabot ng server ang Cloudflare, pinapapasok pa rin ang sign-in para hindi ma-lock out ang lahat.
5. Kopyahin ang `data/backups` sa ibang lugar paminsan-minsan (ibang drive o cloud).
6. Ang "Open eBIRForms" ay gumagana lang sa `http://localhost:4620` sa PC na may naka-install na eBIRForms; ang ibang bahagi ng Filing Center ay gumagana kahit saan.
