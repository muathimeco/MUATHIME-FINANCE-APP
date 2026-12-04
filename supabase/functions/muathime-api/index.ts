import "jsr:@supabase/functions-js/edge-runtime.d.ts";
function sha256Sync(input) {
 const bytes=new TextEncoder().encode(String(input)), bitLength=bytes.length*8;
 const size=Math.ceil((bytes.length+9)/64)*64, padded=new Uint8Array(size); padded.set(bytes); padded[bytes.length]=0x80;
 const view=new DataView(padded.buffer); view.setUint32(size-8,Math.floor(bitLength/4294967296)); view.setUint32(size-4,bitLength>>>0);
 const h=[0x6a09e667,0xbb67ae85,0x3c6ef372,0xa54ff53a,0x510e527f,0x9b05688c,0x1f83d9ab,0x5be0cd19], k=[1116352408,1899447441,3049323471,3921009573,961987163,1508970993,2453635748,2870763221,3624381080,310598401,607225278,1426881987,1925078388,2162078206,2614888103,3248222580,3835390401,4022224774,264347078,604807628,770255983,1249150122,1555081692,1996064986,2554220882,2821834349,2952996808,3210313671,3336571891,3584528711,113926993,338241895,666307205,773529912,1294757372,1396182291,1695183700,1986661051,2177026350,2456956037,2730485921,2820302411,3259730800,3345764771,3516065817,3600352804,4094571909,275423344,430227734,506948616,659060556,883997877,958139571,1322822218,1537002063,1747873779,1955562222,2024104815,2227730452,2361852424,2428436474,2756734187,3204031479,3329325298];
 const rr=(x,n)=>(x>>>n)|(x<<(32-n));
 for(let off=0;off<size;off+=64){
  const w=new Uint32Array(64); for(let i=0;i<16;i++)w[i]=view.getUint32(off+i*4);
  for(let i=16;i<64;i++){const a=w[i-15],b=w[i-2],s0=rr(a,7)^rr(a,18)^(a>>>3),s1=rr(b,17)^rr(b,19)^(b>>>10);w[i]=(w[i-16]+s0+w[i-7]+s1)>>>0;}
  let [a,b,c,d,e,f,g,hh]=h;
  for(let i=0;i<64;i++){const S1=rr(e,6)^rr(e,11)^rr(e,25),ch=(e&f)^(~e&g),t1=(hh+S1+ch+k[i]+w[i])>>>0,S0=rr(a,2)^rr(a,13)^rr(a,22),maj=(a&b)^(a&c)^(b&c),t2=(S0+maj)>>>0;hh=g;g=f;f=e;e=(d+t1)>>>0;d=c;c=b;b=a;a=(t1+t2)>>>0;}
  h[0]=(h[0]+a)>>>0;h[1]=(h[1]+b)>>>0;h[2]=(h[2]+c)>>>0;h[3]=(h[3]+d)>>>0;h[4]=(h[4]+e)>>>0;h[5]=(h[5]+f)>>>0;h[6]=(h[6]+g)>>>0;h[7]=(h[7]+hh)>>>0;
 }
 return h.flatMap(x=>[(x>>>24)&255,(x>>>16)&255,(x>>>8)&255,x&255]).map(x=>x>127?x-256:x);
}
const ENV=(name,fallback="")=>Deno.env.get(name)||fallback;
const APP_URL=ENV("SUPABASE_URL"), APP_KEY=ENV("SUPABASE_SECRET_KEY",ENV("SUPABASE_SERVICE_ROLE_KEY")), APP_PEPPER=ENV("MUATHIME_CODE_PEPPER"), APP_TZ=ENV("APP_TIME_ZONE","Africa/Nairobi");
const PropertiesService={getScriptProperties:()=>({getProperty:name=>({SUPABASE_URL:APP_URL,SUPABASE_SECRET_KEY:APP_KEY,MUATHIME_CODE_PEPPER:APP_PEPPER,APP_TIME_ZONE:APP_TZ})[name]??null})};
const Utilities={getUuid:()=>crypto.randomUUID(),DigestAlgorithm:{SHA_256:"SHA-256"},Charset:{UTF_8:"UTF-8"},computeDigest:(_a,v,_c)=>sha256Sync(v),formatDate:(date,tz,fmt)=>{if(fmt!=="yyyy-MM-dd")throw new Error("Unsupported date format.");const p=new Intl.DateTimeFormat("en-CA",{timeZone:tz||APP_TZ,year:"numeric",month:"2-digit",day:"2-digit"}).formatToParts(date),o={};for(const x of p)o[x.type]=x.value;return o.year+"-"+o.month+"-"+o.day;}};
const LockService={getScriptLock:()=>({waitLock:()=>{},releaseLock:()=>{}})};
const UrlFetchApp={fetch:async(url,opt={})=>{const headers=new Headers(opt.headers||{});if(opt.contentType&&!headers.has("Content-Type"))headers.set("Content-Type",opt.contentType);const r=await fetch(url,{method:String(opt.method||"get").toUpperCase(),headers,body:opt.payload===undefined?undefined:String(opt.payload)}),body=await r.text();return {getResponseCode:()=>r.status,getContentText:()=>body};}};
const CacheService={getScriptCache:()=>({
 get:async key=>{const row=await sbOne_("security_rate_limits","select=attempts&key=eq."+enc_(key)+"&expires_at=gt."+enc_(nowIso_()));return row?String(row.attempts):null;},
 put:async(key,value,seconds)=>{const expires=new Date(Date.now()+seconds*1000).toISOString(),old=await sbOne_("security_rate_limits","select=key&key=eq."+enc_(key));if(old)await sbPatch_("security_rate_limits","key=eq."+enc_(key),{attempts:Number(value),expires_at:expires,updated_at:nowIso_()});else await sbInsert_("security_rate_limits",{key,attempts:Number(value),expires_at:expires,updated_at:nowIso_()});},
 remove:async key=>{await sbRequest_("delete","security_rate_limits?key=eq."+enc_(key));}
})};
const MailApp={sendEmail:()=>{throw new Error("Email digests are not enabled on this deployment yet.");}};
const HtmlService={createHtmlOutputFromFile:()=>{throw new Error("HTML is served by GitHub Pages.");}};

/**
 * MUATHIME FINANCE — Supabase edition (Apps Script server)
 * Build 3.0.0 | Keep this file server-side only.
 * Required Script Properties: SUPABASE_URL, SUPABASE_SECRET_KEY
 * Optional: MUATHIME_CODE_PEPPER (keep the existing value to preserve hashes), APP_TIME_ZONE
 */
'use strict';

const MF = Object.freeze({NAME:'Muathime Finance',VERSION:'3.3.0',HTML_FILE:'index',TIME_ZONE:'Africa/Nairobi',SESSION_HOURS:12,MAX_MEMBERS:500,MAX_PRODUCTS:5000,MAX_ROWS:1000});
const MF_ROLES = Object.freeze({CEO:'CEO',ASSISTANT_CEO:'ASSISTANT_CEO',MANAGER:'MANAGER',CASHIER:'CASHIER',STOCK:'STOCK'});

function doGet(){return HtmlService.createHtmlOutputFromFile(MF.HTML_FILE).setTitle(MF.NAME).addMetaTag('viewport','width=device-width, initial-scale=1, viewport-fit=cover');}
function include(filename){if(!/^[A-Za-z0-9_-]+$/.test(String(filename||'')))throw new Error('Invalid partial name.');return HtmlService.createHtmlOutputFromFile(filename).getContent();}

/* Public methods called by the browser */
async function registerOrganisation(payload){
  payload=payload||{};const name=cleanText_(payload.name,100),ceoName=cleanText_(payload.ceoName,100),category=cleanText_(payload.category,30),currency=cleanText_(payload.currency||'KES',8).toUpperCase(),ownerEmail=cleanText_(payload.ownerEmail||'',150);
  if(!name||!ceoName)throw new Error('Organisation name and CEO name are required.');
  if(['Business','Company'].indexOf(category)<0)throw new Error('Choose Business or Company.');
  if(!/^[A-Z]{3,8}$/.test(currency))throw new Error('Enter a valid currency code.');
  const lock=LockService.getScriptLock();lock.waitLock(30000);
  try{
    const orgId=Utilities.getUuid(),ceoId=Utilities.getUuid(),orgCode=await createUniqueCode_(category==='Business'?'BIZ':'COM',10),ceoCode=await createUniqueCode_('CEO',10),now=nowIso_();
    const org=(await sbInsert_('organisations',{id:orgId,organisation_name:name,organisation_code:orgCode,category:category.toLowerCase(),status:'ACTIVE',currency:currency,owner_email:ownerEmail,created_at:now,updated_at:now}))[0];
    const member=(await sbInsert_('members',{id:ceoId,organisation_id:orgId,full_name:ceoName,member_code:hashSecret_(ceoCode),password_hash:hashSecret_(ceoCode),role:'ceo',status:'ACTIVE',created_at:now}))[0];
    await sbInsert_('access_codes',{code_hash:hashSecret_(orgCode),organisation_id:orgId,member_id:null,code_kind:'ORGANISATION',status:'ACTIVE'});
    await sbInsert_('access_codes',{code_hash:hashSecret_(ceoCode),organisation_id:orgId,member_id:ceoId,code_kind:'MEMBER',status:'ACTIVE'});
    await auditInsert_(orgId,ceoId,'ORGANISATION_CREATED',{name:name,category:category});
    return {success:true,organisationId:org.id,organisationName:name,organisationCode:orgCode,ceoCode:ceoCode,message:'Workspace created. Save your CEO access code securely.'};
  }finally{lock.releaseLock();}
}

