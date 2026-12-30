import { useEffect, useState } from 'react'
import { createPortal } from 'react-dom'
import { Box, Card, CardContent, CardHeader, Stack, Typography, Button, ButtonGroup } from '@mui/material'

type Snap = any
type Acts = any

function Knob(props: { value: number; min?: number; max?: number; step?: number; onChange: (v:number)=>void; label?: string; color?: string }) {
  const KnobTag: any = 'audio-ui-knob'
  return (
    <Box sx={{ display:'flex', flexDirection:'column', alignItems:'center', minWidth:54, pt:0.5 }}>
      <KnobTag value={String(props.value)} min={String(props.min ?? 0)} max={String(props.max ?? 100)} step={String(props.step ?? 1)} size="sm"
        style={{ background:'transparent', borderRadius:'999px', outline: `2px solid ${props.color || '#555'}`, outlineOffset: '2px' }}
        oninput={(e:any)=>props.onChange(Number(e?.detail?.value ?? e?.target?.value ?? 0))}
        onchange={(e:any)=>props.onChange(Number(e?.detail?.value ?? e?.target?.value ?? 0))} />
      {props.label && <Typography variant="caption" sx={{ fontSize:9, color:'#222', mt:'-10px', lineHeight:1, fontWeight:700 }}>{props.label}</Typography>}
    </Box>
  )
}

function Lcd({ value }: { value: string }) {
  return (
    <Box sx={{ minWidth:56, px:0.75, py:0.25, bgcolor:'#9fb58a', color:'#12210f', border:'1px solid #5f6f57', borderRadius:0.5, fontFamily:'monospace', fontSize:12, fontWeight:700, textAlign:'center', boxShadow:'inset 0 1px 2px rgba(0,0,0,0.35)' }}>
      {value}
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
            return (
              <Card key={i} elevation={3} onClick={()=>{ actions.selectTrack(i); refresh() }} sx={{ bgcolor: t.mute ? '#8a8d8f' : '#b8bbbc', color:'#111', border: i===selectedTrack ? '2px solid #d22' : '1px solid #777', '& .MuiTypography-root':{ color:'#111' } }}>
                <CardHeader title={`${i+1}. ${t.name || `Track ${i+1}`}`} sx={{ py:0.5, px:1, minHeight:36, bgcolor: accent, borderBottom:'1px solid #777', '& .MuiCardHeader-title':{ fontSize:12, fontWeight:800, color:'#111' } }} />
                <CardContent sx={{ p:1, '&:last-child':{ pb:1 } }}>
                  <Stack spacing={1}>
                    <Typography variant="caption" sx={{ fontSize:10, color:'#222' }}>{(t.clips?.length||0)} clip(s)</Typography>
                    <Stack direction="row" spacing={1} alignItems="center">
                      <Knob label="VOL" value={Math.round((t.gain ?? 0.8)*100)} min={0} max={150} onChange={(v)=>{ actions.setGain(i, v/100); refresh() }} />
                      <Lcd value={Number(t.gain ?? 0.8).toFixed(2)} />
                      <Box sx={{ flex:1 }} />
                      <Knob label="PAN" value={Math.round((t.pan ?? 0)*100)} min={-100} max={100} onChange={(v)=>{ actions.setPan(i, v/100); refresh() }} />
                      <Lcd value={Number(t.pan ?? 0).toFixed(2)} />
                    </Stack>
                    <ButtonGroup size="small" variant="contained" fullWidth sx={{ '& .MuiButton-root':{ minHeight:24, py:0, fontSize:10, fontWeight:700 } }}>
                      <Button color={t.armed ? 'error' : 'inherit'} aria-pressed={!!t.armed} data-active={t.armed?'1':'0'} onClick={(e)=>{ e.stopPropagation(); actions.toggleArm?.(i); refresh() }} sx={{ opacity: t.armed ? 1 : 0.75 }}>R</Button>
                      <Button color="warning" aria-pressed={!!t.mute} data-active={t.mute?'1':'0'} onClick={(e)=>{ e.stopPropagation(); actions.toggleMute(i); refresh() }} sx={{ opacity: t.mute ? 1 : 0.7 }}>M</Button>
                      <Button color="success" aria-pressed={!!t.solo} data-active={t.solo?'1':'0'} onClick={(e)=>{ e.stopPropagation(); actions.toggleSolo(i); refresh() }} sx={{ opacity: t.solo ? 1 : 0.7 }}>S</Button>
                    </ButtonGroup>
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
