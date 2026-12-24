const fs=require('node:fs'),vm=require('node:vm'),assert=require('node:assert/strict');
const code=fs.readFileSync(require('node:path').resolve(__dirname,'../Static/voice-stream.js'),'utf8');
const encoder=new TextEncoder();
const pcm=(values)=>{let b=Buffer.alloc(values.length*2);values.forEach((v,i)=>b.writeInt16LE(v,i*2));return b.toString('base64')};
const tick=()=>new Promise(r=>setImmediate(r));
function env(){
 let sender;const stream=new ReadableStream({start(c){sender=c;}});
 const ctx={currentTime:0,createBuffer(ch,n,sr){assert.equal(ch,1);assert.equal(sr,24000);let samples=new Float32Array(n);return{duration:n/sr,getChannelData:()=>samples,samples};},createBufferSource(){let s={connect(){},disconnect(){},stop(){this.stopped=true;},start(at){this.at=at;nodes.push(this);}};return s;}};
 const nodes=[];let starts=0;const window={};
 vm.runInNewContext(code,{window,TextDecoder,Uint8Array,DataView,atob,DOMException,setTimeout,clearTimeout,fetch:async()=>({ok:true,headers:new Headers({'content-type':'application/x-ndjson'}),body:stream})});
 const player=window.JarvisVoiceStream.create(ctx,{},()=>starts++);
 return {ctx,nodes,player,starts:()=>starts,feed:s=>sender.enqueue(encoder.encode(s)),close:()=>sender.close()};
}
(async()=>{
 let t=env(),c=new AbortController(),finished=false;const p=t.player.play('Prov',c.signal).then(()=>finished=true);
 const a=JSON.stringify({audio:pcm(Array(4800).fill(-16384))})+'\n';
 t.feed(a.slice(0,49));await tick();assert.equal(t.nodes.length,0);
 t.feed(a.slice(49));await tick();assert.equal(t.nodes.length,1);assert.equal(t.starts(),1);assert(!finished);
 assert.equal(t.nodes[0].buffer.samples[0],-.5);
 t.feed(JSON.stringify({audio:pcm(Array(2400).fill(16384))})+'\n'+JSON.stringify({done:true})+'\n');await tick();assert.equal(t.nodes.length,2);
 assert(Math.abs(t.nodes[1].at-(t.nodes[0].at+.2))<1e-8);assert(!finished);
 t.nodes[0].onended();await tick();assert(!finished);t.nodes[1].onended();await p;assert(finished);
 console.log('PASS playback begins before completion, split frames, PCM ordering, final playback wait');
 t=env();c=new AbortController();let err=t.player.play('Prov',c.signal).catch(e=>e);t.feed(a);await tick();c.abort();assert((await err) instanceof Error || (await err).name==='AbortError');assert(t.nodes[0].stopped);
 console.log('PASS immediate cancellation stops queued audio');
 t=env();c=new AbortController();err=t.player.play('Prov',c.signal).catch(e=>e);t.feed(a);await tick();t.close();assert(await err);assert(t.player.started&&!t.player.playing);
 console.log('PASS truncated stream does not masquerade as success');
})().catch(e=>{console.error(e);process.exitCode=1;});