async function recoverCeoCode(payload){
  payload=payload||{};
  const orgCode=cleanText_(payload.organisationCode||payload.orgCode,100).replace(/\s+/g,'').toUpperCase();
  const ceoName=cleanText_(payload.ceoName,100).replace(/\s+/g,' ').toLowerCase();
  if(!orgCode||!ceoName)throw new Error('Enter your organisation code and the CEO name used during registration.');

  // Slow repeated guesses for a given organisation code.
  const cache=CacheService.getScriptCache();
  const throttleKey='MF_CEO_RECOVERY_'+hashSecret_(orgCode).slice(0,40);
  const attempts=Number(await cache.get(throttleKey)||0);
  if(attempts>=5)throw new Error('Too many recovery attempts. Wait 15 minutes and try again.');

  const lock=LockService.getScriptLock();lock.waitLock(30000);
  try{
    const orgCodeHash=hashSecret_(orgCode);
    const access=await sbOne_('access_codes','select=*&code_hash=eq.'+enc_(orgCodeHash)+'&code_kind=eq.ORGANISATION&status=eq.ACTIVE&limit=1');
    if(!access){await cache.put(throttleKey,String(attempts+1),900);throw new Error('The organisation code or CEO details do not match. Check them and try again.');}
    const org=await sbOne_('organisations','select=*&id=eq.'+access.organisation_id+'&status=eq.ACTIVE');
    if(!org){await cache.put(throttleKey,String(attempts+1),900);throw new Error('The organisation code or CEO details do not match. Check them and try again.');}
    const ceo=await sbOne_('members','select=*&organisation_id=eq.'+org.id+'&role=eq.ceo&status=eq.ACTIVE&limit=1');
    if(!ceo||String(ceo.full_name||'').replace(/\s+/g,' ').trim().toLowerCase()!==ceoName){
      await cache.put(throttleKey,String(attempts+1),900);
      throw new Error('The organisation code or CEO details do not match. Check them and try again.');
    }

    const newCode=await createUniqueCode_('CEO',10),newHash=hashSecret_(newCode),now=nowIso_();
    // Create the replacement first, then make it the member's only active login code.
    await sbInsert_('access_codes',{code_hash:newHash,organisation_id:org.id,member_id:ceo.id,code_kind:'MEMBER',status:'ACTIVE'});
    await sbPatch_('members','id=eq.'+ceo.id+'&organisation_id=eq.'+org.id,{member_code:newHash,password_hash:newHash});
    await sbPatch_('access_codes','organisation_id=eq.'+org.id+'&member_id=eq.'+ceo.id+'&code_kind=eq.MEMBER&status=eq.ACTIVE&code_hash=neq.'+enc_(newHash),{status:'REVOKED'});
    await sbPatch_('sessions','organisation_id=eq.'+org.id+'&member_id=eq.'+ceo.id+'&status=eq.ACTIVE',{status:'REVOKED',ended_at:now});
    await auditInsert_(org.id,ceo.id,'CEO_ACCESS_CODE_RECOVERED',{recoveredAt:now});
    await cache.remove(throttleKey);
    return {success:true,ceoCode:newCode,message:'A new CEO access code has been generated. Save it securely; it will only be shown once.'};
  }finally{lock.releaseLock();}
}

async function loginWithCode(code, clientIp){
  const cache=CacheService.getScriptCache();
  const ip=cleanText_(String(clientIp||'unknown').split(',')[0],100)||'unknown';
  const throttleKey='MF_LOGIN_IP_'+hashSecret_(ip).slice(0,40);
  const attempts=Number(await cache.get(throttleKey)||0);
  if(attempts>=30)throw new Error('Too many sign-in attempts from this network. Wait 15 minutes and try again.');
  try{
    // Accept pasted codes with accidental spaces or line breaks, but preserve the code's hyphen.
    code=cleanText_(code,100).replace(/\s+/g,'').toUpperCase();
    if(!code)throw new Error('Enter your personal CEO or employee access code.');
    const h=hashSecret_(code);
    const indexes=await sbSelect_('access_codes','select=*&code_hash=eq.'+enc_(h)+'&status=eq.ACTIVE&limit=1');
    const ix=indexes[0];
    if(ix && ix.code_kind==='ORGANISATION')throw new Error('That is your organisation code. Sign in with your personal CEO code, which was generated when the organisation was registered.');
    if(!ix||ix.code_kind!=='MEMBER'||!ix.member_id)throw new Error('This personal access code was not found or has been revoked. Check the CEO/employee code and try again.');
    const org=await sbOne_('organisations','select=*&id=eq.'+ix.organisation_id+'&status=eq.ACTIVE');
    if(!org)throw new Error('This organisation is inactive.');
    const member=await sbOne_('members','select=*&id=eq.'+ix.member_id+'&organisation_id=eq.'+org.id+'&status=eq.ACTIVE');
    if(!member||member.password_hash!==h)throw new Error('This employee access code is inactive.');
    const token=randomToken_(),expires=Date.now()+MF.SESSION_HOURS*3600000;
    await sbInsert_('sessions',{token_hash:hashSecret_(token),organisation_id:org.id,member_id:member.id,status:'ACTIVE',expires_at:new Date(expires).toISOString()});
    await sbPatch_('members','id=eq.'+member.id+'&organisation_id=eq.'+org.id,{last_login_at:nowIso_()});
    await cache.remove(throttleKey);
    return {token:token,expiresAt:expires,user:{id:member.id,name:member.full_name,role:roleOut_(member.role)},organisation:publicOrg_(org)};
  }catch(error){
    await cache.put(throttleKey,String(attempts+1),900);
    throw error;
  }
}
async function api(sessionToken,action,payload){
  payload=payload||{};action=cleanText_(action,50);const ctx=await requireSession_(sessionToken);
  switch(action){
    case 'bootstrap':return await bootstrap_(ctx);
    case 'logout':await sbPatch_('sessions','token_hash=eq.'+enc_(ctx.tokenHash),{status:'REVOKED',ended_at:nowIso_()});return {success:true};
    case 'saveProduct':return await saveProduct_(ctx,payload);
    case 'deleteProduct':return await deleteProduct_(ctx,payload);
    case 'sale':return await recordSale_(ctx,payload);
    case 'credits':return await listCredits_(ctx);
    case 'saveCreditAccount':return await saveCreditAccount_(ctx,payload);
    case 'repayCredit':return await repayCredit_(ctx,payload);
    case 'expense':return await recordExpense_(ctx,payload);
    case 'openShift':return await openShift_(ctx,payload);
    case 'closeShift':return await closeShift_(ctx,payload);
    case 'members':return await listMembers_(ctx);
    case 'createMember':return await createMember_(ctx,payload);
    case 'reissueMemberCode':return await reissueMemberCode_(ctx,payload);
    case 'salesActivity':return await salesActivity_(ctx);
    case 'updateMemberRole':return await updateMemberRole_(ctx,payload);
    case 'revokeMemberCode':return await revokeMember_(ctx,payload);
    case 'sendDigestNow':return await sendDigest_(ctx);
    case 'audit':return await getAudit_(ctx);
    case 'exportBackup':return await exportBackup_(ctx);
    case 'myCodes':return await getMyCodes_(ctx);
    case 'rotateMyCode':return await rotateMyCode_(ctx);
    case 'myActivity':return await getMyActivity_(ctx);
    case 'batches':return await listBatches_(ctx);
    case 'suppliers':return await listSuppliers_(ctx);
    case 'saveSupplier':return await saveSupplier_(ctx,payload);
    case 'createPurchaseOrder':return await createPurchaseOrder_(ctx,payload);
    case 'receivePurchaseOrder':return await receivePurchaseOrder_(ctx,payload);
    case 'dailyCloseSummary':return await dailyCloseSummary_(ctx);
    default:throw new Error('Unknown application action: '+action);
  }
}

