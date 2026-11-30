'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const consent = require('../packages/core/brendigo-cookieconsent.js');

test('core can be loaded without DOM or third-party packages', () => {
  assert.equal(consent.version, '0.11.10');
  assert.equal(typeof consent.init, 'function');
});
test('optional categories are denied by default', () => {
  assert.deepEqual(consent.utils.normalizeConsent({}), {
    necessary: true, preferences: false, analytics: false, marketing: false
  });
});
test('essential category is always on and values must be explicit booleans', () => {
  const c = consent.utils.normalizeConsent({ necessary: false, analytics: 'true', preferences: true });
  assert.deepEqual(c, {necessary: true, preferences: true, analytics: false, marketing: false});
});
test('GPC suppresses marketing even after accepting all', () => {
  assert.equal(consent.utils.normalizeConsent({marketing: true, analytics: true}, true).marketing, false);
});
test('a persisted record parses only for the current policy revision', () => {
  const data = consent.utils.encodeRecord({analytics: true}, 'revision-2', new Date().toISOString());
  assert.equal(consent.utils.parseRecord(data, 'revision-2').analytics, true);
  assert.equal(consent.utils.parseRecord(data, 'revision-1'), null);
});
test('malformed cookie payload cannot bypass default denial', () => {
  assert.equal(consent.utils.parseRecord('%XX', '1'), null);
  assert.equal(consent.utils.parseRecord(encodeURIComponent('{"version":1}'), '1'), null);
});

test('unknown position fails closed to a supported banner location', () => {
  assert.equal(consent.utils.sanitizePosition('bottom-left'), 'bottom-left');
  assert.equal(consent.utils.sanitizePosition('top-bar'), 'top-bar');
  assert.equal(consent.utils.sanitizePosition('position:fixed;display:none'), 'bottom-center');
});
test('only six-digit hex colors are accepted', () => {
  assert.equal(consent.utils.sanitizeColor('#abc123', '#ffffff'), '#abc123');
  assert.equal(consent.utils.sanitizeColor('transparent', '#ffffff'), '#ffffff');
  assert.equal(consent.utils.sanitizeColor('#fff', '#ffffff'), '#ffffff');
});
test('foreground colors reach at least 4.5:1 contrast', () => {
  for (const background of ['#ffffff','#000000','#777777','#4357e8','#faf7db']) {
    const chosen = consent.utils.accessibleText('#ddddee', background);
    assert.ok(consent.utils.contrastRatio(chosen, background) >= 4.5,
      'contrast for '+background+' should be accessible');
  }
});
test('core attribution does not expose a disabling option', () => {
  const fs = require('node:fs');
  const source = fs.readFileSync(require('node:path').join(__dirname, '../packages/core/brendigo-cookieconsent.js'),'utf8');
  assert.match(source, /'by Brendigo'/);
  assert.doesNotMatch(source, /config\.showBranding|options\.showBranding/);
});

test('service metadata is limited to known categories and safe lengths', () => {
  const services = consent.utils.normalizeServices([
    {category: 'analytics', name:'Example Analytics', purpose:'Aggregate site metrics', cookies:'_example', duration:'13 months',privacyUrl:'https://example.org'},
    {category: 'unknown', name:'Should not appear'},
    {category: 'marketing', name:'   '}
  ]);
  assert.equal(services.length,1);
  assert.equal(services[0].name,'Example Analytics');
  assert.equal(services[0].category,'analytics');
});
test('service metadata trims oversized strings', () => {
  const result=consent.utils.normalizeServices([{category:'analytics',name:'X'.repeat(500),purpose:'p'.repeat(500)}]);
  assert.equal(result[0].name.length,120);
  assert.equal(result[0].purpose.length,350);
});

test('style sanitizer accepts the supported variants only', () => {
  for (const style of ['standard', 'compact', 'minimal'])
    assert.equal(consent.utils.sanitizeStyle(style), style);
  assert.equal(consent.utils.sanitizeStyle('display:none'), 'standard');
});
test('local audit is explicit, read-only and absent in Node without a DOM', () => {
  assert.deepEqual(consent.auditLocal(),{
    cookies:[],localStorage:[],sessionStorage:[],scripts:[],iframes:[]
  });
});

