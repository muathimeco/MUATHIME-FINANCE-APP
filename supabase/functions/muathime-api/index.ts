// Muathime Finance — Supabase Edge Function
// Deploy as: supabase/functions/muathime-api/index.ts
// Required Edge Function secrets: SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, MUATHIME_CODE_PEPPER
// Never expose the service-role key or code pepper in the browser.
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const json = (data: unknown, status = 200) =>
  new Response(JSON.stringify(data), { status, headers: { ...cors, "Content-Type": "application/json" } });
const clean = (v: unknown, max = 160) => String(v ?? "").replace(/[<>\u0000-\u001f]/g, " ").trim().slice(0, max);
const now = () => new Date().toISOString();
const encoder = new TextEncoder();
const pepper = Deno.env.get("MUATHIME_CODE_PEPPER") ?? "";
const supabaseUrl = Deno.env.get("SUPABASE_URL") ?? "";
const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "";
const db = createClient(supabaseUrl, serviceKey, { auth: { persistSession: false, autoRefreshToken: false } });

async function hash(value: string) {
  const bytes = await crypto.subtle.digest("SHA-256", encoder.encode(pepper + "|" + value));
  return [...new Uint8Array(bytes)].map(x => x.toString(16).padStart(2, "0")).join("");
}
function token() {
  const bytes = crypto.getRandomValues(new Uint8Array(48));
  return [...bytes].map(x => x.toString(16).padStart(2, "0")).join("");
}
function makeCode(prefix: string, length = 10) {
  const alphabet = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
  const bytes = crypto.getRandomValues(new Uint8Array(length));
  return prefix + "-" + [...bytes].map(x => alphabet[x % alphabet.length]).join("");
}
function roleOut(role: string) { return String(role || "").toUpperCase(); }
function permissions(role: string) {
  const r = roleOut(role), owner = r === "CEO" || r === "ASSISTANT_CEO", manager = r === "MANAGER", cashier = r === "CASHIER", stock = r === "STOCK";
  return { viewFinance: owner, viewSalesActivity: owner || manager, manageTeam: owner, viewAudit: owner, manageInventory: owner || manager || stock, makeSales: owner || manager || cashier, manageCredits: owner, createDeniSale: owner || cashier, manageExpenses: owner, manageShifts: owner || manager || cashier, sendDigest: owner };
}
async function uniqueCode(prefix: string) {
  for (let i = 0; i < 20; i++) {
    const code = makeCode(prefix);
    const h = await hash(code);
    const { data, error } = await db.from("access_codes").select("code_hash").eq("code_hash", h).limit(1);
    if (error) throw error;
    if (!data?.length) return { code, hash: h };
  }
  throw new Error("Could not generate a unique access code.");
}
async function insertSession(orgId: string, memberId: string) {
  const raw = token(), expires = new Date(Date.now() + 12 * 60 * 60 * 1000).toISOString();
  const { error } = await db.from("sessions").insert({ token_hash: await hash(raw), organisation_id: orgId, member_id: memberId, status: "ACTIVE", expires_at: expires });
  if (error) throw error;
  return { token: raw, expiresAt: new Date(expires).getTime() };
}
async function getContext(rawToken: string) {
  if (!rawToken) throw new Error("Your session has expired. Please sign in again.");
  const tokenHash = await hash(rawToken);
  const { data: s, error } = await db.from("sessions").select("*").eq("token_hash", tokenHash).eq("status", "ACTIVE").maybeSingle();
  if (error || !s || new Date(s.expires_at).getTime() < Date.now()) throw new Error("Your session has expired. Please sign in again.");
  const [{ data: org }, { data: member }] = await Promise.all([
    db.from("organisations").select("*").eq("id", s.organisation_id).eq("status", "ACTIVE").maybeSingle(),
    db.from("members").select("*").eq("id", s.member_id).eq("organisation_id", s.organisation_id).eq("status", "ACTIVE").maybeSingle(),
  ]);
  if (!org || !member) throw new Error("Your organisation or employee access is inactive.");
  return { tokenHash, org, member, orgId: org.id, memberId: member.id, role: roleOut(member.role) };
}
function publicOrg(o: any) { return { id:o.id, code:o.organisation_code, name:o.organisation_name, category:String(o.category||"business").toLowerCase()==="company"?"Company":"Business", currency:o.currency||"KES" }; }
function publicProduct(p: any, finance: boolean) { return { id:p.id, name:p.product_name, sku:p.sku||"", qty:Number(p.quantity||0), reorderAt:Number(p.reorder_level||0), cost:finance?Number(p.cost_price||0):0, price:Number(p.selling_price||0), wholesalePrice:Number(p.wholesale_price||0), category:p.category||"General", unit:p.unit||"unit" }; }