/* Authentication, tenant boundary and roles */
async function requireSession_(token){token=cleanText_(token,200);if(!token)throw new Error('Your session has expired. Please sign in again.');const tokenHash=hashSecret_(token);
  const s=await sbOne_('sessions','select=*&token_hash=eq.'+enc_(tokenHash)+'&status=eq.ACTIVE');if(!s||new Date(s.expires_at).getTime()<Date.now())throw new Error('Your session has expired. Please sign in again.');
  const org=await sbOne_('organisations','select=*&id=eq.'+s.organisation_id+'&status=eq.ACTIVE');if(!org)throw new Error('Organisation not found or inactive.');
  const member=await sbOne_('members','select=*&id=eq.'+s.member_id+'&organisation_id=eq.'+org.id+'&status=eq.ACTIVE');if(!member)throw new Error('Your employee access has been revoked.');
  return {tokenHash:tokenHash,org:org,member:member,orgId:org.id,memberId:member.id,role:roleOut_(member.role)};
}
function permissionsFor_(role){const owner=role==='CEO'||role==='ASSISTANT_CEO',manager=role==='MANAGER',cashier=role==='CASHIER',stock=role==='STOCK';return {viewFinance:owner,viewSalesActivity:owner||manager,manageTeam:owner,viewAudit:owner,manageInventory:owner||manager||stock,makeSales:owner||manager||cashier,manageCredits:owner,createDeniSale:owner||cashier,manageExpenses:owner,manageShifts:owner||manager||cashier,sendDigest:owner};}
function requirePermission_(ctx,p){if(!permissionsFor_(ctx.role)[p])throw new Error('You do not have permission to perform this action.');}
async function bootstrap_(ctx){
  const perms=permissionsFor_(ctx.role),org=ctx.org;const raw=await sbSelect_('products','select=*&organisation_id=eq.'+org.id+'&status=eq.ACTIVE&order=product_name.asc&limit=5000');
  const products=raw.map(p=>publicProduct_(p,perms.viewFinance)),credits=perms.manageCredits?await listCreditsWithPurchases_(ctx):[];
  let stats={sales:0,expenses:0,profit:0,totalDeni:0,shortageCount:products.filter(p=>p.qty<=p.reorderAt).length},daily=null;
  if(perms.viewFinance){stats=await calculateStatistics_(org.id,products);daily=await calculateDailySummary_(org.id);}
  const shift=await sbOne_('shifts','select=*&organisation_id=eq.'+org.id+'&member_id=eq.'+ctx.memberId+'&status=eq.OPEN&order=opened_at.desc&limit=1');
  return {user:{id:ctx.memberId,name:ctx.member.full_name,role:ctx.role},organisation:publicOrg_(org),permissions:perms,products:products,credits:credits,activeShift:shift?publicShift_(shift):null,statistics:stats,dailySummary:daily};
}

/* Inventory */
async function saveProduct_(ctx,d){requirePermission_(ctx,'manageInventory');const name=cleanText_(d.name,120),sku=cleanText_(d.sku||'',50).toUpperCase(),qty=integer_(d.qty,'Stock quantity',0,100000000),cost=moneyNumber_(d.cost,'Unit cost'),price=moneyNumber_(d.price,'Retail price'),wholesale=d.wholesalePrice==null||d.wholesalePrice===''?0:moneyNumber_(d.wholesalePrice,'Wholesale price'),reorder=integer_(d.reorderAt,'Reorder threshold',0,100000000);if(!name||price<=0)throw new Error('Product name and a selling price greater than zero are required.');
  const id=d.id?String(d.id):Utilities.getUuid();let old=null;if(d.id)old=await sbOne_('products','select=*&id=eq.'+id+'&organisation_id=eq.'+ctx.orgId);if(d.id&&!old)throw new Error('Product not found in this organisation.');
  if(sku){const dup=await sbOne_('products','select=id&organisation_id=eq.'+ctx.orgId+'&sku=eq.'+enc_(sku)+'&id=neq.'+id+'&limit=1');if(dup)throw new Error('That SKU is already in use.');}
  const row={organisation_id:ctx.orgId,product_name:name,sku:sku||null,category:cleanText_(d.category||'General',60),unit:cleanText_(d.unit||'unit',20),cost_price:cost,selling_price:price,wholesale_price:wholesale,quantity:qty,reorder_level:reorder,status:'ACTIVE',updated_at:nowIso_(),updated_by:ctx.memberId};
  let saved;if(old)saved=(await sbPatch_('products','id=eq.'+id+'&organisation_id=eq.'+ctx.orgId,row))[0];else{row.id=id;row.created_by=ctx.memberId;saved=(await sbInsert_('products',row))[0];}
  if(!old||Number(old.quantity)!==qty)await sbInsert_('inventory_movements',{organisation_id:ctx.orgId,product_id:id,member_id:ctx.memberId,movement_type:old?'adjustment':'purchase',quantity_change:old?qty-Number(old.quantity):qty,product_name:name,quantity_after:qty,notes:old?'Stock quantity updated':'Opening stock'});
  const batchNo=cleanText_(d.batchNumber||'',80),expiryDate=cleanText_(d.expiryDate||'',20);
  if(batchNo||expiryDate){
    if(expiryDate&&!/^\d{4}-\d{2}-\d{2}$/.test(expiryDate))throw new Error('Enter a valid batch expiry date.');
    const existingBatch=batchNo?await sbOne_('product_batches','select=*&organisation_id=eq.'+ctx.orgId+'&product_id=eq.'+id+'&batch_number=eq.'+enc_(batchNo)+'&status=eq.ACTIVE&limit=1'):null;
    if(existingBatch)await sbPatch_('product_batches','id=eq.'+existingBatch.id+'&organisation_id=eq.'+ctx.orgId,{expiry_date:expiryDate||null,quantity:qty,updated_at:nowIso_()});
    else await sbInsert_('product_batches',{organisation_id:ctx.orgId,product_id:id,batch_number:batchNo||null,expiry_date:expiryDate||null,quantity:qty,created_by:ctx.memberId,status:'ACTIVE'});
  }
  await auditInsert_(ctx.orgId,ctx.memberId,'PRODUCT_SAVED',{productId:id,name:name,quantity:qty});return {success:true,products:(await sbSelect_('products','select=*&organisation_id=eq.'+ctx.orgId+'&status=eq.ACTIVE&order=product_name.asc&limit=5000')).map(p=>publicProduct_(p,permissionsFor_(ctx.role).viewFinance))};
}
async function deleteProduct_(ctx,d){requirePermission_(ctx,'manageInventory');const id=cleanText_(d.id,80),p=await sbOne_('products','select=*&id=eq.'+id+'&organisation_id=eq.'+ctx.orgId);if(!p)throw new Error('Product not found.');await sbPatch_('products','id=eq.'+id+'&organisation_id=eq.'+ctx.orgId,{status:'ARCHIVED',updated_at:nowIso_()});await auditInsert_(ctx.orgId,ctx.memberId,'PRODUCT_ARCHIVED',{productId:id,name:p.product_name});return {success:true,products:(await sbSelect_('products','select=*&organisation_id=eq.'+ctx.orgId+'&status=eq.ACTIVE&order=product_name.asc&limit=5000')).map(p=>publicProduct_(p,permissionsFor_(ctx.role).viewFinance))};}