test('direction sanitizer constrains RTL to known modes', () => {
  assert.equal(consent.utils.sanitizeDirection('auto'),'auto');
  assert.equal(consent.utils.sanitizeDirection('rtl'),'rtl');
  assert.equal(consent.utils.sanitizeDirection('ltr'),'ltr');
  assert.equal(consent.utils.sanitizeDirection('rtl;display:none'),'auto');
});

test('service configuration rejects duplicate IDs and caps cookie size', () => {
  const items = Array.from({length:50},(_,i)=>({
    id:'service-'+i,category:'analytics',name:'Service '+i,toggleable:true
  }));
  const normalized=consent.utils.normalizeServices(items);
  assert.equal(normalized.length,50);
  assert.equal(normalized.filter(x=>x.toggleable).length,24);
  const dup=consent.utils.normalizeServices([
    {id:'same',category:'analytics',name:'first',toggleable:true},
    {id:'same',category:'marketing',name:'second',toggleable:true}
  ]);
  assert.equal(dup[1].toggleable,false);
});
test('cleanup requires explicit safe cookie names or literal prefixes', () => {
  const rules=consent.utils.normalizeCleanupRules([
    {category:'analytics',prefix:'_ga',serviceId:'google-analytics'},
    {category:'analytics',name:'_gid',path:'/'},
    {category:'necessary',name:'session'},
    {category:'marketing',prefix:'.*'},
    {category:'marketing',name:'foo;Path=/'},
    {category:'marketing',name:'valid',prefix:'bad;'},
    {category:'marketing',name:'valid',prefix:'valid'},
    {category:'marketing',name:'valid',serviceId:'invalid id'}
  ]);
  assert.equal(rules.length,2);
  assert.equal(rules[0].serviceId,'google-analytics');
  assert.equal(rules[0].prefix,'_ga');
  assert.equal(rules[1].name,'_gid');
});
test('service choices persist alongside category consent in a backward compatible record',()=>{
  const encoded=consent.utils.encodeRecord(
    {analytics:true},'policy-1',new Date().toISOString(),{'stats-a':true,'stats-b':false});
  assert.equal(consent.utils.parseRecord(encoded,'policy-1',false).analytics,true);
  const services=consent.utils.parseServiceRecord(encoded,'policy-1',false);
  assert.equal(services['stats-a'],true);
  assert.equal(services['stats-b'],false);
  assert.equal(consent.utils.parseServiceRecord(encoded,'policy-2',false),null);
});

test('receipt API returns null when visitor has not made a choice',()=>{
  assert.equal(consent.getConsentReceipt(),null);
  assert.equal(consent.downloadConsentReceipt(),false);
});

test('standalone JSON import verifies schema, limits and sanitizes untrusted fields', () => {
 const parse=consent.utils.parseConfigurationJSON;
 assert.equal(parse('{}'),null);
 assert.equal(parse('garbage'),null);
 assert.equal(parse('x'.repeat(65537)),null);
 const result=parse(JSON.stringify({
  schema:'brendigo-cookieconsent-standalone-v1',
  config:{
   language:'hr',position:'top-left',theme:'dark',consentDays:900,
   flipButtons:true,unknownField:'bad',policyUrl:'javascript:alert(1)',
   services:[{category:'analytics',name:'Test',id:'stat',toggleable:true}],
   translations:{hr:{heading:'Poštuj privatnost',evil:'<img>'},
     xx:{heading:'Unknown'}},cookieCleanupRules:[{category:'marketing',name:'_pixel'}]
  }
 }));
 assert.equal(result.language,'hr');
 assert.equal(result.position,'top-left');
 assert.equal(result.theme,'dark');
 assert.equal(result.consentDays,365);
 assert.equal(result.flipButtons,true);
 assert.equal(result.policyUrl,undefined);
 assert.equal(result.unknownField,undefined);
 assert.equal(result.services.length,1);
 assert.equal(result.translations.hr.heading,'Poštuj privatnost');
 assert.equal(result.translations.hr.evil,undefined);
 assert.equal(result.translations.xx,undefined);
 assert.equal(result.cookieCleanupRules.length,1);
});
test('local passive scanner provides report without DOM or network',()=>{
 const scan=consent.scanLocalResources();
 assert.equal(scan.schema,'brendigo-local-audit-v2');
  assert.deepEqual(scan.resourceRequests,[]);
 assert.deepEqual(scan.unclassifiedScripts,[]);
 assert.deepEqual(scan.cookies,[]);
 assert.equal(consent.renderCatalog('#inventory'),false);
 assert.deepEqual(consent.getCatalog(),[]);
});

