import { timingSafeEqual } from 'node:crypto';

type Risk = { kind: 'ice'|'snow'|'wind'; text: string };
const zone='Europe/Stockholm';
const time=(unix:number)=>new Intl.DateTimeFormat('sv-SE',{timeZone:zone,hour:'2-digit',minute:'2-digit',hourCycle:'h23'}).format(new Date(unix*1000));
function dbHeaders() {
  const key=JSON.parse(Deno.env.get('SUPABASE_SECRET_KEYS')||'{}').default||Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');
  if(!key)throw Error('Missing DB configuration');
  const h:Record<string,string>={apikey:key,'Content-Type':'application/json',Prefer:'return=representation'};
  if(!key.startsWith('sb_secret_')) h.Authorization='Bearer '+key;
  return h;
}
async function db(path:string,method='GET',payload?:unknown) {
  const r=await fetch(Deno.env.get('SUPABASE_URL')+'/rest/v1/'+path,{method,headers:dbHeaders(),body:payload===undefined?undefined:JSON.stringify(payload),signal:AbortSignal.timeout(10000)});
  if(!r.ok)throw Error('Database status '+r.status);
  const raw=await r.text();return raw?JSON.parse(raw):null;
}
async function publicJSON(url:string) {
  const r=await fetch(url,{headers:{Accept:'application/json'},signal:AbortSignal.timeout(8000)});
  if(!r.ok) throw Error('Forecast status '+r.status);
  return await r.json();
}
type Hourly = { time:number[]; temperature_2m:number[]; precipitation:number[]; snowfall:number[]; wind_gusts_10m:number[]; weather_code:number[] };
export function forecastRisks(h:Hourly,city:string,now:number):Risk[] {
  const indexes=h.time.map((t,i)=>({t,i})).filter(({t})=>Number.isFinite(t)&&t>=now&&t<=now+6*3600);
  if(!indexes.length) throw Error('No current forecast');
  const risks:Risk[]=[];
  const ice=indexes.find(({i})=>{
    const temp=h.temperature_2m[i], wet=h.precipitation[i], code=h.weather_code[i];
    return [56,57,66,67].includes(code)||(Number.isFinite(temp)&&temp>=-2&&temp<=2&&Number.isFinite(wet)&&wet>=0.1);
  });
  if(ice) risks.push({kind:'ice',text:'Väderläge, sir. Prognosen för '+city+' visar nederbörd nära fryspunkten eller underkyld nederbörd omkring kl. '+time(ice.t)+'. Risk för halka. Källa: Open-Meteo.'});
  const snow=indexes.reduce((sum,{i})=>sum+(Number.isFinite(h.snowfall[i])?Math.max(0,h.snowfall[i]):0),0);
  if(snow>=3) risks.push({kind:'snow',text:'Väderläge, sir. Prognosen för '+city+' visar cirka '+Math.round(snow)+' cm snö under kommande sex timmar. Källa: Open-Meteo.'});
  const gusts=indexes.map(({i,t})=>({value:h.wind_gusts_10m[i],t})).filter(x=>Number.isFinite(x.value)).sort((a,b)=>b.value-a.value);
  if(gusts[0]?.value>=20) risks.push({kind:'wind',text:'Väderläge, sir. Prognosen för '+city+' visar vindbyar upp till '+Math.round(gusts[0].value)+' m/s omkring kl. '+time(gusts[0].t)+'. Källa: Open-Meteo.'});
  return risks;
}
async function weather(city:string) {
  const geo=await publicJSON('https://geocoding-api.open-meteo.com/v1/search?'+new URLSearchParams({name:city,count:'10',language:'sv',countryCode:'SE'}));
  const place=(geo.results||[]).find((g:{name:string})=>g.name.toLocaleLowerCase('sv-SE')===city.toLocaleLowerCase('sv-SE'));
  if(!place||!Number.isFinite(place.latitude)||!Number.isFinite(place.longitude))throw Error('Unknown city');
  const data=await publicJSON('https://api.open-meteo.com/v1/forecast?'+new URLSearchParams({latitude:String(place.latitude),longitude:String(place.longitude),hourly:'temperature_2m,precipitation,snowfall,wind_gusts_10m,weather_code',wind_speed_unit:'ms',timeformat:'unixtime',timezone:'GMT',forecast_days:'2'}));
  const h=data.hourly;
  if(!h||!['time','temperature_2m','precipitation','snowfall','wind_gusts_10m','weather_code'].every(k=>Array.isArray(h[k])))throw Error('Incomplete forecast');
  return forecastRisks(h,place.name,Math.floor(Date.now()/1000));
}
export default {async fetch(req:Request) {
  if(req.method!=='POST')return new Response('Method not allowed',{status:405});
  const auth=req.headers.get('x-jarvis-worker')||'';
  if(auth.length!==64)return new Response('Unauthorized',{status:401});
  try {
    const [cfg]=await db('jarvis_push_config?id=eq.1&select=worker_secret');
    const enc=new TextEncoder(),x=enc.encode(auth),y=enc.encode(cfg?.worker_secret||'');
    if(x.length!==y.length||!timingSafeEqual(x,y))return new Response('Unauthorized',{status:401});
    const body=await req.json().catch(()=>({}));
    const dry=body.test===true;
    const [settings]=await db('jarvis_proactive_settings?id=eq.1&select=enabled,weather_alerts');
    if(!dry&&(!settings?.enabled||!settings.weather_alerts||!await db('rpc/jarvis_proactive_window','POST',{})))return Response.json({ok:true,queued:0});
    const [morning]=await db('jarvis_morning_settings?id=eq.1&select=city');
    if(!morning?.city)throw Error('No city');
    const risks=await weather(morning.city);
    if(dry)return Response.json({ok:true,forecast_ok:true,risks:risks.map(r=>r.kind),queued:0});
    let queued=0;
    for(const risk of risks) if(await db('rpc/jarvis_queue_proactive_weather','POST',{p_risk:risk.kind,p_city:morning.city,p_body:risk.text})===true)queued++;
    return Response.json({ok:true,forecast_ok:true,queued});
  }catch(e){console.error('JARVIS proactive:',e instanceof Error?e.name:'error');return Response.json({ok:false},{status:500});}
}};
