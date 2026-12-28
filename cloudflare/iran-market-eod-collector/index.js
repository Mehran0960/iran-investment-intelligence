
const ISSUER = "https://token.actions.githubusercontent.com";
const AUDIENCE = "iran-market-eod-collector";
const EXPECTED_REPOSITORY = "Mehran0960/iran-investment-intelligence";
const EXPECTED_REPOSITORY_ID = "1483341084";
const EXPECTED_OWNER_ID = "208072431";
const EXPECTED_REF = "refs/heads/main";
const EXPECTED_WORKFLOW = "Mehran0960/iran-investment-intelligence/.github/workflows/iran-market-eod-collector.yml@refs/heads/main";
const MAX_TOKEN_AGE_SECONDS = 600;
const encoder = new TextEncoder();
let jwksCache = null;
let jwksFetchedAt = 0;

function json(data, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      "content-type": "application/json; charset=utf-8",
      "cache-control": "no-store, private",
      "x-content-type-options": "nosniff",
      "referrer-policy": "no-referrer"
    }
  });
}

function decodeBase64Url(value) {
  const base64 = value.replace(/-/g, "+").replace(/_/g, "/") + "=".repeat((4 - value.length % 4) % 4);
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  return bytes;
}

async function getJwks() {
  const now = Date.now();
  if (jwksCache && now - jwksFetchedAt < 10 * 60 * 1000) return jwksCache;
  const response = await fetch(ISSUER + "/.well-known/jwks", {
    headers: { accept: "application/json" },
    signal: AbortSignal.timeout(8000)
  });
  if (!response.ok) throw new Error("OIDC_JWKS_UNAVAILABLE");
  const payload = await response.json();
  if (!Array.isArray(payload.keys)) throw new Error("OIDC_JWKS_INVALID");
  jwksCache = payload;
  jwksFetchedAt = now;
  return payload;
}

