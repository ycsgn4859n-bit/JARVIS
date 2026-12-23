import { timingSafeEqual } from 'node:crypto';
const zone = 'Europe/Stockholm';
const localDate = (date: Date) => new Intl.DateTimeFormat('sv-SE', { timeZone: zone, year:'numeric', month:'2-digit', day:'2-digit' }).format(date);
const clock = (date: Date) => new Intl.DateTimeFormat('sv-SE', { timeZone: zone, hour:'2-digit', minute:'2-digit', hourCycle:'h23' }).format(date);
function headers() {
  const key = JSON.parse(Deno.env.get('SUPABASE_SECRET_KEYS') || '{}').default || Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');
  if (!key) throw Error('DB configuration missing');
  const h: Record<string,string> = { apikey:key, 'Content-Type':'application/json', Prefer:'return=representation' };
  if (!key.startsWith('sb_secret_')) h.Authorization = 'Bearer ' + key;
  return h;
}
async function db(path: string, method='GET', payload?: unknown) {
  const r = await fetch(Deno.env.get('SUPABASE_URL') + '/rest/v1/' + path,{method,headers:headers(),body:payload===undefined?undefined:JSON.stringify(payload),signal:AbortSignal.timeout(10000)});
  if(!r.ok) throw Error('DB status '+r.status);
  const raw=await r.text(); return raw?JSON.parse(raw):null;
}
async function fetchPublic(url: string) {
  const r=await fetch(url,{headers:{'Accept':'application/json, application/rss+xml, application/xml, text/xml;q=0.9'},signal:AbortSignal.timeout(8000)});
  if(!r.ok)throw Error('Source status '+r.status);
  return r;
}
function description(code: number) {
  if(code===0)return 'klart'; if(code<=2)return 'växlande molnighet'; if(code===3)return 'mulet';
  if(code===45||code===48)return 'dimma'; if(code>=51&&code<=57)return 'duggregn';
  if(code>=61&&code<=67)return 'regn'; if(code>=71&&code<=77)return 'snö';
  if(code>=80&&code<=82)return 'regnskurar'; if(code===85||code===86)return 'snöbyar'; if(code>=95)return 'åska'; return 'varierande väder';
}
async function weather(city: string, day: string) {
  const geoURL='https://geocoding-api.open-meteo.com/v1/search?'+new URLSearchParams({name:city,count:'10',language:'sv',countryCode:'SE'});
  const geodata=await (await fetchPublic(geoURL)).json();
  const geos=geodata.results||[];
  const geo=geos.find((g:{name:string})=>g.name.toLocaleLowerCase('sv-SE')===city.toLocaleLowerCase('sv-SE'));
  if(!geo||!Number.isFinite(geo.latitude)||!Number.isFinite(geo.longitude))throw Error('Unknown city');
  const forecast='https://api.open-meteo.com/v1/forecast?'+new URLSearchParams({latitude:String(geo.latitude),longitude:String(geo.longitude),daily:'temperature_2m_min,temperature_2m_max,weather_code,precipitation_probability_max',timezone:zone,start_date:day,end_date:day});
  const w=(await (await fetchPublic(forecast)).json()).daily;
  const i=w?.time?.indexOf(day); if(i===undefined||i<0)throw Error('No forecast');
  const min=w.temperature_2m_min[i],max=w.temperature_2m_max[i],code=w.weather_code[i],prob=w.precipitation_probability_max[i];
  if(![min,max,code].every(Number.isFinite))throw Error('Incomplete forecast');
  const text=`${geo.name}: ${Math.round(min)} till ${Math.round(max)} °C, ${description(code)}${Number.isFinite(prob)?`, ${Math.round(prob)} % högsta nederbördssannolikhet`:''}.`;
  return {text,source:{title:'Open-Meteo – väderprognos',url:'https://open-meteo.com/'}};
}
const xmlText=(v:string)=>v.replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g,'$1').replace(/<[^>]+>/g,'').replace(/&#(x[0-9a-f]+|\d+);/gi,(_,n)=>{const a=n[0].toLowerCase()==='x'?parseInt(n.slice(1),16):Number(n);return a>0&&a<=0x10ffff?String.fromCodePoint(a):''}).replace(/&(?:amp|lt|gt|quot|apos|nbsp);/g,x=>({'&amp;':'&','&lt;':'<','&gt;':'>','&quot;':'"','&apos;':"'",'&nbsp;':' '}[x]||'')).replace(/\s+/g,' ').trim();
function tag(item:string,name:string){return xmlText(item.match(new RegExp('<'+name+'(?:\\s[^>]*)?>([\\s\\S]*?)</'+name+'>','i'))?.[1]||'');}
async function news() {
  const xml=await (await fetchPublic('https://www.svt.se/rss.xml')).text();
  if(xml.length>3000000)throw Error('Feed too large');
  const items=Array.from(xml.matchAll(/<item(?:\s[^>]*)?>[\s\S]*?<\/item>/gi),m=>m[0]);
  const now=Date.now(), seen=new Set<string>(); const result:{title:string,url:string}[]=[];
  for(const item of items){
    const title=tag(item,'title').slice(0,180), url=tag(item,'link'), pub=Date.parse(tag(item,'pubDate'));
    let good=false;try{const u=new URL(url);good=u.protocol==='https:'&&(u.hostname==='www.svt.se'||u.hostname==='svt.se');}catch{}
    if(!good||!title||seen.has(url)||!Number.isFinite(pub)||pub>now+5*60000||now-pub>48*3600000)continue;
    seen.add(url);result.push({title,url});if(result.length===3)break;
  }
  if(!result.length)throw Error('No recent headlines');
  return result;
}
async function build(setting:{city:string,next_at:string},dry:boolean) {
  const day=localDate(new Date(setting.next_at));
  const [w,n]=await Promise.allSettled([weather(setting.city,day),news()]);
  const wText=w.status==='fulfilled'?w.value.text:'Väderprognosen är tillfälligt otillgänglig.';
  const headlines=n.status==='fulfilled'?n.value:[];
  if(dry)return {weather_ok:w.status==='fulfilled',news_ok:n.status==='fulfilled',headlines:headlines.length};
  // Fetch only reminder metadata; private data is never sent to news/weather providers.
  // Both near-day UTC boundaries are included, then filter by Stockholm date (DST-safe).
  const start=new Date(day+'T00:00:00Z');const lower=new Date(start.getTime()-4*3600000),upper=new Date(start.getTime()+28*3600000);
  const query=new URLSearchParams({select:'id,body,due_at,status',kind:'eq.reminder',status:'in.(pending,sending,sent,failed)',and:`(due_at.gte.${lower.toISOString()},due_at.lt.${upper.toISOString()})`,order:'due_at.asc',limit:'100'});
  let reminders: {body:string,due_at:string,status:string}[]=[];let remindersOk=true;
  try {reminders=(await db('jarvis_reminders?'+query)||[]).filter((r:{due_at:string})=>localDate(new Date(r.due_at))===day);}catch{remindersOk=false;}
  const lines=reminders.slice(0,15).map(r=>`• ${clock(new Date(r.due_at))}: ${r.body.slice(0,200)}${r.status==='failed'?' (leveransfel)':''}`);
  const reminderText=!remindersOk?'Påminnelselistan är tillfälligt otillgänglig.':!reminders.length?'Inga påminnelser idag.':`${reminders.length} påminnelser idag.\n${lines.join('\n')}${reminders.length>15?'\nVisa dina påminnelser för hela listan.':''}`;
  const newsText=headlines.length?headlines.map((h,i)=>`${i+1}. ${h.title}`).join('\n'):'Nyhetsflödet är tillfälligt otillgängligt.';
  const body=`God morgon, Anton.\n\nVÄDER • ${wText}\n\nDAGENS PÅMINNELSER\n${reminderText}\n\nNYHETER • SVT\n${newsText}\n\nHa en bra dag, sir.`;
  const summary=`God morgon, Anton! ${wText} ${remindersOk?reminders.length+' påminnelser idag.':'Påminnelselistan inte tillgänglig.'} ${headlines.length?'SVT: '+headlines[0].title.slice(0,85)+'.':''} Öppna JARVIS och säg ”visa morgonrapporten”.`.slice(0,400);
  const sources=[...(w.status==='fulfilled'?[w.value.source]:[]),...headlines.map(h=>({title:'SVT: '+h.title,url:h.url}))];
  return {body,summary,sources,weather_ok:w.status==='fulfilled',news_ok:n.status==='fulfilled'};
}
export default {async fetch(req:Request){
  if(req.method!=='POST')return new Response('Method not allowed',{status:405});
  const auth=req.headers.get('x-jarvis-worker')||''; if(auth.length!==64)return new Response('Unauthorized',{status:401});
  try{
    const [cfg]=await db('jarvis_push_config?id=eq.1&select=worker_secret');
    const enc=new TextEncoder(); if(!cfg||!timingSafeEqual(enc.encode(auth),enc.encode(cfg.worker_secret)))return new Response('Unauthorized',{status:401});
    const payload=await req.json().catch(()=>({}));
    if(payload.test===true){const [s]=await db('jarvis_morning_settings?id=eq.1&select=city,next_at');return Response.json(await build(s,true));}
    const [s]=await db('rpc/jarvis_claim_morning','POST',{}); if(!s)return Response.json({ok:true,queued:false});
    const report=await build(s,false) as {body:string,summary:string,sources:unknown,weather_ok:boolean,news_ok:boolean};
    const saved=await db('rpc/jarvis_complete_morning','POST',{p_lease:s.lease_token,p_body:report.body,p_sources:report.sources,p_summary:report.summary});
    return Response.json({ok:true,queued:saved===true,weather_ok:report.weather_ok,news_ok:report.news_ok});
  }catch(e){console.error('JARVIS morning:',e instanceof Error?e.name:'error');return Response.json({ok:false},{status:500});}
}};