async function register(payload: any) {
  const name=clean(payload.name,100),ceoName=clean(payload.ceoName,100),category=clean(payload.category,30),currency=clean(payload.currency||"KES",8).toUpperCase(),ownerEmail=clean(payload.ownerEmail,150);
  if(!name||!ceoName)throw new Error("Organisation name and CEO name are required.");
  if(!["Business","Company"].includes(category))throw new Error("Choose Business or Company.");
  if(!/^[A-Z]{3,8}$/.test(currency))throw new Error("Enter a valid currency code.");
  if(ownerEmail&&!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(ownerEmail))throw new Error("Enter a valid owner email address.");
  const orgCode=await uniqueCode(category==="Business"?"BIZ":"COM"),ceoCode=await uniqueCode("CEO"),orgId=crypto.randomUUID(),memberId=crypto.randomUUID();
  const {error}=await db.rpc("mf_register_workspace",{p_org_id:orgId,p_member_id:memberId,p_org_name:name,p_org_code:orgCode.code,p_category:category,p_currency:currency,p_owner_email:ownerEmail,p_ceo_name:ceoName,p_org_code_hash:orgCode.hash,p_ceo_code_hash:ceoCode.hash});
  if(error)throw error;
  return {success:true,organisationId:orgId,organisationName:name,organisationCode:orgCode.code,ceoCode:ceoCode.code,message:"Workspace created. Save your CEO access code securely."};
}
async function login(codeInput: unknown) {
  const code=clean(codeInput,100).replace(/\s+/g,"").toUpperCase();
  if(!code) throw new Error("Enter your personal CEO or employee access code.");
  const {data: access,error}=await db.from("access_codes").select("*").eq("code_hash",await hash(code)).ilike("status","active").maybeSingle();
  if(error || !access) throw new Error("This personal access code was not found or has been revoked.");
  if(access.code_kind==="ORGANISATION") throw new Error("That is your organisation code. Sign in with your personal CEO code.");
  if(access.code_kind!=="MEMBER" || !access.member_id) throw new Error("This access code is not a personal login code.");
  const [{data:org},{data:member}]=await Promise.all([
    db.from("organisations").select("*").eq("id",access.organisation_id).ilike("status","active").maybeSingle(),
    db.from("members").select("*").eq("id",access.member_id).eq("organisation_id",access.organisation_id).ilike("status","active").maybeSingle(),
  ]);
  if(!org || !member || member.password_hash!==await hash(code)) throw new Error("This employee access code is inactive.");
  const session=await insertSession(org.id,member.id);
  await db.from("members").update({last_login_at:now()}).eq("id",member.id);
  return {...session,user:{id:member.id,name:member.full_name,role:roleOut(member.role)},organisation:publicOrg(org)};
}
async function audit(ctx:any, action:string, details:any={}) {
  const {error}=await db.from("audit_logs").insert({organisation_id:ctx.orgId,member_id:ctx.memberId,action,details});
  if(error) throw error;
}
const round2=(n:number)=>Math.round((Number(n)||0)*100)/100;
function amount(v:any,label:string){const n=Number(v);if(!Number.isFinite(n)||n<0)throw new Error(label+" must be a valid non-negative amount.");return round2(n);}
function paymentRows(rows:any[],total:number,mpesaCode:string){
  if(!Array.isArray(rows)||!rows.length)throw new Error("Payment details are required.");
  let sum=0;const valid=["Cash","M-Pesa","Airtel Money","Card","Credit"];
  const out=rows.map(p=>{const method=clean(p.method,30),value=amount(p.amount,"Payment amount");if(!valid.includes(method))throw new Error("Unsupported payment method.");if(method==="M-Pesa"&&!clean(mpesaCode,30))throw new Error("Enter the M-Pesa confirmation code.");sum+=value;return {method,amount:value};});
  if(Math.abs(round2(sum)-round2(total))>.01)throw new Error("Payment amounts must add up to the sale total.");return out;
}
async function listCredits(ctx:any){
  const [{data:rows,error},{data:details,error:de}]=await Promise.all([
    db.from("credits").select("*").eq("organisation_id",ctx.orgId).ilike("status","active").order("created_at",{ascending:false}).limit(1000),
    db.from("credit_sale_details").select("*").eq("organisation_id",ctx.orgId).order("created_at",{ascending:false}).limit(2000)
  ]);
  if(error)throw error;if(de)throw de;
  const byCredit:any={};(details||[]).forEach((x:any)=>{(byCredit[x.credit_id]||(byCredit[x.credit_id]=[])).push({receiptNumber:x.receipt_number,customerName:x.customer_name,phone:x.customer_phone,total:Number(x.total||0),createdAt:x.created_at,products:Array.isArray(x.products)?x.products:[]});});
  return (rows||[]).map((x:any)=>({...creditsResult([x])[0],purchases:byCredit[x.id]||[]}));
}
async function financeStats(orgId:string){
  const {data,error}=await db.rpc("mf_financial_summary",{p_organisation_id:orgId});
  if(error) throw error;
  return data||{sales:0,expenses:0,profit:0,totalDeni:0};
}