async function verifyGitHubOidc(token) {
  if (typeof token !== "string" || token.length > 12000) throw new Error("OIDC_TOKEN_INVALID");
  const parts = token.split(".");
  if (parts.length !== 3) throw new Error("OIDC_TOKEN_INVALID");

  let header;
  let claims;
  try {
    header = JSON.parse(new TextDecoder().decode(decodeBase64Url(parts[0])));
    claims = JSON.parse(new TextDecoder().decode(decodeBase64Url(parts[1])));
  } catch {
    throw new Error("OIDC_TOKEN_INVALID");
  }

  if (header.alg !== "RS256" || typeof header.kid !== "string") throw new Error("OIDC_ALGORITHM_REJECTED");
  const jwks = await getJwks();
  const jwk = jwks.keys.find(key => key.kid === header.kid && key.kty === "RSA" && key.use === "sig");
  if (!jwk) throw new Error("OIDC_SIGNING_KEY_NOT_FOUND");

  const publicKey = await crypto.subtle.importKey(
    "jwk",
    jwk,
    { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" },
    false,
    ["verify"]
  );
  const validSignature = await crypto.subtle.verify(
    { name: "RSASSA-PKCS1-v1_5" },
    publicKey,
    decodeBase64Url(parts[2]),
    encoder.encode(parts[0] + "." + parts[1])
  );
  if (!validSignature) throw new Error("OIDC_SIGNATURE_INVALID");

  const now = Math.floor(Date.now() / 1000);
  const audiences = Array.isArray(claims.aud) ? claims.aud : [claims.aud];
  if (claims.iss !== ISSUER) throw new Error("OIDC_ISSUER_REJECTED");
  if (!audiences.includes(AUDIENCE)) throw new Error("OIDC_AUDIENCE_REJECTED");
  if (claims.repository !== EXPECTED_REPOSITORY) throw new Error("OIDC_REPOSITORY_REJECTED");
  if (String(claims.repository_id) !== EXPECTED_REPOSITORY_ID) throw new Error("OIDC_REPOSITORY_ID_REJECTED");
  if (String(claims.repository_owner_id) !== EXPECTED_OWNER_ID) throw new Error("OIDC_OWNER_ID_REJECTED");
  if (String(claims.actor_id) !== EXPECTED_OWNER_ID) throw new Error("OIDC_ACTOR_REJECTED");
  if (claims.ref !== EXPECTED_REF) throw new Error("OIDC_REF_REJECTED");
  if (claims.workflow_ref !== EXPECTED_WORKFLOW) throw new Error("OIDC_WORKFLOW_REJECTED");
  if (!["schedule", "workflow_dispatch"].includes(claims.event_name)) throw new Error("OIDC_EVENT_REJECTED");
  if (!Number.isFinite(claims.exp) || claims.exp <= now) throw new Error("OIDC_EXPIRED");
  if (Number.isFinite(claims.nbf) && claims.nbf > now + 30) throw new Error("OIDC_NOT_YET_VALID");
  if (!Number.isFinite(claims.iat) || claims.iat > now + 30 || now - claims.iat > MAX_TOKEN_AGE_SECONDS) {
    throw new Error("OIDC_ISSUED_AT_REJECTED");
  }
  if (typeof claims.jti !== "string" || claims.jti.length < 8 || claims.jti.length > 256) {
    throw new Error("OIDC_JTI_INVALID");
  }
  return { jti: claims.jti, issuedAt: claims.iat };
}

async function consumeOidcToken(db, tokenClaims) {
  const now = Date.now();
  const results = await db.batch([
    db.prepare("DELETE FROM iran_used_github_oidc_jti WHERE expires_at_ms < ?").bind(now),
    db.prepare("INSERT OR IGNORE INTO iran_used_github_oidc_jti (jti, expires_at_ms) VALUES (?, ?)")
      .bind(tokenClaims.jti, (tokenClaims.issuedAt + MAX_TOKEN_AGE_SECONDS) * 1000)
  ]);
  if (Number(results?.[1]?.meta?.changes || 0) !== 1) throw new Error("OIDC_TOKEN_REPLAYED");
}

async function collect(env) {
  const startedAt=Date.now();
  const parts=new Intl.DateTimeFormat("en-CA",{timeZone:"Asia/Tehran",year:"numeric",month:"2-digit",day:"2-digit"}).formatToParts(new Date());
  const p=Object.fromEntries(parts.filter(x=>x.type!=="literal").map(x=>[x.type,x.value]));
  const tradeDate=`${p.year}-${p.month}-${p.day}`, dateKey=tradeDate.replaceAll("-","");
  const timeParts=new Intl.DateTimeFormat("en-GB",{timeZone:"Asia/Tehran",hour:"2-digit",minute:"2-digit",hourCycle:"h23"}).formatToParts(new Date());
  const tp=Object.fromEntries(timeParts.filter(x=>x.type!=="literal").map(x=>[x.type,x.value]));
  if(Number(tp.hour)*60+Number(tp.minute)<840)return {status:"TOO_EARLY",tradeDate,localTime:tp.hour+":"+tp.minute};
  const prior=await env.DB.prepare("SELECT run_id FROM iran_source_runs WHERE trade_date=? AND status='SUCCESS' LIMIT 1").bind(tradeDate).first();
  if(prior)return {status:"ALREADY_COLLECTED",tradeDate};
  const headers={"user-agent":"iran-investment-intelligence-eod/1.2","accept":"application/json,text/plain,*/*","referer":"https://www.tsetmc.com/"};
  const sources=[
    {name:"tsetmc-cdn-eod-history",url:`https://cdn.tsetmc.com/api/ClosingPrice/GetInstrmentsHistoryInDay/${dateKey}`},
    {name:"tsetmc-cdn10-eod-history",url:`https://cdn10.tsetmc.com/api/ClosingPrice/GetInstrmentsHistoryInDay/${dateKey}`}
  ];
  let chosen=null;const diagnostics=[];
  for(const s of sources){try{
    const r=await fetch(s.url,{headers,signal:AbortSignal.timeout(18000)}),body=await r.text();let j=null;try{j=JSON.parse(body)}catch{}
    const h=Array.isArray(j?.closingPriceDailyHistoryWithInstDetails)?j.closingPriceDailyHistoryWithInstDetails:[];
    const valid=h.filter(x=>String(x?.insCode??"").length>=5&&Number(x?.pClosing??0)>0);
    diagnostics.push({source:s.name,httpStatus:r.status,received:h.length,valid:valid.length});
    if(r.ok&&valid.length>=25){chosen={source:s.name,rows:valid};break;}
  }catch(e){diagnostics.push({source:s.name,error:String(e?.name||e)})}}
  if(!chosen){
    const captured=Date.now();
    const note=JSON.stringify(diagnostics).slice(0,2000);
    await env.DB.prepare("INSERT INTO iran_source_runs(run_id,started_at_ms,trade_date,source,status,http_status,row_count,freshness_seconds,note) VALUES(?,?,?,?,?,?,?,?,?)")
      .bind("eod-"+tradeDate+"-"+captured,startedAt,tradeDate,"tsetmc-eod-mirrors","NO_DATA",null,0,null,note).run();
    return {status:"NO_DATA",tradeDate,diagnostics,elapsedMs:Date.now()-startedAt};
  }
  const n=v=>v===null||v===undefined||v===""||!Number.isFinite(Number(v))?null:Number(v);
  const rows=chosen.rows.map(x=>{const close=n(x.pClosing),prev=n(x.priceYesterday);return{
    ins:String(x.insCode),instrumentID:String(x.instrumentID??""),symbol:String(x.lVal18AFC??"").trim(),name:String(x.lVal30??x.lVal18AFC??"").trim(),
    close,last:n(x.pDrCotVal),open:n(x.priceFirst),high:n(x.priceMax),low:n(x.priceMin),prev,
    change:close!==null&&prev!==null&&close>1&&prev>1?(close/prev-1)*100:null,volume:n(x.qTotTran5J),value:n(x.qTotCap),trades:n(x.zTotTran),raw:JSON.stringify(x)
  }}).filter(x=>/^\d{5,24}$/.test(x.ins)&&x.symbol&&x.close>0);
  if(rows.length<25)throw new Error("Too few normalized rows: "+rows.length);
  const captured=Date.now(),source=chosen.source;
  const snap=`INSERT INTO iran_eod_snapshots(trade_date,captured_at_ms,source,ins_code,symbol,instrument_name,close_price,last_price,open_price,high_price,low_price,previous_close,change_pct,traded_volume,traded_value,trade_count,is_closed,raw_json)
    VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?) ON CONFLICT(trade_date,source,ins_code) DO UPDATE SET captured_at_ms=excluded.captured_at_ms,symbol=excluded.symbol,instrument_name=excluded.instrument_name,close_price=excluded.close_price,last_price=excluded.last_price,open_price=excluded.open_price,high_price=excluded.high_price,low_price=excluded.low_price,previous_close=excluded.previous_close,change_pct=excluded.change_pct,traded_volume=excluded.traded_volume,traded_value=excluded.traded_value,trade_count=excluded.trade_count,is_closed=excluded.is_closed,raw_json=excluded.raw_json`;
  const bar=`INSERT INTO iran_daily_bars(symbol,trade_date,open_price,high_price,low_price,close_price,traded_volume,traded_value,trade_count,source,captured_at_ms)
    VALUES(?,?,?,?,?,?,?,?,?,?,?) ON CONFLICT(symbol,trade_date,source) DO UPDATE SET open_price=excluded.open_price,high_price=excluded.high_price,low_price=excluded.low_price,close_price=excluded.close_price,traded_volume=excluded.traded_volume,traded_value=excluded.traded_value,trade_count=excluded.trade_count,captured_at_ms=excluded.captured_at_ms`;
  const stmts=[];
  for(const x of rows){stmts.push(env.DB.prepare(snap).bind(tradeDate,captured,source,x.ins,x.symbol,x.name,x.close,x.last,x.open,x.high,x.low,x.prev,x.change,x.volume,x.value,x.trades,0,x.raw));
    stmts.push(env.DB.prepare(bar).bind(x.symbol,tradeDate,x.open,x.high,x.low,x.close,x.volume,x.value,x.trades,source,captured));}
  for(let i=0;i<stmts.length;i+=80)await env.DB.batch(stmts.slice(i,i+80));
  const marketRows=rows.filter(x=>x.instrumentID.endsWith("0001")&&x.close>1&&x.prev>1&&(/^(IRO1|IRO3|IRO5|IRO7|IROT)/.test(x.instrumentID)||x.instrumentID.startsWith("IRT3")));
  const adv=marketRows.filter(x=>(x.change??0)>0).length,dec=marketRows.filter(x=>(x.change??0)<0).length,unch=marketRows.length-adv-dec,total=marketRows.reduce((s,x)=>s+(x.value||0),0);
  await env.DB.prepare(`INSERT INTO iran_market_daily_context(trade_date,captured_at_ms,source,total_symbols,valid_symbols,advancers,decliners,unchanged,total_traded_value,raw_json)
    VALUES(?,?,?,?,?,?,?,?,?,?) ON CONFLICT(trade_date,source) DO UPDATE SET captured_at_ms=excluded.captured_at_ms,total_symbols=excluded.total_symbols,valid_symbols=excluded.valid_symbols,advancers=excluded.advancers,decliners=excluded.decliners,unchanged=excluded.unchanged,total_traded_value=excluded.total_traded_value,raw_json=excluded.raw_json`)
    .bind(tradeDate,captured,source,marketRows.length,marketRows.length,adv,dec,unch,total,JSON.stringify({dateSource:"requested-date endpoint",universe:"common shares and fund units only; excludes derivatives and debt securities",rawRows:rows.length,diagnostics})).run();
  await env.DB.prepare("INSERT INTO iran_source_runs(run_id,started_at_ms,trade_date,source,status,http_status,row_count,freshness_seconds,note) VALUES(?,?,?,?,?,?,?,?,?)")
    .bind(`eod-${tradeDate}-${captured}`,startedAt,tradeDate,source,"SUCCESS",200,rows.length,0,"same-day TSETMC daily-history snapshot persisted").run();
  return {status:"SUCCESS",tradeDate,source,rowCount:rows.length,advancers:adv,decliners:dec,unchanged:unch,totalTradedValue:total,elapsedMs:Date.now()-startedAt,diagnostics};
}

export default {
  async scheduled(event,env,ctx){
    try {
      const result=await collect(env);
      console.log(JSON.stringify(result));
    } catch(error) {
      console.error("EOD_SCHEDULED_COLLECTION_FAILED",String(error?.message||error));
      throw error;
    }
  },
  async fetch(request,env){
    const u=new URL(request.url);
    if(u.pathname==="/health"&&request.method==="GET"){
      return json({ok:true,service:"iran-market-eod-collector",writeRouteProtected:true});
    }
    if(u.pathname==="/run"&&request.method==="POST"){
      const authorization=request.headers.get("authorization")||"";
      const match=authorization.match(/^Bearer ([A-Za-z0-9._-]+)$/);
      if(!match)return json({error:"UNAUTHORIZED"},401);
      if(!env.DB)return json({error:"COLLECTOR_STORE_UNAVAILABLE"},503);
      let tokenClaims;
      try {
        tokenClaims=await verifyGitHubOidc(match[1]);
      } catch {
        return json({error:"OIDC_REJECTED"},401);
      }
      try {
        await consumeOidcToken(env.DB,tokenClaims);
      } catch(error) {
        if(String(error?.message||"")==="OIDC_TOKEN_REPLAYED")return json({error:"OIDC_TOKEN_REPLAYED"},409);
        console.error("EOD_OIDC_REPLAY_GUARD_FAILED",String(error?.message||error));
        return json({error:"AUTHORIZATION_CHECK_FAILED"},503);
      }
      try {
        return json(await collect(env));
      } catch(error) {
        console.error("EOD_COLLECTION_FAILED",String(error?.message||error));
        return json({status:"FAILED",error:"COLLECTION_FAILED"},503);
      }
    }
    return new Response("Not found",{status:404});
  }
};