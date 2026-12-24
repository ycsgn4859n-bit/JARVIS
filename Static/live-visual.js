(() => {
    'use strict';
    const core=document.querySelector('.core');
    if(!core || !window.JarvisCore) return;
    const mount=document.createElement('div');
    mount.className='live-neural';
    core.append(mount);
    const colors={idle:'#54ddff',connecting:'#86dcff',listening:'#65ffc3',thinking:'#f4be71',searching:'#b798ff',speaking:'#8bdfff',muted:'#90a0b1',error:'#ff7777'};
    const energies={idle:.075,connecting:.22,listening:.26,thinking:.38,searching:.46,speaking:.39,muted:.04,error:.26};
    function fallback(){mount.remove();delete core.dataset.neural;}
    function read(){
        const state=document.body.dataset.state;
        const hex=colors[state]||colors.idle;
        return {rgb:[1,3,5].map(i=>parseInt(hex.slice(i,i+2),16)/255),energy:energies[state]??.075};
    }
    try{if(window.JarvisCore.mount(mount,read,fallback))core.dataset.neural='true';else fallback();}
    catch(_){fallback();}
})();