/* Sales — Apps Script lock serialises checkout requests; every query is tenant-scoped. */
async function recordSale_(ctx,d){
  requirePermission_(ctx,'makeSales');
  if(!Array.isArray(d.items)||!d.items.length)throw new Error('Add at least one item to the sale.');
  if(!Array.isArray(d.payments)||!d.payments.length)throw new Error('Payment details are required.');
  const clientTxId=cleanText_(d.clientTxId||'',100),customerName=cleanText_(d.customerName||'',100),customerPhone=cleanText_(d.customerPhone||'',30);
  let total=0;const ids=[...new Set(d.items.map(x=>String(x.id)))];
  const rows=await sbSelect_('products','select=id,product_name,selling_price,wholesale_price,quantity&organisation_id=eq.'+ctx.orgId+'&status=eq.ACTIVE&id=in.('+ids.join(',')+')');
  const byId={};rows.forEach(p=>byId[p.id]=p);const qtyMap={};
  d.items.forEach(x=>{const id=String(x.id);qtyMap[id]=(qtyMap[id]||0)+integer_(x.qty,'Sale quantity',1,1000000);});
  const saleItems=[];Object.keys(qtyMap).forEach(id=>{const p=byId[id];if(!p)throw new Error('A product in this cart is no longer available.');const price=d.priceTier==='wholesale'&&Number(p.wholesale_price)>0?Number(p.wholesale_price):Number(p.selling_price);total+=price*qtyMap[id];saleItems.push({id:id,qty:qtyMap[id]});});
  total=roundMoney_(total);const checked=normalizePayments_(d.payments,total,d.mpesaCode),creditAmount=sumMethod_(checked,'Credit');let creditCustomer=null;
  if(creditAmount>0){
    requirePermission_(ctx,'createDeniSale');
    if(!customerName)throw new Error('Enter the customer name for a Deni sale.');
    if(!customerPhone)throw new Error('Enter the customer phone number for a Deni sale.');
    creditCustomer=await sbOne_('credits','select=*&organisation_id=eq.'+ctx.orgId+'&ledger_type=eq.CUSTOMER_DENI&status=eq.ACTIVE&phone=eq.'+enc_(customerPhone)+'&limit=1');
    if(!creditCustomer){creditCustomer=(await sbInsert_('credits',{organisation_id:ctx.orgId,customer_name:customerName,ledger_type:'CUSTOMER_DENI',phone:customerPhone,credit_limit:0,balance:0,status:'ACTIVE'}))[0];}
    else if(String(creditCustomer.customer_name||'').toLowerCase()!==customerName.toLowerCase()){
      await sbPatch_('credits','id=eq.'+creditCustomer.id+'&organisation_id=eq.'+ctx.orgId,{customer_name:customerName,updated_at:nowIso_()});creditCustomer.customer_name=customerName;
    }
  }
  const cash=sumMethod_(checked,'Cash'),tendered=cash>0?moneyNumber_(d.cashTendered==null||d.cashTendered===''?cash:d.cashTendered,'Cash tendered'):0;
  if(tendered+0.001<cash)throw new Error('Cash tendered is less than the cash payment.');
  const result=await sbRpc_('mf_record_sale',{p_organisation_id:ctx.orgId,p_member_id:ctx.memberId,p_member_name:ctx.member.full_name,p_items:saleItems,p_payments:checked,p_cash_tendered:tendered,p_memo:cleanText_(d.memo||'',250),p_price_tier:d.priceTier==='wholesale'?'wholesale':'retail',p_client_tx_id:clientTxId||null,p_credit_customer_id:creditAmount>0?String(creditCustomer.id):null,p_mpesa_code:cleanText_(d.mpesaCode||'',30),p_local_date:localDate_()});
  const sale=result.sale||result; await auditInsert_(ctx.orgId,ctx.memberId,'SALE_RECORDED',{receiptNumber:sale.receipt_number||'',total:total,itemCount:saleItems.length}); const freshProducts=(await sbSelect_('products','select=*&organisation_id=eq.'+ctx.orgId+'&status=eq.ACTIVE&order=product_name.asc&limit=5000')).map(p=>publicProduct_(p,permissionsFor_(ctx.role).viewFinance));
  const receiptItems=saleItems.map(x=>{const p=byId[x.id],price=d.priceTier==='wholesale'&&Number(p.wholesale_price)>0?Number(p.wholesale_price):Number(p.selling_price);return {id:x.id,name:p.product_name,qty:x.qty,price:price,lineTotal:roundMoney_(price*x.qty)};});
  if(creditAmount>0){
    const receiptNo=String(sale.receipt_number||'');
    const prior=await sbOne_('credit_sale_details','select=id&organisation_id=eq.'+ctx.orgId+'&receipt_number=eq.'+enc_(receiptNo)+'&limit=1');
    if(!prior)await sbInsert_('credit_sale_details',{organisation_id:ctx.orgId,credit_id:creditCustomer.id,receipt_number:receiptNo,customer_name:customerName,customer_phone:customerPhone,products:receiptItems,total:creditAmount,created_at:sale.created_at||nowIso_()});
  }
  const credits=creditAmount>0&&permissionsFor_(ctx.role).manageCredits?await listCreditsWithPurchases_(ctx):undefined;
  return {success:true,id:sale.receipt_number,receiptNumber:sale.receipt_number,total:total,createdAt:sale.created_at||nowIso_(),organisationName:ctx.org.organisation_name,currency:ctx.org.currency||'KES',changeDue:Number(sale.change_due||0),items:receiptItems,payments:checked,customerName:customerName,customerPhone:customerPhone,cashierName:ctx.member.full_name,products:freshProducts,credits:credits,statistics:permissionsFor_(ctx.role).viewFinance?await calculateStatistics_(ctx.orgId,freshProducts):{sales:0,expenses:0,profit:0}};
}
async function saleResponse_(sale,ctx){const products=(await sbSelect_('products','select=*&organisation_id=eq.'+ctx.orgId+'&status=eq.ACTIVE&limit=5000')).map(p=>publicProduct_(p,permissionsFor_(ctx.role).viewFinance));return {success:true,id:sale.receipt_number,changeDue:Number(sale.change_due||0),products:products,statistics:permissionsFor_(ctx.role).viewFinance?await calculateStatistics_(ctx.orgId,products):{sales:0,expenses:0,profit:0}};}

/* Credit accounts and repayments */
async function listCredits_(ctx){requirePermission_(ctx,'manageCredits');return await listCreditsWithPurchases_(ctx);}
async function listCreditsWithPurchases_(ctx){const rows=await sbSelect_('credits','select=*&organisation_id=eq.'+ctx.orgId+'&status=eq.ACTIVE&order=created_at.desc&limit=500');const details=await sbSelect_('credit_sale_details','select=*&organisation_id=eq.'+ctx.orgId+'&order=created_at.desc&limit=2000');const byCredit={};details.forEach(x=>{(byCredit[x.credit_id]||(byCredit[x.credit_id]=[])).push({receiptNumber:x.receipt_number,customerName:x.customer_name,phone:x.customer_phone,total:Number(x.total||0),createdAt:x.created_at,products:Array.isArray(x.products)?x.products:[]});});return rows.map(c=>{const out=publicCredit_(c);out.purchases=byCredit[c.id]||[];return out;});}
async function saveCreditAccount_(ctx,d){requirePermission_(ctx,'manageCredits');const name=cleanText_(d.customerName||d.name,100);if(!name)throw new Error('Customer name is required.');const row={organisation_id:ctx.orgId,customer_name:name,ledger_type:d.ledgerType==='SUPPLIER_DUE'?'SUPPLIER_DUE':'CUSTOMER_DENI',phone:cleanText_(d.phone||'',30),credit_limit:moneyNumber_(d.creditLimit||0,'Credit limit'),balance:moneyNumber_(d.balance||0,'Opening balance'),status:'ACTIVE'};const saved=(await sbInsert_('credits',row))[0];await auditInsert_(ctx.orgId,ctx.memberId,'CREDIT_ACCOUNT_CREATED',{creditId:saved.id,name:name});return {success:true,credits:await listCreditsWithPurchases_(ctx)};}
async function repayCredit_(ctx,d){requirePermission_(ctx,'manageCredits');const id=String(d.id||d.creditId||''),amount=moneyNumber_(d.amount,'Repayment amount'),method=cleanText_(d.method||d.paymentMethod||'Cash',30);if(amount<=0)throw new Error('Repayment must be greater than zero.');const c=await sbOne_('credits','select=*&id=eq.'+id+'&organisation_id=eq.'+ctx.orgId+'&status=eq.ACTIVE');if(!c)throw new Error('Credit account not found.');const balance=roundMoney_(Number(c.balance)-amount);if(balance<-.001)throw new Error('Repayment cannot exceed the outstanding balance.');await sbPatch_('credits','id=eq.'+id+'&organisation_id=eq.'+ctx.orgId,{balance:Math.max(0,balance),updated_at:nowIso_()});await sbInsert_('repayments',{organisation_id:ctx.orgId,credit_id:id,amount:amount,payment_method:method,member_id:ctx.memberId});await sbInsert_('transactions',{organisation_id:ctx.orgId,transaction_type:'CREDIT_REPAYMENT',amount:amount,payment_method:method,actor_id:ctx.memberId,actor_name:ctx.member.full_name,reference_id:id});await auditInsert_(ctx.orgId,ctx.memberId,'CREDIT_REPAYMENT',{creditId:id,amount:amount});return {success:true,credits:await listCreditsWithPurchases_(ctx),statistics:await calculateStatistics_(ctx.orgId)};}

