import { useEffect, useState } from 'react'
import { createPortal } from 'react-dom'
import { Box, Card, CardContent, CardHeader, Stack, Typography, Button } from '@mui/material'

type Snap = any
type Acts = any

function LedRing({ value, min=0, max=100, color='#7CFF6B', bipolar=false }: { value:number; min?:number; max?:number; color?:string; bipolar?:boolean }) {
  const n = 11
  const norm = Math.max(0, Math.min(1, (value - min) / Math.max(1, (max - min))))
  const center = Math.floor(n / 2)
  const active = Math.round(norm * (n - 1))
  const size = 72
  const cx = size / 2
  const cy = size / 2
  const r = 30
  return (
    <Box sx={{ position:'absolute', inset:0, pointerEvents:'none' }}>
      {Array.from({ length:n }).map((_,i)=>{
        // 280° arc with 80° gap at bottom (centered at 90°)
        const a = (130 + (280 * i / (n - 1))) * Math.PI / 180
        const x = cx + Math.cos(a) * r
        const y = cy + Math.sin(a) * r
        let on = false
        if (bipolar) {
          if (i === center) on = false // center marker stays dim; direction LEDs show movement
          else if (active < center) on = i >= active && i < center
          else if (active > center) on = i <= active && i > center
        } else {
          on = i <= active
        }
        const isCenter = bipolar && i === center
        const ledColor = isCenter ? '#ffe066' : color
        return <Box key={i} sx={{ position:'absolute', left:x-2.5, top:y-2.5, width:5, height:5, borderRadius:'50%', bgcolor: on ? ledColor : (isCenter ? '#665812' : '#3a3a3a'), boxShadow: on ? `0 0 6px ${ledColor}` : 'inset 0 0 2px #000', border:'1px solid #222' }} />
      })}
    </Box>
  )
}

function Knob(props: { value: number; min?: number; max?: number; step?: number; onChange: (v:number)=>void; label?: string; color?: string; bipolar?: boolean; display?: string }) {
  const KnobTag: any = 'audio-ui-knob'
  const min = props.min ?? 0
  const max = props.max ?? 100
  return (
    <Box sx={{ display:'flex', flexDirection:'column', alignItems:'center', minWidth:76, py:0.25 }}>
      {props.display != null && <Typography variant="caption" sx={{ fontSize:9, color:'#1a1a1a', mb:0.25, lineHeight:1, fontFamily:'monospace', fontWeight:700 }}>{props.display}</Typography>}
      <Box sx={{ position:'relative', width:72, height:72, lineHeight:0 }}>
        <LedRing value={props.value} min={min} max={max} color={props.color || '#7CFF6B'} bipolar={!!props.bipolar} />
        <Box sx={{ position:'absolute', inset:0, display:'grid', placeItems:'center', zIndex:1, lineHeight:0 }}>
          <KnobTag value={String(props.value)} min={String(min)} max={String(max)} step={String(props.step ?? 1)} size="sm"
            style={{ display:'block', margin:0, padding:0, background:'transparent', borderRadius:'999px', outline: `2px solid ${props.color || '#555'}`, outlineOffset: '2px' }}
            oninput={(e:any)=>props.onChange(Number(e?.detail?.value ?? e?.target?.value ?? 0))}
            onchange={(e:any)=>props.onChange(Number(e?.detail?.value ?? e?.target?.value ?? 0))} />
        </Box>
      </Box>
      {props.label && <Typography variant="caption" sx={{ fontSize:9, color:'#222', mt:0.25, lineHeight:1, fontWeight:800, letterSpacing:0.3 }}>{props.label}</Typography>}
    </Box>
  )
}

const trackColors = ['#7fb0d8','#7fbf8e','#d9c35c','#e8a15a','#c89bd8','#8fd3d1','#f28b82','#a5b4fc']

