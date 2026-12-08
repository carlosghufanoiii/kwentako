// App Store Connect from the command line (zero dependencies): registers the bundle ID, fills in the listing,
// uploads the screenshots, sets age rating, category and price, attaches a build and submits for review.
//
// Needs an App Store Connect API key (Users and Access > Integrations > App Store Connect API, role Admin):
//   ASC_KEY_ID      the key's ID (10 characters)
//   ASC_ISSUER_ID   the Issuer ID shown above the keys list
//   ASC_KEY_PATH    full path of the downloaded AuthKey_XXXX.p8 (keep it outside the repo)
// For the review details also: REVIEW_EMAIL, REVIEW_PASSWORD (the demo account), CONTACT_FIRST, CONTACT_LAST,
// CONTACT_PHONE (+63...), CONTACT_EMAIL.
//
// Usage: node asc.mjs <command>
//   check      who am I: lists apps, the bundle ID and the team ID
//   bundle     registers ph.magia.kwentako (do this before creating the app in App Store Connect)
//   listing    text, category, age rating, price (free), screenshots, review details
//   builds     lists the uploaded builds and their processing state
//   submit     attaches the newest processed build to version 1.0 and submits it for review
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const BUNDLE = 'ph.magia.kwentako', API = 'https://api.appstoreconnect.apple.com';
const { ASC_KEY_ID, ASC_ISSUER_ID, ASC_KEY_PATH } = process.env;
if (!ASC_KEY_ID || !ASC_ISSUER_ID || !ASC_KEY_PATH) { console.error('Set ASC_KEY_ID, ASC_ISSUER_ID and ASC_KEY_PATH first (see the top of this file).'); process.exit(1); }
const KEY = crypto.createPrivateKey(fs.readFileSync(ASC_KEY_PATH, 'utf8'));

const b64u = (x) => Buffer.from(typeof x === 'string' ? x : JSON.stringify(x)).toString('base64url');
function token() {
  const now = Math.floor(Date.now() / 1000);
  const data = b64u({ alg: 'ES256', kid: ASC_KEY_ID, typ: 'JWT' }) + '.' + b64u({ iss: ASC_ISSUER_ID, iat: now, exp: now + 1100, aud: 'appstoreconnect-v1' });
  return data + '.' + crypto.sign('sha256', Buffer.from(data), { key: KEY, dsaEncoding: 'ieee-p1363' }).toString('base64url');
}
async function asc(method, url, body, quiet) {
  const r = await fetch(url.startsWith('http') ? url : API + url, { method, headers: { Authorization: 'Bearer ' + token(), 'Content-Type': 'application/json' }, body: body ? JSON.stringify(body) : undefined });
  const text = await r.text(); const data = text ? JSON.parse(text) : {};
  if (!r.ok) {
    const msg = (data.errors || []).map((e) => `${e.title}: ${e.detail}`).join(' | ') || r.status;
    if (quiet) return { error: msg, status: r.status };
    throw new Error(`${method} ${url} -> ${r.status} ${msg}`);
  }
  return data;
}
// `node asc.mjs listing <word>` runs only the steps whose label contains <word> (e.g. "age", "screenshots", "review")
const ONLY = process.argv[3];
const step = async (label, fn) => {
  if (ONLY && !label.includes(ONLY)) return;
  try { const r = await fn(); console.log('OK  ', label, typeof r === 'string' ? '- ' + r : ''); } catch (e) { console.log('FAIL', label, '-', e.message); }
};

const TEXT = {
  subtitle: 'Books & BIR tax for PH firms',
  promo: 'Books, BIR forms, DAT files and deadlines for every client, in one app. Built for Filipino accountants and bookkeepers.',
  keywords: 'BIR,accounting,bookkeeping,tax,VAT,payroll,accountant,CPA,2307,eBIRForms,Philippines,books',
  description: `KwentaKo is the accounting and BIR tax workspace for Filipino accountants, bookkeepers and their firms.

• One sign-in for all your clients, each with its own double-entry books
• Record sales and expenses; the journal, VAT and withholding tax follow automatically
• Income statement, balance sheet, trial balance, general ledger, AR and AP aging
• BIR worksheets for 2550Q, 2551Q, 1601-EQ, 1701Q, 1702Q and more
• RELIEF (SLSP), QAP and SAWT DAT files and 2307 certificates
• A deadline tracker for every client so nothing gets filed late
• BIR calculators: income tax (8% vs graduated), VAT, percentage tax, EWT, payroll with SSS, PhilHealth and Pag-IBIG, 13th month, CGT, DST and penalties
• Payroll, fixed assets with depreciation, a work tracker and client billing for your firm
• International clients in their own currency, with VAT / GST for 23 countries
• Team access, an activity log, books lock and a full data download

KwentaKo prepares the figures and files; you file through the BIR's eBIRForms or eFPS. KwentaKo is not a BIR-registered Computerized Accounting System.`,
  support: 'https://kwentako.magia.ph',
  privacy: 'https://kwentako.magia.ph/privacy.html',
  copyright: '2026 MAGIA Philippines',
  reviewNotes: 'KwentaKo is a professional accounting tool for accountants in the Philippines. Sign in with the demo account above; it has a sample client with books, reports and BIR tax worksheets. Printing uses the iOS print sheet; exports open the share sheet. Accounts can be deleted in the app under Menu > Team > Delete firm account. The app offers no purchases; firms that subscribe do so outside the app, and the app contains no prices, purchase buttons or links to buy.',
};

