const vm=require('node:vm');const fs=require('node:fs');const assert=require('node:assert/strict');
const code=fs.readFileSync(require('node:path').resolve(__dirname,'../Static/app.js'),'utf8');
function testEnv(){
  let now=1000000,timerId=0;const timers=new Map(),recognitions=[],audios=[],requests=[],buttons=[];
  class El{
    constructor(tag){this.tag=tag;this.listeners={};this.style={setProperty(){}};this.dataset={};this.attrs={};this.children=[];this.value='';this.textContent='';if(tag==='button')buttons.push(this);}
    setAttribute(k,v){this.attrs[k]=v;}
    addEventListener(k,v){(this.listeners[k]??=[]).push(v);}
    fire(k){for(const f of this.listeners[k]??[])f({preventDefault(){}});}
    append(...x){for(const el of x){this.children.push(el);if(typeof el==='object')el.parentElement=this;}}
    after(el){this.afterEl=el;}
    replaceChildren(...x){this.children=[];this.append(...x);}
    getContext(){return null;}
  }
  const doc=new El('document'),els={};for(const k of ['#messages','#prompt','.orb-wrap','#mic','#statusline','.voice-hint','#chat-form','#clock'])els[k]=new El(k);
  doc.body=new El('body');doc.hidden=false;doc.querySelector=x=>els[x]||null;doc.createElement=t=>new El(t);doc.createTextNode=t=>({textContent:t});
  class SR{
    constructor(){recognitions.push(this);this.active=false;}
    start(){assert(!recognitions.some(r=>r!==this&&r.active),'two live recognizers');this.active=true;this.onstart?.();}
    stop(){this.active=false;this.onend?.();}
    abort(){this.active=false;this.onend?.();}
    say(text){assert(this.active);const result=[{transcript:text}];result.isFinal=true;this.onresult?.({resultIndex:0,results:[result]});}
    silence(){this.onerror?.({error:'no-speech'});this.stop();}
    deny(){this.onerror?.({error:'not-allowed'});this.stop();}
  }
  class Audio{
    constructor(){audios.push(this);this.paused=true;}
    async play(){this.paused=false;this.onplaying?.();}
    pause(){this.paused=true;}
    removeAttribute(){}
    load(){}
    end(){this.paused=true;this.onended?.();}
  }
  const window=new El('window');window.SpeechRecognition=SR;window.JarvisReminders={token:()=> 'TEST-TOKEN'};
  let waitChat=null;let hold=false;
  async function fetch(url,options){
    requests.push({url,body:JSON.parse(options.body)});
    if(url==='/api/chat'){
      if(hold)await new Promise(r=>waitChat=r);
      return {ok:true,json:async()=>({reply:'Ja, sir.',sources:[],citations:[],web_used:false})};
    }
    return {ok:true,blob:async()=>({type:'audio/wav'})};
  }
  class FakeDate extends Date{static now(){return now;}}
  const mockURL=URL;mockURL.createObjectURL=()=> 'blob:test';mockURL.revokeObjectURL=()=>{};
  const ctx=vm.createContext({window,document:doc,console,URL:mockURL,Audio,AbortController,Date:FakeDate,fetch,
    setTimeout:(f,ms)=>{const id=++timerId;timers.set(id,{f,at:now+ms});return id;},clearTimeout:id=>timers.delete(id),
    setInterval:()=>0,localStorage:{getItem:()=>null,setItem(){}}});
  vm.runInContext(code,ctx);
  const [wake,live]=buttons;
  const advance=ms=>{const target=now+ms;while(true){const next=[...timers].filter(([,v])=>v.at<=target).sort((a,b)=>a[1].at-b[1].at)[0];if(!next)break;timers.delete(next[0]);now=next[1].at;next[1].f();}now=target;};
  const active=()=>recognitions.find(r=>r.active);
  return {doc,els,wake,live,requests,audios,recognitions,advance,active,hold:()=>hold=true,release:()=>{hold=false;waitChat?.();}};
}
const flush=()=>new Promise(r=>setImmediate(r));
(async()=>{
  let t=testEnv();
  assert.equal(t.active(),undefined);assert.equal(t.doc.body.dataset.live,'false');
  t.live.fire('click');assert(t.active());assert.equal(t.doc.body.dataset.live,'true');
  t.active().say('Vad är klockan');await flush();assert.equal(t.requests.length,2);
  assert.equal(t.requests[0].body.reminder_token,'TEST-TOKEN');assert(!t.active());assert.equal(t.audios.length,1);
  t.audios[0].end();t.advance(600);assert(t.active(),'auto restart after reply');
  t.active().say('Och vad är vädret');await flush();assert.equal(t.requests.filter(r=>r.url==='/api/chat').length,2);
  assert.equal(t.requests[2].body.history.length,2);t.audios[1].end();t.advance(600);
  t.active().say('Avsluta samtalet');t.advance(1000);assert(!t.active());assert.equal(t.requests.length,4);assert.equal(t.doc.body.dataset.live,'false');
  console.log('PASS two consecutive turns, existing chat context, no recording during voice, local spoken stop');
  t=testEnv();t.live.fire('click');t.active().silence();t.advance(600);assert(t.active());t.advance(61000);assert(!t.active());assert.equal(t.doc.body.dataset.live,'false');
  console.log('PASS silence and bounded reactivation');
  t=testEnv();t.live.fire('click');t.hold();t.active().say('Hej igen');await flush();t.live.fire('click');t.release();await flush();t.advance(1000);assert.equal(t.requests.length,1);assert(!t.active());
  console.log('PASS stop while AI request is pending suppresses late speech');
  t=testEnv();t.live.fire('click');t.doc.hidden=true;t.doc.fire('visibilitychange');assert(!t.active());t.doc.hidden=false;t.advance(10000);assert(!t.active());
  console.log('PASS leave app and no auto-restart on return');
  t=testEnv();t.wake.fire('click');assert(t.active());t.active().say('Hej Jarvis starta samtal');assert(t.active());assert.equal(t.doc.body.dataset.live,'true');assert.equal(t.requests.length,0);
  t.active().deny();assert(!t.active());assert.equal(t.doc.body.dataset.live,'false');
  console.log('PASS wake command, permission error stops safely');
  t=testEnv();t.els['#mic'].fire('click');t.active().say('Svara normalt');await flush();t.audios[0].end();t.advance(1000);assert(!t.active());assert.equal(t.doc.body.dataset.live,'false');
  console.log('PASS regular microphone still single turn');
})().catch(e=>{console.error(e);process.exitCode=1;});