/* Expenses */
async function recordExpense_(ctx,d){requirePermission_(ctx,'manageExpenses');const amount=moneyNumber_(d.amount,'Expense amount');if(amount<=0)throw new Error('Expense amount must be greater than zero.');const payments=normalizePayments_(d.payments||[{method:d.method||'Cash',amount:amount}],amount,d.mpesaCode);if(payments.some(p=>p.method==='Credit'))throw new Error('Expenses cannot be paid using customer credit.');const now=nowIso_(),memo=cleanText_(d.memo||'',250),method=payments.map(p=>p.method).join(' + ');const expense=(await sbInsert_('expenses',{organisation_id:ctx.orgId,recorded_by:ctx.memberId,actor_name:ctx.member.full_name,expense_name:memo||'Expense',category:cleanText_(d.category||'General',60),amount:amount,payment_method:method,payments:payments,memo:memo,notes:memo,expense_date:localDate_(),created_at:now}))[0];await sbInsert_('transactions',{organisation_id:ctx.orgId,transaction_type:'EXPENSE',amount:amount,payment_method:method,actor_id:ctx.memberId,actor_name:ctx.member.full_name,reference_id:expense.id});const shift=await sbOne_('shifts','select=*&organisation_id=eq.'+ctx.orgId+'&member_id=eq.'+ctx.memberId+'&status=eq.OPEN&limit=1'),cash=sumMethod_(payments,'Cash');if(shift&&cash>0)await sbPatch_('shifts','id=eq.'+shift.id+'&organisation_id=eq.'+ctx.orgId,{cash_expenses:Number(shift.cash_expenses||0)+cash,expected_cash:Number(shift.expected_cash||0)-cash});await auditInsert_(ctx.orgId,ctx.memberId,'EXPENSE_RECORDED',{expenseId:expense.id,amount:amount});const result={success:true,expense:expense};if(permissionsFor_(ctx.role).viewFinance)result.statistics=await calculateStatistics_(ctx.orgId);return result;}

/* Cash shifts */
async function openShift_(ctx,d){requirePermission_(ctx,'manageShifts');const active=await sbOne_('shifts','select=id&organisation_id=eq.'+ctx.orgId+'&member_id=eq.'+ctx.memberId+'&status=eq.OPEN&limit=1');if(active)throw new Error('You already have an open shift.');const opening=moneyNumber_(d.openingCash||0,'Opening cash'),s=(await sbInsert_('shifts',{organisation_id:ctx.orgId,member_id:ctx.memberId,opening_cash:opening,cash_sales:0,cash_expenses:0,expected_cash:opening,status:'OPEN'}))[0];await auditInsert_(ctx.orgId,ctx.memberId,'SHIFT_OPENED',{shiftId:s.id,openingCash:opening});return {success:true,activeShift:publicShift_(s)};}
async function closeShift_(ctx,d){requirePermission_(ctx,'manageShifts');const s=await sbOne_('shifts','select=*&organisation_id=eq.'+ctx.orgId+'&member_id=eq.'+ctx.memberId+'&status=eq.OPEN&order=opened_at.desc&limit=1');if(!s)throw new Error('You do not have an open shift.');const counted=moneyNumber_(d.countedCash,'Counted cash'),variance=roundMoney_(counted-Number(s.expected_cash||0)),updated=(await sbPatch_('shifts','id=eq.'+s.id+'&organisation_id=eq.'+ctx.orgId,{counted_cash:counted,variance:variance,status:'CLOSED',closed_at:nowIso_()}))[0];await auditInsert_(ctx.orgId,ctx.memberId,'SHIFT_CLOSED',{shiftId:s.id,variance:variance});return {success:true,activeShift:null,closedSummary:publicShift_(updated)};}

/* Team */
async function listMembers_(ctx){requirePermission_(ctx,'manageTeam');return (await sbSelect_('members','select=id,full_name,role,status,created_at,last_login_at&organisation_id=eq.'+ctx.orgId+'&order=created_at.asc&limit=500')).map(m=>({id:m.id,name:m.full_name,role:roleOut_(m.role),code:'Hidden after issue',status:m.status,createdAt:m.created_at,lastLoginAt:m.last_login_at||null}));}
async function createMember_(ctx,d){requirePermission_(ctx,'manageTeam');const name=cleanText_(d.name,100),role=String(d.role||'').toUpperCase();if(!name)throw new Error('Employee name is required.');if(['ASSISTANT_CEO','MANAGER','CASHIER','STOCK'].indexOf(role)<0)throw new Error('Invalid employee role.');const count=(await sbSelect_('members','select=id&organisation_id=eq.'+ctx.orgId+'&status=eq.ACTIVE&limit=501')).length;if(count>=MF.MAX_MEMBERS)throw new Error('This workspace has reached its member limit.');const code=await createUniqueCode_(role==='ASSISTANT_CEO'?'ACE':role.slice(0,3),10),id=Utilities.getUuid(),h=hashSecret_(code);await sbInsert_('members',{id:id,organisation_id:ctx.orgId,full_name:name,member_code:h,password_hash:h,role:role.toLowerCase(),status:'ACTIVE',created_by:ctx.memberId});await sbInsert_('access_codes',{code_hash:h,organisation_id:ctx.orgId,member_id:id,code_kind:'MEMBER',status:'ACTIVE'});await auditInsert_(ctx.orgId,ctx.memberId,'MEMBER_CREATED',{memberId:id,name:name,role:role});return {success:true,code:code,members:await listMembers_(ctx)};}
async function updateMemberRole_(ctx,d){requirePermission_(ctx,'manageTeam');const id=String(d.memberId||d.id||''),role=String(d.role||'').toUpperCase();if(['ASSISTANT_CEO','MANAGER','CASHIER','STOCK'].indexOf(role)<0)throw new Error('Invalid role.');const m=await sbOne_('members','select=*&id=eq.'+id+'&organisation_id=eq.'+ctx.orgId+'&status=eq.ACTIVE');if(!m||m.role==='ceo')throw new Error('Member not found or cannot be changed.');await sbPatch_('members','id=eq.'+id+'&organisation_id=eq.'+ctx.orgId,{role:role.toLowerCase()});await auditInsert_(ctx.orgId,ctx.memberId,'MEMBER_ROLE_CHANGED',{memberId:id,role:role});return {success:true,members:await listMembers_(ctx)};}
async function revokeMember_(ctx,d){requirePermission_(ctx,'manageTeam');const id=String(d.memberId||'');if(!id||id===ctx.memberId)throw new Error('You cannot revoke your own access.');const m=await sbOne_('members','select=*&id=eq.'+id+'&organisation_id=eq.'+ctx.orgId+'&status=eq.ACTIVE');if(!m||m.role==='ceo')throw new Error('Member not found or CEO account cannot be revoked here.');await sbPatch_('members','id=eq.'+id+'&organisation_id=eq.'+ctx.orgId,{status:'REVOKED',revoked_at:nowIso_()});await sbPatch_('access_codes','organisation_id=eq.'+ctx.orgId+'&member_id=eq.'+id,{status:'REVOKED'});await sbPatch_('sessions','organisation_id=eq.'+ctx.orgId+'&member_id=eq.'+id+'&status=eq.ACTIVE',{status:'REVOKED',ended_at:nowIso_()});await auditInsert_(ctx.orgId,ctx.memberId,'MEMBER_REVOKED',{memberId:id,name:m.full_name});return {success:true,members:await listMembers_(ctx)};}



/* Manager-safe sales activity: operational metadata only, never totals or amounts. */
async function salesActivity_(ctx){
  requirePermission_(ctx,'viewSalesActivity');
  const rows=await sbSelect_('audit_logs','select=member_id,action,details,created_at&organisation_id=eq.'+ctx.orgId+'&action=eq.SALE_RECORDED&order=created_at.desc&limit=300');
  const ids=[...new Set(rows.map(r=>r.member_id).filter(Boolean))];
  const members=ids.length?await sbSelect_('members','select=id,full_name&organisation_id=eq.'+ctx.orgId+'&id=in.('+ids.join(',')+')'):[];
  const names={};members.forEach(m=>names[m.id]=m.full_name||'Team member');
  return rows.map(r=>({id:(r.details||{}).receiptNumber||'Sale',type:'Sale',method:'Not recorded in activity view',actor:names[r.member_id]||'Team member',at:r.created_at||''}));
}