export function TrackListPanel() {
  const [snap, setSnap] = useState<Snap | null>(null)
  const [actions, setActions] = useState<Acts | null>(null)
  const [mountEl, setMountEl] = useState<HTMLElement | null>(null)

  useEffect(() => {
    const find = () => document.getElementById('trackList')
    setMountEl(find())
    ;(window as any).__funUi = (window as any).__funUi || {}
    ;(window as any).__funUi.trackListReactMounted = true
    ;(window as any).__funUi.renderTrackListReact = () => {
      try {
        const L = (window as any).__funLegacy
        if (L?.getTrackListSnapshot && L?.trackListActions) { setMountEl(find()); setSnap(L.getTrackListSnapshot()); setActions(L.trackListActions) }
      } catch {}
    }
    const pull = () => {
      try {
        const L = (window as any).__funLegacy
        if (L?.getTrackListSnapshot && L?.trackListActions) {
          setMountEl(find()); setSnap(L.getTrackListSnapshot()); setActions(L.trackListActions); return true
        }
      } catch {}
      return false
    }
    pull()
    const id = window.setInterval(() => { const el=find(); if(el) setMountEl(el); pull() }, 250)
    return () => { window.clearInterval(id); try { if ((window as any).__funUi) (window as any).__funUi.trackListReactMounted = false } catch {} }
  }, [])

  const target = mountEl || (typeof document !== 'undefined' ? document.getElementById('trackList') : null)
  if (!snap || !actions || !target) return null
  const tracks = snap.tracks || []
  const selectedTrack = snap.selectedTrack ?? 0
  const refresh = () => { try { setSnap((window as any).__funLegacy?.getTrackListSnapshot?.() || {}) } catch {} }

  const content = (
    <Card elevation={2} sx={{ bgcolor:'#d7dadd', color:'#111', border:'1px solid #8f9498' }}>
      <CardHeader title="Tracks" sx={{ py:0.75, px:1, bgcolor:'#c7cbcf', borderBottom:'1px solid #8f9498', '& .MuiCardHeader-title':{ fontSize:13, fontWeight:800, color:'#111' } }} />
      <CardContent sx={{ p:1, '&:last-child':{ pb:1 } }}>
        <Stack spacing={1}>
          {tracks.map((t:any,i:number)=>{
            if (t?.kind === 'group' || t?.kind === 'parallel' || t?.busId) return null
            const accent = trackColors[i % trackColors.length]
            const pan = Math.round((t.pan ?? 0)*100)
            return (
              <Card key={i} elevation={3} onClick={()=>{ actions.selectTrack(i); refresh() }} sx={{ bgcolor: t.mute ? '#8a8d8f' : '#b8bbbc', color:'#111', border: i===selectedTrack ? '2px solid #d22' : '1px solid #777', '& .MuiTypography-root':{ color:'#111' } }}>
                <CardHeader title={`${i+1}. ${t.name || `Track ${i+1}`}`} sx={{ py:0.5, px:1, minHeight:36, bgcolor: accent, borderBottom:'1px solid #777', '& .MuiCardHeader-title':{ fontSize:12, fontWeight:800, color:'#111' } }} />
                <CardContent sx={{ p:1, '&:last-child':{ pb:1 } }}>
                  <Stack spacing={1}>
                    <Typography variant="caption" sx={{ fontSize:10, color:'#222' }}>{(t.clips?.length||0)} clip(s)</Typography>
                    <Stack direction="row" spacing={1} alignItems="flex-start" justifyContent="space-around">
                      <Knob label="VOL" value={Math.round((t.gain ?? 0.8)*100)} min={0} max={120} onChange={(v)=>{ actions.setGain(i, v/100); refresh() }} display={String(Math.round((t.gain ?? 0.8)*100))} />
                      <Knob label="PAN" value={pan} min={-100} max={100} onChange={(v)=>{ actions.setPan(i, v/100); refresh() }} display={String(pan)} color="#6fb7ff" bipolar />
                    </Stack>
                    <Stack direction="row" spacing={0.75} alignItems="center">
                      <Box sx={{ width:10, height:10, borderRadius:'50%', bgcolor: t.armed ? '#ff3b30' : '#5a1a1a', boxShadow: t.armed ? '0 0 8px #ff3b30' : 'inset 0 0 2px #000', border:'1px solid #333' }} />
                      <Button size="small" variant="contained" color={t.armed ? 'error' : 'inherit'} aria-pressed={!!t.armed} data-active={t.armed?'1':'0'} onClick={(e)=>{ e.stopPropagation(); actions.toggleArm?.(i); refresh() }} sx={{ minWidth:36, minHeight:28, py:0, fontWeight:700 }}>R</Button>
                      <Box sx={{ width:10, height:10, borderRadius:'50%', bgcolor: t.mute ? '#ffcc33' : '#5a4a12', boxShadow: t.mute ? '0 0 8px #ffcc33' : 'inset 0 0 2px #000', border:'1px solid #333' }} />
                      <Button size="small" variant="contained" color="warning" aria-pressed={!!t.mute} data-active={t.mute?'1':'0'} onClick={(e)=>{ e.stopPropagation(); actions.toggleMute(i); refresh() }} sx={{ minWidth:36, minHeight:28, py:0, fontWeight:700, opacity: t.mute ? 1 : 0.75 }}>M</Button>
                      <Box sx={{ width:10, height:10, borderRadius:'50%', bgcolor: t.solo ? '#66e06a' : '#1f4a22', boxShadow: t.solo ? '0 0 8px #66e06a' : 'inset 0 0 2px #000', border:'1px solid #333' }} />
                      <Button size="small" variant="contained" color="success" aria-pressed={!!t.solo} data-active={t.solo?'1':'0'} onClick={(e)=>{ e.stopPropagation(); actions.toggleSolo(i); refresh() }} sx={{ minWidth:36, minHeight:28, py:0, fontWeight:700, opacity: t.solo ? 1 : 0.75 }}>S</Button>
                    </Stack>
                  </Stack>
                </CardContent>
              </Card>
            )
          })}
        </Stack>
      </CardContent>
    </Card>
  )

  return createPortal(content, target)
}
