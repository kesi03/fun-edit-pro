import { useEffect, useState } from 'react'
import { createPortal } from 'react-dom'
import {
  Accordion,
  AccordionDetails,
  AccordionSummary,
  Box,
  Button,
  ButtonGroup,
  Card,
  CardContent,
  CardHeader,
  Chip,
  Divider,
  MenuItem,
  Select,
  Slider,
  Stack,
  Typography,
} from '@mui/material'
import ExpandMoreIcon from '@mui/icons-material/ExpandMore'
import GraphicEqIcon from '@mui/icons-material/GraphicEq'
import { NeedleMeter } from './components/audio-ui/needle-meter/needle-meter'

type Snapshot = any
type Actions = any

function Knob(props: { value: number; min?: number; max?: number; step?: number; onChange: (v:number)=>void; label?: string; color?: string }) {
  const KnobTag: any = 'audio-ui-knob'
  return (
    <Box sx={{ display:'flex', flexDirection:'column', alignItems:'center', minWidth:44, pt:0.75 }}>
      <KnobTag value={String(props.value)} min={String(props.min ?? 0)} max={String(props.max ?? 100)} step={String(props.step ?? 1)} size="sm"
        style={{ background:'transparent', borderRadius:'999px', outline: `2px solid ${props.color || '#555'}`, outlineOffset: '2px' }}
        oninput={(e:any)=>props.onChange(Number(e?.detail?.value ?? e?.target?.value ?? 0))}
        onchange={(e:any)=>props.onChange(Number(e?.detail?.value ?? e?.target?.value ?? 0))} />
      {props.label && <Typography variant="caption" sx={{ fontSize:9, color:'text.secondary', mt:'-12px', lineHeight:1, position:'relative' }}>{props.label}</Typography>}
    </Box>
  )
}

function PanLeds({ value }: { value: number }) {
  const dots = [-5,-4,-3,-2,-1,0,1,2,3,4,5]
  const p = (value / 100) * 5
  return (
    <Box sx={{ display:'flex', gap:'3px', justifyContent:'center', mb:0.5 }}>
      {dots.map((n) => {
        const lit = n === 0 || (n * p > 0 && Math.abs(n) <= Math.abs(p))
        return <Box key={n} sx={{ width:6, height:6, borderRadius:'50%', bgcolor: lit ? (n===0 ? '#4caf50' : '#ffcc33') : '#555', border:'1px solid #333' }} />
      })}
    </Box>
  )
}

function MeterLeds({ value, height=160 }: { value: number; height?: number }) {
  const count = 12
  const active = Math.round((Math.max(0, Math.min(120, value)) / 120) * count)
  return (
    <Box sx={{ display:'flex', flexDirection:'column-reverse', gap:'2px', height, justifyContent:'flex-start', py:0.5 }}>
      {Array.from({length:count}).map((_,i)=>{
        const on = i < active
        const color = i >= 10 ? '#ef5350' : i >= 7 ? '#ffca28' : '#66bb6a'
        return <Box key={i} sx={{ width:8, height:8, borderRadius:'2px', bgcolor: on ? color : '#2f3a2f', border:'1px solid #333' }} />
      })}
    </Box>
  )
}

function Fader(props: { value: number; min?: number; max?: number; step?: number; onChange: (v:number)=>void; label?: string; height?: number }) {
  // audio-ui fader web component is not installed in this project; use MUI Slider for volume.
  return (
    <Box sx={{ display:'flex', flexDirection:'column', alignItems:'center', gap:0.25 }}>
      <Box sx={{ display:'flex', alignItems:'flex-end', gap:0.75 }}>
        <MeterLeds value={props.value} height={props.height ?? 160} />
        <Slider
          orientation="vertical"
          value={props.value}
          min={props.min ?? 0}
          max={props.max ?? 120}
          step={props.step ?? 1}
          onChange={(_, v) => props.onChange(Number(v))}
          sx={{ height: props.height ?? 160, mt: 0.5 }}
        />
      </Box>
      {props.label && <Typography variant="caption" sx={{ fontSize:9, color:'text.secondary' }}>{props.label}</Typography>}
    </Box>
  )
}

function InsertRow({ label, effectName, active, onOpen, onToggle, onAssign, onClear, dataInsert, dataInsertClear }: any) {
  return (
    <ButtonGroup size="small" variant="contained" fullWidth sx={{ '& .MuiButton-root':{ minHeight:24, py:0, fontSize:9, minWidth:0 } }}>
      <Button data-insert={dataInsert?.i} data-slot={dataInsert?.slot} onClick={onOpen} sx={{ justifyContent:'flex-start', textTransform:'none', flex:'1 1 auto', px:1, overflow:'hidden', textOverflow:'ellipsis', whiteSpace:'nowrap' }}>{effectName || label}</Button>
      <Button color={active ? 'success' : 'inherit'} variant={active ? 'contained' : 'outlined'} aria-pressed={active} data-active={active ? '1' : '0'} onClick={onToggle} sx={{ flex:'0 0 40px', px:0.5 }}>ACT</Button>
      <Button onClick={onAssign} sx={{ flex:'0 0 34px', px:0.5 }}>SET</Button>
      <Button data-insertclear={dataInsertClear?.i} data-slot={dataInsertClear?.slot} color="error" onClick={onClear} sx={{ flex:'0 0 28px', px:0.5 }}>X</Button>
    </ButtonGroup>
  )
}