/* Employer can issue a replacement employee code; the previous code and sessions are revoked. */
async function reissueMemberCode_(ctx,d){
  requirePermission_(ctx,'manageTeam');
  const id=String(d.memberId||'');
  if(!id||id===ctx.memberId)throw new Error('Choose another team member.');
  const m=await sbOne_('members','select=*&id=eq.'+id+'&organisation_id=eq.'+ctx.orgId+'&status=eq.ACTIVE');
  if(!m||String(m.role||'').toLowerCase()==='ceo')throw new Error('Employee not found or protected account.');
  const role=String(m.role||'cashier').toUpperCase();
  const prefix=role==='ASSISTANT_CEO'?'ACE':role.slice(0,3);
  const code=await createUniqueCode_(prefix,10),h=hashSecret_(code),now=nowIso_();
  await sbInsert_('access_codes',{code_hash:h,organisation_id:ctx.orgId,member_id:id,code_kind:'MEMBER',status:'ACTIVE'});
  await sbPatch_('members','id=eq.'+id+'&organisation_id=eq.'+ctx.orgId,{member_code:h,password_hash:h,updated_at:now});
  await sbPatch_('access_codes','organisation_id=eq.'+ctx.orgId+'&member_id=eq.'+id+'&code_kind=eq.MEMBER&status=eq.ACTIVE&code_hash=neq.'+enc_(h),{status:'REVOKED'});
  await sbPatch_('sessions','organisation_id=eq.'+ctx.orgId+'&member_id=eq.'+id+'&status=eq.ACTIVE',{status:'REVOKED',ended_at:now});
  await auditInsert_(ctx.orgId,ctx.memberId,'MEMBER_CODE_REISSUED',{memberId:id,name:m.full_name});
  return {success:true,code:code,name:m.full_name,members:await listMembers_(ctx)};
}

/* My access code: the current code is never stored in readable form.
   An authenticated member can rotate their own code and receive it once. */
async function getMyCodes_(ctx){
  const org=await sbOne_('organisations','select=id,organisation_name,organisation_code,category&id=eq.'+ctx.orgId);
  return {organisationCode:ctx.role==='CEO'&&org?org.organisation_code:'',organisationName:org?org.organisation_name:ctx.org.organisation_name,role:ctx.role,codeStatus:'For security, your current personal code is hidden. You can generate a replacement.'};
}
async function rotateMyCode_(ctx){
  const lock=LockService.getScriptLock();lock.waitLock(30000);
  try{
    const code=await createUniqueCode_(ctx.role==='CEO'?'CEO':ctx.role==='ASSISTANT_CEO'?'ACE':ctx.role.slice(0,3),10),h=hashSecret_(code),now=nowIso_();
    await sbInsert_('access_codes',{code_hash:h,organisation_id:ctx.orgId,member_id:ctx.memberId,code_kind:'MEMBER',status:'ACTIVE'});
    await sbPatch_('members','id=eq.'+ctx.memberId+'&organisation_id=eq.'+ctx.orgId,{member_code:h,password_hash:h,updated_at:now});
    await sbPatch_('access_codes','organisation_id=eq.'+ctx.orgId+'&member_id=eq.'+ctx.memberId+'&code_kind=eq.MEMBER&status=eq.ACTIVE&code_hash=neq.'+enc_(h),{status:'REVOKED'});
    await auditInsert_(ctx.orgId,ctx.memberId,'PERSONAL_ACCESS_CODE_ROTATED',{at:now});
    return {success:true,code:code,message:'Your new personal access code is shown once. Copy it and store it safely.'};
  }finally{lock.releaseLock();}
}
async function getMyActivity_(ctx){
  const rows=await sbSelect_('audit_logs','select=action,details,created_at&organisation_id=eq.'+ctx.orgId+'&member_id=eq.'+ctx.memberId+'&order=created_at.desc&limit=200');
  return rows.map(a=>{
    const details=Object.assign({},a.details||{});
    if(!permissionsFor_(ctx.role).viewFinance){
      ['total','amount','sales','profit','expenses','balance','cost','revenue'].forEach(k=>{delete details[k];});
    }
    return {action:a.action||'Activity',details:details,at:a.created_at||''};
  });
}

/* Expiry batches */
async function listBatches_(ctx){
  requirePermission_(ctx,'manageInventory');
  const rows=await sbSelect_('product_batches','select=*&organisation_id=eq.'+ctx.orgId+'&status=eq.ACTIVE&order=expiry_date.asc&limit=2000');
  const names={};(await stateProductsForOrg_(ctx.orgId)).forEach(p=>names[p.id]=p.product_name);
  return rows.map(b=>({id:b.id,productId:b.product_id,productName:names[b.product_id]||'Product',batchNumber:b.batch_number||'',expiryDate:b.expiry_date||'',quantity:Number(b.quantity||0),status:b.status}));
}
async function stateProductsForOrg_(orgId){return await sbSelect_('products','select=id,product_name&organisation_id=eq.'+orgId+'&status=eq.ACTIVE&limit=5000');}

/* Suppliers and purchase orders */
async function listSuppliers_(ctx){
  requirePermission_(ctx,'manageInventory');
  const suppliers=await sbSelect_('suppliers','select=*&organisation_id=eq.'+ctx.orgId+'&status=eq.ACTIVE&order=supplier_name.asc&limit=1000');
  const orders=await sbSelect_('purchase_orders','select=*&organisation_id=eq.'+ctx.orgId+'&order=created_at.desc&limit=500');
  return {suppliers:suppliers.map(s=>({id:s.id,name:s.supplier_name,phone:s.phone||'',email:s.email||'',notes:s.notes||''})),orders:orders.map(o=>({id:o.id,number:o.order_number,status:o.status,total:Number(o.total_amount||0),createdAt:o.created_at,supplierId:o.supplier_id}))};
}
async function saveSupplier_(ctx,d){
  requirePermission_(ctx,'manageInventory');
  const name=cleanText_(d.name,120);if(!name)throw new Error('Supplier name is required.');
  const row={organisation_id:ctx.orgId,supplier_name:name,phone:cleanText_(d.phone||'',30),email:cleanText_(d.email||'',150),notes:cleanText_(d.notes||'',300),status:'ACTIVE',created_by:ctx.memberId,updated_at:nowIso_()};
  const saved=(await sbInsert_('suppliers',row))[0];await auditInsert_(ctx.orgId,ctx.memberId,'SUPPLIER_CREATED',{supplierId:saved.id,name:name});return await listSuppliers_(ctx);
}
async function createPurchaseOrder_(ctx,d){
  requirePermission_(ctx,'manageInventory');
  const supplierId=cleanText_(d.supplierId,80),productId=cleanText_(d.productId,80),qty=integer_(d.quantity,'Order quantity',1,10000000),unitCost=moneyNumber_(d.unitCost,'Unit cost');
  const supplier=await sbOne_('suppliers','select=id&organisation_id=eq.'+ctx.orgId+'&id=eq.'+supplierId+'&status=eq.ACTIVE');
  const product=await sbOne_('products','select=id,product_name&organisation_id=eq.'+ctx.orgId+'&id=eq.'+productId+'&status=eq.ACTIVE');
  if(!supplier||!product)throw new Error('Choose a valid supplier and product.');
  const orderNo='PO-'+Utilities.getUuid().replace(/-/g,'').slice(0,10).toUpperCase(),total=roundMoney_(qty*unitCost);
  const order=(await sbInsert_('purchase_orders',{organisation_id:ctx.orgId,supplier_id:supplierId,order_number:orderNo,status:'ORDERED',total_amount:total,created_by:ctx.memberId,notes:cleanText_(d.notes||'',250)}))[0];
  const batchNumber=cleanText_(d.batchNumber||'',80),expiryDate=cleanText_(d.expiryDate||'',20);
  if(expiryDate&&!/^\d{4}-\d{2}-\d{2}$/.test(expiryDate))throw new Error('Enter a valid batch expiry date.');
  await sbInsert_('purchase_order_items',{organisation_id:ctx.orgId,purchase_order_id:order.id,product_id:productId,quantity_ordered:qty,unit_cost:unitCost,quantity_received:0,batch_number:batchNumber||null,expiry_date:expiryDate||null});
  await auditInsert_(ctx.orgId,ctx.memberId,'PURCHASE_ORDER_CREATED',{orderId:order.id,orderNumber:orderNo,product:product.product_name,quantity:qty,total:total});
  return await listSuppliers_(ctx);
}
async function receivePurchaseOrder_(ctx,d){
  requirePermission_(ctx,'manageInventory');
  const orderId=cleanText_(d.orderId,80),order=await sbOne_('purchase_orders','select=*&organisation_id=eq.'+ctx.orgId+'&id=eq.'+orderId);
  if(!order||order.status==='RECEIVED'||order.status==='CANCELLED')throw new Error('This purchase order cannot be received.');
  const item=await sbOne_('purchase_order_items','select=*&organisation_id=eq.'+ctx.orgId+'&purchase_order_id=eq.'+orderId);
  if(!item)throw new Error('Purchase order item not found.');
  const product=await sbOne_('products','select=*&organisation_id=eq.'+ctx.orgId+'&id=eq.'+item.product_id);
  if(!product)throw new Error('The ordered product no longer exists.');
  const qty=Number(item.quantity_ordered),newQty=Number(product.quantity||0)+qty;
  await sbPatch_('products','id=eq.'+product.id+'&organisation_id=eq.'+ctx.orgId,{quantity:newQty,cost_price:Number(item.unit_cost),updated_at:nowIso_(),updated_by:ctx.memberId});
  await sbPatch_('purchase_order_items','id=eq.'+item.id+'&organisation_id=eq.'+ctx.orgId,{quantity_received:qty});
  await sbPatch_('purchase_orders','id=eq.'+order.id+'&organisation_id=eq.'+ctx.orgId,{status:'RECEIVED',received_at:nowIso_(),received_by:ctx.memberId});
  if(item.batch_number||item.expiry_date)await sbInsert_('product_batches',{organisation_id:ctx.orgId,product_id:product.id,batch_number:item.batch_number||null,expiry_date:item.expiry_date||null,quantity:qty,created_by:ctx.memberId,status:'ACTIVE'});
  await sbInsert_('inventory_movements',{organisation_id:ctx.orgId,product_id:product.id,member_id:ctx.memberId,movement_type:'purchase',quantity_change:qty,product_name:product.product_name,quantity_after:newQty,notes:'Received '+order.order_number});
  await auditInsert_(ctx.orgId,ctx.memberId,'PURCHASE_ORDER_RECEIVED',{orderId:order.id,orderNumber:order.order_number,quantity:qty});
  return {success:true,...(await listSuppliers_(ctx)),products:(await sbSelect_('products','select=*&organisation_id=eq.'+ctx.orgId+'&status=eq.ACTIVE&order=product_name.asc&limit=5000')).map(p=>publicProduct_(p,permissionsFor_(ctx.role).viewFinance))};
}

