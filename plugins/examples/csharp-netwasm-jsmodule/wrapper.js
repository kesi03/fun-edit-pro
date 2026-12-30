// Fun-js-v1 wrapper for NetWasm JsModule publish output.
// Build first: dotnet publish -c Release
// Then serve/load the publish/browser or publish folder so relative imports resolve.
// This wrapper expects GainJs.mjs next to it (or in ./publish/).
let mod;
try { mod = await import('./GainJs.mjs'); }
catch { mod = await import('./publish/GainJs.mjs'); }
const { open } = mod;

let appPromise;
async function getApp(){
  if(!appPromise) appPromise = open({ stdout: (l)=>console.log('[netwasm]',l), stderr: (l)=>console.warn('[netwasm]',l) });
  return appPromise;
}

export async function process({ channels, params }){
  const app = await getApp();
  const gainDb = Number(params?.gainDb ?? 0);
  for(const ch of channels){
    for(let i=0;i<ch.length;i++) ch[i] = Number(app.processSample(ch[i], gainDb));
  }
}
