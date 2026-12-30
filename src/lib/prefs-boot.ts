/** Shared by the server layout; keep the storage key in sync with PREFS_KEY in preferences-provider. */
/**
 * Inline script for <head>: applies saved style/accent/size/effects before first paint, so a non-default theme never flashes.
 * Static string, no user input.
 */
// The first statement defines `__name`: the Cloudflare build (esbuild keepNames) inserts calls to it into inline
// scripts that libraries create from a function's source (next-themes), which otherwise throw before paint.
export const PREFS_BOOT_SCRIPT = `window.__name=window.__name||function(f){return f};try{var p=JSON.parse(localStorage.getItem("ozran.prefs")||"{}"),d=document.documentElement.dataset;if(!localStorage.getItem("ozran.glass")){if(p.style==="luxury"){p.style="glass";localStorage.setItem("ozran.prefs",JSON.stringify(p))}localStorage.setItem("ozran.glass","1")}if(!localStorage.getItem("ozran.quantum")){if(p.style==="glass"){p.style="quantum";localStorage.setItem("ozran.prefs",JSON.stringify(p))}localStorage.setItem("ozran.quantum","1")}if(!p.style&&p.accent==="gold")p.accent="auto";d.style=p.style||"quantum";d.accent=p.accent||"auto";d.fontScale=p.fontScale||"md";d.density=p.density||"comfortable";d.motion=p.motion||(p.reduceMotion?"off":"full");d.reduceMotion=String(d.motion==="off");d.hideBalances=String(!!p.hideBalances);d.fx=p.fx===false?"off":"on";d.tilt=p.tilt3d===false?"off":"on";d.forceMotion=p.fxForceMotion===true?"on":"off";d.signed=localStorage.getItem("ozran.signedIn")?"yes":"no";var n=localStorage.getItem("ozran.network");if(n==="devnet"||n==="mainnet")d.net=n}catch(e){}`;
