export function process({channels, params}){ const g=Math.pow(10, Number(params?.gainDb ?? 0)/20); for(const ch of channels){ for(let i=0;i<ch.length;i++){ let x=ch[i]*g; ch[i]=x>1?1:x<-1?-1:x; } } }