/* Daily cash close summary. Shift cash counting remains per employee. */
async function dailyCloseSummary_(ctx){
  requirePermission_(ctx,'manageShifts');
  const daily=(ctx.role==='CEO'||ctx.role==='ASSISTANT_CEO')?(await calculateDailySummary_(ctx.orgId)||{}):{sales:0,expenses:0,profit:0,totalDeni:0};
  const shift=await sbOne_('shifts','select=*&organisation_id=eq.'+ctx.orgId+'&member_id=eq.'+ctx.memberId+'&status=eq.OPEN&order=opened_at.desc&limit=1');
  let shifts=await sbSelect_('shifts','select=*&organisation_id=eq.'+ctx.orgId+'&order=opened_at.desc&limit=250');
  if(ctx.role!=='CEO'&&ctx.role!=='ASSISTANT_CEO')shifts=shifts.filter(s=>s.member_id===ctx.memberId);
  const ids=[...new Set(shifts.map(s=>s.member_id).filter(Boolean))],members=ids.length?await sbSelect_('members','select=id,full_name&organisation_id=eq.'+ctx.orgId+'&id=in.('+ids.join(',')+')'):[];
  const names={};members.forEach(m=>names[m.id]=m.full_name);
  return {date:localDate_(),daily:daily,activeShift:shift?publicShift_(shift):null,shifts:shifts.map(s=>Object.assign(publicShift_(s),{userName:names[s.member_id]||'Team member'}))};
}

/* Reports */
async function getAudit_(ctx){
  requirePermission_(ctx,'viewAudit');
  const rows=await sbSelect_('transactions','select=*&organisation_id=eq.'+ctx.orgId+'&order=created_at.desc&limit=500');
  let activity=[];
  try {
    activity=(await sbSelect_('audit_logs','select=*&organisation_id=eq.'+ctx.orgId+'&order=created_at.desc&limit=250')).map(a=>({action:a.action||'Activity',details:a.details||{},at:a.created_at||'',memberId:a.member_id||''}));
  } catch(e) { activity=[]; }
  return {transactions:rows.map(t=>({id:t.reference_id||t.id,type:t.transaction_type,amount:Number(t.amount||0),method:t.payment_method||'',actor:t.actor_name||'',at:t.created_at})),activity:activity};
}
async function exportBackup_(ctx){
  if(ctx.role!=='CEO')throw new Error('Only the CEO can create a full workspace backup.');
  const org=publicOrg_(ctx.org);
  const products=await sbSelect_('products','select=id,product_name,sku,category,unit,cost_price,selling_price,wholesale_price,quantity,reorder_level,status,created_at,updated_at&organisation_id=eq.'+ctx.orgId+'&limit=10000');
  const transactions=await sbSelect_('transactions','select=id,transaction_type,amount,payment_method,actor_name,reference_id,created_at&organisation_id=eq.'+ctx.orgId+'&order=created_at.desc&limit=10000');
  const expenses=await sbSelect_('expenses','select=id,expense_name,category,amount,payment_method,memo,expense_date,created_at,actor_name&organisation_id=eq.'+ctx.orgId+'&order=created_at.desc&limit=10000');
  const credits=await sbSelect_('credits','select=id,customer_name,ledger_type,phone,credit_limit,balance,status,created_at&organisation_id=eq.'+ctx.orgId+'&limit=10000');
  const members=await sbSelect_('members','select=id,full_name,role,status,created_at,last_login_at&organisation_id=eq.'+ctx.orgId+'&limit=1000');
  let activity=[];try{activity=await sbSelect_('audit_logs','select=member_id,action,details,created_at&organisation_id=eq.'+ctx.orgId+'&order=created_at.desc&limit=10000');}catch(e){}
  let suppliers=[],purchaseOrders=[],batches=[];try{suppliers=await sbSelect_('suppliers','select=*&organisation_id=eq.'+ctx.orgId+'&limit=5000');}catch(e){}try{purchaseOrders=await sbSelect_('purchase_orders','select=*&organisation_id=eq.'+ctx.orgId+'&limit=5000');}catch(e){}try{batches=await sbSelect_('product_batches','select=*&organisation_id=eq.'+ctx.orgId+'&limit=10000');}catch(e){}
  await auditInsert_(ctx.orgId,ctx.memberId,'WORKSPACE_BACKUP_EXPORTED',{createdAt:nowIso_()});
  return {success:true,backupVersion:2,exportedAt:nowIso_(),organisation:org,products:products,transactions:transactions,expenses:expenses,credits:credits,members:members,suppliers:suppliers,purchaseOrders:purchaseOrders,batches:batches,auditLogs:activity};
}
async function calculateStatistics_(orgId,products){return await sbRpc_('mf_financial_summary',{p_organisation_id:orgId});}
async function calculateDailySummary_(orgId){return await sbRpc_('mf_daily_summary',{p_organisation_id:orgId,p_local_date:localDate_()});}
async function sendDigest_(ctx){requirePermission_(ctx,'sendDigest');const d=await calculateDailySummary_(ctx.orgId),email=ctx.org.owner_email;if(!email||!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email))throw new Error('A valid owner email is required for email digests.');await MailApp.sendEmail(email,ctx.org.organisation_name+' — Daily Finance Digest — '+d.date,['MUATHIME FINANCE — DAILY DIGEST','Organisation: '+ctx.org.organisation_name,'Date: '+d.date,'Sales: '+d.salesTotal,'Cash: '+d.cashSales,'M-Pesa: '+d.mpesaSales,'Expenses: '+d.expensesTotal,'Net: '+d.netTotal].join('\n'));return {success:true,sentTo:email};}

/* Serialisation / field adapters */
function publicOrg_(o){return {id:o.id,code:o.organisation_code,name:o.organisation_name,category:String(o.category||'business').toLowerCase()==='company'?'Company':'Business',currency:o.currency||'KES'};}
function publicProduct_(p,allowCost){return {id:p.id,name:p.product_name,sku:p.sku||'',qty:Number(p.quantity||0),reorderAt:Number(p.reorder_level||0),cost:allowCost===false?0:Number(p.cost_price||0),price:Number(p.selling_price||0),wholesalePrice:Number(p.wholesale_price||0),category:p.category||'General',unit:p.unit||'unit'};}
function publicCredit_(c){return {id:c.id,customerName:c.customer_name,ledgerType:c.ledger_type,phone:c.phone||'',creditLimit:Number(c.credit_limit||0),balance:Number(c.balance||0)};}
function publicShift_(s){return {id:s.id,userName:'',openingCash:Number(s.opening_cash||0),cashSales:Number(s.cash_sales||0),cashExpenses:Number(s.cash_expenses||0),expectedCash:Number(s.expected_cash||0),status:s.status,openedAt:s.opened_at,closedAt:s.closed_at,countedCash:s.counted_cash,variance:s.variance};}
function roleOut_(r){return String(r||'').toUpperCase();}
function normalizePayments_(payments,total,mpesaCode){if(!Array.isArray(payments)||!payments.length)throw new Error('Payment details are required.');let sum=0;const out=payments.map(p=>{const method=cleanText_(p.method,30);if(['Cash','M-Pesa','Airtel Money','Card','Credit'].indexOf(method)<0)throw new Error('Unsupported payment method.');const amount=moneyNumber_(p.amount,'Payment amount');if(amount<0)throw new Error('Payment cannot be negative.');if(method==='M-Pesa'&&!cleanText_(mpesaCode||'',30))throw new Error('Enter the M-Pesa confirmation code.');sum+=amount;return {method:method,amount:amount};});if(Math.abs(roundMoney_(sum)-roundMoney_(total))>.01)throw new Error('Payment amounts must add up to the sale total.');return out;}
function sumMethod_(rows,method){return roundMoney_(rows.filter(x=>x.method===method).reduce((a,x)=>a+Number(x.amount||0),0));}
async function auditInsert_(orgId,memberId,action,details){await sbInsert_('audit_logs',{organisation_id:orgId,member_id:memberId,action:action,details:details||{}});}