async function bundleId() { return (await asc('GET', `/v1/bundleIds?filter[identifier]=${BUNDLE}&limit=5`)).data.find((b) => b.attributes.identifier === BUNDLE); }
async function app() {
  const a = (await asc('GET', `/v1/apps?filter[bundleId]=${BUNDLE}`)).data[0];
  if (!a) throw new Error(`No app with bundle ID ${BUNDLE} in App Store Connect yet. Create it first: Apps > + > New App.`);
  return a;
}
async function editableVersion(appId) {
  const v = (await asc('GET', `/v1/apps/${appId}/appStoreVersions?filter[platform]=IOS&limit=10`)).data;
  const open = v.find((x) => ['PREPARE_FOR_SUBMISSION', 'DEVELOPER_REJECTED', 'REJECTED', 'METADATA_REJECTED'].includes(x.attributes.appStoreState || x.attributes.appVersionState));
  if (!open) throw new Error('No editable version (all versions are in review or released).');
  return open;
}

const cmd = process.argv[2];
if (cmd === 'check') {
  const apps = (await asc('GET', '/v1/apps?limit=50')).data;
  console.log('Apps:', apps.length ? apps.map((a) => `${a.attributes.name} (${a.attributes.bundleId})`).join(', ') : 'none');
  const b = await bundleId();
  console.log('Bundle ID', BUNDLE + ':', b ? `registered, team ID ${b.attributes.seedId}` : 'not registered yet (run: node asc.mjs bundle)');
} else if (cmd === 'bundle') {
  let b = await bundleId();
  if (!b) b = (await asc('POST', '/v1/bundleIds', { data: { type: 'bundleIds', attributes: { identifier: BUNDLE, name: 'KwentaKo', platform: 'IOS' } } })).data;
  console.log(`Bundle ID ${BUNDLE} registered. Team ID: ${b.attributes.seedId}`);
} else if (cmd === 'listing') {
  const a = await app(), appId = a.id;
  const infos = (await asc('GET', `/v1/apps/${appId}/appInfos`)).data;
  const info = infos.find((i) => !['READY_FOR_DISTRIBUTION', 'REPLACED_WITH_NEW_INFO'].includes(i.attributes.appStoreState || i.attributes.state)) || infos[0];
  await step('category: Finance, then Business', () => asc('PATCH', `/v1/appInfos/${info.id}`, { data: { type: 'appInfos', id: info.id, relationships: {
    primaryCategory: { data: { type: 'appCategories', id: 'FINANCE' } }, secondaryCategory: { data: { type: 'appCategories', id: 'BUSINESS' } } } } }));
  await step('content rights: no third-party content', () => asc('PATCH', `/v1/apps/${appId}`, { data: { type: 'apps', id: appId, attributes: { contentRightsDeclaration: 'DOES_NOT_USE_THIRD_PARTY_CONTENT' } } }));
  await step('subtitle and privacy policy URL', async () => {
    const loc = (await asc('GET', `/v1/appInfos/${info.id}/appInfoLocalizations`)).data.find((l) => l.attributes.locale.startsWith('en')) ;
    if (!loc) throw new Error('no English app info');
    await asc('PATCH', `/v1/appInfoLocalizations/${loc.id}`, { data: { type: 'appInfoLocalizations', id: loc.id, attributes: { subtitle: TEXT.subtitle, privacyPolicyUrl: TEXT.privacy } } });
  });
  await step('age rating: 4+ (nothing objectionable)', async () => {
    const ar = (await asc('GET', `/v1/appInfos/${info.id}/ageRatingDeclaration`)).data;
    // Only the questions this account's form actually has are answered; any it has that are not listed here are reported.
    const LEVELS = ['alcoholTobaccoOrDrugUseOrReferences', 'contests', 'gamblingSimulated', 'gunsOrOtherWeapons', 'horrorOrFearThemes', 'matureOrSuggestiveThemes', 'medicalOrTreatmentInformation',
      'profanityOrCrudeHumor', 'sexualContentGraphicAndNudity', 'sexualContentOrNudity', 'violenceCartoonOrFantasy', 'violenceRealistic', 'violenceRealisticProlongedGraphicOrSadistic'];
    const YESNO = ['advertising', 'ageAssurance', 'datingAndRelationships', 'gambling', 'healthOrWellnessTopics', 'lootBox', 'messagingAndChat', 'parentalControls', 'sharedLocation', 'socialMedia', 'socialMediaAgeRestricted', 'unrestrictedWebAccess', 'userGeneratedContent'];
    const SKIP = /Override|kidsAgeBand|Url$|^grac/, attrs = {}, unknown = [];
    for (const k of Object.keys(ar.attributes)) {
      if (LEVELS.includes(k)) attrs[k] = 'NONE'; else if (YESNO.includes(k)) attrs[k] = false; else if (!SKIP.test(k)) unknown.push(k);
    }
    await asc('PATCH', `/v1/ageRatingDeclarations/${ar.id}`, { data: { type: 'ageRatingDeclarations', id: ar.id, attributes: attrs } });
    return Object.keys(attrs).length + ' answers' + (unknown.length ? '; answer these by hand: ' + unknown.join(', ') : '');
  });
  await step('price: Free', async () => {
    const pts = (await asc('GET', `/v1/apps/${appId}/appPricePoints?filter[territory]=USA&limit=200`)).data;
    const free = pts.find((p) => Number(p.attributes.customerPrice) === 0);
    if (!free) throw new Error('no free price point found');
    await asc('POST', '/v1/appPriceSchedules', { data: { type: 'appPriceSchedules', relationships: {
      app: { data: { type: 'apps', id: appId } }, baseTerritory: { data: { type: 'territories', id: 'USA' } }, manualPrices: { data: [{ type: 'appPrices', id: '${price0}' }] } } },
      included: [{ type: 'appPrices', id: '${price0}', attributes: { startDate: null }, relationships: { appPricePoint: { data: { type: 'appPricePoints', id: free.id } } } }] });
  });
  const ver = await editableVersion(appId);
  await step(`version ${ver.attributes.versionString}: copyright`, () => asc('PATCH', `/v1/appStoreVersions/${ver.id}`, { data: { type: 'appStoreVersions', id: ver.id, attributes: { copyright: TEXT.copyright } } }));
  const vloc = (await asc('GET', `/v1/appStoreVersions/${ver.id}/appStoreVersionLocalizations`)).data.find((l) => l.attributes.locale.startsWith('en'));
  if (!vloc) throw new Error('no English version localization');
  await step('description, keywords, promotional text, support URL', () => asc('PATCH', `/v1/appStoreVersionLocalizations/${vloc.id}`, { data: { type: 'appStoreVersionLocalizations', id: vloc.id,
    attributes: { description: TEXT.description, keywords: TEXT.keywords, promotionalText: TEXT.promo, supportUrl: TEXT.support, marketingUrl: TEXT.support } } }));
  await step('screenshots (iPhone 6.9")', async () => {
    const dir = path.join(here, 'store', 'screenshots'), files = fs.readdirSync(dir).filter((f) => f.endsWith('.png')).sort();
    let set = (await asc('GET', `/v1/appStoreVersionLocalizations/${vloc.id}/appScreenshotSets`)).data.find((s) => s.attributes.screenshotDisplayType === 'APP_IPHONE_67');
    if (!set) set = (await asc('POST', '/v1/appScreenshotSets', { data: { type: 'appScreenshotSets', attributes: { screenshotDisplayType: 'APP_IPHONE_67' },
      relationships: { appStoreVersionLocalization: { data: { type: 'appStoreVersionLocalizations', id: vloc.id } } } } })).data;
    for (const old of (await asc('GET', `/v1/appScreenshotSets/${set.id}/appScreenshots`)).data) await asc('DELETE', `/v1/appScreenshots/${old.id}`);
    for (const f of files) {
      const buf = fs.readFileSync(path.join(dir, f));
      const shot = (await asc('POST', '/v1/appScreenshots', { data: { type: 'appScreenshots', attributes: { fileName: f, fileSize: buf.length },
        relationships: { appScreenshotSet: { data: { type: 'appScreenshotSets', id: set.id } } } } })).data;
      for (const op of shot.attributes.uploadOperations) {
        const headers = Object.fromEntries((op.requestHeaders || []).map((h) => [h.name, h.value]));
        const r = await fetch(op.url, { method: op.method, headers, body: buf.subarray(op.offset, op.offset + op.length) });
        if (!r.ok) throw new Error(`upload of ${f} failed: ${r.status}`);
      }
      await asc('PATCH', `/v1/appScreenshots/${shot.id}`, { data: { type: 'appScreenshots', id: shot.id, attributes: { uploaded: true, sourceFileChecksum: crypto.createHash('md5').update(buf).digest('hex') } } });
    }
    return files.length + ' uploaded';
  });
  const E = process.env;
  if (E.REVIEW_EMAIL && E.REVIEW_PASSWORD && E.CONTACT_EMAIL) {
    await step('review details (demo account, contact, notes)', async () => {
      const attributes = { demoAccountRequired: true, demoAccountName: E.REVIEW_EMAIL, demoAccountPassword: E.REVIEW_PASSWORD, notes: TEXT.reviewNotes,
        contactFirstName: E.CONTACT_FIRST || '', contactLastName: E.CONTACT_LAST || '', contactPhone: E.CONTACT_PHONE || '', contactEmail: E.CONTACT_EMAIL };
      const cur = await asc('GET', `/v1/appStoreVersions/${ver.id}/appStoreReviewDetail`, null, true);
      if (cur.data) await asc('PATCH', `/v1/appStoreReviewDetails/${cur.data.id}`, { data: { type: 'appStoreReviewDetails', id: cur.data.id, attributes } });
      else await asc('POST', '/v1/appStoreReviewDetails', { data: { type: 'appStoreReviewDetails', attributes, relationships: { appStoreVersion: { data: { type: 'appStoreVersions', id: ver.id } } } } });
    });
  } else console.log('SKIP review details: set REVIEW_EMAIL, REVIEW_PASSWORD, CONTACT_FIRST, CONTACT_LAST, CONTACT_PHONE and CONTACT_EMAIL to fill them in');
  console.log('\nStill done by hand in App Store Connect (no API for these): App Privacy answers, and the countries if you want fewer than all.');
} else if (cmd === 'builds') {
  const a = await app();
  const builds = (await asc('GET', `/v1/builds?filter[app]=${a.id}&sort=-uploadedDate&limit=10`)).data;
  console.log(builds.length ? builds.map((b) => `build ${b.attributes.version}  ${b.attributes.processingState}  uploaded ${b.attributes.uploadedDate}`).join('\n') : 'No builds uploaded yet.');
} else if (cmd === 'submit') {
  const a = await app(), ver = await editableVersion(a.id);
  const build = (await asc('GET', `/v1/builds?filter[app]=${a.id}&filter[processingState]=VALID&sort=-uploadedDate&limit=1`)).data[0];
  if (!build) throw new Error('No processed build yet. Wait for processing to finish (node asc.mjs builds).');
  await asc('PATCH', `/v1/appStoreVersions/${ver.id}/relationships/build`, { data: { type: 'builds', id: build.id } });
  console.log(`Build ${build.attributes.version} attached to version ${ver.attributes.versionString}.`);
  const sub = (await asc('POST', '/v1/reviewSubmissions', { data: { type: 'reviewSubmissions', attributes: { platform: 'IOS' }, relationships: { app: { data: { type: 'apps', id: a.id } } } } })).data;
  await asc('POST', '/v1/reviewSubmissionItems', { data: { type: 'reviewSubmissionItems', relationships: { reviewSubmission: { data: { type: 'reviewSubmissions', id: sub.id } }, appStoreVersion: { data: { type: 'appStoreVersions', id: ver.id } } } } });
  await asc('PATCH', `/v1/reviewSubmissions/${sub.id}`, { data: { type: 'reviewSubmissions', id: sub.id, attributes: { submitted: true } } });
  console.log('Submitted for App Review.');
} else if (cmd === 'get') { // read-only look at any API path, e.g. node asc.mjs get /v1/apps
  console.log(JSON.stringify(await asc('GET', process.argv[3]), null, 1));
} else {
  console.log('Commands: check | bundle | listing | builds | submit   (see the top of asc.mjs)');
}
