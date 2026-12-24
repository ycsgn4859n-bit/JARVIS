/* Original, GPU-rendered holographic energy core.
   No downloads, camera or extra permissions; the existing canvas is the fallback. */
(() => {
    'use strict';
    const VERT = `
attribute vec2 a_position;
void main(){gl_Position=vec4(a_position,0.0,1.0);}
`;
    const FRAG = `
precision highp float;
uniform vec2 u_size;
uniform float u_time;
uniform float u_energy;
uniform vec3 u_color;
uniform vec2 u_tilt;
const float PI=3.14159265359;
mat2 rot(float a){float s=sin(a),c=cos(a);return mat2(c,-s,s,c);}
float hash(vec2 p){return fract(sin(dot(p,vec2(127.1,311.7)))*43758.5453);}
float ribbon(float x,float w){return exp(-abs(sin(x))*w);}
float field(vec3 p){
    return sin(p.x*4.9+cos(p.y*4.2+p.z*2.7))+
           sin(p.y*5.7+cos(p.z*4.5-p.x*2.2))+
           sin(p.z*4.8+cos(p.x*3.4+p.y*2.5));
}
vec3 surface(vec3 p,float time,float back){
    p.xz=rot(time*.23)*p.xz;
    p.yz=rot(.29+sin(time*.2)*.11+u_tilt.y*.24)*p.yz;
    p.xy=rot(-.32+u_tilt.x*.19)*p.xy;
    vec3 n=p;
    float f=field(p*1.25+vec3(time*.07,0.,0.));
    float flow=field(p*3.3+vec3(f*.29,-time*.09,time*.06));
    float lanes=field(p*5.6+vec3(flow*.12,f*.2,0.));
    // Coherent curved plasma veins, small crossing fibers and luminous junctions.
    float veins=ribbon(f*2.1+flow*.37,7.0);
    float threads=ribbon(flow*2.0+lanes*.21,11.);
    float fine=ribbon(lanes*1.45+f*.23,18.);
    float nodes=pow(max(0.,veins*threads),1.6);
    float haze=.5+.5*sin(f*1.15+flow*.3);
    float rim=pow(1.-abs(n.z),2.4);
    vec3 cold=u_color*vec3(.20,.56,.79);
    vec3 tint=mix(cold,u_color,.36+.64*haze);
    vec3 c=tint*(.015+.075*haze+.27*veins+.13*threads+.048*fine);
    c+=mix(u_color,vec3(.91,.99,1.),.6)*nodes*.83;
    c+=u_color*rim*.13;
    return c*mix(1.,.23,back)*(1.+u_energy*.8);
}
void main(){
    vec2 p=(gl_FragCoord.xy*2.-u_size)/min(u_size.x,u_size.y);
    p-=u_tilt*.035;
    float radius=.704+u_energy*.048;
    vec2 q=p/radius;
    float r=length(q), a=atan(q.y,q.x);
    float t=u_time;
    vec3 color=vec3(0.);
    float coverage=0.;
    // Exterior atmospheric scatter and a delicate electric corona.
    float outer=max(r-1.,0.);
    float corona=exp(-outer*18.)*(.44+.30*sin(a*13.+t*.8)+.18*sin(a*31.-t*1.1));
    float air=exp(-r*r*2.2)*.065+exp(-abs(r-1.)*39.)*.08;
    color+=u_color*(air+max(corona,0.)*.055*step(1.,r));
    coverage=max(coverage,clamp(air*3.+max(corona,0.)*.13*step(1.,r),0.,1.));

    if(r<1.005){
        float z=sqrt(max(0.,1.-r*r));
        vec3 n=vec3(q,z);
        float mask=1.-smoothstep(.995,1.005,r);
        float l=max(0.,dot(n,normalize(vec3(-.5,.75,.9))));
        float glass=pow(1.-z,2.1);
        vec3 inside=vec3(.004,.012,.024)+u_color*(.018+.048*l);
        inside+=surface(vec3(q,-z),t,1.);
        inside+=surface(n,t,0.);
        // Several layers of warped electromagnetic lines floating in the interior.
        float waves=field(vec3(q*1.48,z*.42)+vec3(t*.06,-t*.04,0.));
        float folds=field(vec3(q*3.4,z*.68)+vec3(waves*.16,0.,t*.032));
        float web=ribbon(waves*2.8+folds*.34,5.5);
        float nucleus=exp(-r*r*7.7);
        float flare=exp(-r*r*44.);
        float stream=nucleus*(.10+.47*web)*(.8+.2*sin(t*1.9+r*15.));
        inside+=u_color*(stream+.38*nucleus+.55*flare)*(1.+u_energy*.8);
        inside+=vec3(.77,.94,1.)*flare*.72;
        // Fresnel highlight and a sharp, refractive shell.
        inside+=u_color*glass*(.17+.18*l);
        inside+=mix(u_color,vec3(.85,.96,1.),.55)*exp(-abs(r-.977)*145.)*(.23+.40*l);
        inside+=vec3(.70,.91,1.)*exp(-abs(r-.94)*155.)*.09*l;
        color=mix(color,inside,mask);
        coverage=max(coverage,mask*.97);
    }

    // Orbiting signal grains; no random flashes and no fake statistics.
    float sector=floor((a+PI)*39.);
    float seed=hash(vec2(sector,17.));
    float phase=fract((a+PI)*39.);
    float starR=1.09+seed*.25+.016*sin(t*.4+seed*21.);
    float grain=exp(-pow((r-starR)*230.,2.)-pow((phase-.5)*8.,2.))*step(.74,seed);
    color+=mix(u_color,vec3(.82,.96,1.),.55)*grain*.72;
    coverage=max(coverage,grain*.82);
    // Filmic tone map, preserving highlight detail on OLED displays.
    color=1.-exp(-color*1.8);
    float alpha=max(coverage,max(color.r,max(color.g,color.b)));
    gl_FragColor=vec4(color,clamp(alpha,0.,1.));
}
`;
    function mount(wrap,read,onFallback) {
        const c=document.createElement('canvas');
        if(!c.getContext) return false;
        let gl;
        try { gl=c.getContext('webgl',{alpha:true,antialias:false,premultipliedAlpha:true,depth:false,stencil:false,preserveDrawingBuffer:false,powerPreference:'high-performance'}); } catch (_) { return false; }
        if(!gl || !gl.createShader) return false;
        const shaders=[];
        function compile(type,src) {
            const shader=gl.createShader(type);
            shaders.push(shader);
            gl.shaderSource(shader,src);gl.compileShader(shader);
            if(!gl.getShaderParameter(shader,gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(shader)||'Shader compilation failed');
            return shader;
        }
        let program,buffer;
        try {
            program=gl.createProgram();
            gl.attachShader(program,compile(gl.VERTEX_SHADER,VERT));
            gl.attachShader(program,compile(gl.FRAGMENT_SHADER,FRAG));
            gl.linkProgram(program);
            if(!gl.getProgramParameter(program,gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(program)||'Shader link failed');
            gl.useProgram(program);
            buffer=gl.createBuffer();gl.bindBuffer(gl.ARRAY_BUFFER,buffer);
            gl.bufferData(gl.ARRAY_BUFFER,new Float32Array([-1,-1,1,-1,-1,1,1,1]),gl.STATIC_DRAW);
            const pos=gl.getAttribLocation(program,'a_position');
            gl.enableVertexAttribArray(pos);gl.vertexAttribPointer(pos,2,gl.FLOAT,false,0,0);
        } catch(e) {
            console.warn('JARVIS GPU:',e.message);
            if(program)gl.deleteProgram(program);
            for(const shader of shaders)gl.deleteShader(shader);
            return false;
        }
        for(const shader of shaders)gl.deleteShader(shader);
        const uniforms={};
        for(const name of ['size','time','energy','color','tilt']) uniforms[name]=gl.getUniformLocation(program,'u_'+name);
        c.setAttribute('aria-hidden','true');
        c.style.cssText='width:100%;height:100%;display:block;pointer-events:none';
        wrap.replaceChildren(c);
        wrap.dataset.renderer='gpu';
        let w=0,h=0,last=0,elapsed=0,frame=0,alive=true,observer=null;
        let energy=.08,tint=[.33,.87,1],targetTilt=[0,0],tilt=[0,0];
        let lastMode='';
        const reduced=window.matchMedia?.('(prefers-reduced-motion: reduce)').matches||false;
        // Limit pixel workload independently from the phone's Retina scale.
        const mobile=window.innerWidth<=820;
        let scale=mobile?1.8:1.75;
        let budget=mobile?750:980;
        let slow=0;
        function resize(){
            if(!alive)return;
            const rect=wrap.getBoundingClientRect();
            if(!rect.width||!rect.height){w=0;h=0;return;}
            const d=Math.min(window.devicePixelRatio||1,scale,budget/Math.max(rect.width,rect.height));
            w=Math.max(1,Math.round(rect.width*d));h=Math.max(1,Math.round(rect.height*d));
            if(c.width!==w||c.height!==h){c.width=w;c.height=h;gl.viewport(0,0,w,h);}
        }
        function pointer(e){
            if(reduced)return;
            const rect=wrap.getBoundingClientRect();
            targetTilt=[Math.max(-1,Math.min(1,(e.clientX-rect.left)/rect.width*2-1)),Math.max(-1,Math.min(1,1-(e.clientY-rect.top)/rect.height*2))];
        }
        function leave(){targetTilt=[0,0];}
        function cleanup(){
            alive=false;cancelAnimationFrame(frame);observer?.disconnect();
            window.removeEventListener('resize',resize);
            wrap.removeEventListener('pointermove',pointer);wrap.removeEventListener('pointerleave',leave);
            wrap.removeEventListener('pointerup',leave);wrap.removeEventListener('pointercancel',leave);
        }
        c.addEventListener('webglcontextlost',e=>{
            e.preventDefault();cleanup();
            delete wrap.dataset.renderer;
            onFallback();
        },{once:true});
        window.addEventListener('resize',resize);
        if('ResizeObserver'in window){observer=new ResizeObserver(resize);observer.observe(wrap);}
        wrap.addEventListener('pointermove',pointer,{passive:true});
        wrap.addEventListener('pointerleave',leave,{passive:true});
        wrap.addEventListener('pointerup',leave,{passive:true});
        wrap.addEventListener('pointercancel',leave,{passive:true});
        resize();
        function draw(ts){
            if(!alive)return;
            frame=requestAnimationFrame(draw);
            if(document.hidden||!w||!h){last=0;return;}
            const mode=document.body.dataset.state||'idle';
            const gap=reduced?150:mode==='idle'?32:16;
            if(last&&ts-last<gap-1&&mode===lastMode)return;
            const delta=last?ts-last:gap;
            last=ts;lastMode=mode;
            if(!reduced)elapsed+=Math.min(.065,delta/1000)*(mode==='thinking'||mode==='searching'?1.65:1);
            // Adapt quality down after sustained slow rendering, rather than drain power.
            if(!reduced&&delta>(mode==='idle'?80:48))slow++;else slow=Math.max(0,slow-1);
            if(slow>45&&budget>480){budget=Math.floor(budget*.85);slow=0;resize();}
            const state=read();
            energy+=(state.energy-energy)*.17;
            const rgb=state.rgb;
            tint=tint.map((v,i)=>v+(rgb[i]-v)*.19);
            tilt=tilt.map((v,i)=>v+(targetTilt[i]-v)*.08);
            gl.uniform2f(uniforms.size,w,h);
            gl.uniform1f(uniforms.time,elapsed);
            gl.uniform1f(uniforms.energy,energy);
            gl.uniform3f(uniforms.color,...tint);
            gl.uniform2f(uniforms.tilt,...tilt);
            gl.drawArrays(gl.TRIANGLE_STRIP,0,4);
        }
        frame=requestAnimationFrame(draw);
        return true;
    }
    window.JarvisCore={mount};
})();