async function memberList(ctx:any){
 const {data,error}=await db.from("members").select("id,full_name,role,status,created_at,last_login_at").eq("organisation_id",ctx.orgId).order("created_at");
 if(error)throw error;
 return (data||[]).map((m:any)=>({id:m.id,name:m.full_name,full_name:m.full_name,role:roleOut(m.role),status:String(m.status||"").toUpperCase(),createdAt:m.created_at,created_at:m.created_at,lastLoginAt:m.last_login_at||null,last_login_at:m.last_login_at||null}));
}
async function batchesList(ctx:any){
 const perm=permissions(ctx.role); if(!perm.manageInventory)throw new Error("You do not have permission to perform this action.");
 const {data,error}=await db.from("product_batches").select("*").eq("organisation_id",ctx.orgId).ilike("status","active").order("expiry_date").limit(2000);if(error)throw error;
 const ids=[...new Set((data||[]).map((x:any)=>x.product_id).filter(Boolean))];
 let products:any[]=[];if(ids.length){const q=await db.from("products").select("id,product_name").eq("organisation_id",ctx.orgId).in("id",ids);if(q.error)throw q.error;products=q.data||[];}
 const names:any={};products.forEach((x:any)=>names[x.id]=x.product_name);
 return (data||[]).map((b:any)=>({id:b.id,productId:b.product_id,productName:names[b.product_id]||"Product",batchNumber:b.batch_number||"",expiryDate:b.expiry_date||"",quantity:Number(b.quantity||0),status:b.status}));
}
async function suppliersList(ctx:any){
 if(!permissions(ctx.role).manageInventory)throw new Error("You do not have permission to perform this action.");
 const [s,o]=await Promise.all([
  db.from("suppliers").select("*").eq("organisation_id",ctx.orgId).ilike("status","active").order("supplier_name").limit(1000),
  db.from("purchase_orders").select("*").eq("organisation_id",ctx.orgId).order("created_at",{ascending:false}).limit(500)
 ]);
 if(s.error)throw s.error;if(o.error)throw o.error;
 return {suppliers:(s.data||[]).map((x:any)=>({id:x.id,name:x.supplier_name,phone:x.phone||"",email:x.email||"",notes:x.notes||""})),
 orders:(o.data||[]).map((x:any)=>({id:x.id,number:x.order_number,status:x.status,total:permissions(ctx.role).viewFinance?Number(x.total_amount||0):undefined,createdAt:x.created_at,supplierId:x.supplier_id}))};
}
async function dailySummary(ctx:any){
 if(!permissions(ctx.role).manageShifts)throw new Error("You do not have permission to perform this action.");
 const owner=permissions(ctx.role).viewFinance;
 let daily:any={salesTotal:0,cashSales:0,mpesaSales:0,creditSales:0,expensesTotal:0,netTotal:0};
 if(owner){const localDate=new Date().toLocaleDateString("en-CA",{timeZone:"Africa/Nairobi"});const {data,error}=await db.rpc("mf_daily_summary",{p_organisation_id:ctx.orgId,p_local_date:localDate});if(error)throw error;daily=data||daily;}
 const {data:shift,error:se}=await db.from("shifts").select("*").eq("organisation_id",ctx.orgId).eq("member_id",ctx.memberId).eq("status","OPEN").order("opened_at",{ascending:false}).limit(1).maybeSingle();if(se)throw se;
 let q=db.from("shifts").select("*").eq("organisation_id",ctx.orgId).order("opened_at",{ascending:false}).limit(250);
 if(!owner)q=q.eq("member_id",ctx.memberId);
 const {data:shifts,error}=await q;if(error)throw error;
 const ids=[...new Set((shifts||[]).map((x:any)=>x.member_id).filter(Boolean))];let ms:any[]=[];
 if(ids.length){const m=await db.from("members").select("id,full_name").eq("organisation_id",ctx.orgId).in("id",ids);if(m.error)throw m.error;ms=m.data||[];}
 const names:any={};ms.forEach((m:any)=>names[m.id]=m.full_name);
 return {date:new Date().toLocaleDateString("en-CA",{timeZone:"Africa/Nairobi"}),daily,activeShift:shift?{...shiftResult(shift),userName:ctx.member.full_name}:null,
 shifts:(shifts||[]).map((s:any)=>({...shiftResult(s),userName:names[s.member_id]||"Team member"}))};
}
async function recovery(payload:any){
 const orgCode=clean(payload.organisationCode||payload.orgCode,100).replace(/\s+/g,"").toUpperCase();
 const ceoName=clean(payload.ceoName,100).replace(/\s+/g," ").toLowerCase();
 if(!orgCode||!ceoName)throw new Error("Enter your organisation code and CEO name.");
 const orgHash=await hash(orgCode);
 const {data:allowed,error:rateError}=await db.rpc("mf_allow_ceo_recovery",{p_code_hash:orgHash});if(rateError)throw rateError;if(allowed!==true)throw new Error("Too many recovery attempts. Wait 15 minutes and try again.");
 const {data:access,error:ae}=await db.from("access_codes").select("*").eq("code_hash",orgHash).eq("code_kind","ORGANISATION").ilike("status","active").maybeSingle();
 if(ae)throw ae;if(!access)throw new Error("The organisation code or CEO details do not match.");
 const {data:org,error:oe}=await db.from("organisations").select("*").eq("id",access.organisation_id).ilike("status","active").maybeSingle();if(oe)throw oe;
 const {data:ceo,error:ce}=await db.from("members").select("*").eq("organisation_id",access.organisation_id).eq("role","ceo").ilike("status","active").maybeSingle();if(ce)throw ce;
 if(!org||!ceo||String(ceo.full_name||"").replace(/\s+/g," ").trim().toLowerCase()!==ceoName)throw new Error("The organisation code or CEO details do not match.");
 const code=makeCode("CEO",10),h=await hash(code),stamp=now();
 const {error:ie}=await db.from("access_codes").insert({code_hash:h,organisation_id:org.id,member_id:ceo.id,code_kind:"MEMBER",status:"ACTIVE"});if(ie)throw ie;
 const {error:me}=await db.from("members").update({member_code:h,password_hash:h}).eq("id",ceo.id).eq("organisation_id",org.id);if(me)throw me;
 const {error:re}=await db.from("access_codes").update({status:"REVOKED"}).eq("organisation_id",org.id).eq("member_id",ceo.id).eq("code_kind","MEMBER").ilike("status","active").neq("code_hash",h);if(re)throw re;
 const {error:se}=await db.from("sessions").update({status:"REVOKED",ended_at:stamp}).eq("organisation_id",org.id).eq("member_id",ceo.id).ilike("status","active");if(se)throw se;
 await db.from("audit_logs").insert({organisation_id:org.id,member_id:ceo.id,action:"CEO_CODE_RECOVERED",details:{}});
 const {error:resetError}=await db.rpc("mf_reset_ceo_recovery",{p_code_hash:orgHash});if(resetError)throw resetError;
 return {success:true,code,ceoCode:code,message:"Your CEO access code has been reset. Save it securely."};
}

async function sendDigest(ctx:any){
 if(!permissions(ctx.role).sendDigest)throw new Error("You do not have permission to send the daily digest.");
 const email=clean(ctx.org.owner_email,150),apiKey=Deno.env.get("RESEND_API_KEY")||"",from=Deno.env.get("MUATHIME_EMAIL_FROM")||"";
 if(!email||!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email))throw new Error("Add a valid owner email to this organisation before sending a digest.");
 if(!apiKey||!from)throw new Error("Email delivery is not configured yet. Add RESEND_API_KEY and MUATHIME_EMAIL_FROM as Supabase Edge Function secrets.");
 const date=new Date().toLocaleDateString("en-CA",{timeZone:"Africa/Nairobi"});
 const {data,error}=await db.rpc("mf_daily_summary",{p_organisation_id:ctx.orgId,p_local_date:date});if(error)throw error;
 const d=data||{},currency=ctx.org.currency||"KES";
 const lines=[ctx.org.organisation_name+" — Daily Finance Digest", "Date: "+date,"Sales: "+currency+" "+Number(d.salesTotal||0).toFixed(2),"Cash: "+currency+" "+Number(d.cashSales||0).toFixed(2),"M-Pesa: "+currency+" "+Number(d.mpesaSales||0).toFixed(2),"Credit sales: "+currency+" "+Number(d.creditSales||0).toFixed(2),"Expenses: "+currency+" "+Number(d.expensesTotal||0).toFixed(2),"Net: "+currency+" "+Number(d.netTotal||0).toFixed(2)];
 const response=await fetch("https://api.resend.com/emails",{method:"POST",headers:{"Authorization":"Bearer "+apiKey,"Content-Type":"application/json"},body:JSON.stringify({from,to:[email],subject:ctx.org.organisation_name+" — Daily Finance Digest — "+date,text:lines.join("\n")})});
 const result=await response.json().catch(()=>({}));if(!response.ok)throw new Error("Email provider rejected the digest: "+clean(result.message||result.name||"Unknown email error",200));
 await audit(ctx,"DAILY_DIGEST_SENT",{sentTo:email,date});return {success:true,sentTo:email};
}