test('rejects expired, future, malformed and oversized cookie records regardless of browser cookie lifetime',()=>{
  const make=(date)=>consent.utils.encodeRecord({analytics:true},'expiry-test',date);
  const day=86400000, now=Date.now();
  assert.equal(consent.utils.parseRecord(make(new Date(now-8*day).toISOString()),'expiry-test',false,7),null);
  assert.equal(consent.utils.parseRecord(make(new Date(now+2*day).toISOString()),'expiry-test'),null);
  assert.equal(consent.utils.parseRecord(make(new Date(now-6*day).toISOString()),'expiry-test',false,7).analytics,true);
  assert.equal(consent.utils.parseRecord('x'.repeat(14001),'expiry-test'),null);
  const badDate=encodeURIComponent(JSON.stringify({version:1,revision:'expiry-test',
      date:'2026-11-10T01:00:00',categories:{analytics:true}}));
  assert.equal(consent.utils.parseRecord(badDate,'expiry-test'),null);
});
test('does not treat malformed stored objects as a category consent',()=>{
  const record=encodeURIComponent(JSON.stringify({version:1,revision:'obj',
    date:new Date().toISOString(),categories:[]}));
  assert.equal(consent.utils.parseRecord(record,'obj'),null);
});

// No cookie values or URL query tokens should appear in the local inventory.
test('scanner redacts URLs and reports bounded ResourceTiming metadata only',()=>{
 const fs=require('node:fs'),vm=require('node:vm'),path=require('node:path');
 const doc={readyState:'loading',documentElement:{lang:'en'},cookie:'session=secret',
   addEventListener(){}, querySelectorAll(selector){
     return selector.startsWith('script')?[{
       getAttribute(key){return key==='src'?'https://analytics.example/PRIVATEPATH/collect?token=SECRET#frag':null;}
     }]:[];
   }};
 const win={document:doc,location:{href:'https://example.org/',origin:'https://example.org'},
   navigator:{},URL,performance:{getEntriesByType(){return [
    {name:'https://cdn.example/test.js?api_key=TOPSECRET',initiatorType:'script'}
   ]}}};
 vm.runInNewContext(fs.readFileSync(path.join(__dirname,'../packages/core/brendigo-cookieconsent.js'),'utf8'),
   {window:win,globalThis:win});
 const report=win.BrendigoCookieConsent.scanLocalResources();
 assert.equal(report.schema,'brendigo-local-audit-v2');
 assert.equal(report.resourceRequests.length,1);
 assert.equal(report.resourceRequests[0].thirdParty,true);
 assert.ok(!JSON.stringify(report).includes('TOPSECRET'));
 assert.ok(!JSON.stringify(report).includes('SECRET'));
 assert.ok(!JSON.stringify(report).includes('secret'));
 assert.ok(!JSON.stringify(report).includes('PRIVATEPATH'));
 assert.equal(report.resourceRequests[0].url,'https://cdn.example');
 assert.ok(report.limitations.some(x=>x.includes('HttpOnly')));
});