/* Supabase REST */
function sbConfig_(){const p=PropertiesService.getScriptProperties(),url=String(p.getProperty('SUPABASE_URL')||'').trim().replace(/\/+$/,''),key=String(p.getProperty('SUPABASE_SECRET_KEY')||'').trim();if(!url||!key)throw new Error('Supabase is not configured. Add SUPABASE_URL and SUPABASE_SECRET_KEY in Apps Script Project Settings → Script Properties.');if(!/^https:\/\//.test(url))throw new Error('SUPABASE_URL must start with https://.');return {url:url,key:key};}
async function sbRequest_(method,path,body){const c=sbConfig_(),opt={method:method,headers:{apikey:c.key,...(c.key.startsWith('sb_secret_')?{}:{Authorization:'Bearer '+c.key}),Prefer:'return=representation'},contentType:'application/json',muteHttpExceptions:true};if(body!==undefined)opt.payload=JSON.stringify(body);const res=await UrlFetchApp.fetch(c.url+'/rest/v1/'+path,opt),status=res.getResponseCode(),txt=res.getContentText();if(status<200||status>=300){let msg=txt;try{const j=JSON.parse(txt);msg=j.message||j.details||j.hint||txt;}catch(e){}throw new Error('Database request failed ('+status+'): '+String(msg).slice(0,350));}return txt?JSON.parse(txt):[];}
async function sbSelect_(table,query){return await sbRequest_('get',table+'?'+query);}
async function sbRpc_(name,args){const c=sbConfig_(),opt={method:'post',headers:{apikey:c.key,...(c.key.startsWith('sb_secret_')?{}:{Authorization:'Bearer '+c.key}),Prefer:'return=representation'},contentType:'application/json',payload:JSON.stringify(args),muteHttpExceptions:true};const res=await UrlFetchApp.fetch(c.url+'/rest/v1/rpc/'+name,opt),status=res.getResponseCode(),txt=res.getContentText();if(status<200||status>=300)throw new Error('Database operation failed ('+status+'): '+txt.slice(0,350));return txt?JSON.parse(txt):{};}
async function sbOne_(table,query){const a=await sbSelect_(table,query);return a.length?a[0]:null;}
async function sbInsert_(table,row){return await sbRequest_('post',table,row);}
async function sbPatch_(table,query,row){return await sbRequest_('patch',table+'?'+query,row);}
function enc_(v){return encodeURIComponent(String(v));}

/* Utilities */
function hashSecret_(v){const pepper=PropertiesService.getScriptProperties().getProperty('MUATHIME_CODE_PEPPER')||'';const b=Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256,pepper+'|'+String(v),Utilities.Charset.UTF_8);return b.map(x=>('0'+((x<0?x+256:x).toString(16))).slice(-2)).join('');}
function randomToken_(){return Utilities.getUuid().replace(/-/g,'')+Utilities.getUuid().replace(/-/g,'')+Utilities.getUuid().replace(/-/g,'');}
async function createUniqueCode_(prefix,length){const chars='ABCDEFGHJKLMNPQRSTUVWXYZ23456789';for(let attempt=0;attempt<30;attempt++){const entropy=Utilities.getUuid().replace(/-/g,'')+Utilities.getUuid().replace(/-/g,'');let out=prefix+'-';for(let i=0;i<length;i++)out+=chars[parseInt(entropy.substr(i*2,2),16)%32];const exists=await sbOne_('access_codes','select=code_hash&code_hash=eq.'+enc_(hashSecret_(out))+'&limit=1');if(!exists)return out;}throw new Error('Could not generate a unique access code. Please try again.');}
function cleanText_(v,max){return String(v==null?'':v).replace(/[<>\u0000-\u001f]/g,' ').trim().slice(0,max||500);}
function moneyNumber_(v,label){const n=Number(v);if(!Number.isFinite(n)||n<0)throw new Error((label||'Amount')+' must be a valid non-negative number.');return roundMoney_(n);}
function integer_(v,label,min,max){const n=Number(v);if(!Number.isInteger(n)||n<min||n>max)throw new Error((label||'Value')+' must be a whole number between '+min+' and '+max+'.');return n;}
function roundMoney_(n){return Math.round((Number(n)||0)*100)/100;}
function nowIso_(){return new Date().toISOString();}
function localDate_(){return Utilities.formatDate(new Date(),PropertiesService.getScriptProperties().getProperty('APP_TIME_ZONE')||MF.TIME_ZONE,'yyyy-MM-dd');}
function getSetupStatus(){try{const c=sbConfig_();return {configured:true,url:c.url,version:MF.VERSION};}catch(e){return {configured:false,message:e.message,version:MF.VERSION};}}
function getServerStatus(){return {app:MF.NAME,version:MF.VERSION,storage:'Supabase',time:nowIso_()};}
async function testSupabaseConnection(){const c=sbConfig_();await sbSelect_('organisations','select=id&limit=1');return {success:true,message:'Supabase connection successful.',url:c.url};}

// This API uses explicit access-code/session authentication, not browser cookies.
// CORS is not an authorization boundary; allowing HTTPS origins prevents GitHub Pages
// custom-domain, preview, and origin variations from being reported as opaque fetch failures.
function apiResponse(body,status,origin){
 const allowed=origin && (origin.startsWith("https://") || origin==="http://localhost:5173" || origin==="http://127.0.0.1:5500") ? origin : "*";
 return new Response(JSON.stringify(body),{status,headers:{
  "Content-Type":"application/json",
  "Cache-Control":"no-store",
  "Access-Control-Allow-Origin":allowed,
  "Access-Control-Allow-Headers":"authorization, apikey, content-type, x-client-info",
  "Access-Control-Allow-Methods":"GET, POST, OPTIONS",
  "Access-Control-Max-Age":"86400",
  "Vary":"Origin"
 }});
}
Deno.serve(async req=>{
 const origin=req.headers.get("Origin");
 if(req.method==="OPTIONS")return apiResponse({ok:true},200,origin);
 if(req.method==="GET")return apiResponse({ok:true,service:"muathime-api",version:MF.VERSION,configured:Boolean(APP_URL&&APP_KEY&&APP_PEPPER),missing:[!APP_URL?"SUPABASE_URL":null,!APP_KEY?"SUPABASE_SECRET_KEY (or SUPABASE_SERVICE_ROLE_KEY)":null,!APP_PEPPER?"MUATHIME_CODE_PEPPER":null].filter(Boolean)},200,origin);
 if(req.method!=="POST")return apiResponse({error:"Method not allowed."},405,origin);
 if(!APP_URL||!APP_KEY||!APP_PEPPER)return apiResponse({error:"Finance API is not configured. Add the missing Edge Function secrets shown by the health check."},503,origin);
 try{const body=await req.json();let result;
  if(body.action==="registerOrganisation")result=await registerOrganisation(body.payload||{});
  else if(body.action==="recoverCeoCode")result=await recoverCeoCode(body.payload||{});
  else if(body.action==="loginWithCode"){const clientIp=req.headers.get("cf-connecting-ip")||req.headers.get("x-forwarded-for")||("code:"+String(body.payload||"").slice(0,100));result=await loginWithCode(body.payload,clientIp);}
  else if(body.action==="api")result=await api(body.token,body.apiAction,body.payload||{});
  else return apiResponse({error:"Unknown API action."},400,origin);
  return apiResponse(result,200,origin);
 }catch(error){const message=error instanceof Error?error.message:"Request failed.";const status=/session has expired|access code was not found|inactive|permission/i.test(message)?401:400;return apiResponse({error:message},status,origin);}
});
