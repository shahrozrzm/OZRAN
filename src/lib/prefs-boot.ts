/** Shared by the server layout; keep the storage key in sync with PREFS_KEY in preferences-provider. */
/**
 * Inline script for <head>: applies saved style/accent/size before first paint, so a non-default theme never flashes.
 * Static string, no user input.
 */
// The first statement defines `__name`: the Cloudflare build (esbuild keepNames) inserts calls to it into inline
// scripts that libraries create from a function's source (next-themes), which otherwise throw before paint.
export const PREFS_BOOT_SCRIPT = `window.__name=window.__name||function(f){return f};try{var p=JSON.parse(localStorage.getItem("ozran.prefs")||"{}"),d=document.documentElement.dataset;if(!localStorage.getItem("ozran.glass")){if(p.style==="luxury"){p.style="glass";localStorage.setItem("ozran.prefs",JSON.stringify(p))}localStorage.setItem("ozran.glass","1")}if(!p.style&&p.accent==="gold")p.accent="auto";d.style=p.style||"glass";d.accent=p.accent||"auto";d.fontScale=p.fontScale||"md";d.density=p.density||"comfortable";d.motion=p.motion||(p.reduceMotion?"off":"full");d.reduceMotion=String(d.motion==="off");d.hideBalances=String(!!p.hideBalances)}catch(e){}`;

/**
 * Trusted Types "default" policy (docs/CSP_PLAN.md). Next.js loads code chunks by assigning `script.src`, which a
 * Trusted Types policy must approve. This policy approves script URLs on this site's own origin only; anything else is
 * rejected (reported today, blocked once enforced). HTML and script strings get no default policy on purpose, so every
 * string-to-HTML sink stays reported. Static string, no user input; must run before any other script on the page.
 */
export const TRUSTED_TYPES_BOOT_SCRIPT = `(function(){try{var t=window.trustedTypes;if(!t||!t.createPolicy||t.defaultPolicy)return;t.createPolicy("default",{createScriptURL:function(u){var x=new URL(String(u),location.href);return x.origin===location.origin?x.href:null}})}catch(e){}})();`;
