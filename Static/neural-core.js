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
const float PI=3.14159265;
mat2 rot(float a){float c=cos(a),s=sin(a);return mat2(c,-s,s,c);}
float hash(vec2 p){return fract(sin(dot(p,vec2(127.1,311.7)))*43758.5453);}
vec3 spectrum(float phase){
    vec3 pearl=vec3(.72,.93,1.);
    vec3 blue=mix(u_color,vec3(.12,.34,.95),.42);
    vec3 violet=mix(u_color,vec3(.43,.16,.92),.64);
    return mix(mix(blue,violet,.5+.5*sin(phase)),pearl,.12+.17*pow(.5+.5*cos(phase),4.));
}
float line(float x,float width){return exp(-abs(x)/width);}
vec3 silk(vec3 p,float t,float rear){
    // Twisted latitude contours in object space, not screen-space rings.
    p.xy=rot(-.43+u_tilt.x*.22)*p.xy;
    p.yz=rot(.36+u_tilt.y*.22)*p.yz;
    p.xz=rot(t*.18)*p.xz;
    float lon=atan(p.z,p.x);
    float wave=p.y+.17*sin(lon*2.+t*.62)+.08*sin(lon*3.-t*.46+p.y*5.);
    float warp=wave+.045*sin(lon*5.+p.y*9.+t*.38);
    float bands=warp*15.0;
    float phase=fract(bands);
    float distanceToLine=min(phase,1.-phase);
    float direction=.5+.5*sin(lon*3.+floor(bands)*.46+t*.85);
    float width=.038+.021*direction;
    float filament=line(distanceToLine,width);
    float fine=line(abs(distanceToLine-.115),.012)*.48;
    float bloom=line(distanceToLine,.14)*.32;
    float shimmer=pow(.5+.5*sin(lon*5.2-floor(bands)*.73-t*1.05),12.);
    float crossings=pow(.5+.5*cos(lon*9.+wave*11.-t*.35),20.)*filament;
    vec3 dye=spectrum(lon*1.6+wave*4.+t*.19);
    float fade=.34+.66*direction;
    vec3 c=dye*(filament*(.95+1.45*shimmer)+fine+bloom)*fade;
    c+=vec3(.75,.9,1.)*crossings*.70;
    return c*mix(1.,.28,rear)*(1.+u_energy*.85);
}
void main(){
    vec2 p=(gl_FragCoord.xy*2.-u_size)/min(u_size.x,u_size.y);
    p-=u_tilt*.035;
    float radius=.735+u_energy*.035;
    vec2 q=p/radius;
    float r=length(q), a=atan(q.y,q.x),t=u_time;
    float atmosphere=exp(-r*r*2.7)*.08+exp(-abs(r-1.)*16.)*.045;
    vec3 c=u_color*atmosphere;
    float alpha=atmosphere*2.;
    // Dark glass shell with luminous fabric suspended front and back.
    if(r<1.002){
        float z=sqrt(max(0.,1.-r*r));
        float rim=pow(1.-z,2.1);
        float mask=1.-smoothstep(.992,1.002,r);
        vec3 n=vec3(q,z);
        float illumination=.5+.5*dot(n,normalize(vec3(-.6,.68,.8)));
        vec3 inside=u_color*(.013+.018*illumination);
        inside+=silk(vec3(q,-z),t,1.);
        inside+=silk(n,t,0.);
        float caustic=exp(-pow((r-.978)*160.,2.))*(.2+.65*illumination);
        inside+=spectrum(a+t*.12)*rim*.16;
        inside+=vec3(.72,.91,1.)*caustic*.48;
        float core=exp(-r*r*8.5);
        // Faint, offset internal light rather than a solid centre dot.
        inside+=spectrum(t*.1)*core*.09;
        c=mix(c,inside,mask);
        alpha=max(alpha,.97*mask);
    }
    // A few spatially distinct, translucent equatorial light filaments.
    for(int i=0;i<3;i++){
        float f=float(i);
        vec2 e=rot(-.62+f*.66+sin(t*.19+f)*.08)*q;
        e.y/= .48+.10*f;
        float er=length(e), ea=atan(e.y,e.x);
        float path=1.11+.018*sin(ea*4.+t*.8+f);
        float dist=abs(er-path);
        float arc=pow(.5+.5*cos(ea-t*.35+f*2.4),3.);
        float occlusion= r<.99 ? smoothstep(-.15,.15,e.y)*.65 : 1.;
        float glint=pow(.5+.5*cos(ea-t*.5+f*2.1),32.);
        float light=(line(dist,.0035)*(.35+glint*1.65)+line(dist,.019)*.10)*arc*occlusion;
        c+=spectrum(ea+f)*light;
        alpha=max(alpha,light*.88);
    }
    // Fine drifting grains around the edge.
    float sector=floor((a+PI)*36.);
    float seed=hash(vec2(sector,17.));
    float phase=fract((a+PI)*36.);
    float starR=1.05+seed*.29+.026*sin(t*.4+seed*21.);
    float grain=exp(-pow((r-starR)*220.,2.)-pow((phase-.5)*8.,2.))*step(.82,seed);
    c+=vec3(.62,.85,1.)*grain*.65;
    alpha=max(alpha,grain*.8);
    c=1.-exp(-c*1.62);
    alpha=max(alpha,max(c.r,max(c.g,c.b)));
    gl_FragColor=vec4(c,clamp(alpha,0.,1.));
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