test('design sizing limits allow safe accessible values and reject CSS injection',()=>{
 const sanitize=consent.utils.sanitizeLayoutNumber;
 assert.equal(sanitize('bannerWidth',920),920);
 assert.equal(sanitize('bannerWidth',20000),0);
 assert.equal(sanitize('bannerWidth','920px'),0);
 assert.equal(sanitize('bannerWidth',320),320);
 assert.equal(sanitize('mobileWidth',82),82);
 assert.equal(sanitize('mobileWidth',50),100);
 assert.equal(sanitize('bannerRadius',0),0);
 assert.equal(sanitize('bannerRadius',-1),-1);
 assert.equal(sanitize('bannerPadding',48),48);
 assert.equal(sanitize('bannerPadding',9),0);
 assert.equal(sanitize('buttonHeight',40),0);
 assert.equal(sanitize('buttonHeight',44),44);
 assert.equal(sanitize('headingSize',32),32);
 assert.equal(sanitize('headingSize',100),0);
 assert.equal(sanitize('buttonRadius','0;position:fixed'),-1);
});
test('standalone JSON import keeps numeric design settings and validates them',()=>{
 const input={schema:'brendigo-cookieconsent-standalone-v1',
   config:{bannerWidth:960,mobileWidth:90,bannerPadding:24,
     bannerRadius:0,bannerOffset:30,headingSize:25,bodySize:16,
     buttonHeight:48,buttonRadius:12}};
 const config=consent.utils.parseConfigurationJSON(JSON.stringify(input));
 assert.equal(config.bannerWidth,960);
 assert.equal(config.mobileWidth,90);
 assert.equal(config.bannerRadius,0);
 assert.equal(config.headingSize,25);
 assert.equal(config.buttonHeight,48);
 input.config.bannerWidth='calc(100vw)';
 input.config.mobileWidth=30;
 input.config.buttonHeight=1;
 const invalid=consent.utils.parseConfigurationJSON(JSON.stringify(input));
 assert.equal(invalid.bannerWidth,0);
 assert.equal(invalid.mobileWidth,100);
 assert.equal(invalid.buttonHeight,0);
});

test('cleanup never removes protected WordPress, WooCommerce or session cookies',()=>{
 for(const name of ['bcc_consent','wordpress_logged_in_abc','wp_woocommerce_session_abc','woocommerce_cart_hash','woocommerce_items_in_cart','PHPSESSID','csrfToken','__Host-session','wp-settings-1'])
   assert.equal(consent.utils.protectedCookieName(name,'bcc_consent'),true,name);
 assert.equal(consent.utils.protectedCookieName('_ga','bcc_consent'),false);
});

test('tracker hints use exact hostname boundaries and are advisory',()=>{
 const classify=consent.utils.classifyResource;
 assert.equal(classify('https://www.google-analytics.com/g/collect').provider,'Google Analytics');
 assert.equal(classify('https://www.googletagmanager.com/gtm.js').suggestedCategory,'review');
 assert.equal(classify('https://google-analytics.com.evil.example/x'),null);
 assert.equal(classify('https://fakegoogle-analytics.com/x'),null);
 assert.equal(classify('data:text/plain,google-analytics.com'),null);
});
test('IndexedDB discovery is read-only metadata and excludes database names',async()=>{
 const fs=require('node:fs'),vm=require('node:vm'),path=require('node:path');
 const win={document:{},indexedDB:{databases:async()=>[{name:'secret-account',version:1}],open(){throw Error('must not open');}},URL};
 vm.runInNewContext(fs.readFileSync(path.join(__dirname,'../packages/core/brendigo-cookieconsent.js'),'utf8'),{window:win,globalThis:win});
 const result=await win.BrendigoCookieConsent.discoverIndexedDB();
 assert.equal(result.status,'available');assert.equal(result.count,1);
 assert.ok(!JSON.stringify(result).includes('secret-account'));
 win.indexedDB={databases:async()=>{throw Error('blocked');}};
 assert.equal((await win.BrendigoCookieConsent.discoverIndexedDB()).status,'unavailable');
});
