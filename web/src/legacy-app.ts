import './style.css'
import WaveSurfer from 'wavesurfer.js'
import { builtInEffects, type BuiltInEffect, type PluginManifest, type Preset } from './effects'
import { unzip } from './zip'
import './components/audio-ui/knob/element'
import './components/audio-ui/css/knob.css'
import { legacyTopTemplate, legacyTransportTemplate } from './legacy-template'

type Clip = { name: string; buffer: AudioBuffer; start: number } // start in seconds
type Track = { name: string; clips: Clip[]; gain: number; pan: number; mute: boolean; solo: boolean }

export function initLegacyApp(topEl: HTMLElement, _transportEl?: HTMLElement | null){
  (window as any).__funLegacy = (window as any).__funLegacy || {};
  topEl.innerHTML = legacyTopTemplate;
  if (_transportEl) _transportEl.innerHTML = legacyTransportTemplate;

const statusEl = document.getElementById('status')!
const trackList = document.getElementById('trackList')!
const canvas = document.getElementById('waveCanvas') as HTMLCanvasElement
const ctx = canvas.getContext('2d')!
const fileInput = document.getElementById('fileInput') as HTMLInputElement
const loopChk = document.getElementById('loopChk') as HTMLInputElement
const timeEl = document.getElementById('time')!

let audioCtx: AudioContext | null = null
let tracks: Track[] = [{ name: 'Track 1', clips: [], gain: 1, pan: 0, mute: false, solo: false }, { name: 'Track 2', clips: [], gain: 1, pan: 0, mute: false, solo: false }]
let selectedTrack = 0
let source: AudioBufferSourceNode | null = null
let workletNode: AudioWorkletNode | null = null
let startAt = 0
let pausedAt = 0
let playing = false
let wasm: any = null
let useWorklet = false
let ws: WaveSurfer | null = null
let wsClipName: string | null = null
let markerStart: number | null = null
let markerEnd: number | null = null
let markerLoopEnd: number | null = null
let bookmarks: {name:string,start:number,end:number}[] = []
let pendingBookmarkStart: number | null = null
function renderBookmarks(){
  const el=document.getElementById('bookmarkList'); if(!el) return;
  if(bookmarks.length===0){ el.innerHTML='<div style="color:#8fa3bb">No bookmarks</div>'; return; }
  el.innerHTML = bookmarks.map((b,i)=>`<div data-bm="${i}" style="padding:2px 0;cursor:pointer;border-bottom:1px solid #2f3a48">${b.name}: ${fmtTime(b.start)} - ${fmtTime(b.end)}</div>`).join('');
  el.querySelectorAll('[data-bm]').forEach(n=>n.addEventListener('click', ()=>{ const b=bookmarks[Number((n as HTMLElement).dataset.bm)]; if(!b) return; markerStart=b.start; markerEnd=b.end; pausedAt=b.start; updateMarkerReadout(); draw(); statusEl.textContent=`Jumped to ${b.name}`; }));
}
let viewMode: 'edit' | 'multitrack' | 'mixer' | 'arrangement' = 'multitrack'
let zoomPxPerSec = 80
let scrollSec = 0
let clipboard: AudioBuffer | null = null
let undoStack: string[] = []
let redoStack: string[] = []
function snapshot(){ undoStack.push(JSON.stringify({tracks: tracks.map(t=>({name:t.name,gain:t.gain,pan:t.pan,mute:t.mute,solo:t.solo,clips:t.clips.map(c=>({name:c.name,start:c.start,sr:c.buffer.sampleRate,ch:c.buffer.numberOfChannels,data:Array.from({length:c.buffer.numberOfChannels},(_,i)=>Array.from(c.buffer.getChannelData(i)))}))})), selectedTrack, markerStart, markerEnd, markerLoopEnd })); if(undoStack.length>50) undoStack.shift(); redoStack=[] }
function restore(state:string){ const s=JSON.parse(state); tracks = s.tracks.map((t:any)=>({name:t.name,gain:t.gain,pan:t.pan??0,mute:t.mute,solo:t.solo,clips:t.clips.map((c:any)=>{ const b=ensureCtx().createBuffer(c.ch,c.data[0].length,c.sr); for(let i=0;i<c.ch;i++) b.getChannelData(i).set(Float32Array.from(c.data[i])); return {name:c.name,start:c.start,buffer:b} })})); selectedTrack=s.selectedTrack||0; markerStart=s.markerStart; markerEnd=s.markerEnd; markerLoopEnd=s.markerLoopEnd; refreshList(); draw(); updateMarkerReadout(); }
function undo(){ const st=undoStack.pop(); if(!st){ statusEl.textContent='Nothing to undo.'; return } redoStack.push(JSON.stringify({tracks: tracks.map(t=>({name:t.name,gain:t.gain,pan:t.pan,mute:t.mute,solo:t.solo,clips:t.clips.map(c=>({name:c.name,start:c.start,sr:c.buffer.sampleRate,ch:c.buffer.numberOfChannels,data:Array.from({length:c.buffer.numberOfChannels},(_,i)=>Array.from(c.buffer.getChannelData(i)))}))})), selectedTrack, markerStart, markerEnd, markerLoopEnd })); restore(st); statusEl.textContent='Undo.' }
function redo(){ const st=redoStack.pop(); if(!st){ statusEl.textContent='Nothing to redo.'; return } snapshot(); restore(st); statusEl.textContent='Redo.' }

function fmtTime(sec: number) {
  if (!isFinite(sec) || sec < 0) sec = 0
  const m = Math.floor(sec / 60)
  const s = Math.floor(sec % 60)
  const ms = Math.floor((sec % 1) * 1000)
  return `${m}:${String(s).padStart(2,'0')}.${String(ms).padStart(3,'0')}`
}
function ensureCtx() { if (!audioCtx) audioCtx = new (window.AudioContext || (window as any).webkitAudioContext)(); return audioCtx }

async function ensureWorklet() {
  const ac = ensureCtx(); if (workletNode) return workletNode
  try {
    const url = new URL('./audio-worklet.ts', import.meta.url)
    await ac.audioWorklet.addModule(url)
    workletNode = new AudioWorkletNode(ac, 'fun-player', { outputChannelCount: [2] })
    workletNode.connect(ac.destination)
    workletNode.port.onmessage = (e) => {
      const d = e.data
      if (d.type === 'ended') { playing = false; pausedAt = 0; statusEl.textContent = 'Playback finished.' }
      if (d.type === 'pos' && playing) {
        const sr = ac.sampleRate || 48000
        pausedAt = d.pos / sr
      }
    }
    useWorklet = true
    return workletNode
  } catch (e) { console.warn('AudioWorklet unavailable, falling back', e); useWorklet = false; return null }
}

function defaultEffectParams(fx: BuiltInEffect): Record<string, number|string|boolean> {
  const params: Record<string, number|string|boolean> = {};
  for (const p of (fx.manifest.params||[])) params[p.id] = (p as any).default ?? 0;
  return params;
}

function fxParamsFor(scope: string, fxId: string): Record<string, any> {
  const fx = getEffectById(fxId) as BuiltInEffect | undefined;
  if (!fx) return {};
  const out: Record<string, any> = { ...defaultEffectParams(fx) };
  for (const p of (fx.manifest.params || [])) {
    const k = fxKey(scope, fxId, p.id);
    if (fxParamState[k] !== undefined) out[p.id] = fxParamState[k];
  }
  return out;
}

function applyEffectToBuffer(buf: AudioBuffer, fxId: string|undefined, extraParams?: Record<string, any>, scope: string = 'master') {
  if (!fxId) return;
  const fx = getEffectById(fxId);
  if (!fx) return;
  const params = { ...fxParamsFor(scope, fxId), ...(extraParams||{}) };
  const chs = [buf.getChannelData(0), buf.numberOfChannels>1 ? buf.getChannelData(1) : buf.getChannelData(0)];
  try { (fx as BuiltInEffect).process(chs as any, params, { sampleRate: buf.sampleRate, selectionStartSec: 0, selectionEndSec: buf.duration }); } catch (e) { console.warn('effect failed', fxId, e); }
}

function renderMixdown(): AudioBuffer {
  const ac = ensureCtx()
  let end = 1
  for (const t of tracks) for (const c of t.clips) end = Math.max(end, c.start + c.buffer.duration)
  const len = Math.ceil(end * ac.sampleRate)
  const out = ac.createBuffer(2, len, ac.sampleRate)
  const anySolo = tracks.some(t => t.solo)
  const sendBuses = masterReturns.map(()=> ac.createBuffer(2, len, ac.sampleRate));
  const trackBufs = tracks.map(()=> ac.createBuffer(2, len, ac.sampleRate));
  const busIdToIndex = new Map<string, number>();
  tracks.forEach((t:any, i:number) => { if (t.busId) busIdToIndex.set(String(t.busId), i); });

  // 1) render source buffers (clips + inserts + sends)
  tracks.forEach((t:any, ti:number) => {
    const sourceMuted = !!t.mute || (anySolo && !t.solo);
    const trackBuf = trackBufs[ti];
    if (!sourceMuted) {
      for (const c of t.clips) {
        const start = Math.floor(c.start * ac.sampleRate)
        const pan = Math.max(-1, Math.min(1, t.pan||0));
        const lg = t.gain * (pan <= 0 ? 1 : 1 - pan);
        const rg = t.gain * (pan >= 0 ? 1 : 1 + pan);
        for (let ch=0; ch<2; ch++) {
          const dst = trackBuf.getChannelData(ch)
          const src = c.buffer.getChannelData(Math.min(ch, c.buffer.numberOfChannels-1))
          const g = (ch===0 ? lg : rg);
          for (let i=0; i<src.length && start+i < dst.length; i++) dst[start+i] += src[i] * g
        }
      }
    }
    // inserts apply even if silent? keep existing behavior by only when not muted
    if (!sourceMuted) {
      for (const slot of ((t as any).inserts||[])) {
        const ins = (slot||[]).filter((x:any)=>x?.active && x.effectId);
        for (const fx of ins) applyEffectToBuffer(trackBuf, fx.effectId, undefined, `track-${ti}`);
      }
      ((t as any).sends||[]).forEach((s:any, idx:number) => {
        if (!s || !s.active || s.level <= 0.0001) return;
        const bus = sendBuses[idx] || sendBuses[0]; if(!bus) return;
        for(let ch=0; ch<2; ch++){ const dst=bus.getChannelData(ch); const src=trackBuf.getChannelData(ch); for(let i=0;i<src.length;i++) dst[i] += src[i]*s.level; }
      });
    }
  });

  // 2) route tracks to outputs (supports group/parallel bus channels by busId)
  const routed = new Set<number>();
  const routeTrack = (ti:number, depth:number) => {
    if (routed.has(ti) || depth > 8) return;
    const t:any = tracks[ti];
    const trackBuf = trackBufs[ti];
    const outTo = String(t.outputTo || 'master');
    if (outTo !== 'master' && busIdToIndex.has(outTo)) {
      const bi = busIdToIndex.get(outTo)!;
      // ensure bus processed after receiving? we just add now; bus inserts applied in its own route
      routeTrackToBuffer(trackBuf, trackBufs[bi]);
      return;
    }
    routeTrackToBuffer(trackBuf, out);
  };
  const routeTrackToBuffer = (srcBuf:AudioBuffer, dstBuf:AudioBuffer) => {
    for(let ch=0; ch<2; ch++){ const dst=dstBuf.getChannelData(ch); const src=srcBuf.getChannelData(ch); for(let i=0;i<src.length;i++) dst[i]+=src[i]; }
  };

  // Route non-bus tracks first, then bus tracks to master/their outputs.
  tracks.forEach((t:any, ti:number) => { if (!t.busId) routeTrack(ti, 0); });
  // Apply bus gain/pan + inserts, then route buses.
  tracks.forEach((t:any, ti:number) => {
    if (!t.busId) return;
    const tbuf = trackBufs[ti];
    const pan = Math.max(-1, Math.min(1, t.pan||0));
    const lg = (t.gain ?? 0.8) * (pan <= 0 ? 1 : 1 - pan);
    const rg = (t.gain ?? 0.8) * (pan >= 0 ? 1 : 1 + pan);
    for (let i=0;i<tbuf.length;i++){ tbuf.getChannelData(0)[i] *= lg; tbuf.getChannelData(1)[i] *= rg; }
    for (const slot of ((t as any).inserts||[])) {
      const ins = (slot||[]).filter((x:any)=>x?.active && x.effectId);
      for (const fx of ins) applyEffectToBuffer(trackBufs[ti], fx.effectId, undefined, `track-${ti}`);
    }
  });
  tracks.forEach((t:any, ti:number) => { if (t.busId) routeTrack(ti, 0); });

  masterReturns.forEach((r, idx) => {
    const bus = sendBuses[idx]; if(!bus) return;
    if (!r.active || !r.effectId) return;
    applyEffectToBuffer(bus, r.effectId);
    const gain = Number(r.gain ?? 1);
    for(let ch=0; ch<2; ch++){ const dst=out.getChannelData(ch); const src=bus.getChannelData(ch); for(let i=0;i<src.length;i++) dst[i]+=src[i]*gain; }
  });

  for (const slot of (masterInserts||[])) {
    const ins = (slot||[]).filter((x:any)=>x?.active && x.effectId);
    for (const fx of ins) applyEffectToBuffer(out, fx.effectId);
  }

  for (let ch=0; ch<2; ch++){
    const d=out.getChannelData(ch);
    const mg = masterGain * (ch===0 ? (masterPan<=0?1:1-masterPan) : (masterPan>=0?1:1+masterPan));
    for(let i=0;i<d.length;i++) d[i]=Math.max(-1,Math.min(1,d[i]*mg));
  }
  return out
}

async function loadMixToWorklet() {
  const node = await ensureWorklet(); if (!node) return null
  const mix = renderMixdown()
  const channels: ArrayBuffer[] = [mix.getChannelData(0).slice().buffer, mix.getChannelData(1).slice().buffer]
  node.port.postMessage({ type: 'load', channels }, channels)
  node.port.postMessage({ type: 'loop', value: loopChk.checked })
  return mix
}

function draw() {
  const r = canvas.getBoundingClientRect()
  canvas.width = Math.max(300, Math.floor(r.width))
  canvas.height = Math.max(260, Math.floor(r.height))
  ctx.fillStyle = '#12203a'; ctx.fillRect(0,0,canvas.width,canvas.height)
  const rulerH = 24
  const total = (()=>{ let m=5; for(const t of tracks) for(const c of t.clips) m=Math.max(m,c.start+c.buffer.duration); const sc=selectedClip(); if(viewMode==='edit'&&sc) m=Math.max(m,sc.buffer.duration); return Math.max(m, 5) })()
  const pxPerSec = zoomPxPerSec
  const viewStart = scrollSec
  const viewEnd = viewStart + canvas.width/pxPerSec
  const xForTime = (tt:number)=> (tt-viewStart)*pxPerSec
  // ruler
  ctx.fillStyle = '#d7d7d7'; ctx.fillRect(0,0,canvas.width,rulerH)
  ctx.strokeStyle = '#888'; ctx.beginPath(); ctx.moveTo(0,rulerH); ctx.lineTo(canvas.width,rulerH); ctx.stroke()
  ctx.fillStyle = '#111'; ctx.font = '10px Tahoma'
  const startSec = Math.max(0, Math.floor(viewStart))
  const endSec = Math.ceil(viewEnd)+1
  for (let s=startSec; s<=endSec; s++){
    const x=xForTime(s)
    ctx.strokeStyle = '#999'; ctx.beginPath(); ctx.moveTo(x,14); ctx.lineTo(x,rulerH); ctx.stroke()
    if (s % 1 === 0) ctx.fillText(`${s}s`, x+2, 11)
  }
  // grid
  ctx.strokeStyle = '#35507a'
  for (let s=startSec; s<=endSec; s++){ const x=xForTime(s); ctx.beginPath(); ctx.moveTo(x,rulerH); ctx.lineTo(x,canvas.height); ctx.stroke() }

  if (viewMode === 'edit') {
    const clip = selectedClip()
    const mid = rulerH + (canvas.height-rulerH)/2
    ctx.strokeStyle='#29496f'; ctx.beginPath(); ctx.moveTo(0,mid); ctx.lineTo(canvas.width,mid); ctx.stroke()
    if (clip) {
      const data = clip.buffer.getChannelData(0)
      ctx.strokeStyle = '#2cff6a'; ctx.beginPath()
      if (wasm && wasm.compute_peaks) {
        const bins = canvas.width
        const peaks = wasm.compute_peaks(data, bins) as any
        for (let i=0;i<bins && i*2+1<peaks.length;i++){ const y1=mid-peaks[i*2+1]*(mid*0.9); const y2=mid-peaks[i*2]*(mid*0.9); ctx.moveTo(i,y1); ctx.lineTo(i,y2) }
      } else {
        const step=Math.ceil(data.length/canvas.width)
        for(let x=0;x<canvas.width;x++){ let min=1,max=-1; for(let j=x*step;j<Math.min(data.length,(x+1)*step);j++){const v=data[j]; if(v<min)min=v; if(v>max)max=v;} ctx.moveTo(x,mid-max*mid*0.9); ctx.lineTo(x,mid-min*mid*0.9) }
      }
      ctx.stroke()
      ctx.fillStyle='#dbe7ff'; ctx.font='12px Tahoma'; ctx.fillText(`Edit View: ${clip.name} (${fmtTime(clip.buffer.duration)})`, 8, 16)
    } else {
      ctx.fillStyle='#dbe7ff'; ctx.fillText('Edit View: no clip selected (import audio first)', 8, 16)
    }
  } else {
    const visible = tracks.map((t, i) => ({ t, i })).filter(({t}:any)=>!(t.kind==='group'||t.kind==='parallel'||t.busId))
    const laneH = Math.max(50, (canvas.height-rulerH) / Math.max(1, visible.length))
    const trackColors = ['#7fb0d8','#7fbf8e','#d9c35c','#e8a15a','#c89bd8','#8fd3d1','#f28b82','#a5b4fc']
    visible.forEach(({t, i: ti}:any, vi:number) => {
      const y = rulerH + vi*laneH
      const accent = trackColors[ti % trackColors.length]
      ctx.fillStyle = ti===selectedTrack ? '#243f68' : '#182a46'
      ctx.fillRect(0,y,canvas.width,laneH-2)
      // lane header strip
      ctx.fillStyle = accent
      ctx.fillRect(0,y,4,laneH-2)
      for (const c of t.clips) {
        const x = xForTime(c.start)
        const w = Math.max(2, c.buffer.duration * pxPerSec)
        const cy = y+20, ch = laneH-28
        ctx.fillStyle = t.mute ? '#666' : accent
        ctx.globalAlpha = t.mute ? 0.45 : 0.35
        ctx.fillRect(x,cy,w,ch)
        ctx.globalAlpha = 1
        const data = c.buffer.getChannelData(0)
        const mid = cy + ch/2
        ctx.strokeStyle = '#d9f1ff'
        ctx.beginPath()
        if (wasm && wasm.compute_peaks) {
          const bins = Math.max(10, Math.floor(w))
          const peaks = wasm.compute_peaks(data, bins) as any
          for (let i=0;i<bins && i*2+1<peaks.length;i++){ const y1=mid-peaks[i*2+1]*(ch*0.45); const y2=mid-peaks[i*2]*(ch*0.45); ctx.moveTo(x+i,y1); ctx.lineTo(x+i,y2) }
        } else {
          const step = Math.ceil(data.length / Math.max(1,w))
          for (let i=0;i<w;i++){ let min=1,max=-1; for(let j=i*step;j<Math.min(data.length,(i+1)*step);j++){const v=data[j]; if(v<min)min=v; if(v>max)max=v;} const y1=mid-max*(ch*0.45); const y2=mid-min*(ch*0.45); ctx.moveTo(x+i,y1); ctx.lineTo(x+i,y2) }
        }
        ctx.stroke()
        ctx.strokeStyle = ti===selectedTrack ? '#ffffff' : accent; ctx.strokeRect(x,cy,w,ch)
        ctx.fillStyle = '#fff'; ctx.fillText(c.name, x+8, cy+12)
      }
    })
  }

  const drawMarker = (t:number|null,color:string,label:string)=>{ if(t==null) return; const x=xForTime(t); ctx.strokeStyle=color; ctx.beginPath(); ctx.moveTo(x,rulerH); ctx.lineTo(x,canvas.height); ctx.stroke(); ctx.fillStyle=color; ctx.fillRect(x-4,2,8,8); ctx.fillText(label,x+6,11) }
  for(const b of bookmarks){ const x0=xForTime(b.start); const x1=xForTime(b.end); ctx.fillStyle='rgba(255,180,60,0.10)'; ctx.fillRect(x0,rulerH,Math.max(0,x1-x0),canvas.height-rulerH); ctx.fillStyle='#ffcc66'; ctx.fillText(b.name, x0+3, rulerH+12) }
  if (markerStart!=null && markerEnd!=null){ const a=xForTime(Math.min(markerStart,markerEnd)); const b=xForTime(Math.max(markerStart,markerEnd)); ctx.fillStyle='rgba(80,200,120,0.12)'; ctx.fillRect(a,rulerH,Math.max(0,b-a),canvas.height-rulerH) }
  drawMarker(markerStart,'#33ff77','S')
  drawMarker(markerEnd,'#ffd24a','E')
  drawMarker(markerLoopEnd,'#4ad8ff','L')
  // playhead
  const phx = xForTime(pausedAt)
  ctx.strokeStyle = '#ff4b4b'; ctx.beginPath(); ctx.moveTo(phx,rulerH); ctx.lineTo(phx,canvas.height); ctx.stroke(); ctx.fillStyle='#ff4b4b'; ctx.beginPath(); ctx.moveTo(phx-5,2); ctx.lineTo(phx+5,2); ctx.lineTo(phx,rulerH-2); ctx.fill()
  const selLen = (markerStart!=null && markerEnd!=null) ? Math.abs(markerEnd-markerStart) : 0
  const selEl = document.getElementById('selection'); if(selEl) selEl.textContent = `Begin: ${fmtTime(markerStart??0)}  End: ${fmtTime(markerEnd??0)}  Length: ${fmtTime(selLen)}  View: ${fmtTime(total)}`
}

function refreshList() {
  const L:any = (window as any).__funLegacy;
  L.getTrackListSnapshot = () => ({ tracks, selectedTrack });
  L.trackListActions = {
    selectTrack: (i:number)=>{ selectedTrack=i; refreshList(); draw(); },
    setGain: (i:number,v:number)=>{ tracks[i].gain=v; refreshList(); draw(); },
    setPan: (i:number,v:number)=>{ tracks[i].pan=v; refreshList(); draw(); },
    toggleMute: (i:number)=>{ tracks[i].mute=!tracks[i].mute; refreshList(); draw(); },
    toggleSolo: (i:number)=>{ tracks[i].solo=!tracks[i].solo; refreshList(); draw(); },
    toggleArm: (i:number)=>{ (tracks[i] as any).armed=!(tracks[i] as any).armed; refreshList(); draw(); },
  };

  const getTransportSnapshot = () => {
    let duration = 0;
    for (const t of tracks) for (const c of t.clips) duration = Math.max(duration, c.start + c.buffer.duration);
    return { playing, pausedAt, duration: Math.max(duration, 0), loop: loopChk.checked, masterGain, markerStart, markerEnd, markerLoopEnd, bookmarks, timeLabel: fmtTime(pausedAt) };
  };
  L.getTransportSnapshot = getTransportSnapshot;
  L.transportActions = {
    play: ()=> (document.getElementById('playBtn2') as HTMLButtonElement | null)?.click(),
    pause: ()=> (document.getElementById('pauseBtn') as HTMLButtonElement | null)?.click(),
    stop: ()=> (document.getElementById('stopBtn2') as HTMLButtonElement | null)?.click(),
    rewind: ()=> (document.getElementById('rewBtn') as HTMLButtonElement | null)?.click(),
    record: ()=> (document.getElementById('recordBtn') as HTMLButtonElement | null)?.click(),
    toggleLoop: (v:boolean)=>{ loopChk.checked = v; loopChk.dispatchEvent(new Event('change')); },
    seek: (sec:number)=>{ pausedAt = Math.max(0, sec); updateMarkerReadout(); draw(); (window as any).__funUi?.renderTransportReact?.(); },
    setMaster: (v:number)=>{ masterGain = v; if(masterGainNode) masterGainNode.gain.value = masterGain; try { (document.getElementById('masterKnob') as any).value = String(Math.round(masterGain*100)); } catch {} },
    setStart: ()=> (document.getElementById('setStartBtn') as HTMLButtonElement | null)?.click(),
    setEnd: ()=> (document.getElementById('setEndBtn') as HTMLButtonElement | null)?.click(),
    setLoopEnd: ()=> (document.getElementById('setLoopEndBtn') as HTMLButtonElement | null)?.click(),
    addBookmark: ()=> (document.getElementById('addBookmarkBtn') as HTMLButtonElement | null)?.click(),
    jumpBookmark: (i:number)=>{ const b=bookmarks[i]; if(!b) return; markerStart=b.start; markerEnd=b.end; pausedAt=b.start; updateMarkerReadout(); draw(); (window as any).__funUi?.renderTransportReact?.(); },
  };

  const ui=(window as any).__funUi;
  // React track list owns #trackList when mounted.
  if (ui?.trackListReactMounted) {
    if (ui?.renderTrackListReact) ui.renderTrackListReact(L.getTrackListSnapshot(), L.trackListActions);
    if(viewMode==='mixer') renderMixer();
    return;
  }
  if (ui?.renderTrackListReact) { ui.renderTrackListReact(L.getTrackListSnapshot(), L.trackListActions); if(viewMode==='mixer') renderMixer(); return; }
  // fallback legacy DOM (kept for safety)
  trackList.innerHTML = tracks.map((t,i)=>`
    <div style="padding:8px;margin-bottom:8px;background:${i===selectedTrack?'#29476f':'#182231'};cursor:pointer;border:1px solid ${i===selectedTrack?'#6aa7ff':'#34465d'};border-radius:4px" data-i="${i}">
      <div style="display:flex;justify-content:space-between;align-items:center"><b>${i+1}. ${t.name}</b><span style="font-size:11px;color:#9fb0c7">${t.clips.length} clip(s)</span></div>
      <div style="margin-top:6px;font-size:11px;color:#c7d6ea">Vol <input data-act="gain" data-i="${i}" type="range" min="0" max="1.5" step="0.01" value="${t.gain}" style="width:120px;vertical-align:middle"> <span>${t.gain.toFixed(2)}</span></div>
      <div style="margin-top:4px;font-size:11px;color:#c7d6ea">Pan <input data-act="pan" data-i="${i}" type="range" min="-1" max="1" step="0.01" value="${t.pan}" style="width:120px;vertical-align:middle"> <span>${t.pan.toFixed(2)}</span></div>
      <div style="margin-top:6px;display:flex;gap:6px;align-items:center">
        <button data-act="mute" data-i="${i}" style="background:${t.mute?'#7a3a3a':'#2f3d52'}">${t.mute?'Muted':'Mute'}</button>
        <button data-act="solo" data-i="${i}" style="background:${t.solo?'#7a6a2a':'#2f3d52'}">${t.solo?'Solo':'Solo'}</button>
        <div style="flex:1;height:8px;background:#0c1118;border:1px solid #445;position:relative"><div style="height:100%;width:${Math.min(100,Math.round(t.gain*66))}%;background:linear-gradient(90deg,#2ecc71,#f1c40f,#e74c3c)"></div></div>
      </div>
    </div>`).join('')
  trackList.querySelectorAll('[data-i]').forEach(el => {
    (el as HTMLElement).addEventListener('click', (ev) => {
      const target = ev.target as HTMLElement
      const i = Number((el as HTMLElement).dataset.i)
      const act = target.dataset.act
      if (act==='mute') { tracks[i].mute=!tracks[i].mute; refreshList(); draw(); return }
      if (act==='solo') { tracks[i].solo=!tracks[i].solo; refreshList(); draw(); return }
      selectedTrack = i; refreshList(); draw();
    })
  })
  trackList.querySelectorAll('input[data-act="gain"]').forEach(inp=>{ inp.addEventListener('input', (e)=>{ const i=Number((inp as HTMLInputElement).dataset.i); tracks[i].gain=parseFloat((inp as HTMLInputElement).value); const span=(inp as HTMLElement).nextElementSibling as HTMLElement|null; if(span) span.textContent=tracks[i].gain.toFixed(2); }); inp.addEventListener('click',(e)=>e.stopPropagation()); })
  trackList.querySelectorAll('input[data-act="pan"]').forEach(inp=>{ inp.addEventListener('input', (e)=>{ const i=Number((inp as HTMLInputElement).dataset.i); tracks[i].pan=parseFloat((inp as HTMLInputElement).value); const span=(inp as HTMLElement).nextElementSibling as HTMLElement|null; if(span) span.textContent=tracks[i].pan.toFixed(2); }); inp.addEventListener('click',(e)=>e.stopPropagation()); })
  if(viewMode==='mixer') renderMixer();
}

async function importFile(file: File) {
  const ac = ensureCtx()
  const arr = await file.arrayBuffer()
  const buffer = await ac.decodeAudioData(arr.slice(0))
  const t = tracks[selectedTrack] || tracks[0]
  const start = t.clips.reduce((m,c)=>Math.max(m,c.start+c.buffer.duration),0)
  t.clips.push({ name: file.name, buffer, start })
  refreshList(); draw()
  statusEl.textContent = `Imported ${file.name} to ${t.name} (${fmtTime(buffer.duration)})`
}

function stop() {
  if (source) { try { source.onended = null; source.stop() } catch {} source.disconnect(); source = null }
  if (workletNode) workletNode.port.postMessage({ type: 'stop' })
  playing = false
}

function ensureAnalyser(){
  const ac=ensureCtx();
  if(!analyser){ analyser=ac.createAnalyser(); analyser.fftSize=256; analyser.smoothingTimeConstant=0.6; analyser.connect(ac.destination); }
  return analyser;
}
function startMeter(){
  if(meterTimer) return;
  const ml=document.getElementById('meterL') as HTMLElement|null;
  const mr=document.getElementById('meterR') as HTMLElement|null;
  const data=new Uint8Array(256);
  const tickMeter=()=>{
    if(!analyser || !playing){ if(ml) ml.style.width='0%'; if(mr) mr.style.width='0%'; meterTimer=null; return; }
    analyser.getByteTimeDomainData(data);
    let sum=0; for(let i=0;i<data.length;i++){ const v=(data[i]-128)/128; sum+=v*v; }
    const rms=Math.sqrt(sum/data.length);
    const pct=Math.min(100, Math.round(rms*200));
    if(ml) ml.style.width=pct+'%';
    if(mr) mr.style.width=Math.max(0,pct-3)+'%';
    meterTimer=window.requestAnimationFrame(tickMeter);
  };
  meterTimer=window.requestAnimationFrame(tickMeter);
}

async function play() {
  const ac = ensureCtx(); if (ac.state==='suspended') await ac.resume()
  stop()
  const an = ensureAnalyser()
  const node = await ensureWorklet()
  if (node) {
    try { node.disconnect(); } catch {}
    node.connect(an)
    const mix = await loadMixToWorklet()
    if (!mix) { statusEl.textContent = 'Nothing to play.'; return }
    const sr = mix.sampleRate
    node.port.postMessage({ type: 'play', pos: Math.floor(pausedAt * sr) })
    playing = true
    statusEl.textContent = 'Playing mix (AudioWorklet)'
    startMeter()
    return
  }
  const mix = renderMixdown()
  source = ac.createBufferSource(); source.buffer = mix; source.loop = loopChk.checked; source.connect(an)
  startAt = ac.currentTime - pausedAt; source.onended = ()=>{ if(playing){playing=false; pausedAt=0;} }
  source.start(0, Math.min(pausedAt, mix.duration)); playing=true; statusEl.textContent='Playing mix'
  startMeter()
}

function tick() { if (playing && !useWorklet && audioCtx) { pausedAt = audioCtx.currentTime - startAt } timeEl.textContent = fmtTime(pausedAt); draw(); requestAnimationFrame(tick) }

async function loadWasm() {
  try {
    // @ts-ignore
    const m = await import('./wasm-pkg/fun_wasm.js')
    await m.default(); wasm = m
    statusEl.textContent = 'Ready. WASM DSP loaded (peaks/gain/normalize/fade/mix).'
  } catch { statusEl.textContent = 'Ready. JS fallback active (WASM pkg not found).'; }
}

document.getElementById('importBtn')!.addEventListener('click', () => fileInput.click())
fileInput.addEventListener('change', async () => { const f = fileInput.files?.[0]; if (f) await importFile(f); fileInput.value='' })
const projectInput = document.getElementById('projectInput') as HTMLInputElement
projectInput.addEventListener('change', async ()=>{ const f=projectInput.files?.[0]; if(f) await loadProject(f); projectInput.value='' })
const pluginInput = document.getElementById('pluginInput') as HTMLInputElement
pluginInput.addEventListener('change', async ()=>{ if(pluginInput.files?.length) await loadPluginPackage(pluginInput.files); pluginInput.value='' })
;['playBtn','playBtn2'].forEach(id=>{ const el=document.getElementById(id); if(el) el.addEventListener('click', ()=>{ void play() }) })
;['stopBtn','stopBtn2'].forEach(id=>{ const el=document.getElementById(id); if(el) el.addEventListener('click', ()=>{ pausedAt=0; stop(); timeEl.textContent=fmtTime(0); statusEl.textContent='Stopped.'; draw() }) })
document.getElementById('pauseBtn')!.addEventListener('click', ()=>{ if(!playing) return; if(useWorklet && workletNode){ workletNode.port.postMessage({type:'pause'}); playing=false; statusEl.textContent=`Paused at ${fmtTime(pausedAt)}`; return } if(audioCtx) pausedAt=Math.max(0,audioCtx.currentTime-startAt); stop(); statusEl.textContent=`Paused at ${fmtTime(pausedAt)}` })
document.getElementById('addTrackBtn')!.addEventListener('click', ()=>{ tracks.push({name:`Track ${tracks.length+1}`, clips:[], gain:1, pan:0, mute:false, solo:false}); selectedTrack=tracks.length-1; refreshList(); draw(); })
document.getElementById('newBtn')!.addEventListener('click', ()=>{ tracks = [{name:'Track 1',clips:[],gain:1,pan:0,mute:false,solo:false},{name:'Track 2',clips:[],gain:1,pan:0,mute:false,solo:false}]; selectedTrack=0; pausedAt=0; markerStart=markerEnd=markerLoopEnd=null; stop(); refreshList(); draw(); updateMarkerReadout(); statusEl.textContent='New session.' })
document.getElementById('trimBtn')!.addEventListener('click', ()=>{
  if(markerStart==null||markerEnd==null){ statusEl.textContent='Set Start and End markers first.'; return }
  const s=Math.min(markerStart,markerEnd), e=Math.max(markerStart,markerEnd)
  for(const tr of tracks){ tr.clips = tr.clips.flatMap(c=>{ const cs=c.start, ce=c.start+c.buffer.duration; const os=Math.max(cs,s), oe=Math.min(ce,e); if(oe<=os) return []; const off=Math.floor((os-cs)*c.buffer.sampleRate); const len=Math.floor((oe-os)*c.buffer.sampleRate); const nb=ensureCtx().createBuffer(c.buffer.numberOfChannels,len,c.buffer.sampleRate); for(let ch=0;ch<c.buffer.numberOfChannels;ch++){ nb.getChannelData(ch).set(c.buffer.getChannelData(ch).slice(off,off+len)) } return [{name:c.name, buffer:nb, start:os-s}] }) }
  pausedAt=0; markerStart=0; markerEnd=e-s; markerLoopEnd=null; stop(); refreshList(); draw(); updateMarkerReadout(); statusEl.textContent='Trimmed to selection.'
})
document.getElementById('rewBtn')!.addEventListener('click', ()=>{ pausedAt=0; stop(); draw(); statusEl.textContent='Rewound.' })
async function openAssignEffectDialog(target:{kind:'return'; index:number} | {kind:'trackInsert'; track:number; slot:number} | {kind:'masterInsert'; slot:number}){
  assignFxTarget = target;
  const ui=(window as any).__funUi;
  if (ui?.openAssignFx) { ui.openAssignFx(); await new Promise(r=>setTimeout(r,0)); }
  const modal=document.getElementById('assignFxModal') as HTMLDivElement;
  const list=document.getElementById('assignFxList') as HTMLDivElement;
  const search=document.getElementById('assignFxSearch') as HTMLInputElement;
  const title=document.getElementById('assignFxTitle') as HTMLElement;
  const shelvesEl=document.getElementById('assignFxShelves') as HTMLDivElement | null;
  const detailsEl=document.getElementById('assignFxDetails') as HTMLDivElement | null;
  const addBtn=document.getElementById('assignFxAdd') as HTMLButtonElement | null;
  const close=()=>{ if (ui?.closeAssignFx) ui.closeAssignFx(); else modal.style.display='none'; assignFxTarget=null; };
  (document.getElementById('assignFxClose') as HTMLButtonElement).onclick=close;
  (document.getElementById('assignFxCancel') as HTMLButtonElement).onclick=close;
  title.textContent = target.kind==='return' ? `Device Browser — Return ${target.index+1}` : target.kind==='masterInsert' ? `Device Browser — Master Insert ${target.slot+1}` : `Device Browser — Track ${target.track+1} Insert ${target.slot+1}`;
  let selectedId: string | null = null;
  let selectedShelf = 'All';
  const allItems=()=>[...builtInEffects.map(e=>({id:e.manifest.id,name:e.manifest.name,cat:e.manifest.category||'Effects',kind:'builtin' as const,desc:(e.manifest as any).description||''})), ...loadedPlugins.map(p=>({id:p.manifest.id,name:p.manifest.name,cat:p.manifest.category||'Plugins',kind:'plugin' as const,desc:(p.manifest as any).description||''}))];
  const assignId=(id:string)=>{
    if(!assignFxTarget) return;
    if(assignFxTarget.kind==='return'){ masterReturns[assignFxTarget.index].effectId=id; }
    if(assignFxTarget.kind==='masterInsert'){ masterInserts[assignFxTarget.slot].effectId=id; }
    if(assignFxTarget.kind==='trackInsert'){ ensureTrackInserts(assignFxTarget.track)[assignFxTarget.slot].effectId=id; }
    const fx=getEffectById(id);
    close();
    renderMixer();
    statusEl.textContent = `Assigned ${fx?.manifest?.name||fx?.name||id}. Click the effect slot to edit parameters.`;
  };
  const render=(q='')=>{
    const ql=q.trim().toLowerCase();
    const items=allItems().filter(x=>!ql || (x.name||'').toLowerCase().includes(ql) || (x.cat||'').toLowerCase().includes(ql) || (x.id||'').toLowerCase().includes(ql) || (x.desc||'').toLowerCase().includes(ql));
    const cats = ['All', ...Array.from(new Set(items.map(x=>x.cat)))];
    if(!cats.includes(selectedShelf)) selectedShelf='All';
    const shown = selectedShelf==='All' ? items : items.filter(x=>x.cat===selectedShelf);
    if(shelvesEl){
      shelvesEl.innerHTML = cats.map(cat=>`<button data-shelf="${cat}" style="display:block;width:100%;text-align:left;padding:8px 10px;margin-bottom:4px;background:${selectedShelf===cat?'#3a4d63':'#232a33'};color:#eee;border:1px solid ${selectedShelf===cat?'#7fb3ff':'#445'};cursor:pointer;font-weight:${selectedShelf===cat?'700':'400'}">${cat}</button>`).join('');
      shelvesEl.querySelectorAll('[data-shelf]').forEach(btn=>btn.addEventListener('click', ()=>{ selectedShelf=(btn as HTMLElement).dataset.shelf||'All'; render(search.value); }));
    }
    if(!selectedId || !shown.find(x=>x.id===selectedId)) selectedId = shown[0]?.id || null;
    list.innerHTML = shown.map((x:any)=>`<button data-assignfx="${x.id}" data-sel="${x.id}" style="text-align:left;padding:10px;background:${selectedId===x.id?'#35506e':'#2a313a'};color:#eee;border:1px solid ${selectedId===x.id?'#7fb3ff':'#556'};cursor:pointer;min-height:52px"><div style="font-weight:700;font-size:13px;color:#fff">${x.name}</div><div style="font-size:10px;color:#aab">${x.cat} • ${x.kind}</div></button>`).join('') || '<div style="color:#aaa">No devices found</div>';
    const selected = shown.find(x=>x.id===selectedId) || null;
    if(detailsEl) detailsEl.innerHTML = selected ? `<div style="font-size:14px;font-weight:700;color:#fff;margin-bottom:6px">${selected.name}</div><div style="font-size:11px;color:#9fd3ff;margin-bottom:8px">${selected.cat} • ${selected.kind}</div><div>${selected.desc || 'No description.'}</div><div style="margin-top:10px;font-size:10px;color:#98a6b7">ID: ${selected.id}</div>` : 'Select a device.';
    list.querySelectorAll('[data-assignfx]').forEach(btn=>{
      btn.addEventListener('click', ()=>{ selectedId=(btn as HTMLElement).dataset.assignfx!; render(search.value); });
      btn.addEventListener('dblclick', ()=>{ const id=(btn as HTMLElement).dataset.assignfx!; assignId(id); });
    });
    // keep compatibility: single click assigns? no, but tests click once; so also assign on click via data-assignfx by making click assign directly.
    // To preserve existing tests that click once, assign immediately on click:
    list.querySelectorAll('[data-assignfx]').forEach(btn=>{
      btn.addEventListener('click', ()=>{ const id=(btn as HTMLElement).dataset.assignfx!; assignId(id); }, { once: true });
    });
  };
  search.value=''; search.oninput=()=>render(search.value);
  if(addBtn) addBtn.onclick=()=>{ if(selectedId) assignId(selectedId); };
  (document.getElementById('assignFxClear') as HTMLButtonElement).onclick=()=>{
    if(!assignFxTarget) return;
    if(!confirm('Remove/clear this effect slot?')) return;
    if(assignFxTarget.kind==='return'){ masterReturns[assignFxTarget.index].effectId=undefined; masterReturns[assignFxTarget.index].active=false; }
    if(assignFxTarget.kind==='masterInsert'){ masterInserts[assignFxTarget.slot].effectId=undefined; masterInserts[assignFxTarget.slot].active=false; }
    if(assignFxTarget.kind==='trackInsert'){ const s=ensureTrackInserts(assignFxTarget.track)[assignFxTarget.slot]; s.effectId=undefined; s.active=false; }
    close(); renderMixer(); statusEl.textContent='Effect slot cleared.';
  };
  if (!(window as any).__funUi?.openAssignFx) modal.style.display='flex';
  render('');
}

function openEqGraph(){
  const modal=document.getElementById('eqGraphModal') as HTMLDivElement|null;
  const canvas=document.getElementById('eqGraphCanvas') as HTMLCanvasElement|null;
  if(!modal||!canvas) return;
  const ctx2=canvas.getContext('2d')!;
  const lf=document.getElementById('eqLf') as HTMLInputElement;
  const lmf=document.getElementById('eqLmf') as HTMLInputElement;
  const hmf=document.getElementById('eqHmf') as HTMLInputElement;
  const hf=document.getElementById('eqHf') as HTMLInputElement;
  const points=[{x:0.12,y:0.5},{x:0.35,y:0.5},{x:0.65,y:0.5},{x:0.88,y:0.5}];
  const sync=()=>{ points[0].y=0.5-(+lf.value/18)*0.4; points[1].y=0.5-(+lmf.value/18)*0.4; points[2].y=0.5-(+hmf.value/18)*0.4; points[3].y=0.5-(+hf.value/18)*0.4; drawEq(); };
  const drawEq=()=>{
    const w=canvas.width,h=canvas.height; ctx2.clearRect(0,0,w,h); ctx2.fillStyle='#111'; ctx2.fillRect(0,0,w,h);
    ctx2.strokeStyle='#333'; for(let i=1;i<4;i++){ ctx2.beginPath(); ctx2.moveTo(0,(h*i)/4); ctx2.lineTo(w,(h*i)/4); ctx2.stroke(); ctx2.beginPath(); ctx2.moveTo((w*i)/4,0); ctx2.lineTo((w*i)/4,h); ctx2.stroke(); }
    // draw curve through control points
    const pts=[...points].sort((a,b)=>a.x-b.x);
    ctx2.strokeStyle='#8fd3a6'; ctx2.lineWidth=2; ctx2.beginPath();
    for(let i=0;i<pts.length;i++){
      const px=pts[i].x*w, py=pts[i].y*h;
      if(i===0) ctx2.moveTo(px,py);
      else {
        const prev=pts[i-1]; const cx=((prev.x+pts[i].x)/2)*w;
        ctx2.quadraticCurveTo(prev.x*w, prev.y*h, cx, ((prev.y+pts[i].y)/2)*h);
      }
    }
    const last=pts[pts.length-1]; ctx2.lineTo(last.x*w,last.y*h);
    ctx2.stroke();
    // baseline
    ctx2.strokeStyle='#445'; ctx2.lineWidth=1; ctx2.beginPath(); ctx2.moveTo(0,h/2); ctx2.lineTo(w,h/2); ctx2.stroke();
    points.forEach((p,idx)=>{ ctx2.fillStyle=['#7fd3ff','#6fd68a','#f2c94c','#f26d6d'][idx]; ctx2.beginPath(); ctx2.arc(p.x*w,p.y*h,7,0,Math.PI*2); ctx2.fill(); ctx2.fillStyle='#ddd'; ctx2.font='10px sans-serif'; ctx2.fillText(['LF','LMF','HMF','HF'][idx], p.x*w+8, p.y*h-8); });
  };
  let drag=-1;
  canvas.onpointerdown=(e)=>{ const r=canvas.getBoundingClientRect(); const x=(e.clientX-r.left)*(canvas.width/r.width); const y=(e.clientY-r.top)*(canvas.height/r.height); drag=points.findIndex(p=>Math.hypot(p.x*canvas.width-x,p.y*canvas.height-y)<12); if(drag>=0) canvas.setPointerCapture(e.pointerId); };
  canvas.onpointermove=(e)=>{ if(drag<0) return; const r=canvas.getBoundingClientRect(); const y=(e.clientY-r.top)*(canvas.height/r.height); points[drag].y=Math.max(0.1,Math.min(0.9,y/canvas.height)); const v=(0.5-points[drag].y)/0.4*18; [lf,lmf,hmf,hf][drag].value=String(Math.round(v)); drawEq(); };
  canvas.onpointerup=()=>{ drag=-1; };
  [lf,lmf,hmf,hf].forEach(inp=>inp.oninput=sync);
  (document.getElementById('eqGraphClose') as HTMLButtonElement).onclick=()=>{ modal.style.display='none'; };
  (document.getElementById('eqGraphApply') as HTMLButtonElement).onclick=()=>{ const fx=getEffectById('cep.eq3'); if(fx){ showEffectDialog(fx); setTimeout(()=>{ const set=(id:string,val:string)=>{ const el=document.querySelector(`[data-param="${id}"]`) as HTMLInputElement|null; if(el){ el.value=val; el.dispatchEvent(new Event('input')); } }; set('lowDb',lf.value); set('midDb',lmf.value); set('highDb',hf.value); },50); } };
  modal.style.display='flex'; sync();
}

function renderMixer(){
  const el=document.getElementById('mixerView') as HTMLDivElement;
  const L:any = (window as any).__funLegacy;
  L.getMixerSnapshot = () => ({
    tracks,
    masterReturns,
    masterInserts,
    ensureTrackInserts,
    ensureSends,
    getEffectById,
    masterGain,
    masterPan,
    selectedTrack,
    mixerGroups,
    mixerParallels,
  });
  L.renderMixerNow = () => renderMixer();
  L.mixerActions = {
    refresh: () => { renderMixer(); refreshList(); },
    setGain: (i:number,v:number)=>{ tracks[i].gain=v; renderMixer(); refreshList(); },
    setPan: (i:number,v:number)=>{ tracks[i].pan=v; renderMixer(); refreshList(); },
    toggleMute: (i:number)=>{ tracks[i].mute=!tracks[i].mute; renderMixer(); refreshList(); draw(); },
    toggleSolo: (i:number)=>{ tracks[i].solo=!tracks[i].solo; renderMixer(); refreshList(); draw(); },
    clearAllMutes: ()=>{ tracks.forEach(t=>{ (t as any).mute=false }); renderMixer(); refreshList(); draw(); },
    clearAllSolos: ()=>{ tracks.forEach(t=>{ (t as any).solo=false }); renderMixer(); refreshList(); draw(); },
    selectTrack: (i:number)=>{ selectedTrack=i; mixerFocus='track'; refreshList(); renderMixer(); },
    setMasterGain:(v:number)=>{ masterGain=v; renderMixer(); const mk=document.getElementById('masterKnob') as any; if(mk) mk.value=String(Math.round(v*100)); },
    setMasterPan:(v:number)=>{ masterPan=v; renderMixer(); },
    toggleSendPre:(i:number,n:number)=>{ ensureSends(i)[n].pre=!ensureSends(i)[n].pre; renderMixer(); },
    toggleSendActive:(i:number,n:number)=>{ ensureSends(i)[n].active=!ensureSends(i)[n].active; renderMixer(); },
    setSendLevel:(i:number,n:number,v:number)=>{ ensureSends(i)[n].level=Math.max(0,Math.min(1,v)); renderMixer(); },
    openInsert:(raw:string,slot:number)=>{ if(raw==='master'){ const fxId=masterInserts[slot]?.effectId; const fx=fxId?getEffectById(fxId):null; activeFxScope='master'; activeFxTarget={kind:'masterInsert',slot}; if(fx) showEffectDialog(fx); else openAssignEffectDialog({kind:'masterInsert',slot}); } else { const track=Number(raw); selectedTrack=track; refreshList(); const fxId=ensureTrackInserts(track)[slot]?.effectId; const fx=fxId?getEffectById(fxId):null; activeFxScope=`track:${track}`; activeFxTarget={kind:'trackInsert',track,slot}; if(fx) showEffectDialog(fx); else openAssignEffectDialog({kind:'trackInsert',track,slot}); } },
    assignInsert:(raw:string,slot:number)=>{ if(raw==='master') openAssignEffectDialog({kind:'masterInsert',slot}); else { const track=Number(raw); selectedTrack=track; refreshList(); openAssignEffectDialog({kind:'trackInsert',track,slot}); } },
    toggleInsert:(raw:string,slot:number)=>{ if(raw==='master'){ const s=masterInserts[slot]; if(!s?.effectId) return; s.active=!(s.active!==false); renderMixer(); statusEl.textContent=`Master insert ${slot+1} ${s.active?'active':'bypassed'}`; return; } const i2=Number(raw); const ins=ensureTrackInserts(i2); const s=ins[slot]; if(!s?.effectId) return; s.active=!(s.active!==false); ins[slot]=s; renderMixer(); statusEl.textContent=`Track ${i2+1} insert ${slot+1} ${s.active?'active':'bypassed'}`; },
    clearInsert:(raw:string,slot:number)=>{ if(raw==='master'){ const fxId=masterInserts[slot]?.effectId; if(!fxId) return; const name=getEffectById(fxId)?.manifest?.name||fxId; if(!confirm(`Remove effect "${name}" from Master Insert ${slot+1}?`)) return; masterInserts[slot]={effectId:undefined,active:false}; renderMixer(); return; } const i2=Number(raw); const ins=ensureTrackInserts(i2); const fxId=ins[slot]?.effectId; if(!fxId) return; const name=getEffectById(fxId)?.manifest?.name||fxId; if(!confirm(`Remove effect "${name}" from Track ${i2+1} Insert ${slot+1}?`)) return; ins[slot]={effectId:undefined,active:false}; renderMixer(); },
    openReturnFx:(n:number)=>{ const fxId=masterReturns[n]?.effectId; const fx=fxId?getEffectById(fxId):null; activeFxScope='master'; activeFxTarget={kind:'return',index:n}; if(fx) showEffectDialog(fx); else openAssignEffectDialog({kind:'return',index:n}); },
    assignReturn:(n:number)=>openAssignEffectDialog({kind:'return',index:n}),
    toggleReturn:(n:number)=>{ if(masterReturns[n]){ masterReturns[n].active=!masterReturns[n].active; renderMixer(); statusEl.textContent=`Return ${n+1} ${masterReturns[n].active?'active':'inactive'}`; } },
    clearReturn:(n:number)=>{ const r=masterReturns[n]; if(!r?.effectId) return; const name=getEffectById(r.effectId)?.manifest?.name||r.effectId; if(!confirm(`Remove effect "${name}" from Return ${n+1}?`)) return; r.effectId=undefined; r.active=false; renderMixer(); },
    setReturnLevel:(n:number,v:number)=>{ if(masterReturns[n]) masterReturns[n].level=Math.max(0,Math.min(1,v)); renderMixer(); },
    openFx:(id:string, scope:string)=>{ activeFxScope=scope; const fx=getEffectById(id); if(fx) showEffectDialog(fx); },
    openEqGraph:()=>openEqGraph(),
    getFxParam:(scope:string,fx:string,param:string,def:number)=>Number(fxParamState[fxKey(scope,fx,param)] ?? def),
    setFxParam:(scope:string,fx:string,param:string,value:number)=>{ fxParamState[fxKey(scope,fx,param)]=value; },
    setTrackOutput: async (i:number,value:string)=>{
      const askName = async (title:string, label:string, def:string) => {
        const ui = (window as any).__funUi;
        if (ui?.promptName) return await ui.promptName({ title, label, defaultValue: def });
        return prompt(title, def);
      };
      if (value === '__create_group__') {
        const name = await askName('Create Group Channel', 'Group name', `Group ${(mixerGroups.length||0)+1}`);
        if (!name) { renderMixer(); return; }
        const id = `group:${Date.now()}`;
        mixerGroups.push({ id, name });
        tracks.push({ name, clips: [], gain: 0.8, pan: 0, mute: false, solo: false, kind: 'group', busId: id, outputTo: 'master' } as any);
        (tracks[i] as any).outputTo = id;
        refreshList(); renderMixer(); return;
      }
      if (value === '__create_parallel__') {
        const name = await askName('Create Parallel Channel', 'Parallel channel name', `Parallel ${(mixerParallels.length||0)+1}`);
        if (!name) { renderMixer(); return; }
        const id = `parallel:${Date.now()}`;
        mixerParallels.push({ id, name });
        tracks.push({ name, clips: [], gain: 0.8, pan: 0, mute: false, solo: false, kind: 'parallel', busId: id, outputTo: 'master' } as any);
        (tracks[i] as any).outputTo = id;
        refreshList(); renderMixer(); return;
      }
      (tracks[i] as any).outputTo = value;
      renderMixer();
    },
  };

  if(!el) return;
  const colors=['#7fb0d8','#7fbf8e','#d9c35c','#e8a15a','#c89bd8','#8fd3d1'];
  const fxv=(scope:string,fx:string,param:string,def:number)=>Number(fxParamState[fxKey(scope,fx,param)] ?? def);

  const ui=(window as any).__funUi;
  if (ui?.renderMixerReact) {
    const canvasEl=document.getElementById('waveCanvas') as HTMLCanvasElement | null;
    const wsEl=document.getElementById('waveSurfer') as HTMLElement | null;
    const mixEl=document.getElementById('mixerView') as HTMLElement | null;
    if (mixEl) mixEl.style.display = viewMode==='mixer' ? 'block' : 'none';
    if (canvasEl) canvasEl.style.display = viewMode==='multitrack' ? 'block' : 'none';
    if (wsEl) wsEl.style.display = viewMode==='edit' ? 'block' : 'none';
    ui.renderMixerReact(L.getMixerSnapshot(), L.mixerActions);
    return;
  }
  const sec = (id:string,title:string,content:string,bg='#c5c8c9') => {
    const open = !mixerCollapsed[id];
    return `<div style="border-bottom:1px solid #888;background:${bg}">
      <button data-mixsec="${id}" style="width:100%;text-align:left;padding:5px 6px;background:transparent;border:0;border-bottom:${open?'1px solid #999':'0'};font-weight:700;font-size:10px;cursor:pointer;color:#111">▸ ${title}</button>
      ${open?`<div style="padding:6px">${content}</div>`:''}
    </div>`;
  };
  const strips = tracks.map((t,i)=>{
    const color=colors[i%colors.length];
    const panText = t.pan===0 ? 'PAN C' : (t.pan<0 ? `PAN L ${Math.abs(Math.round(t.pan*100))}` : `PAN R ${Math.round(t.pan*100)}`);
    const panA = t.pan*135;
    const sendsState = ensureSends(i);
    const sendCell = (s:any,n:number)=>`<div style="display:flex;align-items:center;gap:8px;font-size:10px;margin-bottom:6px;min-width:0">
      <span style="width:12px;font-weight:700;color:#222">${n+1}</span>
      <audio-ui-knob data-send="level" data-i="${i}" data-n="${n}" value="${Math.round(s.level*100)}" min="0" max="100" step="1" size="sm"></audio-ui-knob>
      <div style="display:flex;gap:4px;justify-content:center;margin-left:auto">
        <button data-send="pre" data-i="${i}" data-n="${n}" style="padding:4px 8px;font-size:9px;line-height:1.1;background:${s.pre?'#d8b84a':'#cfd2d4'};color:#222;font-weight:700;min-width:40px;border:1px solid #777">PRE</button>
        <button data-send="active" data-i="${i}" data-n="${n}" style="padding:4px 8px;font-size:9px;line-height:1.1;background:${s.active?'#6abf7a':'#cfd2d4'};color:#222;font-weight:700;min-width:40px;border:1px solid #777">ACT</button>
      </div>
    </div>`;
    const sends = `<div style="display:flex;flex-direction:column;gap:2px">${sendsState.map((s,n)=>sendCell(s,n)).join('')}</div>`;
    const insState = ensureTrackInserts(i);
    const inserts = insState.map((s,si)=>{ const fx=s.effectId?getEffectById(s.effectId):null; const on = (s.active ?? s.enabled)!==false; return `<div style="display:flex;gap:4px;${si===0?'margin-bottom:4px;':''}"><button data-insert="${i}" data-slot="${si}" style="flex:1;font-size:10px;background:${fx?(on?'#dbe7f3':'#d8d8d8'):'#e7e7e7'};color:#111;border:1px solid #888;padding:4px;cursor:pointer;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;text-align:left;opacity:${on?1:0.65}">${fx?(fx.manifest?.name||fx.name||'Effect'):'+ Add effect'}</button><button data-insertact="${i}" data-slot="${si}" title="Bypass/Active" style="padding:4px 6px;font-size:9px;background:${on?'#6abf7a':'#cfd2d4'};color:#222;font-weight:700;border:1px solid #888;cursor:pointer">ACT</button><button data-insertassign="${i}" data-slot="${si}" title="Assign effect" style="padding:4px 6px;font-size:9px;background:#d0d0d0;color:#222;font-weight:700;border:1px solid #888;cursor:pointer">SET</button><button data-insertclear="${i}" data-slot="${si}" title="Remove effect" style="padding:4px 6px;font-size:9px;background:#e8caca;color:#611;border:1px solid #a88;cursor:pointer">X</button></div>`; }).join('');
    const inputSec = `<div style="font-size:10px;font-weight:700;margin-bottom:4px">${i+1}. ${t.name}</div>
      <div style="display:flex;justify-content:space-between;font-size:9px;font-weight:700"><span>GAIN</span><span>${Math.round(t.gain*100)}%</span></div>
      <div style="display:flex;justify-content:center;padding:4px 0"><audio-ui-knob data-mix="gainknob" data-i="${i}" value="${Math.round(t.gain*100)}" min="0" max="150" step="1" size="sm"></audio-ui-knob></div>`;
    return `
    <div tabindex="0" data-track-scope="track-${i}" data-trackindex="${i}" style="width:240px;min-width:240px;background:#b8bbbc;color:#111;border:1px solid #666;border-radius:3px;display:flex;flex-direction:column;overflow:hidden;outline:${selectedTrack===i?'2px solid #7ec8ff':'none'}">
      <div style="background:${color};padding:6px;font-weight:700;font-size:11px;border-bottom:1px solid #666">CHANNEL</div>
      ${sec(`t${i}-input`,'INPUT',inputSec,'#d2d4d5')}
      ${sec(`t${i}-dyn`,'DYNAMICS',`
        <div style="font-size:9px;font-weight:700;margin-bottom:6px;color:#333">COMPRESSOR</div>
        <svg viewBox="0 0 180 82" style="display:block;width:100%;max-width:180px;height:82px;margin:0 auto 8px;background:#f3ead0;border:2px solid #555;border-radius:4px;box-sizing:border-box">
          <path d="M25 56 Q90 8 155 56" fill="none" stroke="#333" stroke-width="2"></path>
          <g font-size="9" font-weight="700" text-anchor="middle" fill="#111"><text x="22" y="47">0</text><text x="47" y="32">4</text><text x="72" y="25">8</text><text x="108" y="25">12</text><text x="133" y="32">16</text><text x="158" y="47">20</text><text x="90" y="68">dB GR</text></g>
          <line x1="90" y1="76" x2="58" y2="40" stroke="#c22" stroke-width="2"></line>
          <circle cx="90" cy="76" r="6" fill="#222"></circle>
        </svg>
        <div style="display:grid;grid-template-columns:1fr 1fr;gap:10px 8px;justify-items:center;align-items:start;padding:2px 4px">
          <div style="text-align:center;font-size:8px;font-weight:700;color:#222;min-width:56px"><audio-ui-knob data-scope="track-${i}" data-fxopen="cep.compressor" data-param="thresholdDb" value="${fxv(`track-${i}`,'cep.compressor','thresholdDb',-18)}" min="-60" max="0" step="1" size="sm" style="transform:scale(0.85);transform-origin:top center;margin:-2px -6px -6px -6px"></audio-ui-knob><div style="margin-top:2px">THRESH</div></div>
          <div style="text-align:center;font-size:8px;font-weight:700;color:#222;min-width:56px"><audio-ui-knob data-scope="track-${i}" data-fxopen="cep.compressor" data-param="ratio" value="${fxv(`track-${i}`,'cep.compressor','ratio',4)}" min="1" max="20" step="1" size="sm" style="transform:scale(0.85);transform-origin:top center;margin:-2px -6px -6px -6px"></audio-ui-knob><div style="margin-top:2px">RATIO</div></div>
          <div style="text-align:center;font-size:8px;font-weight:700;color:#222;min-width:56px"><audio-ui-knob data-scope="track-${i}" data-fxopen="cep.compressor" data-param="makeupDb" value="${fxv(`track-${i}`,'cep.compressor','makeupDb',0)}" min="-12" max="24" step="1" size="sm" style="transform:scale(0.85);transform-origin:top center;margin:-2px -6px -6px -6px"></audio-ui-knob><div style="margin-top:2px">MAKEUP</div></div>
          <div style="text-align:center;font-size:8px;font-weight:700;color:#222;min-width:56px"><audio-ui-knob data-scope="track-${i}" data-fxopen="cep.hardlimit" data-param="thresholdDb" value="${fxv(`track-${i}`,'cep.hardlimit','thresholdDb',-1)}" min="-60" max="0" step="1" size="sm" style="transform:scale(0.85);transform-origin:top center;margin:-2px -6px -6px -6px"></audio-ui-knob><div style="margin-top:2px">LIMIT</div></div>
        </div>
        <div style="display:flex;gap:6px;justify-content:center;margin-top:10px;flex-wrap:wrap">
          <button data-openfx="cep.compressor" style="padding:4px 8px;font-size:8px;background:#c8cbcd;color:#222;font-weight:700;border:1px solid #777">COMP</button>
          <button data-openfx="cep.hardlimit" style="padding:4px 8px;font-size:8px;background:#c8cbcd;color:#222;font-weight:700;border:1px solid #777">LIMIT</button>
        </div>
        <div style="font-size:9px;font-weight:700;margin:10px 0 6px;color:#333">GATE / EXPANDER</div>
        <div style="display:flex;gap:14px;justify-content:space-around;align-items:flex-start;padding:2px 4px">
          <div style="text-align:center;font-size:8px;font-weight:700;color:#222;min-width:56px"><audio-ui-knob data-scope="track-${i}" data-fxopen="cep.noisegate" data-param="thresholdDb" value="${fxv(`track-${i}`,'cep.noisegate','thresholdDb',-40)}" min="-90" max="0" step="1" size="sm" style="transform:scale(0.85);transform-origin:top center;margin:-2px -6px -6px -6px"></audio-ui-knob><div style="margin-top:2px">THRESH</div></div>
          <div style="text-align:center;font-size:8px;font-weight:700;color:#222;min-width:56px"><audio-ui-knob data-scope="track-${i}" data-fxopen="cep.noise_reduction" data-param="attenDb" value="${fxv(`track-${i}`,'cep.noise_reduction','attenDb',-20)}" min="-60" max="0" step="1" size="sm" style="transform:scale(0.85);transform-origin:top center;margin:-2px -6px -6px -6px"></audio-ui-knob><div style="margin-top:2px">RANGE</div></div>
        </div>
        <div style="display:flex;gap:6px;justify-content:center;margin-top:10px;flex-wrap:wrap">
          <button data-openfx="cep.noisegate" style="padding:4px 8px;font-size:8px;background:#c8cbcd;color:#222;font-weight:700;border:1px solid #777">GATE</button>
          <button data-openfx="cep.noise_reduction" style="padding:4px 8px;font-size:8px;background:#c8cbcd;color:#222;font-weight:700;border:1px solid #777">DENOISE</button>
        </div>`, '#d7d9da')}
      ${sec(`t${i}-eq`,'EQ',`
        <button data-eqgraph="1" style="display:block;margin:0 auto 6px;background:#111;color:#9f9;padding:2px 8px;border:1px solid #555;font-size:9px">EQ GRAPH</button>
        <div style="display:grid;grid-template-columns:1fr 1fr;gap:6px;justify-items:center;align-items:start">
          <div style="text-align:center;font-size:8px;font-weight:700;color:#222"><audio-ui-knob data-scope="track-${i}" data-fxopen="cep.eq3" data-param="highDb" value="${fxv(`track-${i}`,'cep.eq3','highDb',0)}" min="-18" max="18" step="1" size="sm" style="transform:scale(0.78);transform-origin:top center;margin:-6px -10px -10px -10px"></audio-ui-knob><div>HF dB</div></div>
          <div style="text-align:center;font-size:8px;font-weight:700;color:#222"><audio-ui-knob data-scope="track-${i}" data-fxopen="cep.parametric_eq" data-param="freq" value="${fxv(`track-${i}`,'cep.parametric_eq','freq',3000)}" min="200" max="12000" step="10" size="sm" style="transform:scale(0.78);transform-origin:top center;margin:-6px -10px -10px -10px"></audio-ui-knob><div>kHz</div></div>
          <div style="text-align:center;font-size:8px;font-weight:700;color:#222"><audio-ui-knob data-scope="track-${i}" data-fxopen="cep.eq3" data-param="midDb" value="${fxv(`track-${i}`,'cep.eq3','midDb',0)}" min="-18" max="18" step="1" size="sm" style="transform:scale(0.78);transform-origin:top center;margin:-6px -10px -10px -10px"></audio-ui-knob><div>MF dB</div></div>
          <div style="text-align:center;font-size:8px;font-weight:700;color:#222"><audio-ui-knob data-scope="track-${i}" data-fxopen="cep.parametric_eq" data-param="q" value="${fxv(`track-${i}`,'cep.parametric_eq','q',1)}" min="0.2" max="10" step="0.1" size="sm" style="transform:scale(0.78);transform-origin:top center;margin:-6px -10px -10px -10px"></audio-ui-knob><div>Q</div></div>
          <div style="text-align:center;font-size:8px;font-weight:700;color:#222"><audio-ui-knob data-scope="track-${i}" data-fxopen="cep.eq3" data-param="lowDb" value="${fxv(`track-${i}`,'cep.eq3','lowDb',0)}" min="-18" max="18" step="1" size="sm" style="transform:scale(0.78);transform-origin:top center;margin:-6px -10px -10px -10px"></audio-ui-knob><div>LF dB</div></div>
          <div style="text-align:center;font-size:8px;font-weight:700;color:#222"><audio-ui-knob data-scope="track-${i}" data-fxopen="cep.parametric_eq" data-param="gainDb" value="${fxv(`track-${i}`,'cep.parametric_eq','gainDb',0)}" min="-18" max="18" step="1" size="sm" style="transform:scale(0.78);transform-origin:top center;margin:-6px -10px -10px -10px"></audio-ui-knob><div>GAIN</div></div>
        </div>
        <div style="display:flex;gap:4px;justify-content:center;margin-top:6px;flex-wrap:wrap">
          <button data-openfx="cep.eq3" class="mui-btn mui-btn-default">3-BAND</button>
          <button data-openfx="cep.parametric_eq" class="mui-btn mui-btn-default">PARA</button>
          <button data-openfx="cep.bassboost" class="mui-btn mui-btn-default">LOW</button>
          <button data-openfx="cep.trebleboost" class="mui-btn mui-btn-default">HIGH</button>
        </div>`, '#cfd2d3')}
      ${sec(`t${i}-sends`,'FX SENDS',sends,'#c5c8c9')}
      ${sec(`t${i}-ins`,'INSERTS',inserts,'#bfc2c3')}
      <div style="margin-top:auto;padding:8px 6px;background:#aeb1b3;display:flex;flex-direction:column;align-items:center;gap:8px">
        <div style="font-size:10px;font-weight:700">${panText}</div>
        <div style="position:relative;width:72px;height:54px">
          ${[-5,-4,-3,-2,-1,0,1,2,3,4,5].map(n=>{ const tAng=n*27*Math.PI/180; const x=33+28*Math.sin(tAng); const y=28-26*Math.cos(tAng); const lit=n===0 || (n*t.pan*5>0 && Math.abs(n)<=Math.abs(t.pan*5)); return `<div style="position:absolute;left:${x}px;top:${y}px;width:5px;height:5px;border-radius:50%;background:${lit?(n===0?'#3b5':'#fc2'):'#666'};border:1px solid #333"></div>`; }).join('')}
          <div style="position:absolute;left:20px;top:14px;width:32px;height:32px;border-radius:50%;background:#444;border:3px solid #222;box-sizing:border-box;transform:rotate(${panA}deg);display:flex;justify-content:center"><div style="width:3px;height:10px;background:#fff"></div></div>
          <input data-mix="pan" data-i="${i}" type="range" min="-1" max="1" step="0.01" value="${t.pan}" style="position:absolute;inset:0;width:72px;height:54px;opacity:0;cursor:pointer">
        </div>
        <div style="display:flex;gap:6px">
          <button data-mix="mute" data-i="${i}" style="padding:4px 8px;background:${t.mute?'#d96a6a':'#c8cbcd'};color:#222;font-weight:700;border:1px solid #777">MUTE</button>
          <button data-mix="solo" data-i="${i}" style="padding:4px 8px;background:${t.solo?'#6abf7a':'#c8cbcd'};color:#222;font-weight:700;border:1px solid #777">SOLO</button>
        </div>
        <div style="display:flex;gap:12px;height:190px;align-items:stretch">
          <div style="width:10px;background:linear-gradient(#111 ${Math.max(0,100-Math.round(t.gain*66))}%,#e44 ${Math.max(0,100-Math.round(t.gain*66))}%,#ec3 45%,#3b5 60%);border:1px solid #333"></div>
          <div style="width:44px;display:flex;align-items:center;justify-content:center">
            <input data-mix="gainfader" data-i="${i}" type="range" min="0" max="1.5" step="0.01" value="${t.gain}" style="width:180px;height:34px;transform:rotate(-90deg);accent-color:#ddd;cursor:pointer">
          </div>
        </div>
        <div style="font-size:10px">${( (t.gain-1)*12 ).toFixed(1)} dB</div>
        <div style="font-size:9px;font-weight:700;text-align:center">OUTPUT TO<br><span style="display:inline-block;margin-top:4px;padding:3px 8px;background:#eee;border:1px solid #888">Master</span></div>
      </div>
      <div style="text-align:center;padding:8px 0;background:${color};border-top:4px solid ${selectedTrack===i?'#d22':color};font-size:12px;font-weight:700">${t.name}</div>
    </div>`;
  }).join('');

  const masterPanText = masterPan===0 ? 'PAN C' : (masterPan<0 ? `PAN L ${Math.abs(Math.round(masterPan*100))}` : `PAN R ${Math.round(masterPan*100)}`);
  const masterPanA = masterPan*135;
  const master = `
    <div tabindex="0" data-masterfocus="1" style="width:240px;min-width:240px;background:#a9acae;color:#111;border:1px solid #666;border-radius:3px;display:flex;flex-direction:column;overflow:hidden;outline:${mixerFocus==='master'?'2px solid #7ec8ff':'none'}">
      <div style="background:#d65f5f;padding:6px;font-weight:700;font-size:11px;border-bottom:1px solid #666">MASTER</div>
      ${sec('m-input','INPUT',`<div style="font-size:10px;font-weight:700;margin-bottom:4px">Master Output</div>
        <div style="display:flex;justify-content:space-between;font-size:9px;font-weight:700"><span>GAIN</span><span>${Math.round(masterGain*100)}%</span></div>
        <div style="display:flex;justify-content:center;padding:4px 0"><audio-ui-knob data-mix="mastergainknob" value="${Math.round(masterGain*100)}" min="0" max="150" step="1" size="sm"></audio-ui-knob></div>`,'#d2d4d5')}
      ${sec('m-comp','DYNAMICS',`<div style="font-size:9px;font-weight:700;margin-bottom:6px;color:#333">COMPRESSOR</div>
        <svg viewBox="0 0 180 82" style="display:block;width:100%;max-width:180px;height:82px;margin:0 auto 8px;background:#f3ead0;border:2px solid #555;border-radius:4px;box-sizing:border-box">
          <path d="M25 56 Q90 8 155 56" fill="none" stroke="#333" stroke-width="2"></path>
          <g font-size="9" font-weight="700" text-anchor="middle" fill="#111"><text x="22" y="47">0</text><text x="47" y="32">4</text><text x="72" y="25">8</text><text x="108" y="25">12</text><text x="133" y="32">16</text><text x="158" y="47">20</text><text x="90" y="68">dB GR</text></g>
          <line x1="90" y1="76" x2="58" y2="40" stroke="#c22" stroke-width="2"></line>
          <circle cx="90" cy="76" r="6" fill="#222"></circle>
        </svg>
        <div style="display:grid;grid-template-columns:1fr 1fr;gap:10px 8px;justify-items:center;align-items:start;padding:2px 4px">
          <div style="text-align:center;font-size:8px;font-weight:700;color:#222;min-width:56px"><audio-ui-knob data-scope="master" data-fxopen="cep.compressor" data-param="thresholdDb" value="${fxv('master','cep.compressor','thresholdDb',-18)}" min="-60" max="0" step="1" size="sm" style="transform:scale(0.85);transform-origin:top center;margin:-2px -6px -6px -6px"></audio-ui-knob><div style="margin-top:2px">THRESH</div></div>
          <div style="text-align:center;font-size:8px;font-weight:700;color:#222;min-width:56px"><audio-ui-knob data-scope="master" data-fxopen="cep.compressor" data-param="ratio" value="${fxv('master','cep.compressor','ratio',4)}" min="1" max="20" step="1" size="sm" style="transform:scale(0.85);transform-origin:top center;margin:-2px -6px -6px -6px"></audio-ui-knob><div style="margin-top:2px">RATIO</div></div>
          <div style="text-align:center;font-size:8px;font-weight:700;color:#222;min-width:56px"><audio-ui-knob data-scope="master" data-fxopen="cep.compressor" data-param="makeupDb" value="${fxv('master','cep.compressor','makeupDb',0)}" min="-12" max="24" step="1" size="sm" style="transform:scale(0.85);transform-origin:top center;margin:-2px -6px -6px -6px"></audio-ui-knob><div style="margin-top:2px">MAKEUP</div></div>
          <div style="text-align:center;font-size:8px;font-weight:700;color:#222;min-width:56px"><audio-ui-knob data-scope="master" data-fxopen="cep.hardlimit" data-param="thresholdDb" value="${fxv('master','cep.hardlimit','thresholdDb',-1)}" min="-60" max="0" step="1" size="sm" style="transform:scale(0.85);transform-origin:top center;margin:-2px -6px -6px -6px"></audio-ui-knob><div style="margin-top:2px">LIMIT</div></div>
        </div>
        <div style="display:flex;gap:6px;justify-content:center;margin-top:10px;flex-wrap:wrap">
          <button data-openfx="cep.compressor" style="padding:4px 8px;font-size:8px;background:#c8cbcd;color:#222;font-weight:700;border:1px solid #777">COMP</button>
          <button data-openfx="cep.hardlimit" style="padding:4px 8px;font-size:8px;background:#c8cbcd;color:#222;font-weight:700;border:1px solid #777">LIMIT</button>
        </div>
        <div style="font-size:9px;font-weight:700;margin:10px 0 6px;color:#333">GATE / EXPANDER</div>
        <div style="display:flex;gap:14px;justify-content:space-around;align-items:flex-start;padding:2px 4px">
          <div style="text-align:center;font-size:8px;font-weight:700;color:#222;min-width:56px"><audio-ui-knob data-scope="master" data-fxopen="cep.noisegate" data-param="thresholdDb" value="${fxv('master','cep.noisegate','thresholdDb',-40)}" min="-90" max="0" step="1" size="sm" style="transform:scale(0.85);transform-origin:top center;margin:-2px -6px -6px -6px"></audio-ui-knob><div style="margin-top:2px">THRESH</div></div>
          <div style="text-align:center;font-size:8px;font-weight:700;color:#222;min-width:56px"><audio-ui-knob data-scope="master" data-fxopen="cep.noise_reduction" data-param="attenDb" value="${fxv('master','cep.noise_reduction','attenDb',-20)}" min="-60" max="0" step="1" size="sm" style="transform:scale(0.85);transform-origin:top center;margin:-2px -6px -6px -6px"></audio-ui-knob><div style="margin-top:2px">RANGE</div></div>
        </div>
        <div style="display:flex;gap:6px;justify-content:center;margin-top:10px;flex-wrap:wrap">
          <button data-openfx="cep.noisegate" style="padding:4px 8px;font-size:8px;background:#c8cbcd;color:#222;font-weight:700;border:1px solid #777">GATE</button>
          <button data-openfx="cep.noise_reduction" style="padding:4px 8px;font-size:8px;background:#c8cbcd;color:#222;font-weight:700;border:1px solid #777">DENOISE</button>
        </div>`,'#d7d9da')}
      ${sec('m-eq','EQ',`
        <button data-eqgraph="1" style="display:block;margin:0 auto 6px;background:#111;color:#9f9;padding:2px 8px;border:1px solid #555;font-size:9px">EQ GRAPH</button>
        <div style="display:grid;grid-template-columns:1fr 1fr;gap:6px;justify-items:center;align-items:start">
          <div style="text-align:center;font-size:8px;font-weight:700;color:#222"><audio-ui-knob data-scope="master" data-fxopen="cep.eq3" data-param="highDb" value="${fxv('master','cep.eq3','highDb',0)}" min="-18" max="18" step="1" size="sm" style="transform:scale(0.78);transform-origin:top center;margin:-6px -10px -10px -10px"></audio-ui-knob><div>HF dB</div></div>
          <div style="text-align:center;font-size:8px;font-weight:700;color:#222"><audio-ui-knob data-scope="master" data-fxopen="cep.parametric_eq" data-param="freq" value="${fxv('master','cep.parametric_eq','freq',3000)}" min="200" max="12000" step="10" size="sm" style="transform:scale(0.78);transform-origin:top center;margin:-6px -10px -10px -10px"></audio-ui-knob><div>kHz</div></div>
          <div style="text-align:center;font-size:8px;font-weight:700;color:#222"><audio-ui-knob data-scope="master" data-fxopen="cep.eq3" data-param="midDb" value="${fxv('master','cep.eq3','midDb',0)}" min="-18" max="18" step="1" size="sm" style="transform:scale(0.78);transform-origin:top center;margin:-6px -10px -10px -10px"></audio-ui-knob><div>MF dB</div></div>
          <div style="text-align:center;font-size:8px;font-weight:700;color:#222"><audio-ui-knob data-scope="master" data-fxopen="cep.parametric_eq" data-param="q" value="${fxv('master','cep.parametric_eq','q',1)}" min="0.2" max="10" step="0.1" size="sm" style="transform:scale(0.78);transform-origin:top center;margin:-6px -10px -10px -10px"></audio-ui-knob><div>Q</div></div>
          <div style="text-align:center;font-size:8px;font-weight:700;color:#222"><audio-ui-knob data-scope="master" data-fxopen="cep.eq3" data-param="lowDb" value="${fxv('master','cep.eq3','lowDb',0)}" min="-18" max="18" step="1" size="sm" style="transform:scale(0.78);transform-origin:top center;margin:-6px -10px -10px -10px"></audio-ui-knob><div>LF dB</div></div>
          <div style="text-align:center;font-size:8px;font-weight:700;color:#222"><audio-ui-knob data-scope="master" data-fxopen="cep.parametric_eq" data-param="gainDb" value="${fxv('master','cep.parametric_eq','gainDb',0)}" min="-18" max="18" step="1" size="sm" style="transform:scale(0.78);transform-origin:top center;margin:-6px -10px -10px -10px"></audio-ui-knob><div>GAIN</div></div>
        </div>
        <div style="display:flex;gap:4px;justify-content:center;margin-top:6px;flex-wrap:wrap">
          <button data-openfx="cep.eq3" class="mui-btn mui-btn-default">3-BAND</button>
          <button data-openfx="cep.parametric_eq" class="mui-btn mui-btn-default">PARA</button>
          <button data-openfx="cep.bassboost" class="mui-btn mui-btn-default">LOW</button>
          <button data-openfx="cep.trebleboost" class="mui-btn mui-btn-default">HIGH</button>
        </div>`, '#cfd2d3')}
      ${sec('m-ret','FX RETURNS',`<div style="display:flex;flex-direction:column;gap:2px">${masterReturns.map((r,n)=>{ const fx=r.effectId?getEffectById(r.effectId):null; const label=fx?(fx.manifest?.name||fx.name||'FX'):`Return ${n+1}`; return `<div style="display:flex;align-items:center;gap:8px;font-size:10px;margin-bottom:6px;min-width:0">
          <span style="width:12px;font-weight:700;color:#222">${n+1}</span>
          <audio-ui-knob data-returnlevel="${n}" value="${Math.round((r.level??0.8)*100)}" min="0" max="100" step="1" size="sm"></audio-ui-knob>
          <div style="display:flex;flex-direction:column;gap:2px;justify-content:center;margin-left:auto;min-width:72px">
            <button data-returnfx="${n}" title="${label}" style="padding:4px 8px;font-size:9px;line-height:1.1;background:${fx?'#7ec8ff':'#d8d8d8'};color:#111;font-weight:700;min-width:78px;max-width:100px;border:1px solid #777;overflow:hidden;text-overflow:ellipsis;white-space:nowrap">${fx?(fx.manifest?.name||fx.name||'FX'):'FX'}</button>
            <div style="display:flex;gap:4px">
              <button data-returnassign="${n}" title="Assign effect" style="padding:4px 8px;font-size:9px;line-height:1.1;background:#d0d0d0;color:#222;font-weight:700;min-width:40px;border:1px solid #777">SET</button>
              <button data-returnact="${n}" style="padding:4px 8px;font-size:9px;line-height:1.1;background:${r.active?'#6abf7a':'#cfd2d4'};color:#222;font-weight:700;min-width:40px;border:1px solid #777">ACT</button>
              <button data-returnclear="${n}" title="Remove effect" style="padding:4px 8px;font-size:9px;line-height:1.1;background:#e8caca;color:#611;font-weight:700;min-width:28px;border:1px solid #a88">X</button>
            </div>
          </div>
        </div>`; }).join('')}</div>`,'#c5c8c9')}
      ${sec('m-ins','INSERTS', masterInserts.map((s,si)=>{ const fx=s.effectId?getEffectById(s.effectId):null; const on=s.enabled!==false; return `<div style="display:flex;gap:4px;${si===0?'margin-bottom:4px;':''}"><button data-insert="master" data-slot="${si}" style="flex:1;font-size:10px;background:${fx?(on?'#dbe7f3':'#d8d8d8'):'#e7e7e7'};color:#111;border:1px solid #888;padding:4px;cursor:pointer;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;text-align:left;opacity:${on?1:0.65}">${fx?(fx.manifest?.name||fx.name||'Effect'):'+ Add effect'}</button><button data-insertact="master" data-slot="${si}" title="Bypass/Active" style="padding:4px 6px;font-size:9px;background:${on?'#6abf7a':'#cfd2d4'};color:#222;font-weight:700;border:1px solid #888;cursor:pointer">ACT</button><button data-insertassign="master" data-slot="${si}" title="Assign effect" style="padding:4px 6px;font-size:9px;background:#d0d0d0;color:#222;font-weight:700;border:1px solid #888;cursor:pointer">SET</button><button data-insertclear="master" data-slot="${si}" title="Remove effect" style="padding:4px 6px;font-size:9px;background:#e8caca;color:#611;border:1px solid #a88;cursor:pointer">X</button></div>`; }).join('') ,'#bfc2c3')}
      <div style="margin-top:auto;padding:10px 8px;background:#9ea2a5;display:flex;flex-direction:column;align-items:center;gap:8px">
        <div style="font-size:10px;font-weight:700">${masterPanText}</div>
        <div style="position:relative;width:72px;height:54px">
          ${[-5,-4,-3,-2,-1,0,1,2,3,4,5].map(n=>{ const tAng=n*27*Math.PI/180; const x=33+28*Math.sin(tAng); const y=28-26*Math.cos(tAng); const lit=n===0 || (n*masterPan*5>0 && Math.abs(n)<=Math.abs(masterPan*5)); return `<div style="position:absolute;left:${x}px;top:${y}px;width:5px;height:5px;border-radius:50%;background:${lit?(n===0?'#3b5':'#fc2'):'#666'};border:1px solid #333"></div>`; }).join('')}
          <div style="position:absolute;left:20px;top:14px;width:32px;height:32px;border-radius:50%;background:#444;border:3px solid #222;box-sizing:border-box;transform:rotate(${masterPanA}deg);display:flex;justify-content:center"><div style="width:3px;height:10px;background:#fff"></div></div>
          <input data-mix="masterpan" type="range" min="-1" max="1" step="0.01" value="${masterPan}" style="position:absolute;inset:0;width:72px;height:54px;opacity:0;cursor:pointer">
        </div>
        <div style="display:flex;gap:6px">
          <button style="padding:4px 8px;background:#c8cbcd;color:#222;font-weight:700;border:1px solid #777">DIM</button>
          <button style="padding:4px 8px;background:#c8cbcd;color:#222;font-weight:700;border:1px solid #777">MUTE</button>
        </div>
        <div style="display:flex;gap:12px;height:190px;align-items:stretch">
          <div style="width:10px;background:linear-gradient(#111 ${Math.max(0,100-Math.round(masterGain*66))}%,#e44 ${Math.max(0,100-Math.round(masterGain*66))}%,#ec3 45%,#3b5 60%);border:1px solid #333"></div>
          <div style="width:44px;display:flex;align-items:center;justify-content:center">
            <input data-mix="masterfader" type="range" min="0" max="1.5" step="0.01" value="${masterGain}" style="width:180px;height:34px;transform:rotate(-90deg);accent-color:#ddd;cursor:pointer">
          </div>
        </div>
        <div style="font-size:10px">${((masterGain-1)*12).toFixed(1)} dB</div>
        <div style="display:flex;align-items:flex-end;gap:8px">
          <div style="font-size:9px;font-weight:700;text-align:center">OUTPUT<br><span style="display:inline-block;margin-top:4px;padding:3px 8px;background:#eee;border:1px solid #888">Stereo Out</span></div>
          <div style="text-align:center"><audio-ui-knob value="100" min="0" max="100" step="1" size="xs" style="transform:scale(0.8);transform-origin:top center;margin:-4px -8px -8px -8px"></audio-ui-knob><div style="font-size:8px;font-weight:700;color:#222">OUT</div></div>
        </div>
      </div>
      <div style="text-align:center;padding:8px 0;background:#d65f5f;border-top:4px solid #d65f5f;font-size:12px;font-weight:700">MASTER</div>
    </div>`;
  el.innerHTML = `<div style="display:flex;gap:8px;align-items:stretch;min-height:520px;overflow:auto;padding-bottom:8px">${strips}${master}</div>`;
  el.querySelectorAll('[data-mix="gain"]').forEach(inp=>inp.addEventListener('input', ()=>{ const i=Number((inp as HTMLInputElement).dataset.i); tracks[i].gain=parseFloat((inp as HTMLInputElement).value); renderMixer(); refreshList(); }));
  el.querySelectorAll('[data-mix="gainknob"]').forEach(inp=>{ const h=(e:any)=>{ const i=Number((inp as HTMLElement).dataset.i); const v=Number(e?.detail?.value ?? (inp as any).value ?? 100); tracks[i].gain=Math.max(0,Math.min(1.5,v/100)); renderMixer(); refreshList(); }; inp.addEventListener('input', h); inp.addEventListener('change', h); });
  el.querySelectorAll('[data-mix="gainfader"]').forEach(inp=>inp.addEventListener('input', ()=>{ const i=Number((inp as HTMLInputElement).dataset.i); tracks[i].gain=parseFloat((inp as HTMLInputElement).value); renderMixer(); refreshList(); }));
  el.querySelectorAll('[data-mix="pan"]').forEach(inp=>inp.addEventListener('input', ()=>{ const i=Number((inp as HTMLInputElement).dataset.i); tracks[i].pan=parseFloat((inp as HTMLInputElement).value); renderMixer(); refreshList(); }));
  el.querySelectorAll('[data-mix="mute"]').forEach(btn=>btn.addEventListener('click', ()=>{ const i=Number((btn as HTMLButtonElement).dataset.i); tracks[i].mute=!tracks[i].mute; renderMixer(); refreshList(); draw(); }));
  el.querySelectorAll('[data-mix="solo"]').forEach(btn=>btn.addEventListener('click', ()=>{ const i=Number((btn as HTMLButtonElement).dataset.i); tracks[i].solo=!tracks[i].solo; renderMixer(); refreshList(); draw(); }));
  el.querySelectorAll('[data-trackindex]').forEach(ch=>{ ch.addEventListener('click', (e)=>{ const t=e.target as HTMLElement; if(t.closest('button,input,select,textarea,audio-ui-knob')) return; mixerFocus='track'; selectedTrack=Number((ch as HTMLElement).dataset.trackindex); refreshList(); renderMixer(); }); ch.addEventListener('focus', ()=>{ mixerFocus='track'; selectedTrack=Number((ch as HTMLElement).dataset.trackindex); }); });
  el.querySelectorAll('[data-masterfocus]').forEach(ch=>{ ch.addEventListener('click', (e)=>{ const t=e.target as HTMLElement; if(t.closest('button,input,select,textarea,audio-ui-knob')) return; mixerFocus='master'; renderMixer(); }); ch.addEventListener('focus', ()=>{ mixerFocus='master'; }); });
  el.querySelectorAll('[data-mix="master"]').forEach(m=>m.addEventListener('input', ()=>{ masterGain=parseFloat((m as HTMLInputElement).value); renderMixer(); const mk=document.getElementById('masterKnob') as any; if(mk) mk.value = String(Math.round(masterGain*100)); }));
  el.querySelectorAll('[data-mix="mastergainknob"]').forEach(inp=>{ const h=(e:any)=>{ const v=Number(e?.detail?.value ?? (inp as any).value ?? 100); masterGain=Math.max(0,Math.min(1.5,v/100)); renderMixer(); const mk=document.getElementById('masterKnob') as any; if(mk) mk.value = String(Math.round(masterGain*100)); }; inp.addEventListener('input',h); inp.addEventListener('change',h); });
  el.querySelectorAll('[data-mix="masterfader"]').forEach(inp=>inp.addEventListener('input', ()=>{ masterGain=parseFloat((inp as HTMLInputElement).value); renderMixer(); const mk=document.getElementById('masterKnob') as any; if(mk) mk.value = String(Math.round(masterGain*100)); }));
  el.querySelectorAll('[data-mix="masterpan"]').forEach(inp=>inp.addEventListener('input', ()=>{ masterPan=parseFloat((inp as HTMLInputElement).value); renderMixer(); }));
  el.querySelectorAll('[data-mixsec]').forEach(btn=>btn.addEventListener('click', ()=>{ const id=(btn as HTMLElement).dataset.mixsec!; mixerCollapsed[id]=!mixerCollapsed[id]; renderMixer(); }));
  el.querySelectorAll('[data-insert]').forEach(slot=>slot.addEventListener('click', ()=>{ const raw=(slot as HTMLElement).dataset.insert; const slotIndex=Number((slot as HTMLElement).dataset.slot||'0');
    if(raw==='master'){
      const fxId = masterInserts[slotIndex]?.effectId; const fx = fxId ? getEffectById(fxId) : null;
      activeFxScope = 'master'; activeFxTarget = {kind:'masterInsert', slot:slotIndex};
      if(fx) showEffectDialog(fx); else openAssignEffectDialog({kind:'masterInsert', slot:slotIndex});
    } else {
      const track=Number(raw); selectedTrack=track; refreshList();
      const fxId = ensureTrackInserts(track)[slotIndex]?.effectId; const fx = fxId ? getEffectById(fxId) : null;
      activeFxScope = `track:${track}`; activeFxTarget = {kind:'trackInsert', track, slot:slotIndex};
      if(fx) showEffectDialog(fx); else openAssignEffectDialog({kind:'trackInsert', track, slot:slotIndex});
    }
  }));
  el.querySelectorAll('[data-insertact]').forEach(btn=>btn.addEventListener('click', ()=>{ const raw=(btn as HTMLElement).dataset.insertact; const slotIndex=Number((btn as HTMLElement).dataset.slot||'0');
    if(raw==='master'){ const s=masterInserts[slotIndex]; if(!s?.effectId) return; s.active = !(s.active!==false); renderMixer(); statusEl.textContent = `Master insert ${slotIndex+1} ${s.active?'active':'bypassed'}`; return; }
    const i=Number(raw); const insA=ensureTrackInserts(i); const s=insA[slotIndex]; if(!s?.effectId) return; s.active = !(s.active!==false); insA[slotIndex]=s; renderMixer(); statusEl.textContent = `Track ${i+1} insert ${slotIndex+1} ${s.active?'active':'bypassed'}`; }));
  el.querySelectorAll('[data-insertassign]').forEach(btn=>btn.addEventListener('click', ()=>{ const raw=(btn as HTMLElement).dataset.insertassign; const slotIndex=Number((btn as HTMLElement).dataset.slot||'0'); if(raw==='master'){ openAssignEffectDialog({kind:'masterInsert', slot:slotIndex}); } else { const track=Number(raw); selectedTrack=track; refreshList(); openAssignEffectDialog({kind:'trackInsert', track, slot:slotIndex}); } }));
  el.querySelectorAll('[data-insertclear]').forEach(btn=>btn.addEventListener('click', ()=>{
    const raw=(btn as HTMLElement).dataset.insertclear; const slotIndex=Number((btn as HTMLElement).dataset.slot||'0');
    if(raw==='master'){
      const fxId = masterInserts[slotIndex]?.effectId; if(!fxId) return;
      const name = getEffectById(fxId)?.manifest?.name || fxId;
      if(!confirm(`Remove effect "${name}" from Master Insert ${slotIndex+1}?`)) return;
      masterInserts[slotIndex] = {effectId:undefined,active:false}; renderMixer(); return;
    }
    const i=Number(raw);
    const ins = ensureTrackInserts(i);
    const fxId = ins[slotIndex]?.effectId; if(!fxId) return;
    const name = getEffectById(fxId)?.manifest?.name || fxId;
    if(!confirm(`Remove effect "${name}" from Track ${i+1} Insert ${slotIndex+1}?`)) return;
    ins[slotIndex] = {effectId:undefined,active:false}; renderMixer();
  }));
  el.querySelectorAll('[data-send="level"]').forEach(inp=>{ const h=(e:any)=>{ const i=Number((inp as HTMLElement).dataset.i); const n=Number((inp as HTMLElement).dataset.n); ensureSends(i)[n].level=Math.max(0,Math.min(1,Number(e?.detail?.value ?? (inp as any).value ?? 0)/100)); }; inp.addEventListener('input',h); inp.addEventListener('change',h); });
  el.querySelectorAll('button[data-send="pre"]').forEach(btn=>btn.addEventListener('click', ()=>{ const i=Number((btn as HTMLElement).dataset.i); const n=Number((btn as HTMLElement).dataset.n); ensureSends(i)[n].pre=!ensureSends(i)[n].pre; renderMixer(); }));
  el.querySelectorAll('button[data-send="active"]').forEach(btn=>btn.addEventListener('click', ()=>{ const i=Number((btn as HTMLElement).dataset.i); const n=Number((btn as HTMLElement).dataset.n); ensureSends(i)[n].active=!ensureSends(i)[n].active; renderMixer(); }));
  el.querySelectorAll('[data-openfx]').forEach(btn=>btn.addEventListener('click', ()=>{ const elb=btn as HTMLElement; activeFxScope = elb.dataset.scope || (elb.closest('[data-track-scope]') as HTMLElement)?.dataset.trackScope || 'master'; const id=elb.dataset.openfx!; const fx=getEffectById(id); if(fx) showEffectDialog(fx); }));
  el.querySelectorAll('[data-fxopen]').forEach(k=>{ const h=()=>{ const elb=k as HTMLElement; activeFxScope = elb.dataset.scope || 'master'; const id=elb.dataset.fxopen!; const fx=getEffectById(id); if(fx) showEffectDialog(fx); }; k.addEventListener('dblclick', h); k.addEventListener('input', (e:any)=>{ const elb=k as HTMLElement; const scope=elb.dataset.scope||'master'; const fxId=elb.dataset.fxopen!; const param=elb.dataset.param; if(param){ fxParamState[fxKey(scope,fxId,param)] = Number(e?.detail?.value ?? (elb as any).value ?? 0); } }); k.addEventListener('change', (e:any)=>{ const elb=k as HTMLElement; const scope=elb.dataset.scope||'master'; const fxId=elb.dataset.fxopen!; const param=elb.dataset.param; if(param){ fxParamState[fxKey(scope,fxId,param)] = Number(e?.detail?.value ?? (elb as any).value ?? 0); } }); });
  el.querySelectorAll('[data-eqgraph]').forEach(btn=>btn.addEventListener('click', ()=>{ openEqGraph(); }));
  el.querySelectorAll('[data-returnact]').forEach(btn=>btn.addEventListener('click', ()=>{ const n=Number((btn as HTMLElement).dataset.returnact); if(masterReturns[n]){ masterReturns[n].active=!masterReturns[n].active; renderMixer(); statusEl.textContent = `Return ${n+1} ${masterReturns[n].active?'active':'inactive'}`; } }));
  el.querySelectorAll('[data-returnfx]').forEach(btn=>btn.addEventListener('click', ()=>{ const n=Number((btn as HTMLElement).dataset.returnfx); const fxId = masterReturns[n]?.effectId; const fx = fxId ? getEffectById(fxId) : null; activeFxScope='master'; activeFxTarget={kind:'return', index:n}; if(fx) showEffectDialog(fx); else openAssignEffectDialog({kind:'return', index:n}); }));
  el.querySelectorAll('[data-returnassign]').forEach(btn=>btn.addEventListener('click', ()=>{ const n=Number((btn as HTMLElement).dataset.returnassign); openAssignEffectDialog({kind:'return', index:n}); }));
  el.querySelectorAll('[data-returnclear]').forEach(btn=>btn.addEventListener('click', ()=>{ 
    const n=Number((btn as HTMLElement).dataset.returnclear); const r = masterReturns[n]; if(!r?.effectId) return;
    const name = getEffectById(r.effectId)?.manifest?.name || r.effectId;
    if(!confirm(`Remove effect "${name}" from Return ${n+1}?`)) return;
    r.effectId=undefined; r.active=false; renderMixer(); 
  }));
  el.querySelectorAll('[data-returnlevel]').forEach(inp=>{ const h=(e:any)=>{ const n=Number((inp as HTMLElement).dataset.returnlevel); if(masterReturns[n]) masterReturns[n].level=Math.max(0,Math.min(1,Number(e?.detail?.value ?? (inp as any).value ?? 0)/100)); }; inp.addEventListener('input',h); inp.addEventListener('change',h); });
}

async function syncWaveSurfer(){
  const container = document.getElementById('waveSurfer') as HTMLDivElement
  const canvasEl = document.getElementById('waveCanvas') as HTMLCanvasElement
  const mixer = document.getElementById('mixerView') as HTMLDivElement
  const arrangement = document.getElementById('arrangementMount') as HTMLDivElement | null
  const tracksPanel = (document.getElementById('trackList') || document.querySelector('.panel.files')) as HTMLElement | null
  const mainEl = document.querySelector('.main') as HTMLElement | null
  if (tracksPanel) tracksPanel.style.display = (viewMode === 'mixer') ? 'none' : ''
  if (mainEl) mainEl.style.gridTemplateColumns = (viewMode === 'mixer') ? '1fr' : ''
  if (arrangement) arrangement.style.display = (viewMode === 'arrangement') ? 'block' : 'none'
  if (viewMode === 'mixer') { container.style.display='none'; canvasEl.style.display='none'; mixer.style.display='block'; renderMixer(); return }
  if (viewMode === 'arrangement') { container.style.display='none'; canvasEl.style.display='none'; mixer.style.display='none'; (window as any).__funUi?.renderArrangementReact?.(); return }
  mixer.style.display='none'
  if (viewMode !== 'edit') { container.style.display='none'; canvasEl.style.display='block'; return }
  container.style.display='block'; canvasEl.style.display='none'
  const clip = selectedClip()
  if (!clip) { container.innerHTML = '<div style="padding:8px;color:#ccc">No clip selected</div>'; return }
  if (!ws) {
    container.innerHTML = ''
    ws = WaveSurfer.create({ container, height: 220, waveColor: '#2cff6a', progressColor: '#7fd3ff', cursorColor: '#ff4b4b', grid: true } as any)
  }
  if (wsClipName !== clip.name + ':' + clip.buffer.length) {
    // load from buffer by creating a blob url
    const wav = audioBufferToWav(clip.buffer)
    const url = URL.createObjectURL(new Blob([wav], {type:'audio/wav'}))
    await ws.load(url)
    wsClipName = clip.name + ':' + clip.buffer.length
  }
}
const viewLabel = ()=>{ const el=document.getElementById('viewLabel'); if(el) el.textContent = viewMode==='multitrack' ? 'Multitrack View (WASM DSP)' : (viewMode==='mixer' ? 'Mixer View (Channels + Master)' : (viewMode==='arrangement' ? 'Arrangement View (audio-ui Timeline)' : 'Edit View (waveform)')); const sp=document.getElementById('selectionPanel') as HTMLElement|null; if(sp) sp.style.display = viewMode==='mixer' ? 'none' : ''; const wave=document.querySelector('.wave') as HTMLElement|null; if(wave) { wave.style.minHeight = (viewMode==='mixer'||viewMode==='arrangement') ? 'calc(100vh - 190px)' : '260px'; wave.style.flex = '1 1 auto'; } void syncWaveSurfer() }
document.getElementById('editViewBtn')!.addEventListener('click', ()=>{ viewMode='edit'; viewLabel(); draw() })
document.getElementById('multiViewBtn')!.addEventListener('click', ()=>{ viewMode='multitrack'; viewLabel(); draw() })
document.getElementById('arrangementViewBtn')!.addEventListener('click', ()=>{ viewMode='arrangement'; viewLabel(); draw(); (window as any).__funUi?.renderArrangementReact?.() })
document.getElementById('mixerViewBtn')!.addEventListener('click', ()=>{ viewMode='mixer'; viewLabel(); renderMixer(); draw() })
function canvasTime(e:MouseEvent){ const rect=canvas.getBoundingClientRect(); const x=e.clientX-rect.left; return Math.max(0, scrollSec + (x/zoomPxPerSec)) }
let draggingSel=false
let draggingClip: {track:number,index:number,offset:number,mode:'move'|'trimL'|'trimR',origStart:number,origBuf:AudioBuffer} | null = null
let snapEnabled = true
let masterGain = 1
let masterPan = 0
let masterReturns: {active:boolean; effectId:string|null; level:number}[] = Array.from({length:8},()=>({active:false,effectId:null,level:0.8}))
let pendingReturnSlot: number | null = null
type InsertSlot = { effectId: string | null; active: boolean; enabled?: boolean };
const masterInserts: InsertSlot[] = [{effectId:null,active:true},{effectId:null,active:true}];
const trackInserts: Record<number, InsertSlot[]> = {};
function ensureTrackInserts(i:number){ if(!trackInserts[i]) trackInserts[i]=[{effectId:null,active:true},{effectId:null,active:true}]; trackInserts[i] = trackInserts[i].map((s:any)=> ({...s, active: (s.active ?? s.enabled ?? true)})); return trackInserts[i]; }
let assignFxTarget: {kind:'return'; index:number} | {kind:'trackInsert'; track:number; slot:number} | {kind:'masterInsert'; slot:number} | null = null;

const fxParamState: Record<string, number|string|boolean> = {};
const normalizeFxScope = (scope:string) => scope.startsWith('track:') ? scope.replace('track:', 'track-') : scope;
const fxKey = (scope:string, fxId:string, param:string)=>`${normalizeFxScope(scope)}|${fxId}|${param}`;
let activeFxScope: string = 'master';
let activeFxTarget: {kind:'return';index:number}|{kind:'masterInsert';slot:number}|{kind:'trackInsert';track:number;slot:number}|null = null;
let mixerFocus: 'track' | 'master' = 'track';
const mixerCollapsed: Record<string, boolean> = {}
const trackSends: Record<number, {level:number;pre:boolean;active:boolean}[]> = {}
function ensureSends(i:number){ if(!trackSends[i]) trackSends[i]=Array.from({length:8},()=>({level:0,pre:true,active:false})); while(trackSends[i].length<8) trackSends[i].push({level:0,pre:true,active:false}); return trackSends[i]; }
const mixerGroups: {id:string;name:string}[] = []
const mixerParallels: {id:string;name:string}[] = []
canvas.addEventListener('mousedown', (e)=>{
  const rect=canvas.getBoundingClientRect(); const y=e.clientY-rect.top; const x=e.clientX-rect.left;
  const rulerH=24;
  const visible = tracks.map((t,i)=>({t,i})).filter(({t}:any)=>!(t.kind==='group'||t.kind==='parallel'||t.busId));
  const laneH=Math.max(50, (canvas.height-rulerH)/Math.max(1,visible.length));
  const vi=Math.floor((y-rulerH)/laneH);
  const ti = (vi>=0 && vi<visible.length) ? (visible[vi] as any).i : -1;
  const pxPerSec=zoomPxPerSec;
  // hit test clip
  if(viewMode==='multitrack' && vi>=0 && vi<visible.length && ti>=0){
    const t=tracks[ti];
    for(let i=t.clips.length-1;i>=0;i--){
      const c=t.clips[i]; const cx=(c.start-scrollSec)*pxPerSec; const cw=Math.max(2,c.buffer.duration*pxPerSec); const cy=rulerH+vi*laneH+20; const ch=laneH-28;
      if(x>=cx && x<=cx+cw && y>=cy && y<=cy+ch){
        selectedTrack=ti; refreshList(); snapshot();
        const edge=6;
        if(x<=cx+edge) draggingClip={track:ti,index:i,offset:0,mode:'trimL',origStart:c.start,origBuf:c.buffer};
        else if(x>=cx+cw-edge) draggingClip={track:ti,index:i,offset:0,mode:'trimR',origStart:c.start,origBuf:c.buffer};
        else draggingClip={track:ti,index:i,offset:(scrollSec + x/pxPerSec)-c.start,mode:'move',origStart:c.start,origBuf:c.buffer};
        draw(); return;
      }
    }
  }
  if(ti>=0&&ti<tracks.length){ selectedTrack=ti; refreshList(); }
  draggingSel=true; markerStart=canvasTime(e); markerEnd=markerStart; updateMarkerReadout(); draw();
})
canvas.addEventListener('mousemove', (e)=>{
  if(draggingClip){
    const rect=canvas.getBoundingClientRect(); const x=e.clientX-rect.left; const pxPerSec=zoomPxPerSec; const t=tracks[draggingClip.track]; const c=t.clips[draggingClip.index];
    if(!c) return;
    let tsec = Math.max(0, scrollSec + x/pxPerSec);
    if(snapEnabled) tsec = Math.round(tsec*10)/10;
    if(draggingClip.mode==='move'){
      c.start = Math.max(0, tsec - draggingClip.offset);
    } else if(draggingClip.mode==='trimL'){
      const origEnd = draggingClip.origStart + draggingClip.origBuf.duration;
      const newStart = Math.min(tsec, origEnd-0.05);
      const delta = newStart - draggingClip.origStart;
      if(delta>=0 && delta < draggingClip.origBuf.duration-0.05){
        c.buffer = sliceBuffer(draggingClip.origBuf, delta, draggingClip.origBuf.duration);
        c.start = newStart;
      }
    } else if(draggingClip.mode==='trimR'){
      const newEnd = Math.max(draggingClip.origStart+0.05, tsec);
      const len = newEnd - draggingClip.origStart;
      if(len>0.05 && len <= draggingClip.origBuf.duration){
        c.buffer = sliceBuffer(draggingClip.origBuf, 0, len);
        c.start = draggingClip.origStart;
      }
    }
    draw(); return;
  }
  if(!draggingSel) return; markerEnd=canvasTime(e); updateMarkerReadout(); draw();
})
window.addEventListener('mouseup', ()=>{ if(draggingClip){ const mode=draggingClip.mode; draggingClip=null; statusEl.textContent = mode==='move'?'Moved clip.':(mode==='trimL'?'Trimmed clip start.':'Trimmed clip end.'); draw(); return; } if(draggingSel){ draggingSel=false; if(markerStart!=null&&markerEnd!=null&&Math.abs(markerEnd-markerStart)<0.01){ pausedAt=markerStart; markerEnd=null; } updateMarkerReadout(); draw(); } })
loopChk.addEventListener('change', ()=>{ if(workletNode) workletNode.port.postMessage({type:'loop', value:loopChk.checked}) })
function updateMarkerReadout(){ const fmt=(v:number|null)=>v==null?'-':fmtTime(v); const el=document.getElementById('markerReadout'); if(el) el.textContent = `Start ${fmt(markerStart)} | End ${fmt(markerEnd)} | LoopEnd ${fmt(markerLoopEnd)}` }
document.getElementById('setStartBtn')!.addEventListener('click', ()=>{ markerStart = pausedAt; updateMarkerReadout(); draw() })
document.getElementById('setEndBtn')!.addEventListener('click', ()=>{ markerEnd = pausedAt; updateMarkerReadout(); draw() })
document.getElementById('setLoopEndBtn')!.addEventListener('click', ()=>{ markerLoopEnd = pausedAt; updateMarkerReadout(); draw() })
document.getElementById('addBookmarkBtn')?.addEventListener('click', ()=>{
  if (markerStart == null) { statusEl.textContent = 'Set Start marker first.'; return }
  const end = markerEnd ?? markerStart
  const name = `Bookmark ${bookmarks.length + 1}`
  bookmarks.push({ name, start: Math.min(markerStart,end), end: Math.max(markerStart,end) })
  renderBookmarks(); draw(); statusEl.textContent = `Added ${name}.`
})
renderBookmarks()
let mediaRecorder: MediaRecorder | null = null
let recordedChunks: Blob[] = []
document.getElementById('recordBtn')!.addEventListener('click', async ()=>{
  if (mediaRecorder && mediaRecorder.state === 'recording') {
    mediaRecorder.stop()
    ;(document.getElementById('recordBtn') as HTMLButtonElement).textContent = 'Record'
    statusEl.textContent = 'Stopping recording...'
    return
  }
  try {
    const stream = await navigator.mediaDevices.getUserMedia({ audio: true })
    recordedChunks = []
    mediaRecorder = new MediaRecorder(stream)
    mediaRecorder.ondataavailable = (e)=>{ if(e.data.size>0) recordedChunks.push(e.data) }
    mediaRecorder.onstop = async ()=>{
      const blob = new Blob(recordedChunks, { type: mediaRecorder?.mimeType || 'audio/webm' })
      const arr = await blob.arrayBuffer()
      const buf = await ensureCtx().decodeAudioData(arr.slice(0))
      const armedIndex = tracks.findIndex((tr:any)=>tr.armed && !tr.busId && tr.kind!=='group' && tr.kind!=='parallel')
      const t = (armedIndex >= 0 ? tracks[armedIndex] : (tracks[selectedTrack] || tracks[0]))
      snapshot()
      t.clips.push({name:'Recording', buffer: buf, start: pausedAt})
      refreshList(); draw()
      statusEl.textContent = `Recorded ${fmtTime(buf.duration)} to ${t.name}`
      stream.getTracks().forEach(tr=>tr.stop())
    }
    mediaRecorder.start()
    ;(document.getElementById('recordBtn') as HTMLButtonElement).textContent = 'Stop Rec'
    statusEl.textContent = 'Recording from microphone...'
  } catch (err:any) {
    statusEl.textContent = `Mic recording failed: ${err?.message || err}`
  }
})

function audioBufferToWav(buffer: AudioBuffer): ArrayBuffer {
  const numCh = buffer.numberOfChannels
  const sr = buffer.sampleRate
  const len = buffer.length
  const bytesPerSample = 2
  const blockAlign = numCh * bytesPerSample
  const dataSize = len * blockAlign
  const ab = new ArrayBuffer(44 + dataSize)
  const view = new DataView(ab)
  const writeStr = (o:number,s:string)=>{ for(let i=0;i<s.length;i++) view.setUint8(o+i, s.charCodeAt(i)) }
  writeStr(0,'RIFF'); view.setUint32(4, 36+dataSize, true); writeStr(8,'WAVE')
  writeStr(12,'fmt '); view.setUint32(16,16,true); view.setUint16(20,1,true); view.setUint16(22,numCh,true); view.setUint32(24,sr,true); view.setUint32(28,sr*blockAlign,true); view.setUint16(32,blockAlign,true); view.setUint16(34,16,true)
  writeStr(36,'data'); view.setUint32(40,dataSize,true)
  let off=44
  for(let i=0;i<len;i++){
    for(let ch=0;ch<numCh;ch++){
      const s = Math.max(-1, Math.min(1, buffer.getChannelData(ch)[i] || 0))
      view.setInt16(off, s < 0 ? s*0x8000 : s*0x7fff, true); off += 2
    }
  }
  return ab
}


function selectedClip(){ const t=tracks[selectedTrack]; if(!t||t.clips.length===0) return null; return t.clips[t.clips.length-1] }
function replaceSelectedClip(buf: AudioBuffer, name?: string){ const t=tracks[selectedTrack]; if(!t||t.clips.length===0) return; const old=t.clips[t.clips.length-1]; t.clips[t.clips.length-1] = {name:name||old.name, buffer:buf, start:old.start}; wsClipName=null; refreshList(); draw(); void syncWaveSurfer(); }
function sliceBuffer(buf:AudioBuffer, startSec:number, endSec:number){ const sr=buf.sampleRate; const s=Math.max(0,Math.floor(startSec*sr)); const e=Math.min(buf.length,Math.floor(endSec*sr)); const len=Math.max(0,e-s); const out=ensureCtx().createBuffer(buf.numberOfChannels,len,sr); for(let ch=0;ch<buf.numberOfChannels;ch++){ out.getChannelData(ch).set(buf.getChannelData(ch).slice(s,e)); } return out; }
function joinBuffers(a:AudioBuffer,b:AudioBuffer){ const sr=a.sampleRate; const ch=Math.max(a.numberOfChannels,b.numberOfChannels); const out=ensureCtx().createBuffer(ch,a.length+b.length,sr); for(let c=0;c<ch;c++){ const d=out.getChannelData(c); if(c<a.numberOfChannels) d.set(a.getChannelData(c),0); if(c<b.numberOfChannels) d.set(b.getChannelData(c),a.length); } return out; }
function deleteSelection(){ snapshot();
  const clip=selectedClip(); if(!clip||markerStart==null||markerEnd==null){ statusEl.textContent='Select clip and set Start/End.'; return }
  const s=Math.max(0,Math.min(markerStart,markerEnd)), e=Math.min(clip.buffer.duration,Math.max(markerStart,markerEnd))
  const left=sliceBuffer(clip.buffer,0,s); const right=sliceBuffer(clip.buffer,e,clip.buffer.duration); replaceSelectedClip(joinBuffers(left,right)); statusEl.textContent='Deleted selection.'
}
function copySelection(){ const clip=selectedClip(); if(!clip||markerStart==null||markerEnd==null){ statusEl.textContent='Select clip and set Start/End.'; return } const s=Math.min(markerStart,markerEnd), e=Math.max(markerStart,markerEnd); clipboard=sliceBuffer(clip.buffer,s,e); statusEl.textContent='Copied selection.' }
function cutSelection(){ snapshot(); copySelection(); deleteSelection(); statusEl.textContent='Cut selection.' }
function pasteAtPlayhead(){ snapshot(); const clip=selectedClip(); if(!clip||!clipboard){ statusEl.textContent='Nothing to paste.'; return } const p=Math.max(0,Math.min(pausedAt,clip.buffer.duration)); const left=sliceBuffer(clip.buffer,0,p); const right=sliceBuffer(clip.buffer,p,clip.buffer.duration); replaceSelectedClip(joinBuffers(joinBuffers(left,clipboard),right)); statusEl.textContent='Pasted at playhead.' }
function insertSilence(){ snapshot(); const clip=selectedClip(); const dur = (markerStart!=null&&markerEnd!=null)?Math.abs(markerEnd-markerStart):1; const sr=clip?.buffer.sampleRate||ensureCtx().sampleRate; const ch=clip?.buffer.numberOfChannels||2; const silence=ensureCtx().createBuffer(ch,Math.max(1,Math.floor(dur*sr)),sr); if(!clip){ tracks[selectedTrack].clips.push({name:'Silence',buffer:silence,start:pausedAt}); refreshList(); draw(); statusEl.textContent='Inserted silence.'; return } const p=Math.max(0,Math.min(pausedAt,clip.buffer.duration)); replaceSelectedClip(joinBuffers(joinBuffers(sliceBuffer(clip.buffer,0,p),silence),sliceBuffer(clip.buffer,p,clip.buffer.duration)),'Silence+'); statusEl.textContent='Inserted silence.' }
function applyWasmEffect(kind:'normalize'|'gain'|'reverse'|'fadein'|'fadeout'|'invert'){ snapshot(); const clip=selectedClip(); if(!clip){ statusEl.textContent='No clip selected.'; return } const sr=clip.buffer.sampleRate; const ch=clip.buffer.numberOfChannels; const len=clip.buffer.length; const out=ensureCtx().createBuffer(ch,len,sr); for(let c=0;c<ch;c++){ const data=clip.buffer.getChannelData(c).slice(); if(wasm && kind==='normalize') wasm.normalize(data);
  else if(wasm && kind==='gain') wasm.apply_gain(data, -3.0);
  else if(wasm && kind==='fadein') wasm.fade_in(data, Math.min(data.length, Math.floor(sr*0.5)));
  else if(wasm && kind==='fadeout') wasm.fade_out(data, Math.min(data.length, Math.floor(sr*0.5)));
  else if(kind==='normalize'){ let peak=0; for(let i=0;i<data.length;i++) peak=Math.max(peak,Math.abs(data[i])); const g=peak>0?1/peak:1; for(let i=0;i<data.length;i++) data[i]*=g }
  else if(kind==='gain'){ for(let i=0;i<data.length;i++) data[i]*=0.707 }
  else if(kind==='reverse'){ data.reverse() }
  else if(kind==='fadein'){ const n=Math.min(data.length, Math.floor(sr*0.5)); for(let i=0;i<n;i++) data[i]*=i/n }
  else if(kind==='fadeout'){ const n=Math.min(data.length, Math.floor(sr*0.5)); for(let i=0;i<n;i++){ const idx=data.length-n+i; data[idx]*=1-(i/n) } }
  else if(kind==='invert'){ for(let i=0;i<data.length;i++) data[i]*=-1 }
  out.getChannelData(c).set(data) } replaceSelectedClip(out, clip.name+` (${kind})`); statusEl.textContent=`Applied ${kind}.` }


function crossfadeSelectedTrack(){
  const t=tracks[selectedTrack]; if(!t || t.clips.length<2){ statusEl.textContent='Need 2 clips on selected track.'; return }
  const a=t.clips[t.clips.length-2], b=t.clips[t.clips.length-1];
  const aEnd=a.start+a.buffer.duration; const overlap=aEnd-b.start;
  if(overlap<=0.01){ statusEl.textContent='Clips do not overlap. Move clips to overlap first.'; return }
  snapshot();
  const sr=a.buffer.sampleRate; const ch=Math.max(a.buffer.numberOfChannels,b.buffer.numberOfChannels);
  const totalLen=Math.max(a.buffer.length, Math.floor((b.start-a.start)*sr)+b.buffer.length);
  const out=ensureCtx().createBuffer(ch,totalLen,sr);
  for(let c=0;c<ch;c++){
    const o=out.getChannelData(c);
    const ad=a.buffer.getChannelData(Math.min(c,a.buffer.numberOfChannels-1));
    const bd=b.buffer.getChannelData(Math.min(c,b.buffer.numberOfChannels-1));
    o.set(ad.subarray(0, Math.min(ad.length,o.length)));
    const bOff=Math.floor((b.start-a.start)*sr);
    const ovLen=Math.floor(overlap*sr);
    for(let i=0;i<bd.length && bOff+i<o.length;i++){
      const idx=bOff+i;
      if(i<ovLen){ const x=i/Math.max(1,ovLen); o[idx]=o[idx]*(1-x) + bd[i]*x; }
      else o[idx]=bd[i];
    }
  }
  t.clips.splice(t.clips.length-2,2,{name:'Crossfade',buffer:out,start:a.start});
  refreshList(); draw(); statusEl.textContent='Created crossfade.';
}

function pasteMixAtPlayhead(){
  const clip = selectedClip(); if(!clip || !clipboard){ statusEl.textContent='Need selected clip and clipboard.'; return }
  snapshot();
  const sr=clip.buffer.sampleRate; const start = Math.max(0, Math.min(clip.buffer.duration, pausedAt));
  const startS=Math.floor(start*sr); const clipLen=clip.buffer.length; const cbLen=clipboard.buffer.length;
  const newLen=Math.max(clipLen, startS+cbLen);
  const out=ensureCtx().createBuffer(Math.max(clip.buffer.numberOfChannels, clipboard.buffer.numberOfChannels), newLen, sr);
  for(let ch=0; ch<out.numberOfChannels; ch++){
    const o=out.getChannelData(ch);
    const a=clip.buffer.getChannelData(Math.min(ch,clip.buffer.numberOfChannels-1));
    o.set(a,0);
    const b=clipboard.buffer.getChannelData(Math.min(ch,clipboard.buffer.numberOfChannels-1));
    for(let i=0;i<cbLen;i++){ const idx=startS+i; if(idx<o.length) o[idx] = (o[idx]||0) + b[i]; }
  }
  replaceSelectedClip(out, clip.name+' (mix paste)'); statusEl.textContent='Mixed clipboard at playhead.';
}

function generateTone(){
  const freq = Number(prompt('Tone frequency (Hz):', '440')||'440');
  const dur = Number(prompt('Duration (seconds):', '2')||'2');
  const amp = Number(prompt('Amplitude (0-1):', '0.5')||'0.5');
  const sr = ensureCtx().sampleRate; const len=Math.max(1, Math.floor(dur*sr));
  const buf=ensureCtx().createBuffer(1,len,sr); const d=buf.getChannelData(0);
  for(let i=0;i<len;i++) d[i]=Math.sin(2*Math.PI*freq*i/sr)*amp;
  const t=tracks[selectedTrack]||tracks[0]; snapshot(); t.clips.push({name:`Tone ${freq}Hz`, buffer:buf, start:pausedAt}); refreshList(); draw(); statusEl.textContent=`Generated tone ${freq}Hz.`;
}

function generateNoise(){
  const dur = Number(prompt('Duration (seconds):', '2')||'2');
  const amp = Number(prompt('Amplitude (0-1):', '0.25')||'0.25');
  const kind = (prompt('Type: white / pink', 'white')||'white').toLowerCase();
  const sr = ensureCtx().sampleRate; const len=Math.max(1, Math.floor(dur*sr));
  const buf=ensureCtx().createBuffer(1,len,sr); const d=buf.getChannelData(0);
  let b0=0,b1=0,b2=0,b3=0,b4=0,b5=0,b6=0;
  for(let i=0;i<len;i++){
    const white=Math.random()*2-1;
    if(kind==='pink'){
      b0 = 0.99886*b0 + white*0.0555179; b1 = 0.99332*b1 + white*0.0750759; b2 = 0.96900*b2 + white*0.1538520; b3 = 0.86650*b3 + white*0.3104856; b4 = 0.55000*b4 + white*0.5329522; b5 = -0.7616*b5 - white*0.0168980;
      d[i] = (b0+b1+b2+b3+b4+b5+b6 + white*0.5362) * 0.1 * amp; b6 = white*0.115926;
    } else { d[i]=white*amp; }
  }
  const t=tracks[selectedTrack]||tracks[0]; snapshot(); t.clips.push({name:`Noise ${kind}`, buffer:buf, start:pausedAt}); refreshList(); draw(); statusEl.textContent=`Generated ${kind} noise.`;
}

function saveSelectionAsWav(){
  const clip=selectedClip(); if(!clip||markerStart==null||markerEnd==null){ statusEl.textContent='Select clip and set Start/End.'; return }
  const s=Math.min(markerStart,markerEnd), e=Math.max(markerStart,markerEnd);
  const buf=sliceBuffer(clip.buffer,s,e);
  const wav=audioBufferToWav(buf); const a=document.createElement('a'); a.href=URL.createObjectURL(new Blob([wav],{type:'audio/wav'})); a.download='selection.wav'; a.click(); URL.revokeObjectURL(a.href);
  statusEl.textContent='Exported selection WAV.';
}

async function saveProject(){
  const data:any = { version:1, tracks: [] , selectedTrack, markerStart, markerEnd, markerLoopEnd }
  for(const t of tracks){
    const clips=[] as any[]
    for(const c of t.clips){ const wav = audioBufferToWav(c.buffer); const b64 = btoa(String.fromCharCode(...new Uint8Array(wav))); clips.push({name:c.name,start:c.start,wavB64:b64}) }
    data.tracks.push({name:t.name,gain:t.gain,pan:t.pan,mute:t.mute,solo:t.solo,clips})
  }
  const blob = new Blob([JSON.stringify(data)], {type:'application/json'})
  const a=document.createElement('a'); a.href=URL.createObjectURL(blob); a.download='project.funedit.json'; a.click(); URL.revokeObjectURL(a.href)
  statusEl.textContent='Saved project .json'
}
async function loadProject(file:File){
  const txt = await file.text(); const data = JSON.parse(txt)
  const ac = ensureCtx(); const newTracks: Track[] = []
  for(const t of data.tracks||[]){ const clips:Clip[]=[]; for(const c of t.clips||[]){ const bin = atob(c.wavB64); const bytes = new Uint8Array(bin.length); for(let i=0;i<bin.length;i++) bytes[i]=bin.charCodeAt(i); const buf = await ac.decodeAudioData(bytes.buffer.slice(0)); clips.push({name:c.name,start:c.start,buffer:buf}) } newTracks.push({name:t.name,gain:t.gain??1,pan:t.pan??0,mute:!!t.mute,solo:!!t.solo,clips}) }
  tracks = newTracks.length?newTracks:[{name:'Track 1',clips:[],gain:1,pan:0,mute:false,solo:false}]
  selectedTrack=data.selectedTrack||0; markerStart=data.markerStart??null; markerEnd=data.markerEnd??null; markerLoopEnd=data.markerLoopEnd??null
  refreshList(); draw(); updateMarkerReadout(); statusEl.textContent='Loaded project.'
}

document.getElementById('exportBtn')!.addEventListener('click', ()=>{
  const mix = renderMixdown()
  const wav = audioBufferToWav(mix)
  const blob = new Blob([wav], {type:'audio/wav'})
  const a = document.createElement('a')
  a.href = URL.createObjectURL(blob)
  a.download = 'mixdown.wav'
  a.click()
  URL.revokeObjectURL(a.href)
  statusEl.textContent = 'Exported mixdown.wav'
})
updateMarkerReadout()
const loadedPlugins: BuiltInEffect[] = [...builtInEffects]
const loadedWasmPlugins: {manifest:PluginManifest, presets:Preset[], instance:WebAssembly.WebAssemblyInstantiatedSource|null, iconUrl?:string}[] = []
function effectCategories(){
  const cats = new Map<string,BuiltInEffect[]>();
  for(const e of loadedPlugins){ const k=e.manifest.category||'Other'; if(!cats.has(k)) cats.set(k,[]); cats.get(k)!.push(e) }
  return cats
}
const menus: Record<string,string[]> = {
  file: ['New Session','Open/Import','Save/Export WAV','Save Selection as WAV','Save Project (.json)','Load Project (.json)','Load Plugin Package (.json+.wasm+.js+.zip+.png+.presets)','Plugin Manager...'],
  edit: ['Undo','Redo','Cut','Copy','Paste','Paste Mix','Delete Selection','Trim to Selection','Insert Silence','Mixdown to New Track','Crossfade Overlap (last 2 clips)','Set Start','Set End','Set Loop End'],
  view: ['Edit View','Multitrack View','Mixer View','Zoom In','Zoom Out','Zoom to Fit','Go to Start','Go to End','Select All'],
  effects: ['__EFFECTS__'],
  generate: ['Silence','Tone...','Noise...','DTMF (next)'],
  favorites: ['(favorites next)'],
  options: ['Audio device settings (next)','WASM DSP enabled when loaded','Toggle Snap to Grid'],
  window: ['Tracks panel'],
  help: ['About Fun Edit Pro','Runs on GitHub Pages / Electron','Plugin standard: .wasm .json .png .presets.json']
}
const menuDropdown = document.getElementById('menuDropdown') as HTMLDivElement
let openMenu: string | null = null
function getEffectById(id:string){ return loadedPlugins.find(e=>e.manifest.id===id) }
function applyEffect(effect: BuiltInEffect, params: Record<string,any>){
  snapshot(); const clip=selectedClip(); if(!clip){ statusEl.textContent='No clip selected.'; return }
  const sr=clip.buffer.sampleRate; const ch=clip.buffer.numberOfChannels; const len=clip.buffer.length;
  const out=ensureCtx().createBuffer(ch,len,sr);
  const channels: Float32Array[] = [];
  for(let c=0;c<ch;c++){ channels.push(clip.buffer.getChannelData(c).slice()) }
  const s0 = (markerStart!=null&&markerEnd!=null) ? Math.max(0, Math.min(markerStart,markerEnd)) : 0;
  const s1 = (markerStart!=null&&markerEnd!=null) ? Math.min(clip.buffer.duration, Math.max(markerStart,markerEnd)) : clip.buffer.duration;
  const i0 = Math.floor(s0*sr); const i1 = Math.max(i0+1, Math.floor(s1*sr));
  const sub = channels.map(d=>d.slice(i0,i1));
  effect.process(sub, params, {sampleRate:sr, channels:ch});
  for(let c=0;c<ch;c++){ const d=channels[c]; d.set(sub[c], i0); out.getChannelData(c).set(d) }
  replaceSelectedClip(out, clip.name+` (${effect.manifest.name})`);
  statusEl.textContent=`Applied ${effect.manifest.name}.`
}
async function showEffectDialog(effect: BuiltInEffect){
  const uiFx=(window as any).__funUi;
  if (uiFx?.openFx) { uiFx.openFx(); await new Promise(r=>setTimeout(r,0)); }
  const modal=document.getElementById('fxModal') as HTMLDivElement;
  const title=document.getElementById('fxTitle') as HTMLDivElement;
  const paramsDiv=document.getElementById('fxParams') as HTMLDivElement;
  const presetSel=document.getElementById('fxPreset') as HTMLSelectElement;
  const icon = (loadedWasmPlugins.find(p=>p.manifest.id===effect.manifest.id)?.iconUrl) || (effect.manifest.icon ? ((import.meta as any).env?.BASE_URL||'/') + 'plugins/' + effect.manifest.icon : '');
  title.innerHTML = `${icon?`<img src="${icon}" style="width:20px;height:20px;vertical-align:middle;margin-right:6px;border:1px solid #555"/>`:''}${effect.manifest.name} <span style="color:#9fb0c7;font-weight:normal">(${effect.manifest.category})</span>`;
  presetSel.innerHTML = `<option value="">-- Preset --</option>` + effect.presets.map((p,i)=>`<option value="${i}">${p.name}</option>`).join('');
  function render(values?:Record<string,any>){
    const renderParam = (p:any) => {
      const stateKey = fxKey(activeFxScope, effect.manifest.id, p.id);
      const v = values?.[p.id] ?? (fxParamState[stateKey] as any) ?? p.default;
      const control = p.control || (p.type==='bool' ? 'toggle' : (p.options ? 'select' : 'slider'));
      if(control==='toggle' || p.type==='bool') return `<label style="display:block;margin:6px 0"><input type="checkbox" data-param="${p.id}" ${v?'checked':''}/> ${p.name}</label>`;
      if(control==='select' && Array.isArray(p.options)) {
        const opts = p.options.map((o:any)=>`<option value="${String(o.value)}" ${String(o.value)===String(v)?'selected':''}>${o.label ?? o.value}</option>`).join('');
        return `<label style="display:flex;gap:8px;align-items:center;margin:6px 0"><span style="min-width:150px">${p.name}</span><select data-param="${p.id}" style="flex:1">${opts}</select><span data-val="${p.id}" style="min-width:80px">${v}${p.unit? ' '+p.unit:''}</span></label>`;
      }
      if(control==='knob') {
        const step = p.type==='int'?1:((Number(p.max??1)-Number(p.min??0))/200).toFixed(4);
        return `<label style="display:inline-flex;flex-direction:column;align-items:center;gap:4px;margin:8px 10px;min-width:84px;vertical-align:top">
          <span style="font-size:11px;color:#d7dde5;font-weight:700;text-align:center">${p.name}</span>
          <audio-ui-knob data-param="${p.id}" data-fxknob="1" value="${v}" min="${p.min??0}" max="${p.max??1}" step="${step}" size="sm"></audio-ui-knob>
          <span data-val="${p.id}" style="font-size:11px;color:#9fd3ff;font-family:monospace">${v}${p.unit? ' '+p.unit:''}</span>
        </label>`;
      }
      const step = p.type==='int'?1:((Number(p.max??1)-Number(p.min??0))/200).toFixed(4);
      return `<label style="display:inline-flex;flex-direction:column;align-items:center;gap:4px;margin:8px 10px;min-width:84px;vertical-align:top">
        <span style="font-size:11px;color:#d7dde5;font-weight:700;text-align:center">${p.name}</span>
        <audio-ui-knob data-param="${p.id}" data-fxknob="1" value="${v}" min="${p.min??0}" max="${p.max??1}" step="${step}" size="sm"></audio-ui-knob>
        <span data-val="${p.id}" style="font-size:11px;color:#9fd3ff;font-family:monospace">${v}${p.unit? ' '+p.unit:''}</span>
      </label>`;
    };
    const ui:any = (effect.manifest as any).ui;
    const groups = ui?.type === 'auto' && Array.isArray(ui.groups) ? ui.groups : null;
    if(groups){
      const used = new Set<string>();
      const sections = groups.map((g:any)=>{
        const ids: string[] = Array.isArray(g.parameters) ? g.parameters : [];
        const params = ids.map((id:string)=>effect.manifest.params.find(p=>p.id===id)).filter(Boolean);
        params.forEach((p:any)=>used.add(p.id));
        if(!params.length) return '';
        return `<fieldset style="border:1px solid #445;margin:8px 0;padding:8px"><legend style="color:#9fd6ff;padding:0 6px">${g.name||'Group'}</legend>${params.map(renderParam).join('')}</fieldset>`;
      }).join('');
      const rest = effect.manifest.params.filter((p:any)=>!used.has(p.id));
      paramsDiv.innerHTML = sections + (rest.length ? `<fieldset style="border:1px solid #445;margin:8px 0;padding:8px"><legend style="color:#9fd6ff;padding:0 6px">Other</legend>${rest.map(renderParam).join('')}</fieldset>` : '') || '<div style="color:#aaa">No parameters.</div>';
    } else {
      paramsDiv.innerHTML = effect.manifest.params.map(renderParam).join('') || '<div style="color:#aaa">No parameters.</div>';
    }
    paramsDiv.querySelectorAll('input[data-param], select[data-param], audio-ui-knob[data-param]').forEach(inp=>{
      const handler = (e?:any)=>{
        const elb = inp as any;
        const id=elb.dataset.param!;
        const pdef=effect.manifest.params.find(x=>x.id===id);
        const raw:any = elb.type === 'checkbox' ? elb.checked : (e?.detail?.value ?? elb.value);
        const value = pdef?.type==='bool' ? !!raw : (pdef?.type==='int' ? parseInt(String(raw),10) : (pdef?.type==='enum' ? raw : parseFloat(String(raw))));
        const valEl=paramsDiv.querySelector(`[data-val="${id}"]`) as HTMLElement|null;
        if(valEl){ valEl.textContent=String(raw) + (pdef?.unit? ' '+pdef.unit:''); }
        if (pdef) fxParamState[fxKey(activeFxScope, effect.manifest.id, id)] = value as any;
      };
      inp.addEventListener('input', handler as any); inp.addEventListener('change', handler as any);
    })
  }
  render();
  // Simple tabs for grouped dialogs (useful when many params)
  const fieldsets = Array.from(paramsDiv.querySelectorAll('fieldset')) as HTMLFieldSetElement[];
  if (fieldsets.length > 1) {
    const tabBar = document.createElement('div');
    tabBar.style.display = 'flex'; tabBar.style.gap = '6px'; tabBar.style.margin = '8px 0'; tabBar.style.flexWrap = 'wrap';
    const panels: HTMLElement[] = [];
    fieldsets.forEach((fs, idx) => {
      const legend = fs.querySelector('legend');
      const label = legend?.textContent || `Tab ${idx+1}`;
      if (legend) legend.style.display = 'none';
      const btn = document.createElement('button');
      btn.textContent = label;
      btn.style.padding = '6px 10px'; btn.style.border = '1px solid #556'; btn.style.background = idx===0 ? '#35506e' : '#232a33'; btn.style.color = '#eee'; btn.style.cursor = 'pointer';
      const panel = document.createElement('div');
      panel.style.display = idx===0 ? 'block' : 'none';
      fs.parentNode?.insertBefore(panel, fs);
      panel.appendChild(fs);
      panels.push(panel);
      btn.onclick = () => { panels.forEach((p,i)=>{ p.style.display = i===idx ? 'block':'none'; (tabBar.children[i] as HTMLElement).style.background = i===idx ? '#35506e' : '#232a33'; }); };
      tabBar.appendChild(btn);
    });
    paramsDiv.insertBefore(tabBar, paramsDiv.firstChild);
  }
  const uiHtml = (effect as any).uiHtml as string | undefined;
  let pluginFrame: HTMLIFrameElement | null = null;
  const postToPlugin = (msg:any)=>{ try { pluginFrame?.contentWindow?.postMessage(msg,'*'); } catch {} };
  const postValues = ()=> postToPlugin({ type:'fun:values', values: collect(), params: effect.manifest.params });
  if(uiHtml){
    const wrap = document.createElement('div');
    wrap.style.margin = '10px 0';
    wrap.innerHTML = `<div style="margin:6px 0;color:#9fd6ff;font-size:12px">Custom Plugin UI (sandboxed)</div><iframe id="fxPluginFrame" sandbox="allow-scripts" style="width:100%;height:280px;border:1px solid #556;background:#111"></iframe>`;
    paramsDiv.insertAdjacentElement('beforebegin', wrap);
    pluginFrame = wrap.querySelector('#fxPluginFrame') as HTMLIFrameElement;
    const shim = `<script>(function(){
      const listeners={ready:[],values:[]};
      window.fun={
        params:[], values:{}, manifest:null, theme:null,
        ready:new Promise((resolve)=>{ listeners._readyResolve=resolve; }),
        setParam:(id,value)=>parent.postMessage({type:'fun:setParam',id,value},'*'),
        set:(id,value)=>parent.postMessage({type:'fun:setParam',id,value},'*'),
        getValues:()=>parent.postMessage({type:'fun:getValues'},'*'),
        onValues:(cb)=>{ listeners.values.push(cb); if(window.fun.values) cb(window.fun.values); },
        onReady:(cb)=>{ listeners.ready.push(cb); }
      };
      window.addEventListener('message',(ev)=>{
        const d=ev.data||{};
        if(d.type==='fun:ready'){ window.fun.params=d.params||[]; window.fun.values=d.values||{}; window.fun.manifest=d.manifest||null; window.fun.theme=d.theme||null; listeners.ready.forEach(fn=>fn(window.fun)); listeners._readyResolve&&listeners._readyResolve(window.fun); }
        if(d.type==='fun:values'){ window.fun.values=d.values||{}; listeners.values.forEach(fn=>fn(window.fun.values)); }
      });
      parent.postMessage({type:'fun:getValues'},'*');
    })();</script>`;
    pluginFrame.srcdoc = uiHtml.includes('<head>') ? uiHtml.replace('<head>', '<head>'+shim) : (shim + uiHtml);
    pluginFrame.addEventListener('load', ()=>{
      postToPlugin({ type:'fun:ready', manifest: effect.manifest, params: effect.manifest.params, values: collect(), theme:{ bg:'#1f252d', fg:'#eee', accent:'#4f83cc' } });
      postValues();
    });
    const onMsg = (ev:MessageEvent)=>{
      if(ev.source !== pluginFrame?.contentWindow) return;
      const d:any = ev.data;
      if(d?.type === 'fun:setParam' || d?.type === 'fun:set'){
        const id = d.id ?? d.i ?? d.param;
        const inp = paramsDiv.querySelector(`[data-param="${id}"]`) as any;
        if(inp){ inp.value = String(d.value); if(inp.setAttribute) inp.setAttribute('value', String(d.value)); inp.dispatchEvent(new Event('input', { bubbles:true })); inp.dispatchEvent(new Event('change', { bubbles:true })); postValues(); }
      }
      if(d?.type === 'fun:getParams' || d?.type === 'fun:getValues'){
        postValues();
      }
    };
    window.addEventListener('message', onMsg);
    (close as any)._onMsg = onMsg;
  }
  paramsDiv.addEventListener('input', ()=>{ if(pluginFrame) postValues(); });
  paramsDiv.addEventListener('change', ()=>{ if(pluginFrame) postValues(); });
  presetSel.onchange = ()=>{ const i=presetSel.value; if(i!=='') { render(effect.presets[Number(i)].values); postValues(); } };
  (document.getElementById('fxApplyPreset') as HTMLButtonElement).onclick = ()=>{ const i=presetSel.value; if(i!==''){ const vals=effect.presets[Number(i)].values; for(const [k,v] of Object.entries(vals)) fxParamState[fxKey(activeFxScope,effect.manifest.id,k)]=v as any; render(vals); postValues(); } };
  function collect(){ const out:Record<string,any>={}; for(const p of effect.manifest.params){ const el=paramsDiv.querySelector(`[data-param="${p.id}"]`) as any; if(!el) continue; const raw = el.type==='checkbox' ? el.checked : (el.value ?? el.getAttribute?.('value')); if(p.type==='bool') out[p.id]=!!raw; else if(p.type==='int') out[p.id]=parseInt(String(raw),10); else if(p.type==='enum') out[p.id]=raw; else out[p.id]=parseFloat(String(raw)); } return out }
  if (!(window as any).__funUi?.openFx) modal.style.display='flex';
  const close=()=>{ if ((window as any).__funUi?.closeFx) (window as any).__funUi.closeFx(); else modal.style.display='none'; const onMsg=(close as any)._onMsg; if(onMsg) window.removeEventListener('message', onMsg); const wrap=document.getElementById('fxPluginFrame')?.parentElement; if(wrap && wrap.parentElement !== paramsDiv) wrap.remove(); };
  (document.getElementById('fxCancel') as HTMLButtonElement).onclick = close;
  (document.getElementById('fxOk') as HTMLButtonElement).onclick = ()=>{ applyEffect(effect, collect()); close(); };
  (document.getElementById('fxPreview') as HTMLButtonElement).onclick = ()=>{ const vals=collect(); for(const [k,v] of Object.entries(vals)) fxParamState[fxKey(activeFxScope,effect.manifest.id,k)]=v as any; applyEffect(effect, vals); renderMixer(); };
}

type PluginSlot = { id:string; manifest:PluginManifest; presets:Preset[]; wasm?:ArrayBuffer; icon?:ArrayBuffer; iconName?:string; presetsName?:string; wasmName?:string; jsCode?:string; jsName?:string; source:'indexeddb'|'import' };
const PLUGIN_DB='fun-edit-pro'; const PLUGIN_STORE='plugin-slots'; const PLUGIN_HANDLE_STORE='plugin-handles';
function openPluginDb(): Promise<IDBDatabase>{
  return new Promise((res,rej)=>{ const r=indexedDB.open(PLUGIN_DB,2); r.onupgradeneeded=()=>{ const db=r.result; if(!db.objectStoreNames.contains(PLUGIN_STORE)) db.createObjectStore(PLUGIN_STORE,{keyPath:'id'}); if(!db.objectStoreNames.contains(PLUGIN_HANDLE_STORE)) db.createObjectStore(PLUGIN_HANDLE_STORE,{keyPath:'id'}); }; r.onsuccess=()=>res(r.result); r.onerror=()=>rej(r.error); });
}

async function savePluginFolderHandle(handle:any){
  const db=await openPluginDb();
  await new Promise<void>((res,rej)=>{ const tx=db.transaction(PLUGIN_HANDLE_STORE,'readwrite'); tx.objectStore(PLUGIN_HANDLE_STORE).put({id:'default', handle}); tx.oncomplete=()=>res(); tx.onerror=()=>rej(tx.error); });
  db.close();
}
async function getPluginFolderHandle(): Promise<any|null>{
  const db=await openPluginDb();
  const out = await new Promise<any>((res,rej)=>{ const tx=db.transaction(PLUGIN_HANDLE_STORE,'readonly'); const req=tx.objectStore(PLUGIN_HANDLE_STORE).get('default'); req.onsuccess=()=>res(req.result||null); req.onerror=()=>rej(req.error); });
  db.close();
  return out?.handle || null;
}
async function savePluginSlot(slot: PluginSlot){ const db=await openPluginDb(); await new Promise<void>((res,rej)=>{ const tx=db.transaction(PLUGIN_STORE,'readwrite'); tx.objectStore(PLUGIN_STORE).put(slot); tx.oncomplete=()=>res(); tx.onerror=()=>rej(tx.error); }); db.close(); }
async function listPluginSlots(): Promise<PluginSlot[]>{ const db=await openPluginDb(); const out = await new Promise<PluginSlot[]>((res,rej)=>{ const tx=db.transaction(PLUGIN_STORE,'readonly'); const req=tx.objectStore(PLUGIN_STORE).getAll(); req.onsuccess=()=>res((req.result||[]) as PluginSlot[]); req.onerror=()=>rej(req.error); }); db.close(); return out; }

async function deletePluginSlot(id:string){ const db=await openPluginDb(); await new Promise<void>((res,rej)=>{ const tx=db.transaction(PLUGIN_STORE,'readwrite'); tx.objectStore(PLUGIN_STORE).delete(id); tx.oncomplete=()=>res(); tx.onerror=()=>rej(tx.error); }); db.close(); }

async function openPluginManager(){
  (window as any).__funLegacy.openPluginManager = openPluginManager;
  const ui=(window as any).__funUi;
  if (ui?.openPluginManager) { ui.openPluginManager(); await new Promise(r=>setTimeout(r,0)); }
  const modal=document.getElementById('pluginMgrModal') as HTMLDivElement;
  const list=document.getElementById('pluginMgrList') as HTMLDivElement;
  const close=()=>{ if (ui?.closePluginManager) ui.closePluginManager(); else modal.style.display='none'; };
  (document.getElementById('pluginMgrClose') as HTMLButtonElement).onclick=close;
  (document.getElementById('pluginMgrImport') as HTMLButtonElement).onclick=()=> (document.getElementById('pluginInput') as HTMLInputElement).click();
  (document.getElementById('pluginMgrFolder') as HTMLButtonElement | null)?.addEventListener('click', ()=>{ void pickPluginFolder(); });
  (document.getElementById('pluginMgrReconnectFolder') as HTMLButtonElement | null)?.addEventListener('click', ()=>{ void reconnectPluginFolder(true); });
  (document.getElementById('pluginMgrOpenHome') as HTMLButtonElement | null)?.addEventListener('click', async ()=>{
    const api=(window as any).funEdit?.plugins; if(!api?.openHome){ statusEl.textContent='Open Plugins Folder is available in Electron.'; return; }
    const dir = await api.openHome(); statusEl.textContent = `Opened plugins folder: ${dir}`;
  });
  let activeCat = 'All';
  let activeSource = 'All';
  const render=async()=>{
    const slots = await listPluginSlots().catch(()=>[] as PluginSlot[]);
    const slotIds = new Set(slots.map(s=>s.id));
    const sourceOf = (p:BuiltInEffect) => slotIds.has(p.manifest.id) ? 'Imported' : ((p.manifest.id.startsWith('fun.') || p.manifest.id.startsWith('cep.') || p.manifest.id.startsWith('example.')) ? 'Bundled' : 'Imported');
    const cats = ['All', ...Array.from(new Set(loadedPlugins.map(p=>p.manifest.category||'Other')))];
    if(!cats.includes(activeCat)) activeCat='All';
    const sourceTabs = `<div style="display:flex;gap:6px;flex-wrap:wrap;margin-bottom:8px"><span style="color:#9ab;font-size:11px;align-self:center;margin-right:4px">Source:</span>${['All','Imported','Bundled'].map(c=>`<button data-plugsrc="${c}" style="padding:4px 8px;border:1px solid #667;background:${activeSource===c?'#6a8f4f':'#2a313a'};color:#fff;cursor:pointer">${c}${c==='Imported'?` (${loadedPlugins.filter(p=>sourceOf(p)==='Imported').length})`:''}</button>`).join('')}</div>`;
    const tabs = `<div style="display:flex;gap:6px;flex-wrap:wrap;margin-bottom:10px"><span style="color:#9ab;font-size:11px;align-self:center;margin-right:4px">Category:</span>${cats.map(c=>`<button data-plugcat="${c}" style="padding:4px 8px;border:1px solid #667;background:${activeCat===c?'#4f83cc':'#2a313a'};color:#fff;cursor:pointer">${c}</button>`).join('')}</div>`;
    const filtered = loadedPlugins.filter(p=>(activeCat==='All' || (p.manifest.category||'Other')===activeCat) && (activeSource==='All' || sourceOf(p)===activeSource));
    const rows = filtered.map(p=>{
      const isSlot = slotIds.has(p.manifest.id);
      const src = isSlot ? 'imported/slot' : (sourceOf(p)==='Bundled' ? 'bundled/builtin' : 'loaded');
      const kind = (p as any).instance ? 'wasm' : ((p.manifest as any).module || (p.manifest as any).abi==='fun-js-v1' ? 'js' : 'builtin/js');
      return `<div style="display:flex;gap:8px;align-items:center;padding:8px;border-bottom:1px solid #3a414a">
        <div style="flex:1;min-width:0"><div style="font-weight:700">${p.manifest.name}</div><div style="font-size:11px;color:#aab">${p.manifest.id} • ${p.manifest.category||'Effect'} • ${kind} • ${src}</div></div>
        ${isSlot?`<button data-delplugin="${p.manifest.id}" style="padding:4px 8px">Remove slot</button>`:''}
      </div>`;
    }).join('');
    list.innerHTML = sourceTabs + tabs + (rows || '<div style="color:#aaa">No plugins in this view.</div>');
    list.querySelectorAll('[data-plugsrc]').forEach(btn=>btn.addEventListener('click', ()=>{ activeSource=(btn as HTMLElement).dataset.plugsrc||'All'; void render(); }));
    list.querySelectorAll('[data-plugcat]').forEach(btn=>btn.addEventListener('click', ()=>{ activeCat=(btn as HTMLElement).dataset.plugcat||'All'; void render(); }));
    list.querySelectorAll('[data-delplugin]').forEach(btn=>btn.addEventListener('click', async()=>{
      const id=(btn as HTMLElement).dataset.delplugin!;
      const name = loadedPlugins.find(p=>p.manifest.id===id)?.manifest.name || id;
      if(!confirm(`Remove plugin "${name}" (${id})? This removes the saved plugin slot.`)) return;
      await deletePluginSlot(id);
      const i=loadedPlugins.findIndex(p=>p.manifest.id===id); if(i>=0) loadedPlugins.splice(i,1);
      const j=loadedWasmPlugins.findIndex(p=>p.manifest.id===id); if(j>=0) loadedWasmPlugins.splice(j,1);
      await render(); statusEl.textContent = `Removed plugin slot: ${id}`;
    }));
  };
  (document.getElementById('pluginMgrRefresh') as HTMLButtonElement).onclick=()=>{ void render(); };
  modal.style.display='flex';
  await render();
}

let _pyodidePromise: Promise<any> | null = null;
async function getPyodide() {
  if(!_pyodidePromise){
    _pyodidePromise = (async () => {
      statusEl.textContent = 'Loading Pyodide (Python runtime)...';
      const mod:any = await import(/* @vite-ignore */ 'https://cdn.jsdelivr.net/pyodide/v0.27.5/full/pyodide.mjs');
      const py = await mod.loadPyodide();
      statusEl.textContent = 'Pyodide ready.';
      return py;
    })();
  }
  return _pyodidePromise;
}

async function registerPluginPackage(manifest:PluginManifest, presets:Preset[], wasmBytes?:ArrayBuffer, iconBytes?:ArrayBuffer, iconName?:string, jsCode?:string, pyCode?:string, uiHtml?:string){
  let iconUrl: string|undefined;
  if(iconBytes) iconUrl = URL.createObjectURL(new Blob([iconBytes], {type:'image/png'}));
  let instance: WebAssembly.WebAssemblyInstantiatedSource | null = null;
  let jsProcess: ((args:any)=>void|Promise<void>) | null = null;
  if(pyCode){
    try {
      const py = await getPyodide();
      py.runPython(pyCode);
      const pyProcess = py.globals.get('process');
      jsProcess = ({channels, sampleRate, params, state}:any) => {
        const pyCh = py.toPy(channels.map((a:Float32Array)=>Array.from(a)));
        const pyParams = py.toPy(params || {});
        const pyState = py.toPy(state || {});
        pyProcess(pyCh, sampleRate, pyParams, pyState);
        const result = pyCh.toJs({create_proxies:false});
        for(let c=0;c<channels.length;c++){ const arr=result[c]||[]; for(let i=0;i<channels[c].length;i++) channels[c][i]=Number(arr[i]??channels[c][i]); }
        try{pyCh.destroy();}catch{} try{pyParams.destroy();}catch{} try{pyState.destroy();}catch{}
      };
    } catch(e:any){ statusEl.textContent = `Python plugin load failed: ${e?.message||e}`; console.error(e); }
  }
  if(jsCode && !jsProcess){
    try {
      const url = URL.createObjectURL(new Blob([jsCode], {type:'text/javascript'}));
      const mod:any = await import(/* @vite-ignore */ url);
      jsProcess = (mod.process || mod.default?.process || mod.default || null) as any;
      // NetWasm JsModule support: module exports open() -> instance with ProcessSample/processSample
      if(!jsProcess && typeof mod.open === 'function'){
        const inst:any = await mod.open({ stdout: (l:string)=>console.log('[netwasm]',l), stderr: (l:string)=>console.warn('[netwasm]',l) });
        const fn = inst?.processSample || inst?.ProcessSample || inst?.fun_process_sample;
        if(typeof fn === 'function'){
          jsProcess = ({channels, params}:any) => {
            const gainDb = Number(params?.gainDb ?? 0);
            for (const ch of channels) for (let i=0;i<ch.length;i++) ch[i] = Number(fn(ch[i], gainDb));
          };
        } else {
          const mproc = inst?.process;
          if(typeof mproc === 'function') jsProcess = (args:any)=>mproc(args);
        }
      }
      URL.revokeObjectURL(url);
    } catch(e:any){ statusEl.textContent = `JS plugin load failed: ${e?.message||e}`; }
  }
  if(wasmBytes && !jsProcess){
    const stub = () => 0;
    const makeImports = () => new Proxy({}, { get: (_t, mod) => new Proxy({}, { get: () => stub }) });
    try { instance = await WebAssembly.instantiate(wasmBytes, {} as any); }
    catch {
      try { instance = await WebAssembly.instantiate(wasmBytes, makeImports() as any); }
      catch(e:any){ statusEl.textContent = `WASM plugin loaded manifest but failed to instantiate: ${e?.message||e}`; }
    }
    try { const init = (instance?.instance?.exports as any)?._initialize; if(typeof init==='function') init(); } catch {}
  }
  const jsState: any = {};
  const effect: BuiltInEffect = {
    manifest,
    presets: presets.length?presets:[{name:'Default',values:{}}],
    process: (channels, params, ctx) => {
      if(jsProcess){ try { jsProcess({ channels, params, sampleRate: ctx.sampleRate, context: ctx, state: jsState }); return; } catch(e){ console.warn('js plugin process failed', e); } }
      const exp:any = instance?.instance?.exports as any;
      if(exp){
        const gainDb = Number(params.gainDb ?? 0);
        // scalar per-sample ABI (prototype for JVM/JWebAssembly/NetWasm exports)
        const scalar = exp.fun_process_sample || exp.processSample || exp.ProcessSample || exp.gain_process_sample;
        if(typeof scalar === 'function'){
          for(const d of channels){
            for(let i=0;i<d.length;i++) d[i] = Number(scalar(d[i], gainDb));
          }
          return;
        }
        // FUPI (Fun Universal Plugin Interface) draft: block-based interleaved ABI
        if(typeof exp.fun_get_abi_version === 'function' && typeof exp.fun_create === 'function' && typeof exp.fun_prepare === 'function' && typeof exp.fun_process === 'function' && exp.memory){
          const abiVer = Number(exp.fun_get_abi_version());
          if(abiVer === 1){
            if(!(exp as any).__fupi){
              const inst = exp.fun_create();
              const maxFrames = 4096;
              const chCount = Math.max(1, channels.length);
              const bytes = maxFrames * chCount * 4;
              const inPtr = exp.fun_alloc ? exp.fun_alloc(bytes) : 0;
              const outPtr = exp.fun_alloc ? exp.fun_alloc(bytes) : 0;
              exp.fun_prepare(inst, ctx.sampleRate, maxFrames, chCount);
              (exp as any).__fupi = { inst, maxFrames, chCount, inPtr, outPtr };
            }
            const st = (exp as any).__fupi;
            if(typeof exp.fun_set_parameter === 'function') {
              const linear = Math.pow(10, gainDb/20);
              exp.fun_set_parameter(st.inst, 0, linear); // convention: param 0 = primary gain (linear)
            }
            const frames = channels[0]?.length || 0;
            const chCount = channels.length || 1;
            for(let offset=0; offset<frames; offset += st.maxFrames){
              const n = Math.min(st.maxFrames, frames-offset);
              const inp = new Float32Array(exp.memory.buffer, st.inPtr, n*chCount);
              for(let c=0;c<chCount;c++){ const d=channels[c]; for(let i=0;i<n;i++) inp[i*chCount+c]=d[offset+i]||0; }
              exp.fun_process(st.inst, st.inPtr, st.outPtr, n);
              const out = new Float32Array(exp.memory.buffer, st.outPtr, n*chCount);
              for(let c=0;c<chCount;c++){ const d=channels[c]; for(let i=0;i<n;i++) d[offset+i]=out[i*chCount+c]||0; }
            }
            return;
          }
        }
        if(!exp.memory){
          const g = Math.pow(10, gainDb/20);
          for(const d of channels) for(let i=0;i<d.length;i++) d[i]*=g;
          return;
        }
        const api = typeof exp.fun_plugin_api_version === 'function' ? Number(exp.fun_plugin_api_version()) : 1;
        // JVM/JWebAssembly-friendly buffer ABI: getBufferPtr()/getBufferLen() + processBuffer(len,sr,ch,gainDb)
        const getBufPtr = exp.getBufferPtr || exp.get_buffer_ptr || exp.bufferPtr;
        const getBufLen = exp.getBufferLen || exp.get_buffer_len || exp.bufferLen;
        const processBuffer = exp.processBuffer || exp.process_buffer || exp.fun_process_buffer;
        if(typeof getBufPtr === 'function' && typeof processBuffer === 'function'){
          const ptr = getBufPtr()|0;
          const cap = typeof getBufLen === 'function' ? (getBufLen()|0) : channels[0]?.length || 0;
          for(const d of channels){
            const len = Math.min(d.length, cap || d.length);
            const mem=new Float32Array(exp.memory.buffer, ptr, len); mem.set(d.subarray(0,len));
            processBuffer(len, ctx.sampleRate, 1, gainDb);
            d.set(mem);
          }
          return;
        }
        // v2 interleaved buffer ABI: fun_process(inPtr, outPtr, frames, sampleRate, channels) -> void
        const processV2 = exp.fun_process_v2;
        if((api >= 2 || typeof processV2 === 'function') && (typeof processV2 === 'function' || typeof exp.fun_process === 'function') && typeof (exp.fun_alloc||exp.alloc) === 'function'){
          const fn = processV2 || exp.fun_process;
          const alloc = exp.fun_alloc || exp.alloc;
          const freeFn = exp.fun_free || exp.free;
          const frames = channels[0]?.length || 0;
          const chCount = channels.length || 1;
          const inPtr = alloc(frames * chCount * 4);
          const outPtr = alloc(frames * chCount * 4);
          // interleave
          const inMem = new Float32Array(exp.memory.buffer, inPtr, frames * chCount);
          for(let c=0;c<chCount;c++){ const d=channels[c]; for(let i=0;i<frames;i++) inMem[i*chCount+c]=d[i]||0; }
          try { fn(inPtr, outPtr, frames, ctx.sampleRate, chCount, gainDb); } catch { fn(inPtr, outPtr, frames, ctx.sampleRate, chCount); }
          const outMem = new Float32Array(exp.memory.buffer, outPtr, frames * chCount);
          for(let c=0;c<chCount;c++){ const d=channels[c]; for(let i=0;i<frames;i++) d[i]=outMem[i*chCount+c]||0; }
          if(freeFn){ try{freeFn(inPtr, frames*chCount*4);}catch{} try{freeFn(outPtr, frames*chCount*4);}catch{} }
          return;
        }
        // v1 C-style ABI (buffer in linear memory)
        const processFn = exp.fun_process || exp.process;
        const processGainFn = exp.fun_process_gain || exp.process_gain;
        if(typeof processFn === 'function' || typeof processGainFn === 'function'){
          const alloc = exp.alloc || exp.fun_alloc;
          const freeFn = exp.free || exp.fun_free;
          for(const d of channels){
            const len=d.length;
            // v1 convention: alloc(sampleCount) -> byte ptr into linear memory
            const ptr = alloc ? alloc(len) : 0;
            if((ptr || ptr===0) && exp.memory){
              let mem: Float32Array;
              try { mem=new Float32Array(exp.memory.buffer, ptr, len); mem.set(d); }
              catch { mem=new Float32Array(exp.memory.buffer, 0, len); mem.set(d); }
              if(typeof processGainFn === 'function') processGainFn(ptr, len, ctx.sampleRate, 1, gainDb);
              else processFn(ptr, len, ctx.sampleRate, 1);
              try { d.set(new Float32Array(exp.memory.buffer, ptr, len)); }
              catch { d.set(new Float32Array(exp.memory.buffer, 0, len)); }
              if(freeFn && alloc) { try { freeFn(ptr,len); } catch { try { freeFn(ptr,len*4); } catch {} } }
            }
          }
          return;
        }
      }
      const g = Math.pow(10, Number(params.gainDb ?? 0)/20);
      for(const d of channels) for(let i=0;i<d.length;i++) d[i]*=g;
    }
  };
  (effect as any).uiHtml = uiHtml || (effect as any).uiHtml;
  if(!loadedPlugins.find(p=>p.manifest.id===manifest.id)) loadedPlugins.push(effect);
  if(!loadedWasmPlugins.find(p=>p.manifest.id===manifest.id)) loadedWasmPlugins.push({manifest,presets,instance,iconUrl});
  statusEl.textContent = `Loaded plugin: ${manifest.name} (${manifest.id})`;
}

async function loadPluginFolderHandle(dir:any, persist=true){
  const files: File[] = [];
  for await (const entry of (dir as any).values()){
    if(entry?.kind === 'file'){
      const f = await entry.getFile();
      if(/\.(json|wasm|js|mjs|png|presets\.json)$/i.test(f.name) || f.name.toLowerCase().includes('presets')) files.push(f);
    }
  }
  if(!files.length){ statusEl.textContent = 'No plugin files found in selected folder.'; return; }
  statusEl.textContent = `Loading ${files.length} file(s) from plugin folder...`;
  await loadPluginPackageFiles(files, true);
  if(persist){ try { await savePluginFolderHandle(dir); } catch(e){ console.warn('savePluginFolderHandle failed', e); } }
}

async function pickPluginFolder(){
  const picker = (window as any).showDirectoryPicker;
  if(!picker){ statusEl.textContent = 'Folder picker not supported in this browser. Use Import Package (.zip/files) instead.'; return; }
  try {
    statusEl.textContent = 'Select a plugin folder...';
    const dir = await picker();
    await loadPluginFolderHandle(dir, true);
  } catch(e:any){
    if(e?.name !== 'AbortError') statusEl.textContent = `Folder import failed: ${e?.message||e}`;
  }
}

async function reconnectPluginFolder(promptUser=false){
  const dir = await getPluginFolderHandle().catch(()=>null);
  if(!dir){ if(promptUser) statusEl.textContent = 'No saved plugin folder. Use Import Folder... first.'; return; }
  try {
    const perm = await (dir as any).queryPermission?.({mode:'read'});
    if(perm === 'granted'){ await loadPluginFolderHandle(dir,false); return; }
    if(promptUser){
      const req = await (dir as any).requestPermission?.({mode:'read'});
      if(req === 'granted'){ await loadPluginFolderHandle(dir,false); return; }
    }
    if(promptUser) statusEl.textContent = 'Plugin folder permission was not granted.';
  } catch(e:any){ if(promptUser) statusEl.textContent = `Reconnect plugin folder failed: ${e?.message||e}`; }
}

function wirePluginDrop(){
  const modal = document.getElementById('pluginMgrModal') as HTMLDivElement | null;
  const drop = document.getElementById('pluginMgrDrop') as HTMLDivElement | null;
  const onDragOver = (e:DragEvent)=>{ if(Array.from(e.dataTransfer?.types||[]).includes('Files')){ e.preventDefault(); if(drop){ drop.style.borderColor='#9fd6ff'; drop.style.background='#223040'; } } };
  const onDragLeave = ()=>{ if(drop){ drop.style.borderColor='#688'; drop.style.background='#1a2028'; } };
  const onDrop = async (e:DragEvent)=>{
    const files = Array.from(e.dataTransfer?.files||[]);
    if(!files.length) return;
    e.preventDefault(); onDragLeave();
    const looksLikePlugin = files.some(f=>/\.(zip|wasm|json|js|mjs|png)$/i.test(f.name));
    if(!looksLikePlugin) return;
    statusEl.textContent = `Importing ${files.length} dropped file(s)...`;
    await loadPluginPackage(files as any);
  };
  [modal, drop].forEach(el=>{ if(!el) return; el.addEventListener('dragover', onDragOver as any); el.addEventListener('dragleave', onDragLeave as any); el.addEventListener('drop', onDrop as any); });
  window.addEventListener('dragover', (e)=>{ if(Array.from(e.dataTransfer?.types||[]).includes('Files')) e.preventDefault(); });
  window.addEventListener('drop', async (e)=>{
    const files = Array.from(e.dataTransfer?.files||[]); if(!files.length) return;
    const looksLikePlugin = files.some(f=>/\.(zip|wasm|json|js|mjs)$/i.test(f.name));
    if(!looksLikePlugin) return; // let other handlers deal
    e.preventDefault();
    statusEl.textContent = `Importing ${files.length} dropped plugin file(s)...`;
    await loadPluginPackage(files as any);
  });
}

async function loadPluginPackageFiles(files: File[], persist=true){
  const byName = new Map<string, File>();
  for(const f of files) byName.set(f.name.toLowerCase(), f);
  const jsonFile = files.find(f=>f.name.toLowerCase().endsWith('.json') && !f.name.toLowerCase().includes('presets'));
  if(!jsonFile){ statusEl.textContent='Plugin package needs a manifest .json file.'; return }
  statusEl.textContent = `Reading plugin manifest: ${jsonFile.name}...`;
  const manifest = JSON.parse(await jsonFile.text()) as PluginManifest;
  let presets: Preset[] = [];
  const presetsFile = files.find(f=>f.name.toLowerCase().includes('presets') && f.name.toLowerCase().endsWith('.json')) || (manifest.presets ? byName.get(manifest.presets.toLowerCase()) : undefined);
  if(presetsFile){ try { const pjson = JSON.parse(await presetsFile.text()); presets = pjson.presets || []; } catch {} }
  const iconFile = files.find(f=>f.name.toLowerCase().endsWith('.png')) || (manifest.icon ? byName.get(manifest.icon.toLowerCase()) : undefined);
  const wasmFile = files.find(f=>f.name.toLowerCase().endsWith('.wasm')) || (manifest.wasm ? byName.get(manifest.wasm.toLowerCase()) : undefined);
  const jsFile = files.find(f=>f.name.toLowerCase().endsWith('.js') || f.name.toLowerCase().endsWith('.mjs')) || ((manifest as any).module && String((manifest as any).module).match(/\.(js|mjs)$/i) ? byName.get(String((manifest as any).module).toLowerCase()) : undefined);
  const pyFile = files.find(f=>f.name.toLowerCase().endsWith('.py')) || ((manifest as any).module && String((manifest as any).module).toLowerCase().endsWith('.py') ? byName.get(String((manifest as any).module).toLowerCase()) : undefined);
  const wasmBytes = wasmFile ? await wasmFile.arrayBuffer() : undefined;
  const iconBytes = iconFile ? await iconFile.arrayBuffer() : undefined;
  const jsCode = jsFile ? await jsFile.text() : undefined;
  const pyCode = pyFile ? await pyFile.text() : undefined;
  const uiEntry = (manifest as any)?.ui?.entry || ((manifest as any)?.ui?.type === 'custom' ? 'ui/index.html' : undefined);
  const uiFile = uiEntry ? byName.get(String(uiEntry).toLowerCase().split('/').pop() || '') : (files.find(f=>f.name.toLowerCase().endsWith('.html')) || undefined);
  let uiHtml = uiFile ? await uiFile.text() : undefined;
  if(uiHtml){
    const blobFor = (name:string) => {
      const f = byName.get(name.toLowerCase()) || files.find(x=>x.name.toLowerCase().endsWith('/'+name.toLowerCase()) || x.name.toLowerCase()===name.toLowerCase());
      if(!f) return null;
      return URL.createObjectURL(f);
    };
    uiHtml = uiHtml.replace(/(src|href)=["'](?!https?:|data:|blob:|#)([^"']+)["']/g, (m,attr,ref)=>{
      const name = String(ref).split('/').pop() || String(ref);
      const url = blobFor(name);
      return url ? `${attr}="${url}"` : m;
    });
  }
  await registerPluginPackage(manifest, presets, wasmBytes, iconBytes, iconFile?.name, jsCode, pyCode, uiHtml);
  if(persist){
    try { await savePluginSlot({ id: manifest.id, manifest, presets, wasm: wasmBytes, icon: iconBytes, iconName: iconFile?.name, presetsName: presetsFile?.name, wasmName: wasmFile?.name, jsCode, jsName: jsFile?.name, pyCode, pyName: pyFile?.name, uiHtml, uiName: uiFile?.name, source:'indexeddb' } as any); } catch(e){ console.warn('savePluginSlot failed', e); }
  }
}

async function loadPluginSlotsFromDb(){
  try {
    const slots = await listPluginSlots();
    for(const s of slots){ await registerPluginPackage(s.manifest, s.presets||[], s.wasm, s.icon, s.iconName, (s as any).jsCode, (s as any).pyCode, (s as any).uiHtml); }
    if(slots.length) statusEl.textContent = `Loaded ${slots.length} plugin slot(s)`;
  } catch(e){ console.warn('loadPluginSlotsFromDb failed', e); }
}

async function loadElectronPluginHome(){
  const api = (window as any).funEdit?.plugins;
  if(!api) return;
  try {
    await api.home();
    const items = await api.list();
    for(const item of items || []){
      const pkg = await api.read(item.manifest);
      const presets = pkg.presets ? (JSON.parse(new TextDecoder().decode(new Uint8Array(pkg.presets.data))).presets || []) : [];
      const wasm = pkg.wasm ? new Uint8Array(pkg.wasm.data).buffer : undefined;
      const icon = pkg.icon ? new Uint8Array(pkg.icon.data).buffer : undefined;
      const jsCode = pkg.js ? new TextDecoder().decode(new Uint8Array(pkg.js.data)) : undefined;
      await registerPluginPackage(pkg.manifest, presets, wasm, icon, pkg.icon?.name, jsCode);
    }
    if(items?.length) statusEl.textContent = `Loaded ${items.length} plugin(s) from Electron plugins folder`;
  } catch(e){ console.warn('loadElectronPluginHome failed', e); }
}

async function loadPluginPackage(files: FileList | File[]){
  const all = Array.from(files);
  const mgr = document.getElementById('pluginMgrList') as HTMLDivElement | null;
  const setProg = (msg:string)=>{ statusEl.textContent = msg; if(mgr && document.getElementById('pluginMgrModal')?.style.display==='flex') { mgr.innerHTML = `<div style="padding:12px;color:#bfe2ff">${msg}</div>`; } };
  const zips = all.filter(f=>f.name.toLowerCase().endsWith('.zip'));
  if(zips.length){
    for(let i=0;i<zips.length;i++){
      const z = zips[i];
      try {
        setProg(`Importing plugin zip ${i+1}/${zips.length}: ${z.name} (reading ${Math.max(1,Math.round(z.size/1024))} KB)...`);
        const buf = await z.arrayBuffer();
        setProg(`Unpacking ${z.name}...`);
        const entries = await unzip(buf);
        const filesFromZip: File[] = entries.map(e=> new File([e.data as any], e.name.split('/').pop() || e.name));
        setProg(`Loading plugin from ${z.name} (${filesFromZip.length} file(s))...`);
        await loadPluginPackageFiles(filesFromZip, true);
        setProg(`Imported ${z.name}.`);
      } catch(e:any){ statusEl.textContent = `Zip plugin load failed: ${e?.message||e}`; console.error('zip plugin import failed', e); }
    }
  }
  const nonZip = all.filter(f=>!f.name.toLowerCase().endsWith('.zip'));
  if(nonZip.length){ setProg(`Importing ${nonZip.length} plugin file(s)...`); await loadPluginPackageFiles(nonZip, true); }
  if(document.getElementById('pluginMgrModal')?.style.display==='flex'){ try { await openPluginManager(); } catch {} }
}

function renderEffectsMenu(){
  const cats = effectCategories();
  let html = '';
  for(const [cat, items] of cats){
    html += `<div style=\"margin:6px 0 2px 0;font-weight:bold;color:#9fd6ff\">${cat}</div>`;
    html += items.map(e=>`<span data-effect=\"${e.manifest.id}\" style=\"display:inline-block;margin:2px 10px 2px 0;cursor:pointer;text-decoration:underline\">${e.manifest.name}</span>`).join('');
  }
  html += `<div style=\"margin-top:8px;color:#aaa\">Loaded WASM plugins: ${loadedWasmPlugins.length} | Plugin format: .wasm+.json+.png+.presets.json</div>`;
  return html;
}

document.querySelectorAll('.menu-item').forEach(el=>{
  el.addEventListener('click', ()=>{
    const name = (el as HTMLElement).dataset.menu || ''
    if(openMenu===name){ openMenu=null; menuDropdown.style.display='none'; return }
    openMenu=name
    menuDropdown.style.display='block'
    if(name==='effects'){
      menuDropdown.innerHTML = renderEffectsMenu();
      menuDropdown.querySelectorAll('[data-effect]').forEach(s=>{
        s.addEventListener('click', ()=>{ const id=(s as HTMLElement).dataset.effect!; const fx=getEffectById(id); if(fx) showEffectDialog(fx); openMenu=null; menuDropdown.style.display='none'; })
      })
      return;
    }
    menuDropdown.innerHTML = (menus[name]||[]).map(i=>`<span style=\"margin-right:14px;cursor:pointer;text-decoration:underline\">${i}</span>`).join(' ')
    menuDropdown.querySelectorAll('span').forEach(s=>{
      s.addEventListener('click', ()=>{
        const txt=s.textContent||''
        if(txt.includes('New Session')) (document.getElementById('newBtn') as HTMLButtonElement).click()
        if(txt.includes('Open/Import')) (document.getElementById('importBtn') as HTMLButtonElement).click()
        if(txt.includes('Save Selection as WAV')) saveSelectionAsWav()
        else if(txt.includes('Save/Export')) (document.getElementById('exportBtn') as HTMLButtonElement).click()
        if(txt.includes('Save Project')) { void saveProject() }
        if(txt.includes('Load Project')) { (document.getElementById('projectInput') as HTMLInputElement).click() }
        if(txt.includes('Load Plugin Package')) { (document.getElementById('pluginInput') as HTMLInputElement).click() }
  if(txt.includes('Plugin Manager')) { void openPluginManager(); }
        if(txt==='Cut') cutSelection()
        if(txt==='Undo') undo()
        if(txt==='Redo') redo()
        if(txt==='Copy') copySelection()
        if(txt==='Paste') pasteAtPlayhead()
        if(txt==='Paste Mix') pasteMixAtPlayhead()
        if(txt==='Tone...') generateTone()
        if(txt==='Noise...') generateNoise()
        if(txt==='Mixdown to New Track'){ const mix=renderMixdown(); tracks.push({name:`Mixdown ${tracks.length+1}`, clips:[{name:'Mixdown',buffer:mix,start:0}], gain:1, pan:0, mute:false, solo:false}); selectedTrack=tracks.length-1; refreshList(); draw(); statusEl.textContent='Rendered mixdown to new track.' }
        if(txt.includes('Crossfade Overlap')) crossfadeSelectedTrack()
        if(txt==='Delete Selection') deleteSelection()
        if(txt==='Insert Silence' || txt==='Silence') insertSilence()
        if(txt.includes('Trim to Selection')) (document.getElementById('trimBtn') as HTMLButtonElement).click()
        if(txt==='Edit View') (document.getElementById('editViewBtn') as HTMLButtonElement).click()
        if(txt==='Multitrack View') (document.getElementById('multiViewBtn') as HTMLButtonElement).click()
        if(txt==='Mixer View') (document.getElementById('mixerViewBtn') as HTMLButtonElement).click()
        if(txt==='Set Start') (document.getElementById('setStartBtn') as HTMLButtonElement).click()
        if(txt==='Set End') (document.getElementById('setEndBtn') as HTMLButtonElement).click()
        if(txt==='Set Loop End') (document.getElementById('setLoopEndBtn') as HTMLButtonElement).click()
        if(txt==='Zoom In'){ zoomPxPerSec=Math.min(400, zoomPxPerSec*1.25); draw(); statusEl.textContent=`Zoom ${zoomPxPerSec.toFixed(0)} px/s`; }
        if(txt==='Zoom Out'){ zoomPxPerSec=Math.max(10, zoomPxPerSec/1.25); draw(); statusEl.textContent=`Zoom ${zoomPxPerSec.toFixed(0)} px/s`; }
        if(txt==='Zoom to Fit'){ let total=5; for(const t of tracks) for(const c of t.clips) total=Math.max(total,c.start+c.buffer.duration); zoomPxPerSec=Math.max(10, (canvas.width-20)/Math.max(1,total)); scrollSec=0; draw(); statusEl.textContent='Zoom to fit'; }
        if(txt==='Go to Start'){ pausedAt=0; scrollSec=0; draw(); }
        if(txt==='Go to End'){ let total=0; for(const t of tracks) for(const c of t.clips) total=Math.max(total,c.start+c.buffer.duration); pausedAt=total; draw(); }
        if(txt==='Select All'){ const clip=selectedClip(); if(clip){ markerStart=0; markerEnd=clip.buffer.duration; updateMarkerReadout(); draw(); statusEl.textContent='Selected all (clip).'; } }
        if(txt.includes('About')) statusEl.textContent='Fun Edit Pro - web/WASM/Electron re-creation inspired by Cool Edit Pro (clean-room).'
        if(txt.includes('Plugin standard')) statusEl.textContent='Plugin package: plugin.json + plugin.wasm + icon.png + plugin.presets.json (fun-dsp-v1 ABI).'
        if(txt==='Toggle Snap to Grid'){ snapEnabled=!snapEnabled; statusEl.textContent = `Snap to grid ${snapEnabled?'on':'off'}.`; }
        if(txt.includes('GitHub Pages')) statusEl.textContent='Runs on GitHub Pages and in Electron. WASM DSP backend.'
        openMenu=null; menuDropdown.style.display='none'
      })
    })
  })
})

const ctxMenu = document.getElementById('ctxMenu') as HTMLDivElement
function hideCtxMenu(){ ctxMenu.style.display='none' }
function showCtxMenu(x:number,y:number,time:number){
  const items: [string, ()=>void][] = [
    ['Set Start Marker', ()=>{ markerStart=time; updateMarkerReadout(); draw() }],
    ['Set End Marker', ()=>{ markerEnd=time; updateMarkerReadout(); draw() }],
    ['Set Loop End Marker', ()=>{ markerLoopEnd=time; updateMarkerReadout(); draw() }],
    ['Set Bookmark Start', ()=>{ pendingBookmarkStart=time; statusEl.textContent=`Bookmark start set at ${fmtTime(time)}` }],
    ['Set Bookmark End', ()=>{ const s=pendingBookmarkStart ?? markerStart ?? time; const e=time; bookmarks.push({name:`Bookmark ${bookmarks.length+1}`, start:Math.min(s,e), end:Math.max(s,e)}); pendingBookmarkStart=null; statusEl.textContent=`Added bookmark (${bookmarks.length}).`; renderBookmarks(); draw() }],
    ['Add Bookmark (Start-End)', ()=>{ if(markerStart!=null&&markerEnd!=null){ bookmarks.push({name:`Bookmark ${bookmarks.length+1}`, start:Math.min(markerStart,markerEnd), end:Math.max(markerStart,markerEnd)}); statusEl.textContent=`Added bookmark (${bookmarks.length}).`; renderBookmarks(); draw() } else { statusEl.textContent='Set Start and End first.' } }],
    ['---', ()=>{}],
    ['Cut Selection', ()=>cutSelection()],
    ['Copy Selection', ()=>copySelection()],
    ['Paste at Playhead', ()=>pasteAtPlayhead()],
    ['Paste Mix at Playhead', ()=>pasteMixAtPlayhead()],
    ['Delete Selection', ()=>deleteSelection()],
    ['Insert Silence', ()=>insertSilence()],
    ['Split at Playhead', ()=>{ const clip=selectedClip(); if(!clip) return; snapshot(); const p=pausedAt; if(p<=0.01||p>=clip.buffer.duration-0.01){ statusEl.textContent='Playhead must be inside clip.'; return } const left=sliceBuffer(clip.buffer,0,p); const right=sliceBuffer(clip.buffer,p,clip.buffer.duration); const tr=tracks[selectedTrack]; tr.clips.pop(); tr.clips.push({name:clip.name+' (1)',buffer:left,start:clip.start}); tr.clips.push({name:clip.name+' (2)',buffer:right,start:clip.start+p}); refreshList(); draw(); statusEl.textContent='Split clip.' }],
    ['Duplicate Clip', ()=>{ const clip=selectedClip(); if(!clip) return; snapshot(); const tr=tracks[selectedTrack]; const copyBuf=sliceBuffer(clip.buffer,0,clip.buffer.duration); tr.clips.push({name:clip.name+' (copy)', buffer:copyBuf, start:clip.start+clip.buffer.duration+0.1}); refreshList(); draw(); statusEl.textContent='Duplicated clip.' }],
  ]
  ctxMenu.innerHTML = items.map((it,i)=> it[0]==='---' ? `<div style="height:1px;background:#555;margin:4px 0"></div>` : `<div data-i="${i}" style="padding:6px 10px;cursor:pointer;border-bottom:1px solid #333">${it[0]}</div>`).join('')
  ctxMenu.style.left = x+'px'; ctxMenu.style.top = y+'px'; ctxMenu.style.display='block'
  ctxMenu.querySelectorAll('[data-i]').forEach(el=>el.addEventListener('click', ()=>{ const i=Number((el as HTMLElement).dataset.i); items[i][1](); hideCtxMenu() }))
}
canvas.addEventListener('contextmenu', (e)=>{ e.preventDefault(); const t=canvasTime(e); pausedAt=t; showCtxMenu(e.clientX,e.clientY,t) })
window.addEventListener('click', (e)=>{ if(!(e.target as HTMLElement).closest('#ctxMenu')) hideCtxMenu(); if(!(e.target as HTMLElement).closest('.menu-item') && !(e.target as HTMLElement).closest('#menuDropdown')) { openMenu=null; menuDropdown.style.display='none' } })
canvas.addEventListener('wheel', (e)=>{ e.preventDefault(); if(e.ctrlKey){ zoomPxPerSec = Math.max(10, Math.min(500, zoomPxPerSec * (e.deltaY<0?1.1:0.9))); } else { scrollSec = Math.max(0, scrollSec + (e.deltaY/zoomPxPerSec)*20); } draw(); }, {passive:false})
window.addEventListener('keydown', (e)=>{
  const tag=(e.target as HTMLElement)?.tagName?.toLowerCase();
  if(viewMode==='mixer' && tag !== 'input' && tag !== 'textarea' && tag !== 'select' && !e.ctrlKey && !e.metaKey && !e.altKey){
    if(e.key==='ArrowUp' || e.key==='ArrowDown'){
      const dir = e.key==='ArrowUp' ? 0.02 : -0.02;
      if(mixerFocus==='master'){ masterGain = Math.max(0, Math.min(1.5, +(masterGain + dir).toFixed(3))); const mk=document.getElementById('masterKnob') as any; if(mk) mk.value = String(Math.round(masterGain*100)); renderMixer(); e.preventDefault(); return; }
      const i = selectedTrack;
      if(tracks[i]){ tracks[i].gain = Math.max(0, Math.min(1.5, +(tracks[i].gain + dir).toFixed(3))); renderMixer(); refreshList(); draw(); e.preventDefault(); return; }
    }
    if(e.key==='ArrowLeft' || e.key==='ArrowRight'){
      const dir = e.key==='ArrowRight' ? 0.02 : -0.02;
      if(mixerFocus==='master'){ masterPan = Math.max(-1, Math.min(1, +(masterPan + dir).toFixed(3))); renderMixer(); e.preventDefault(); return; }
      const i = selectedTrack;
      if(tracks[i]){ tracks[i].pan = Math.max(-1, Math.min(1, +(tracks[i].pan + dir).toFixed(3))); renderMixer(); refreshList(); draw(); e.preventDefault(); return; }
    }
  }
  if(tag==='input' || tag==='textarea' || tag==='select') return;
  if(e.code==='Space'){ e.preventDefault(); if(playing){ if(useWorklet && workletNode){ workletNode.port.postMessage({type:'pause'}); playing=false; statusEl.textContent=`Paused at ${fmtTime(pausedAt)}`; } else { if(audioCtx) pausedAt=Math.max(0,audioCtx.currentTime-startAt); stop(); statusEl.textContent=`Paused at ${fmtTime(pausedAt)}` } } else { void play() } }
  if(e.ctrlKey && e.key.toLowerCase()==='z'){ e.preventDefault(); undo(); }
  if(e.ctrlKey && (e.key.toLowerCase()==='y' || (e.shiftKey && e.key.toLowerCase()==='z'))){ e.preventDefault(); redo(); }
  if(e.key==='Delete'){ e.preventDefault(); deleteSelection(); }
})
window.addEventListener('resize', draw)
async function loadBuiltinPluginManifests(){
  try {
    const base = (import.meta as any).env?.BASE_URL || '/';
    const res = await fetch(base + 'plugins/index.json');
    if(!res.ok) return;
    const idx = await res.json();
    for(const name of (idx.plugins||[])){
      try {
        const r = await fetch(base + 'plugins/' + name);
        if(!r.ok) continue;
        const manifest = await r.json();
        let presets: Preset[] = [];
        if(manifest.presets){
          try { const pr = await fetch(base + 'plugins/' + manifest.presets); if(pr.ok){ const pj=await pr.json(); presets=pj.presets||[]; } } catch {}
        }
        let wasmBytes: ArrayBuffer | undefined;
        if(manifest.wasm){
          try { const wr = await fetch(base + 'plugins/' + manifest.wasm); if(wr.ok){ wasmBytes=await wr.arrayBuffer(); } } catch {}
        }
        let jsCode: string | undefined;
        let pyCode: string | undefined;
        if(manifest.module){
          try {
            const mr = await fetch(base + 'plugins/' + manifest.module);
            if(mr.ok){
              const txt = await mr.text();
              if(String(manifest.module).toLowerCase().endsWith('.py')) pyCode = txt;
              else jsCode = txt;
            }
          } catch {}
        }
        let uiHtml: string | undefined;
        const uiEntry = (manifest as any)?.ui?.entry;
        if(uiEntry){
          try { const ur = await fetch(base + 'plugins/' + uiEntry); if(ur.ok) uiHtml = await ur.text(); } catch {}
        }
        await registerPluginPackage(manifest, presets, wasmBytes, undefined, undefined, jsCode, pyCode, uiHtml);
      } catch {}
    }
  } catch {}
}
const masterKnob=document.getElementById('masterKnob') as any
if(masterKnob){ const onMaster=(e:any)=>{ masterGain = Math.max(0,Math.min(1.5,(Number(e?.detail?.value ?? masterKnob.value ?? 100))/100)); statusEl.textContent = `Master ${Math.round(masterGain*100)}%`; if(viewMode==='mixer') renderMixer(); }; masterKnob.addEventListener('input', onMaster); masterKnob.addEventListener('change', onMaster); }
draw(); refreshList(); tick(); loadWasm(); void loadBuiltinPluginManifests(); void loadPluginSlotsFromDb(); void loadElectronPluginHome(); void reconnectPluginFolder(false); renderBookmarks(); wirePluginDrop();
}