async function appApi(ctx: any, action: string, p: any) {
  const perm=permissions(ctx.role);
  const deny=()=>{throw new Error("You do not have permission to perform this action.");};
  if(action==="logout") { await db.from("sessions").update({status:"REVOKED",ended_at:now()}).eq("token_hash",ctx.tokenHash); return {success:true}; }
  if(action==="bootstrap") {
    const {data:raw,error}=await db.from("products").select("*").eq("organisation_id",ctx.orgId).ilike("status","active").order("product_name").limit(5000); if(error) throw error;
    const products=(raw||[]).map((x:any)=>publicProduct(x,perm.viewFinance));
    const {data:shift}=await db.from("shifts").select("*").eq("organisation_id",ctx.orgId).eq("member_id",ctx.memberId).eq("status","OPEN").order("opened_at",{ascending:false}).limit(1).maybeSingle();
    let credits:any[]=[];
    if(perm.manageCredits){credits=await listCredits(ctx);}
    const statistics=perm.viewFinance?await financeStats(ctx.orgId):{sales:0,expenses:0,profit:0,totalDeni:0};
    let dailySummary=null;if(perm.viewFinance){const localDate=new Date().toLocaleDateString("en-CA",{timeZone:"Africa/Nairobi"});const d=await db.rpc("mf_daily_summary",{p_organisation_id:ctx.orgId,p_local_date:localDate});if(d.error)throw d.error;dailySummary=d.data;}
    return {user:{id:ctx.memberId,name:ctx.member.full_name,role:ctx.role},organisation:publicOrg(ctx.org),permissions:perm,products,credits,activeShift:shift?shiftResult(shift):null,statistics:{...statistics,shortageCount:products.filter((x:any)=>x.qty<=x.reorderAt).length},dailySummary};
  }
  if(action==="saveProduct" || action==="deleteProduct") {
    if(!perm.manageInventory) deny();
    if(action==="deleteProduct"){
      const id=clean(p.id,80); const {data,error}=await db.from("products").update({status:"ARCHIVED",updated_at:now()}).eq("id",id).eq("organisation_id",ctx.orgId).select("*").maybeSingle();if(error)throw error;if(!data)throw new Error("Product not found.");return {success:true};
    }
    const name=clean(p.name,120),qty=Number(p.qty),cost=Number(p.cost),price=Number(p.price),wholesale=Number(p.wholesalePrice||0),reorder=Number(p.reorderAt||0);
    let previousQty=0;if(p.id){const old=await db.from("products").select("quantity").eq("id",p.id).eq("organisation_id",ctx.orgId).maybeSingle();if(old.error)throw old.error;if(!old.data)throw new Error("Product not found.");previousQty=Number(old.data.quantity||0);}
    if(!name || !Number.isInteger(qty)||qty<0||!Number.isFinite(price)||price<=0||![cost,wholesale,reorder].every(Number.isFinite)||cost<0||wholesale<0||reorder<0)throw new Error("Check the product name, quantity and prices.");
    const row={organisation_id:ctx.orgId,product_name:name,sku:clean(p.sku,50).toUpperCase()||null,category:clean(p.category||"General",60),unit:clean(p.unit||"unit",20),cost_price:cost,selling_price:price,wholesale_price:wholesale,quantity:qty,reorder_level:reorder,status:"ACTIVE",updated_at:now(),updated_by:ctx.memberId};
    let result:any;
    if(p.id){const {data,error}=await db.from("products").update(row).eq("id",p.id).eq("organisation_id",ctx.orgId).select("*").maybeSingle();if(error)throw error;if(!data)throw new Error("Product not found.");result=data;}
    else {const {data,error}=await db.from("products").insert({...row,created_by:ctx.memberId}).select("*").single();if(error)throw error;result=data;}
    const {error:movementError}=await db.from("inventory_movements").insert({organisation_id:ctx.orgId,product_id:result.id,member_id:ctx.memberId,movement_type:p.id?"adjustment":"purchase",quantity_change:p.id?qty-previousQty:qty,product_name:name,quantity_after:qty,notes:p.id?"Stock quantity updated":"Opening stock"});if(movementError)throw movementError;
    await db.from("audit_logs").insert({organisation_id:ctx.orgId,member_id:ctx.memberId,action:"PRODUCT_SAVED",details:{productId:result.id,name,quantity:qty}});
    const {data,error}=await db.from("products").select("*").eq("organisation_id",ctx.orgId).ilike("status","active").order("product_name").limit(5000);if(error)throw error;
    return {success:true,products:(data||[]).map((x:any)=>publicProduct(x,perm.viewFinance))};
  }
  if(action==="credits"){if(!perm.manageCredits)deny();return await listCredits(ctx);}
  if(action==="saveCreditAccount"){
    if(!perm.manageCredits)deny();const name=clean(p.customerName||p.name,100);if(!name)throw new Error("Customer name is required.");
    const {data,error}=await db.from("credits").insert({organisation_id:ctx.orgId,customer_name:name,ledger_type:p.ledgerType==="SUPPLIER_DUE"?"SUPPLIER_DUE":"CUSTOMER_DENI",phone:clean(p.phone,30)||null,credit_limit:amount(p.creditLimit||0,"Credit limit"),balance:amount(p.balance||0,"Opening balance"),status:"ACTIVE"}).select("*").single();if(error)throw error;await audit(ctx,"CREDIT_ACCOUNT_CREATED",{creditId:data.id,name});return {success:true,credits:await listCredits(ctx)};
  }
  if(action==="repayCredit"){
    if(!perm.manageCredits)deny();const id=clean(p.id||p.creditId,80),value=amount(p.amount,"Repayment amount"),method=clean(p.method||p.paymentMethod||"Cash",30);if(value<=0)throw new Error("Repayment must be greater than zero.");
    const {data:c,error:ce}=await db.from("credits").select("*").eq("id",id).eq("organisation_id",ctx.orgId).ilike("status","active").maybeSingle();if(ce)throw ce;if(!c)throw new Error("Credit account not found.");
    const balance=round2(Number(c.balance)-value);if(balance<-.001)throw new Error("Repayment cannot exceed the outstanding balance.");
    const {error}=await db.from("credits").update({balance:Math.max(0,balance),updated_at:now()}).eq("id",id).eq("organisation_id",ctx.orgId);if(error)throw error;
    const {error:re}=await db.from("repayments").insert({organisation_id:ctx.orgId,credit_id:id,amount:value,payment_method:method,member_id:ctx.memberId});if(re)throw re;
    await db.from("transactions").insert({organisation_id:ctx.orgId,transaction_type:"CREDIT_REPAYMENT",amount:value,payment_method:method,actor_id:ctx.memberId,actor_name:ctx.member.full_name,reference_id:id});
    await audit(ctx,"CREDIT_REPAYMENT",{creditId:id,amount:value});return {success:true,credits:await listCredits(ctx),statistics:await financeStats(ctx.orgId)};
  }
  if(action==="expense"){
    if(!perm.manageExpenses)deny();const value=amount(p.amount,"Expense amount");if(value<=0)throw new Error("Expense amount must be greater than zero.");
    const payments=paymentRows(p.payments||[{method:p.method||"Cash",amount:value}],value,clean(p.mpesaCode,30));if(payments.some(x=>x.method==="Credit"))throw new Error("Expenses cannot be paid using customer credit.");
    const method=payments.map(x=>x.method).join(" + "),memo=clean(p.memo,250),{data:expense,error}=await db.from("expenses").insert({organisation_id:ctx.orgId,recorded_by:ctx.memberId,actor_name:ctx.member.full_name,expense_name:memo||"Expense",category:clean(p.category||"General",60),amount:value,payment_method:method,payments,memo,notes:memo,expense_date:new Date().toLocaleDateString("en-CA",{timeZone:"Africa/Nairobi"})}).select("*").single();if(error)throw error;
    const {error:te}=await db.from("transactions").insert({organisation_id:ctx.orgId,transaction_type:"EXPENSE",amount:value,payment_method:method,actor_id:ctx.memberId,actor_name:ctx.member.full_name,reference_id:expense.id});if(te)throw te;
    const {data:shift}=await db.from("shifts").select("*").eq("organisation_id",ctx.orgId).eq("member_id",ctx.memberId).eq("status","OPEN").limit(1).maybeSingle();const cash=payments.filter(x=>x.method==="Cash").reduce((a,x)=>a+x.amount,0);
    if(shift&&cash>0)await db.from("shifts").update({cash_expenses:Number(shift.cash_expenses||0)+cash,expected_cash:Number(shift.expected_cash||0)-cash}).eq("id",shift.id);
    await audit(ctx,"EXPENSE_RECORDED",{expenseId:expense.id,amount:value});return {success:true,expense,statistics:perm.viewFinance?await financeStats(ctx.orgId):undefined};
  }
  if(action==="openShift"){
    if(!perm.manageShifts)deny();const {data:active}=await db.from("shifts").select("id").eq("organisation_id",ctx.orgId).eq("member_id",ctx.memberId).eq("status","OPEN").limit(1).maybeSingle();if(active)throw new Error("You already have an open shift.");
    const opening=amount(p.openingCash||0,"Opening cash"),{data:s,error}=await db.from("shifts").insert({organisation_id:ctx.orgId,member_id:ctx.memberId,opening_cash:opening,cash_sales:0,cash_expenses:0,expected_cash:opening,status:"OPEN"}).select("*").single();if(error)throw error;await audit(ctx,"SHIFT_OPENED",{shiftId:s.id,openingCash:opening});return {success:true,activeShift:shiftResult(s)};
  }
  if(action==="closeShift"){
    if(!perm.manageShifts)deny();const {data:s,error}=await db.from("shifts").select("*").eq("organisation_id",ctx.orgId).eq("member_id",ctx.memberId).eq("status","OPEN").order("opened_at",{ascending:false}).limit(1).maybeSingle();if(error)throw error;if(!s)throw new Error("You do not have an open shift.");
    const counted=amount(p.countedCash,"Counted cash"),variance=round2(counted-Number(s.expected_cash||0)),{data:updated,error:ue}=await db.from("shifts").update({counted_cash:counted,variance,status:"CLOSED",closed_at:now()}).eq("id",s.id).select("*").single();if(ue)throw ue;await audit(ctx,"SHIFT_CLOSED",{shiftId:s.id,variance});return {success:true,activeShift:null,closedSummary:shiftResult(updated)};
  }
  if(action==="sale"){
    if(!perm.makeSales)deny();if(!Array.isArray(p.items)||!p.items.length)throw new Error("Add at least one item to the sale.");
    const ids=[...new Set(p.items.map((x:any)=>clean(x.id,80)))],{data:products,error}=await db.from("products").select("id,product_name,selling_price,wholesale_price,quantity").eq("organisation_id",ctx.orgId).ilike("status","active").in("id",ids);if(error)throw error;
    const byId:any={};(products||[]).forEach((x:any)=>byId[x.id]=x);const qty:any={};for(const item of p.items){const id=clean(item.id,80),q=Number(item.qty);if(!Number.isInteger(q)||q<1)throw new Error("Sale quantity must be a positive whole number.");qty[id]=(qty[id]||0)+q;}
    let total=0;const items=Object.keys(qty).map(id=>{const x=byId[id];if(!x)throw new Error("A product in this cart is no longer available.");const price=p.priceTier==="wholesale"&&Number(x.wholesale_price)>0?Number(x.wholesale_price):Number(x.selling_price);total+=price*qty[id];return {id,qty:qty[id]};});total=round2(total);
    const payments=paymentRows(p.payments,total,clean(p.mpesaCode,30)),credit=payments.filter(x=>x.method==="Credit").reduce((a,x)=>a+x.amount,0);let customerId=null;
    if(credit>0){if(!perm.createDeniSale)deny();const phone=clean(p.customerPhone,30),name=clean(p.customerName,100);if(!name||!phone)throw new Error("Enter the customer name and phone number for a Deni sale.");
      let {data:c}=await db.from("credits").select("*").eq("organisation_id",ctx.orgId).eq("ledger_type","CUSTOMER_DENI").ilike("status","active").eq("phone",phone).limit(1).maybeSingle();
      if(!c){const {data:newC,error:ce}=await db.from("credits").insert({organisation_id:ctx.orgId,customer_name:name,ledger_type:"CUSTOMER_DENI",phone,credit_limit:0,balance:0,status:"ACTIVE"}).select("*").single();if(ce)throw ce;c=newC;}customerId=c.id;
    }
    const cash=payments.filter(x=>x.method==="Cash").reduce((a,x)=>a+x.amount,0),tendered=cash>0?amount(p.cashTendered==null||p.cashTendered===""?cash:p.cashTendered,"Cash tendered"):0;if(tendered+0.001<cash)throw new Error("Cash tendered is less than the cash payment.");
    const {data:sale,error:se}=await db.rpc("mf_record_sale",{p_organisation_id:ctx.orgId,p_member_id:ctx.memberId,p_member_name:ctx.member.full_name,p_items:items,p_payments:payments,p_cash_tendered:tendered,p_memo:clean(p.memo,250),p_price_tier:p.priceTier==="wholesale"?"wholesale":"retail",p_client_tx_id:clean(p.clientTxId,100)||null,p_credit_customer_id:customerId,p_mpesa_code:clean(p.mpesaCode,30),p_local_date:new Date().toLocaleDateString("en-CA",{timeZone:"Africa/Nairobi"})});if(se)throw se;
    const saleRow=sale?.sale||sale;await audit(ctx,"SALE_RECORDED",{receiptNumber:saleRow?.receipt_number||"",total,itemCount:items.length});
    const receiptItems=items.map(x=>{const product=byId[x.id],price=p.priceTier==="wholesale"&&Number(product.wholesale_price)>0?Number(product.wholesale_price):Number(product.selling_price);return {id:x.id,name:product.product_name,qty:x.qty,price,lineTotal:round2(price*x.qty)};});
    if(credit>0){const receipt=String(saleRow?.receipt_number||"");const {data:prior,error:pe}=await db.from("credit_sale_details").select("id").eq("organisation_id",ctx.orgId).eq("receipt_number",receipt).maybeSingle();if(pe)throw pe;if(!prior){const {error:de}=await db.from("credit_sale_details").insert({organisation_id:ctx.orgId,credit_id:customerId,receipt_number:receipt,customer_name:clean(p.customerName,100),customer_phone:clean(p.customerPhone,30),products:receiptItems,total:credit,created_at:saleRow?.created_at||now()});if(de)throw de;}}
    const {data:fresh,error:fe}=await db.from("products").select("*").eq("organisation_id",ctx.orgId).ilike("status","active").order("product_name").limit(5000);if(fe)throw fe;
    return {success:true,id:saleRow?.receipt_number,receiptNumber:saleRow?.receipt_number,total,createdAt:saleRow?.created_at||now(),organisationName:ctx.org.organisation_name,currency:ctx.org.currency||"KES",changeDue:Number(saleRow?.change_due||0),items:receiptItems,payments,customerName:clean(p.customerName,100),customerPhone:clean(p.customerPhone,30),cashierName:ctx.member.full_name,products:(fresh||[]).map((x:any)=>publicProduct(x,perm.viewFinance)),credits:perm.manageCredits?await listCredits(ctx):undefined,statistics:perm.viewFinance?await financeStats(ctx.orgId):{sales:0,expenses:0,profit:0}};
  }
  if(action==="members"){if(!perm.manageTeam)deny();return {members:await memberList(ctx)};}
  if(action==="createMember"){
    if(!perm.manageTeam)deny();const name=clean(p.name,100),role=roleOut(p.role);if(!name)throw new Error("Employee name is required.");
    if(!["ASSISTANT_CEO","MANAGER","CASHIER","STOCK"].includes(role))throw new Error("Invalid employee role.");
    const count=await db.from("members").select("id",{count:"exact",head:true}).eq("organisation_id",ctx.orgId).ilike("status","active");if(count.error)throw count.error;if((count.count||0)>=500)throw new Error("This workspace has reached its member limit.");
    const prefix=role==="ASSISTANT_CEO"?"ACE":role.slice(0,3),code=makeCode(prefix,10),h=await hash(code),id=crypto.randomUUID();
    const {error:me}=await db.from("members").insert({id,organisation_id:ctx.orgId,full_name:name,member_code:h,password_hash:h,role:role.toLowerCase(),status:"ACTIVE",created_by:ctx.memberId});if(me)throw me;
    const {error:ae}=await db.from("access_codes").insert({code_hash:h,organisation_id:ctx.orgId,member_id:id,code_kind:"MEMBER",status:"ACTIVE"});if(ae)throw ae;
    await audit(ctx,"MEMBER_CREATED",{memberId:id,name,role});return {success:true,code,members:await memberList(ctx)};
  }
  if(action==="updateMemberRole"){
    if(!perm.manageTeam)deny();const id=clean(p.memberId||p.id,80),role=roleOut(p.role);if(!["ASSISTANT_CEO","MANAGER","CASHIER","STOCK"].includes(role))throw new Error("Invalid role.");
    const {data:m,error}=await db.from("members").select("id,role").eq("id",id).eq("organisation_id",ctx.orgId).ilike("status","active").maybeSingle();if(error)throw error;if(!m||m.role==="ceo")throw new Error("Member not found or cannot be changed.");
    const {error:ue}=await db.from("members").update({role:role.toLowerCase()}).eq("id",id).eq("organisation_id",ctx.orgId);if(ue)throw ue;
    await audit(ctx,"MEMBER_ROLE_CHANGED",{memberId:id,role});return {success:true,members:await memberList(ctx)};
  }
  if(action==="revokeMemberCode"){
    if(!perm.manageTeam)deny();const id=clean(p.memberId,80);if(!id||id===ctx.memberId)throw new Error("You cannot revoke your own access.");
    const {data:m,error}=await db.from("members").select("id,role,full_name").eq("id",id).eq("organisation_id",ctx.orgId).ilike("status","active").maybeSingle();if(error)throw error;if(!m||m.role==="ceo")throw new Error("Member not found or CEO account cannot be revoked here.");
    const stamp=now();for(const [table,values] of [["members",{status:"REVOKED"}],["access_codes",{status:"REVOKED"}],["sessions",{status:"REVOKED",ended_at:stamp}]] as any){
      let q=db.from(table).update(values).eq("organisation_id",ctx.orgId);
      q=table==="members"?q.eq("id",id):q.eq("member_id",id);
      if(table==="sessions")q=q.ilike("status","active");if(table==="members")values.revoked_at=stamp;const result=await q;if(result.error)throw result.error;
    }
    await audit(ctx,"MEMBER_REVOKED",{memberId:id,name:m.full_name});return {success:true,members:await memberList(ctx)};
  }
  if(action==="reissueMemberCode"){
    if(!perm.manageTeam)deny();const id=clean(p.memberId,80);if(!id||id===ctx.memberId)throw new Error("Choose another team member.");
    const {data:m,error}=await db.from("members").select("id,role,full_name").eq("id",id).eq("organisation_id",ctx.orgId).ilike("status","active").maybeSingle();if(error)throw error;if(!m||m.role==="ceo")throw new Error("Employee not found or protected account.");
    const code=makeCode(roleOut(m.role)==="ASSISTANT_CEO"?"ACE":roleOut(m.role).slice(0,3),10),h=await hash(code),stamp=now();
    const {error:ie}=await db.from("access_codes").insert({code_hash:h,organisation_id:ctx.orgId,member_id:id,code_kind:"MEMBER",status:"ACTIVE"});if(ie)throw ie;
    const {error:ue}=await db.from("members").update({member_code:h,password_hash:h}).eq("id",id).eq("organisation_id",ctx.orgId);if(ue)throw ue;
    const {error:ae}=await db.from("access_codes").update({status:"REVOKED"}).eq("organisation_id",ctx.orgId).eq("member_id",id).eq("code_kind","MEMBER").ilike("status","active").neq("code_hash",h);if(ae)throw ae;
    const {error:se}=await db.from("sessions").update({status:"REVOKED",ended_at:stamp}).eq("organisation_id",ctx.orgId).eq("member_id",id).ilike("status","active");if(se)throw se;
    await audit(ctx,"MEMBER_CODE_REISSUED",{memberId:id,name:m.full_name});return {success:true,code,name:m.full_name,members:await memberList(ctx)};
  }
  if(action==="batches")return await batchesList(ctx);
  if(action==="suppliers")return await suppliersList(ctx);
  if(action==="dailyCloseSummary")return await dailySummary(ctx);
  if(action==="saveSupplier"){
    if(!perm.manageInventory)deny();const name=clean(p.name,120);if(!name)throw new Error("Supplier name is required.");
    const {data:s,error}=await db.from("suppliers").insert({organisation_id:ctx.orgId,supplier_name:name,phone:clean(p.phone,30),email:clean(p.email,150),notes:clean(p.notes,300),status:"ACTIVE",created_by:ctx.memberId}).select("*").single();if(error)throw error;
    await audit(ctx,"SUPPLIER_CREATED",{supplierId:s.id,name});return await suppliersList(ctx);
  }
  if(action==="createPurchaseOrder"){
    if(!perm.manageInventory)deny();const supplierId=clean(p.supplierId,80),productId=clean(p.productId,80),qty=Number(p.quantity),unitCost=amount(p.unitCost,"Unit cost");
    if(!Number.isInteger(qty)||qty<1)throw new Error("Order quantity must be a positive whole number.");
    const expiry=clean(p.expiryDate,20);if(expiry&&!/^\d{4}-\d{2}-\d{2}$/.test(expiry))throw new Error("Enter a valid batch expiry date.");
    const orderNo="PO-"+crypto.randomUUID().replace(/-/g,"").slice(0,10).toUpperCase();
    const {error}=await db.rpc("mf_create_purchase_order",{p_organisation_id:ctx.orgId,p_member_id:ctx.memberId,p_supplier_id:supplierId,p_product_id:productId,p_order_number:orderNo,p_quantity:qty,p_unit_cost:unitCost,p_batch_number:clean(p.batchNumber,80),p_expiry_date:expiry||null,p_notes:clean(p.notes,250)});
    if(error)throw error;return await suppliersList(ctx);
  }
  if(action==="receivePurchaseOrder"){
    if(!perm.manageInventory)deny();const orderId=clean(p.orderId,80);
    const {data:result,error}=await db.rpc("mf_receive_purchase_order",{p_organisation_id:ctx.orgId,p_member_id:ctx.memberId,p_order_id:orderId});if(error)throw error;
    const {data:products,error:pe}=await db.from("products").select("*").eq("organisation_id",ctx.orgId).ilike("status","active").order("product_name").limit(5000);if(pe)throw pe;
    return {success:true,...await suppliersList(ctx),products:(products||[]).map((x:any)=>publicProduct(x,perm.viewFinance))};
  }
  if(action==="salesActivity"){
    if(!perm.viewSalesActivity)deny();const {data:rows,error}=await db.from("audit_logs").select("member_id,action,details,created_at").eq("organisation_id",ctx.orgId).eq("action","SALE_RECORDED").order("created_at",{ascending:false}).limit(300);if(error)throw error;
    const ids=[...new Set((rows||[]).map((x:any)=>x.member_id).filter(Boolean))];let ms:any[]=[];if(ids.length){const m=await db.from("members").select("id,full_name").eq("organisation_id",ctx.orgId).in("id",ids);if(m.error)throw m.error;ms=m.data||[];}const names:any={};ms.forEach((m:any)=>names[m.id]=m.full_name);
    return (rows||[]).map((x:any)=>({id:x.details?.receiptNumber||"Sale",type:"Sale",method:"Not recorded in activity view",actor:names[x.member_id]||"Team member",at:x.created_at}));
  }
  if(action==="audit"){
    if(!perm.viewAudit)deny();const [t,a]=await Promise.all([db.from("transactions").select("*").eq("organisation_id",ctx.orgId).order("created_at",{ascending:false}).limit(500),db.from("audit_logs").select("*").eq("organisation_id",ctx.orgId).order("created_at",{ascending:false}).limit(250)]);
    if(t.error)throw t.error;if(a.error)throw a.error;return {transactions:(t.data||[]).map((x:any)=>({id:x.reference_id||x.id,type:x.transaction_type,amount:Number(x.amount||0),method:x.payment_method||"",actor:x.actor_name||"",at:x.created_at})),activity:(a.data||[]).map((x:any)=>({action:x.action||"Activity",details:x.details||{},at:x.created_at||"",memberId:x.member_id||""}))};
  }
  if(action==="myCodes"){
    return {organisationCode:ctx.role==="CEO"?ctx.org.organisation_code:"",organisationName:ctx.org.organisation_name,role:ctx.role,codeStatus:"For security, your current personal code is hidden. You can generate a replacement."};
  }
  if(action==="rotateMyCode"){
    const code=makeCode(ctx.role==="CEO"?"CEO":ctx.role.slice(0,3),10),h=await hash(code),stamp=now();
    const {error:ie}=await db.from("access_codes").insert({code_hash:h,organisation_id:ctx.orgId,member_id:ctx.memberId,code_kind:"MEMBER",status:"ACTIVE"});if(ie)throw ie;
    const {error:me}=await db.from("members").update({member_code:h,password_hash:h}).eq("id",ctx.memberId).eq("organisation_id",ctx.orgId);if(me)throw me;
    const {error:ae}=await db.from("access_codes").update({status:"REVOKED"}).eq("organisation_id",ctx.orgId).eq("member_id",ctx.memberId).eq("code_kind","MEMBER").ilike("status","active").neq("code_hash",h);if(ae)throw ae;
    const {error:se}=await db.from("sessions").update({status:"REVOKED",ended_at:stamp}).eq("organisation_id",ctx.orgId).eq("member_id",ctx.memberId).ilike("status","active");if(se)throw se;
    await audit(ctx,"PERSONAL_CODE_ROTATED",{});return {success:true,code};
  }
  if(action==="myActivity"){
    const {data,error}=await db.from("audit_logs").select("action,details,created_at").eq("organisation_id",ctx.orgId).eq("member_id",ctx.memberId).order("created_at",{ascending:false}).limit(200);if(error)throw error;
    return (data||[]).map((x:any)=>{const details={...(x.details||{})};if(!perm.viewFinance){["total","amount","sales","profit","expenses","balance","cost","revenue"].forEach(k=>delete details[k]);}return {action:x.action,details,at:x.created_at};});
  }
  if(action==="exportBackup"){
    if(ctx.role!=="CEO")deny();
    const selections:any={products:"id,product_name,sku,category,unit,cost_price,selling_price,wholesale_price,quantity,reorder_level,status,created_at,updated_at",transactions:"id,transaction_type,amount,payment_method,actor_name,reference_id,created_at,details",expenses:"id,expense_name,category,amount,payment_method,memo,expense_date,created_at,actor_name,payments",credits:"id,customer_name,ledger_type,phone,credit_limit,balance,status,created_at",members:"id,full_name,role,status,created_at,last_login_at",suppliers:"*",purchase_orders:"*",purchase_order_items:"*",product_batches:"*",audit_logs:"id,member_id,action,details,created_at",sales:"*",sale_items:"*"};
    const backup:any={success:true,backupVersion:2,exportedAt:now(),organisation:publicOrg(ctx.org)};
    for(const table of Object.keys(selections)){const {data,error}=await db.from(table).select(selections[table]).eq("organisation_id",ctx.orgId).limit(10000);if(error)throw error;backup[table]=data||[];}
    return backup;
  }
  if(action==="sendDigestNow")return await sendDigest(ctx);

  throw new Error("This feature is still being migrated: "+action+". No existing data has been changed.");
}
function creditsResult(rows:any[]){return rows.map(c=>({id:c.id,customerName:c.customer_name,ledgerType:c.ledger_type,phone:c.phone||"",creditLimit:Number(c.credit_limit||0),balance:Number(c.balance||0)}));}
function shiftResult(s:any){return {id:s.id,userName:"",openingCash:Number(s.opening_cash||0),cashSales:Number(s.cash_sales||0),cashExpenses:Number(s.cash_expenses||0),expectedCash:Number(s.expected_cash||0),status:s.status,openedAt:s.opened_at,closedAt:s.closed_at,countedCash:s.counted_cash,variance:s.variance};}

Deno.serve(async (req) => {
  if(req.method==="OPTIONS") return new Response("ok",{headers:cors});
  if(req.method!=="POST") return json({error:"POST required."},405);
  if(!supabaseUrl || !serviceKey) return json({error:"Server configuration is incomplete. Set SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY."},500);
  if(!pepper) return json({error:"MUATHIME_CODE_PEPPER is not configured. Preserve the existing pepper to keep current access codes valid."},500);
  try {
    const body=await req.json(), operation=clean(body.operation,30);
    if(operation==="register") return json(await register(body.payload||{}));
    if(operation==="recover") return json(await recovery(body.payload||{}));
    if(operation==="login") return json(await login(body.code));
    if(operation==="api") {
      const ctx=await getContext(clean(body.token,200));
      return json(await appApi(ctx,clean(body.action,50),body.payload||{}));
    }
    return json({error:"Unknown operation."},400);
  } catch(e) {
    return json({error:e instanceof Error?e.message:"Unexpected server error."},400);
  }
});
