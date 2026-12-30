const input=document.getElementById('gainDb'); const val=document.getElementById('val');
function show(v){ input.value=v; val.textContent = Number(v).toFixed(1) + ' dB'; }
input.addEventListener('input', ()=>{ show(input.value); window.fun?.setParam('gainDb', Number(input.value)); });
window.addEventListener('load', async ()=>{ await window.fun?.ready; window.fun?.onValues(v=>show(v.gainDb ?? 0)); });