function MixAccordion({ title, defaultExpanded=true, children, color }: { title:string; defaultExpanded?:boolean; children:any; color?:string }) {
  return (
    <Accordion disableGutters defaultExpanded={defaultExpanded} sx={{ bgcolor:'#d7dadd', boxShadow:'none', '&:before':{display:'none'}, border:'1px solid #8f9498', borderRadius:1 }}>
      <AccordionSummary expandIcon={<ExpandMoreIcon sx={{ fontSize:16, color:'#111' }} />} sx={{ minHeight:28, px:1, bgcolor: color || '#c7cbcf', borderBottom:'1px solid #8f9498', '& .MuiAccordionSummary-content':{ my:0.5 } }}>
        <Typography variant="caption" sx={{ fontSize:10, fontWeight:800, color:'#111' }}>{title}</Typography>
      </AccordionSummary>
      <AccordionDetails sx={{ px:1, py:0.75, pt:0.5, color:'#111', '& .MuiTypography-root':{ color:'#111' } }}>
        {children}
      </AccordionDetails>
    </Accordion>
  )
}

export function MixerPanel() {
  const [snap, setSnap] = useState<Snapshot | null>(null)
  const [actions, setActions] = useState<Actions | null>(null)
  const [mountEl, setMountEl] = useState<HTMLElement | null>(null)
  const masterLevelRef = (globalThis as any).__funMasterLevelRef || ((globalThis as any).__funMasterLevelRef = { current: { levels: [-60] as readonly number[] } })
  const masterSource = (globalThis as any).__funMasterSource || ((globalThis as any).__funMasterSource = { getSnapshot: () => masterLevelRef.current })

  useEffect(() => {
    const g = Math.max(0, Number(snap?.masterGain ?? 0.8));
    const db = g > 0 ? 20 * Math.log10(g) : -60;
    masterLevelRef.current = { levels: [db] };
  }, [snap?.masterGain])

  useEffect(() => {
    const find = () => document.getElementById('mixerView')
    setMountEl(find())
    ;(window as any).__funUi = (window as any).__funUi || {}
    ;(window as any).__funUi.renderMixerReact = (snapshot: any, acts: any) => { setMountEl(find()); setSnap(snapshot); setActions(acts) }
    const pull = () => {
      try {
        const L = (window as any).__funLegacy
        if (L?.getMixerSnapshot && L?.mixerActions) {
          setMountEl(find())
          setSnap(L.getMixerSnapshot())
          setActions(L.mixerActions)
          return true
        }
      } catch {
        // legacy bridge not ready yet (e.g. during HMR/init order); retry on next tick
      }
      return false
    }
    pull()
    const id = window.setInterval(() => {
      const el = find(); if (el) setMountEl(el)
      const ok = pull()
      if (ok) {
        try { (window as any).__funLegacy?.renderMixerNow?.() } catch {}
        window.clearInterval(id)
      }
    }, 250)
    setTimeout(()=>{ try { (window as any).__funLegacy?.renderMixerNow?.() } catch {} }, 0)
    return () => window.clearInterval(id)
  }, [])

  const target = mountEl || (typeof document !== 'undefined' ? document.getElementById('mixerView') : null)
  if (!snap || !actions) return target ? createPortal(<Box sx={{ p:2, color:'text.secondary' }}>Mixer loading.</Box>, target) : null
  const { tracks, masterReturns, masterInserts, ensureTrackInserts, ensureSends, getEffectById } = snap

  const refreshSnap = () => { try { setSnap((window as any).__funLegacy?.getMixerSnapshot?.() || {}) } catch {} }
  const renderSends = (i:number) => {
    const sends = (typeof ensureSends === 'function' ? ensureSends(i) : (tracks[i]?.sends || Array.from({length:8},()=>({level:0,pre:false,active:false}))))
    return (
      <Stack spacing={0.5}>
        {sends.map((s:any,n:number)=>(
          <Box key={n} sx={{ display:'grid', gridTemplateColumns:'20px auto 1fr', alignItems:'center', columnGap:1 }}>
            <Typography variant="caption" sx={{ fontSize:9, lineHeight:1, alignSelf:'start', pt:0.5 }}>{n+1}</Typography>
            <Knob value={Math.round((s.level??0)*100)} onChange={(v)=>{ actions.setSendLevel(i,n,v/100); refreshSnap() }} />
            <Box sx={{ justifySelf:'end', alignSelf:'start', mt:'-2px' }}>
              <ButtonGroup size="small" variant="contained" sx={{ '& .MuiButton-root':{ minHeight:20, py:0, px:0.5, fontSize:9 } }}>
                <Button color={s.pre?'warning':'inherit'} variant={s.pre?'contained':'outlined'} aria-pressed={!!s.pre} data-active={s.pre?'1':'0'} onClick={(e)=>{ e.stopPropagation(); (window as any).__funLegacy?.mixerActions?.toggleSendPre?.(i,n); refreshSnap() }}>PRE</Button>
                <Button color={s.active?'success':'inherit'} variant={s.active?'contained':'outlined'} aria-pressed={!!s.active} data-active={s.active?'1':'0'} onClick={(e)=>{ e.stopPropagation(); (window as any).__funLegacy?.mixerActions?.toggleSendActive?.(i,n); refreshSnap() }}>ACT</Button>
              </ButtonGroup>
            </Box>
          </Box>
        ))}
      </Stack>
    )
  }

  const trackColors = ['#7fb0d8','#7fbf8e','#d9c35c','#e8a15a','#c89bd8','#8fd3d1','#f28b82','#a5b4fc']
  const trackSource = (i:number) => {
    const g = (globalThis as any)
    const key = `__funTrackSource_${i}`
    if (!g[key]) { const ref = { current: { levels: [-60] as readonly number[] } }; g[key] = { ref, source: { getSnapshot: () => ref.current } } }
    const t = (snap?.tracks || [])[i]
    const gain = Math.max(0, Number(t?.gain ?? 0.8))
    const db = gain > 0 ? 20 * Math.log10(gain) : -60
    g[key].ref.current = { levels: [db] }
    return g[key].source
  }
  const trackCard = (t:any, i:number) => {
    const insState = ensureTrackInserts(i) || []
    const scope = `track-${i}`
    const p = (fx:string, param:string, def:number) => actions.getFxParam?.(scope, fx, param, def) ?? def
    const setP = (fx:string, param:string, v:number) => { actions.setFxParam?.(scope, fx, param, v); actions.refresh?.() }
    const accent = trackColors[i % trackColors.length]
    return (
      <Card key={i} elevation={4} sx={{ minWidth: 280, maxWidth: 320, bgcolor: t.mute ? '#8a8d8f' : '#b8bbbc', color:'#111', border: i===snap.selectedTrack ? '2px solid #d22' : '1px solid #777', flex:'0 0 auto' }} onClick={()=>actions.selectTrack(i)}>
        <CardHeader title={t.name || `Track ${i+1}`} sx={{ pt:0.75, px:1, pb:0.25, minHeight:40, bgcolor: accent, borderBottom:'1px solid #777', '& .MuiCardHeader-title':{ fontSize:11, fontWeight:800, lineHeight:1.2, color:'#111' }, '& .MuiCardHeader-content':{ alignSelf:'center' } }} />
        <CardContent sx={{ p:1, pt:0.75, '&:last-child':{ pb:1 } }}>
          <Stack spacing={0.75}>

            <MixAccordion color={accent} title="INPUT" defaultExpanded={false}>
              <Box sx={{ display:'flex', justifyContent:'center' }}>
                <Knob label="GAIN" value={Math.round((t.gain ?? 0.8)*100)} min={0} max={150} onChange={(v)=>actions.setGain(i, v/100)} />
              </Box>
            </MixAccordion>

            <MixAccordion color={accent} title="DYNAMICS" defaultExpanded={false}>
              <Stack spacing={0.75}>
                <Typography variant="caption" sx={{ fontSize:9, fontWeight:700, color:'text.secondary' }}>COMPRESSOR</Typography>
                <Box sx={{ px:0.5, color:'#1f2a2a', bgcolor:'#f3ecd7', border:'1px solid #8a8472', borderRadius:1 }}>
                  <NeedleMeter aria-label={`Track ${i+1} compressor meter`} source={trackSource(i)} reference={-18} />
                </Box>
                <ButtonGroup size="small" variant="contained" fullWidth sx={{ '& .MuiButton-root':{ minHeight:22, py:0, px:0.5, fontSize:9 } }}>
                  <Button onClick={()=>actions.openFx('cep.compressor',scope)}>COMP</Button>
                  <Button onClick={()=>actions.openFx('cep.hardlimit',scope)}>LIMIT</Button>
                </ButtonGroup>
                <Stack direction="row" spacing={0.5} justifyContent="space-around" sx={{ pt:0.5 }}>
                  <Knob label="THRESH" color="#4fc3f7" value={p('cep.compressor','thresholdDb',-18)} min={-60} max={0} step={1} onChange={(v)=>setP('cep.compressor','thresholdDb',v)} />
                  <Knob label="RATIO" color="#ffb74d" value={p('cep.compressor','ratio',4)} min={1} max={20} step={1} onChange={(v)=>setP('cep.compressor','ratio',v)} />
                  <Knob label="MAKEUP" color="#81c784" value={p('cep.compressor','makeupDb',0)} min={-12} max={24} step={1} onChange={(v)=>setP('cep.compressor','makeupDb',v)} />
                  <Knob label="LIMIT" color="#e57373" value={p('cep.hardlimit','thresholdDb',-1)} min={-60} max={0} step={1} onChange={(v)=>setP('cep.hardlimit','thresholdDb',v)} />
                </Stack>
              </Stack>
            </MixAccordion>

            <MixAccordion color={accent} title="GATE / DENOISE" defaultExpanded={false}>
              <Stack spacing={0.75}>
                <ButtonGroup size="small" variant="contained" fullWidth sx={{ '& .MuiButton-root':{ minHeight:22, py:0, px:0.5, fontSize:9 } }}>
                  <Button onClick={()=>actions.openFx('cep.noisegate',scope)}>GATE</Button>
                  <Button onClick={()=>actions.openFx('cep.noise_reduction',scope)}>DENOISE</Button>
                </ButtonGroup>
                <Stack direction="row" spacing={1.5} justifyContent="space-around" sx={{ pt:0.5 }}>
                  <Knob label="THRESH" color="#ba68c8" value={p('cep.noisegate','thresholdDb',-40)} min={-90} max={0} step={1} onChange={(v)=>setP('cep.noisegate','thresholdDb',v)} />
                  <Knob label="RANGE" color="#4db6ac" value={p('cep.noise_reduction','attenDb',-20)} min={-60} max={0} step={1} onChange={(v)=>setP('cep.noise_reduction','attenDb',v)} />
                </Stack>
              </Stack>
            </MixAccordion>

            <MixAccordion color={accent} title="EQ" defaultExpanded={false}>
              <Stack spacing={0.75}>
                <Box sx={{ display:'flex', justifyContent:'center' }}>
                  <Button size="small" variant="contained" onClick={()=>actions.openEqGraph?.()} startIcon={<GraphicEqIcon sx={{ fontSize:14 }} />} sx={{ minHeight:24, py:0, px:1, fontSize:9 }}>EQ GRAPH</Button>
                </Box>
                <Box>
                  <Typography variant="caption" sx={{ fontSize:9, fontWeight:700, color:'text.secondary' }}>FILTERS</Typography>
                  <Stack direction="row" spacing={0.5} justifyContent="space-around" sx={{ pt:0.25 }}>
                    <Knob label="HPF" color="#90a4ae" value={p('cep.eq3','lowHz',120)} min={20} max={500} step={1} onChange={(v)=>setP('cep.eq3','lowHz',v)} />
                    <Knob label="LPF" color="#90a4ae" value={p('cep.eq3','highHz',8000)} min={1000} max={16000} step={10} onChange={(v)=>setP('cep.eq3','highHz',v)} />
                  </Stack>
                  <ButtonGroup size="small" variant="contained" fullWidth sx={{ mt:0.5, '& .MuiButton-root':{ minHeight:20, py:0, px:0.5, fontSize:9 } }}>
                    <Button onClick={()=>actions.openFx('cep.eq3',scope)}>HPF</Button>
                    <Button onClick={()=>actions.openFx('cep.eq3',scope)}>LPF</Button>
                  </ButtonGroup>
                </Box>
                <Divider />
                <Box>
                  <Typography variant="caption" sx={{ fontSize:9, fontWeight:700, color:'text.secondary' }}>HF</Typography>
                  <Stack direction="row" spacing={0.5} justifyContent="space-around">
                    <Knob label="HF dB" color="#f06292" value={p('cep.eq3','highDb',0)} min={-18} max={18} step={1} onChange={(v)=>setP('cep.eq3','highDb',v)} />
                    <Knob label="kHz" color="#f06292" value={p('cep.eq3','highHz',8000)} min={1000} max={16000} step={10} onChange={(v)=>setP('cep.eq3','highHz',v)} />
                  </Stack>
                  <Box sx={{ display:'flex', justifyContent:'center', mt:0.5 }}><Button size="small" variant="contained" sx={{ minHeight:20, py:0, px:1, fontSize:9 }} onClick={()=>actions.openFx('cep.eq3',scope)}>BELL</Button></Box>
                </Box>
                <Box>
                  <Typography variant="caption" sx={{ fontSize:9, fontWeight:700, color:'text.secondary' }}>HMF</Typography>
                  <Stack direction="row" spacing={0.5} justifyContent="space-around">
                    <Knob label="dB" color="#4db6ac" value={p('cep.eq3','midDb',0)} min={-18} max={18} step={1} onChange={(v)=>setP('cep.eq3','midDb',v)} />
                    <Knob label="kHz" color="#4db6ac" value={p('cep.parametric_eq','freq',3000)} min={200} max={12000} step={10} onChange={(v)=>setP('cep.parametric_eq','freq',v)} />
                    <Knob label="Q" color="#4db6ac" value={p('cep.parametric_eq','q',1)} min={0.1} max={12} step={0.1} onChange={(v)=>setP('cep.parametric_eq','q',v)} />
                  </Stack>
                </Box>
                <Box>
                  <Typography variant="caption" sx={{ fontSize:9, fontWeight:700, color:'text.secondary' }}>LMF</Typography>
                  <Stack direction="row" spacing={0.5} justifyContent="space-around">
                    <Knob label="dB" color="#64b5f6" value={p('cep.parametric_eq','gainDb',0)} min={-18} max={18} step={1} onChange={(v)=>setP('cep.parametric_eq','gainDb',v)} />
                    <Knob label="Hz" color="#64b5f6" value={p('cep.parametric_eq','freq',1000)} min={100} max={8000} step={10} onChange={(v)=>setP('cep.parametric_eq','freq',v)} />
                    <Knob label="Q" color="#64b5f6" value={p('cep.parametric_eq','q',1)} min={0.1} max={12} step={0.1} onChange={(v)=>setP('cep.parametric_eq','q',v)} />
                  </Stack>
                </Box>
                <Box>
                  <Typography variant="caption" sx={{ fontSize:9, fontWeight:700, color:'text.secondary' }}>LF</Typography>
                  <Stack direction="row" spacing={0.5} justifyContent="space-around">
                    <Knob label="LF dB" color="#455a64" value={p('cep.eq3','lowDb',0)} min={-18} max={18} step={1} onChange={(v)=>setP('cep.eq3','lowDb',v)} />
                    <Knob label="Hz" color="#455a64" value={p('cep.eq3','lowHz',120)} min={20} max={500} step={1} onChange={(v)=>setP('cep.eq3','lowHz',v)} />
                  </Stack>
                  <ButtonGroup size="small" variant="contained" fullWidth sx={{ mt:0.5, '& .MuiButton-root':{ minHeight:20, py:0, px:0.5, fontSize:9 } }}>
                    <Button onClick={()=>actions.openFx('cep.bassboost',scope)}>BELL</Button>
                    <Button onClick={()=>actions.openFx('cep.eq3',scope)}>ON</Button>
                    <Button onClick={()=>actions.openFx('cep.eq3',scope)}>E</Button>
                  </ButtonGroup>
                </Box>
              </Stack>
            </MixAccordion>

            <MixAccordion color={accent} title="INSERTS" defaultExpanded={true}>
              <Stack spacing={0.5}>
                {insState.map((s:any, si:number)=>{
                  const fx=s.effectId?getEffectById(s.effectId):null
                  const on=(s.active ?? s.enabled)!==false
                  return <InsertRow key={si} label="+ Add effect" effectName={fx?(fx.manifest?.name||fx.name):''} active={on}
                    dataInsert={{i:String(i), slot:si}} dataInsertClear={{i:String(i), slot:si}}
                    onOpen={()=>actions.openInsert(String(i), si)} onToggle={()=>actions.toggleInsert(String(i), si)}
                    onAssign={()=>actions.assignInsert(String(i), si)} onClear={()=>actions.clearInsert(String(i), si)} />
                })}
              </Stack>
            </MixAccordion>

            <MixAccordion color={accent} title="FX SENDS" defaultExpanded={false}>
              {renderSends(i)}
            </MixAccordion>

            <Divider />
            <Stack direction="row" spacing={1} alignItems="flex-start">
              <Box sx={{ flex:1, display:'flex', flexDirection:'column', alignItems:'center' }}>
                <Typography variant="caption" sx={{ fontSize:9, color:'#222', fontWeight:700 }}>PAN</Typography>
                <PanLeds value={Math.round((t.pan ?? 0)*100)} />
                <Knob value={Math.round((t.pan ?? 0)*100)} min={-100} max={100} onChange={(v)=>actions.setPan(i, v/100)} />
                <Typography variant="caption" sx={{ fontSize:9, color:'#111', fontWeight:700 }}>{Math.round((t.pan ?? 0)*100)}</Typography>
              </Box>
              <Box sx={{ width:72, display:'flex', flexDirection:'column', alignItems:'center' }}>
                <Typography variant="caption" sx={{ fontSize:9, color:'#222', fontWeight:700 }}>VOL</Typography>
                <Fader value={Math.round((t.gain ?? 0.8)*100)} min={0} max={120} onChange={(v)=>actions.setGain(i, v/100)} height={180} />
                <Typography variant="caption" sx={{ fontSize:9, color:'#111', fontWeight:700 }}>{Math.round((t.gain ?? 0.8)*100)}</Typography>
              </Box>
            </Stack>
            <ButtonGroup size="small" variant="contained" fullWidth sx={{ '& .MuiButton-root':{ minHeight:24, py:0, fontSize:10 } }}>
              <Button color="warning" variant='contained' aria-pressed={!!t.mute} data-active={t.mute?'1':'0'} onClick={(e)=>{e.stopPropagation(); actions.toggleMute(i)}} sx={{ fontWeight:700, opacity: t.mute ? 1 : 0.7 }}>M</Button>
              <Button color="success" variant='contained' aria-pressed={!!t.solo} data-active={t.solo?'1':'0'} onClick={(e)=>{e.stopPropagation(); actions.toggleSolo(i)}} sx={{ fontWeight:700, opacity: t.solo ? 1 : 0.7 }}>S</Button>
            </ButtonGroup>
            <Box>
              <Typography variant="caption" sx={{ fontSize:9, color:'#222', fontWeight:700 }}>OUTPUT TO</Typography>
              <Select size="small" fullWidth value={(t as any).outputTo || 'master'} onChange={(e)=>actions.setTrackOutput(i, String(e.target.value))} sx={{ mt:0.25, fontSize:10, color:'#111', '& .MuiSelect-select':{ py:0.5, fontSize:10, color:'#111' }, '& .MuiOutlinedInput-notchedOutline':{ borderColor:'#555' }, '&:hover .MuiOutlinedInput-notchedOutline':{ borderColor:'#222' }, '&.Mui-focused .MuiOutlinedInput-notchedOutline':{ borderColor:'#222' }, '& .MuiSvgIcon-root':{ color:'#222' }, bgcolor:'#e7e9ea' }}>
                <MenuItem value="master" sx={{ fontSize:10 }}>Master</MenuItem>
                {(snap.mixerGroups||[]).map((g:any)=><MenuItem key={g.id} value={g.id} sx={{ fontSize:10 }}>{g.name}</MenuItem>)}
                {(snap.mixerParallels||[]).map((p:any)=><MenuItem key={p.id} value={p.id} sx={{ fontSize:10 }}>{p.name}</MenuItem>)}
                <Divider />
                <MenuItem value="__create_group__" sx={{ fontSize:10 }}>Create group...</MenuItem>
                <MenuItem value="__create_parallel__" sx={{ fontSize:10 }}>Create parallel channel...</MenuItem>
              </Select>
            </Box>
          </Stack>
        </CardContent>
      </Card>
    )
  }

  const masterCard = () => (
    <Card elevation={4} sx={{ minWidth: 300, maxWidth: 360, bgcolor:'#a9acae', color:'#111', border:'1px solid #777', flex:'0 0 auto', '& .MuiTypography-root':{ color:'#111' } }}>
      <CardHeader
        title="MASTER"
        action={<Chip size="small" label="MAIN" sx={{ bgcolor:'#222', color:'#fff' }} />}
        sx={{ pt:0.75, px:1, pb:0.25, minHeight:40, bgcolor:'#d65f5f', borderBottom:'1px solid #777', '& .MuiCardHeader-title':{ fontSize:11, fontWeight:800, lineHeight:1.2, color:'#111' }, '& .MuiCardHeader-action':{ alignSelf:'center', m:0 }, '& .MuiCardHeader-content':{ alignSelf:'center' } }}
      />
      <CardContent sx={{ p:1, pt:0.75, '&:last-child':{ pb:1 } }}>
        <Stack spacing={0.75}>

          <MixAccordion color={'#d65f5f'} title="INPUT" defaultExpanded={false}>
            <Box sx={{ display:'flex', justifyContent:'center', alignItems:'center', minHeight:68 }}>
              <Typography variant="caption" sx={{ fontSize:10, color:'text.secondary', fontWeight:700 }}>MASTER BUS</Typography>
            </Box>
          </MixAccordion>

          <MixAccordion color={'#d65f5f'} title="DYNAMICS" defaultExpanded={false}>
            <Stack spacing={0.75}>
              <Typography variant="caption" sx={{ fontSize:9, fontWeight:700, color:'text.secondary' }}>COMPRESSOR</Typography>
              <Box sx={{ px:0.5, color:'#1f2a2a', bgcolor:'#f3ecd7', border:'1px solid #8a8472', borderRadius:1 }}>
                <NeedleMeter aria-label="Master compressor meter" source={masterSource} reference={-18} />
              </Box>
              <ButtonGroup size="small" variant="contained" fullWidth sx={{ '& .MuiButton-root':{ minHeight:22, py:0, px:0.5, fontSize:9 } }}>
                <Button onClick={()=>actions.openFx('cep.compressor','master')}>COMP</Button>
                <Button onClick={()=>actions.openFx('cep.hardlimit','master')}>LIMIT</Button>
              </ButtonGroup>
              <Stack direction="row" spacing={0.5} justifyContent="space-around" sx={{ pt:0.5 }}>
                <Knob label="THRESH" color="#4fc3f7" value={actions.getFxParam?.('master','cep.compressor','thresholdDb',-18) ?? -18} min={-60} max={0} step={1} onChange={(v)=>{actions.setFxParam?.('master','cep.compressor','thresholdDb',v); actions.refresh?.()}} />
                <Knob label="RATIO" color="#ffb74d" value={actions.getFxParam?.('master','cep.compressor','ratio',4) ?? 4} min={1} max={20} step={1} onChange={(v)=>{actions.setFxParam?.('master','cep.compressor','ratio',v); actions.refresh?.()}} />
                <Knob label="MAKEUP" color="#81c784" value={actions.getFxParam?.('master','cep.compressor','makeupDb',0) ?? 0} min={-12} max={24} step={1} onChange={(v)=>{actions.setFxParam?.('master','cep.compressor','makeupDb',v); actions.refresh?.()}} />
                <Knob label="LIMIT" color="#e57373" value={actions.getFxParam?.('master','cep.hardlimit','thresholdDb',-1) ?? -1} min={-60} max={0} step={1} onChange={(v)=>{actions.setFxParam?.('master','cep.hardlimit','thresholdDb',v); actions.refresh?.()}} />
              </Stack>
            </Stack>
          </MixAccordion>

          <MixAccordion color={'#d65f5f'} title="GATE / DENOISE" defaultExpanded={false}>
            <Stack spacing={0.75}>
              <ButtonGroup size="small" variant="contained" fullWidth sx={{ '& .MuiButton-root':{ minHeight:22, py:0, px:0.5, fontSize:9 } }}>
                <Button onClick={()=>actions.openFx('cep.noisegate','master')}>GATE</Button>
                <Button onClick={()=>actions.openFx('cep.noise_reduction','master')}>DENOISE</Button>
              </ButtonGroup>
              <Stack direction="row" spacing={1} justifyContent="space-around">
                <Knob label="THRESH" value={actions.getFxParam?.('master','cep.noisegate','thresholdDb',-40) ?? -40} min={-90} max={0} step={1} onChange={(v)=>{actions.setFxParam?.('master','cep.noisegate','thresholdDb',v); actions.refresh?.()}} />
                <Knob label="RANGE" value={actions.getFxParam?.('master','cep.noise_reduction','attenDb',-20) ?? -20} min={-60} max={0} step={1} onChange={(v)=>{actions.setFxParam?.('master','cep.noise_reduction','attenDb',v); actions.refresh?.()}} />
              </Stack>
            </Stack>
          </MixAccordion>

          <MixAccordion color={'#d65f5f'} title="EQ" defaultExpanded={false}>
            <Stack spacing={0.75}>
              <Box sx={{ display:'flex', justifyContent:'center' }}>
                <Button size="small" variant="contained" onClick={()=>actions.openEqGraph?.()} startIcon={<GraphicEqIcon sx={{ fontSize:14 }} />} sx={{ minHeight:24, py:0, px:1, fontSize:9 }}>EQ GRAPH</Button>
              </Box>
              <Box>
                <Typography variant="caption" sx={{ fontSize:9, fontWeight:700, color:'text.secondary' }}>FILTERS</Typography>
                <Stack direction="row" spacing={0.5} justifyContent="space-around" sx={{ pt:0.25 }}>
                  <Knob label="HPF" color="#90a4ae" value={actions.getFxParam?.('master','cep.eq3','lowHz',120) ?? 120} min={20} max={500} step={1} onChange={(v)=>{actions.setFxParam?.('master','cep.eq3','lowHz',v); actions.refresh?.()}} />
                  <Knob label="LPF" color="#90a4ae" value={actions.getFxParam?.('master','cep.eq3','highHz',8000) ?? 8000} min={1000} max={16000} step={10} onChange={(v)=>{actions.setFxParam?.('master','cep.eq3','highHz',v); actions.refresh?.()}} />
                </Stack>
                <ButtonGroup size="small" variant="contained" fullWidth sx={{ mt:0.5, '& .MuiButton-root':{ minHeight:20, py:0, px:0.5, fontSize:9 } }}>
                  <Button onClick={()=>actions.openFx('cep.eq3','master')}>HPF</Button>
                  <Button onClick={()=>actions.openFx('cep.eq3','master')}>LPF</Button>
                </ButtonGroup>
              </Box>
              <Divider />
              <Box>
                <Typography variant="caption" sx={{ fontSize:9, fontWeight:700, color:'text.secondary' }}>HF</Typography>
                <Stack direction="row" spacing={0.5} justifyContent="space-around">
                  <Knob label="HF dB" color="#f06292" value={actions.getFxParam?.('master','cep.eq3','highDb',0) ?? 0} min={-18} max={18} step={1} onChange={(v)=>{actions.setFxParam?.('master','cep.eq3','highDb',v); actions.refresh?.()}} />
                  <Knob label="kHz" color="#f06292" value={actions.getFxParam?.('master','cep.eq3','highHz',8000) ?? 8000} min={1000} max={16000} step={10} onChange={(v)=>{actions.setFxParam?.('master','cep.eq3','highHz',v); actions.refresh?.()}} />
                </Stack>
                <Box sx={{ display:'flex', justifyContent:'center', mt:0.5 }}><Button size="small" variant="contained" sx={{ minHeight:20, py:0, px:1, fontSize:9 }} onClick={()=>actions.openFx('cep.eq3','master')}>BELL</Button></Box>
              </Box>
              <Box>
                <Typography variant="caption" sx={{ fontSize:9, fontWeight:700, color:'text.secondary' }}>HMF</Typography>
                <Stack direction="row" spacing={0.5} justifyContent="space-around">
                  <Knob label="dB" color="#4db6ac" value={actions.getFxParam?.('master','cep.eq3','midDb',0) ?? 0} min={-18} max={18} step={1} onChange={(v)=>{actions.setFxParam?.('master','cep.eq3','midDb',v); actions.refresh?.()}} />
                  <Knob label="kHz" color="#4db6ac" value={actions.getFxParam?.('master','cep.parametric_eq','freq',3000) ?? 3000} min={200} max={12000} step={10} onChange={(v)=>{actions.setFxParam?.('master','cep.parametric_eq','freq',v); actions.refresh?.()}} />
                  <Knob label="Q" color="#4db6ac" value={actions.getFxParam?.('master','cep.parametric_eq','q',1) ?? 1} min={0.1} max={12} step={0.1} onChange={(v)=>{actions.setFxParam?.('master','cep.parametric_eq','q',v); actions.refresh?.()}} />
                </Stack>
              </Box>
              <Box>
                <Typography variant="caption" sx={{ fontSize:9, fontWeight:700, color:'text.secondary' }}>LMF</Typography>
                <Stack direction="row" spacing={0.5} justifyContent="space-around">
                  <Knob label="dB" color="#64b5f6" value={actions.getFxParam?.('master','cep.parametric_eq','gainDb',0) ?? 0} min={-18} max={18} step={1} onChange={(v)=>{actions.setFxParam?.('master','cep.parametric_eq','gainDb',v); actions.refresh?.()}} />
                  <Knob label="Hz" color="#64b5f6" value={actions.getFxParam?.('master','cep.parametric_eq','freq',1000) ?? 1000} min={100} max={8000} step={10} onChange={(v)=>{actions.setFxParam?.('master','cep.parametric_eq','freq',v); actions.refresh?.()}} />
                  <Knob label="Q" color="#64b5f6" value={actions.getFxParam?.('master','cep.parametric_eq','q',1) ?? 1} min={0.1} max={12} step={0.1} onChange={(v)=>{actions.setFxParam?.('master','cep.parametric_eq','q',v); actions.refresh?.()}} />
                </Stack>
              </Box>
              <Box>
                <Typography variant="caption" sx={{ fontSize:9, fontWeight:700, color:'text.secondary' }}>LF</Typography>
                <Stack direction="row" spacing={0.5} justifyContent="space-around">
                  <Knob label="LF dB" color="#455a64" value={actions.getFxParam?.('master','cep.eq3','lowDb',0) ?? 0} min={-18} max={18} step={1} onChange={(v)=>{actions.setFxParam?.('master','cep.eq3','lowDb',v); actions.refresh?.()}} />
                  <Knob label="Hz" color="#455a64" value={actions.getFxParam?.('master','cep.eq3','lowHz',120) ?? 120} min={20} max={500} step={1} onChange={(v)=>{actions.setFxParam?.('master','cep.eq3','lowHz',v); actions.refresh?.()}} />
                </Stack>
                <ButtonGroup size="small" variant="contained" fullWidth sx={{ mt:0.5, '& .MuiButton-root':{ minHeight:20, py:0, px:0.5, fontSize:9 } }}>
                  <Button onClick={()=>actions.openFx('cep.bassboost','master')}>BELL</Button>
                  <Button onClick={()=>actions.openFx('cep.eq3','master')}>ON</Button>
                  <Button onClick={()=>actions.openFx('cep.eq3','master')}>E</Button>
                </ButtonGroup>
              </Box>
            </Stack>
          </MixAccordion>

          <MixAccordion color={'#d65f5f'} title="INSERTS" defaultExpanded={true}>
            <Stack spacing={0.5}>
              {masterInserts.map((s:any, si:number)=>{
                const fx=s.effectId?getEffectById(s.effectId):null
                const on=(s.active ?? s.enabled)!==false
                return <InsertRow key={si} label="+ Add effect" effectName={fx?(fx.manifest?.name||fx.name):''} active={on}
                  dataInsert={{i:'master', slot:si}} dataInsertClear={{i:'master', slot:si}}
                  onOpen={()=>actions.openInsert('master', si)} onToggle={()=>actions.toggleInsert('master', si)}
                  onAssign={()=>actions.assignInsert('master', si)} onClear={()=>actions.clearInsert('master', si)} />
              })}
            </Stack>
          </MixAccordion>

          <MixAccordion color={'#d65f5f'} title="FX RETURNS" defaultExpanded={true}>
            <Stack spacing={0.75}>
              {masterReturns.map((r:any,n:number)=>{
                const fx=r.effectId?getEffectById(r.effectId):null
                return (
                  <Box key={n} sx={{ display:'grid', gridTemplateColumns:'20px auto 1fr', alignItems:'center', columnGap:1 }}>
                    <Typography variant="caption" sx={{ fontSize:9, lineHeight:1, alignSelf:'start', pt:0.5 }}>{n+1}</Typography>
                    <Knob value={Math.round((r.level??0.8)*100)} onChange={(v)=>actions.setReturnLevel(n,v/100)} />
                    <Stack spacing={0.5} sx={{ justifySelf:'end', alignSelf:'start', mt:'6px', width:120 }}>
                      <Button data-returnfx={String(n)} size="small" variant="contained" sx={{ minHeight:22, py:0, px:0.75, fontSize:9, textTransform:'none' }} onClick={()=>actions.openReturnFx(n)}>{fx?(fx.manifest?.name||fx.name||'FX'):'FX'}</Button>
                      <ButtonGroup size="small" variant="contained" fullWidth sx={{ '& .MuiButton-root':{ minHeight:20, py:0, px:0.25, fontSize:9 } }}>
                        <Button data-returnassign={String(n)} onClick={()=>actions.assignReturn(n)}>SET</Button>
                        <Button data-returnact={String(n)} color={r.active?'success':'inherit'} variant={r.active?'contained':'outlined'} aria-pressed={!!r.active} data-active={r.active?'1':'0'} onClick={()=>{ actions.toggleReturn(n); refreshSnap() }}>ACT</Button>
                        <Button data-returnclear={String(n)} color="error" onClick={()=>{ actions.clearReturn(n); refreshSnap() }}>X</Button>
                      </ButtonGroup>
                    </Stack>
                  </Box>
                )
              })}
            </Stack>
          </MixAccordion>

          <Divider />
          <Stack direction="row" spacing={1} alignItems="flex-start">
            <Box sx={{ flex:1, display:'flex', flexDirection:'column', alignItems:'center' }}>
              <Typography variant="caption" sx={{ fontSize:9, color:'#222', fontWeight:700 }}>PAN</Typography>
              <PanLeds value={Math.round((snap.masterPan ?? 0)*100)} />
              <Knob value={Math.round((snap.masterPan ?? 0)*100)} min={-100} max={100} onChange={(v)=>actions.setMasterPan(v/100)} />
              <Typography variant="caption" sx={{ fontSize:9, color:'#111', fontWeight:700 }}>{Math.round((snap.masterPan ?? 0)*100)}</Typography>
            </Box>
            <Box sx={{ width:72, display:'flex', flexDirection:'column', alignItems:'center' }}>
              <Typography variant="caption" sx={{ fontSize:9, color:'#222', fontWeight:700 }}>VOL</Typography>
              <Fader value={Math.round((snap.masterGain ?? 0.8)*100)} min={0} max={120} onChange={(v)=>actions.setMasterGain(v/100)} height={180} />
              <Typography variant="caption" sx={{ fontSize:9, color:'#111', fontWeight:700 }}>{Math.round((snap.masterGain ?? 0.8)*100)}</Typography>
            </Box>
          </Stack>
          <ButtonGroup size="small" variant="contained" fullWidth sx={{ '& .MuiButton-root':{ minHeight:24, py:0, fontSize:9, fontWeight:700 } }}>
            <Button color="warning" onClick={()=>{ (window as any).__funLegacy?.mixerActions?.clearAllMutes?.(); refreshSnap() }}>MUTE OFF</Button>
            <Button color="success" onClick={()=>{ (window as any).__funLegacy?.mixerActions?.clearAllSolos?.(); refreshSnap() }}>SOLO OFF</Button>
          </ButtonGroup>
        </Stack>
      </CardContent>
    </Card>
  )

  const content = (
    <Box sx={{ p:1, overflow:'auto', height:'100%', bgcolor:'#141a22' }}>
      <Stack direction="row" spacing={1} alignItems="stretch" sx={{ minHeight:'100%' }}>
        {tracks.map((t:any,i:number)=>trackCard(t,i))}
        {masterCard()}
      </Stack>
    </Box>
  )
  return target ? createPortal(content, target) : content
}
