import { useEffect, useState } from 'react'
import { createPortal } from 'react-dom'
import { Box, Button, ButtonGroup, Checkbox, FormControlLabel, Stack, Typography } from '@mui/material'
import { Scrubber } from '../scrubber/scrubber'

type Snap = any
type Acts = any

function fmt(sec:number){
  if(!isFinite(sec)||sec<0) sec=0; const m=Math.floor(sec/60); const s=Math.floor(sec%60); const ms=Math.floor((sec%1)*1000);
  return `${m}:${String(s).padStart(2,'0')}.${String(ms).padStart(3,'0')}`
}

export function TransportBar(){
  const [snap, setSnap] = useState<Snap|null>(null)
  const [acts, setActs] = useState<Acts|null>(null)
  const [mountEl, setMountEl] = useState<HTMLElement|null>(null)
  useEffect(()=>{
    const find = () => document.getElementById('transportMount')
    setMountEl(find())
    const pull = () => {
      try {
        const L = (window as any).__funLegacy
        if (L?.getTransportSnapshot && L?.transportActions) { setMountEl(find()); setSnap(L.getTransportSnapshot()); setActs(L.transportActions); return true }
      } catch {}
      return false
    }
    pull()
    ;(window as any).__funUi = (window as any).__funUi || {}
    ;(window as any).__funUi.renderTransportReact = pull
    const id = window.setInterval(pull, 120)
    return () => window.clearInterval(id)
  }, [])

  const target = mountEl || (typeof document !== 'undefined' ? document.getElementById('transportMount') : null)
  if(!snap || !acts || !target) return null
  const source = {
    getSnapshot: () => Number((window as any).__funLegacy?.getTransportSnapshot?.()?.pausedAt ?? snap.pausedAt ?? 0),
    subscribe: (cb:()=>void) => { const id = window.setInterval(cb, 100); return () => window.clearInterval(id) }
  }

  const content = (
    <Stack direction={{ xs:'column', md:'row' }} spacing={1} alignItems={{ md:'center' }} sx={{ width:'100%' }}>
      <ButtonGroup size="small" variant="contained">
        <Button onClick={()=>{ acts.rewind(); setSnap((window as any).__funLegacy.getTransportSnapshot()) }}>|&lt;</Button>
        <Button color="success" onClick={()=>{ acts.play(); }} disabled={!!snap.playing}>Play</Button>
        <Button color="warning" onClick={()=>{ acts.pause(); }}>Pause</Button>
        <Button color="inherit" onClick={()=>{ acts.stop(); }}>Stop</Button>
        <Button color="error" onClick={()=>{ acts.record(); }}>Record</Button>
      </ButtonGroup>
      <FormControlLabel control={<Checkbox size="small" checked={!!snap.loop} onChange={(e)=>{ acts.toggleLoop(e.target.checked); setSnap((window as any).__funLegacy.getTransportSnapshot()) }} />} label="Loop" sx={{ mr:0 }} />
      <Box sx={{ flex:1, minWidth:220 }}>
        <Scrubber
          aria-label="Playback position"
          duration={Math.max(1, Number(snap.duration || 0))}
          onPlayingChange={(playing)=>{ if(playing) acts.play(); else acts.pause(); }}
          onSeek={(sec)=>{ acts.seek(sec); setSnap((window as any).__funLegacy.getTransportSnapshot()) }}
          playing={!!snap.playing}
          source={source as any}
        />
      </Box>
      <Stack direction="row" spacing={0.5} alignItems="center" flexWrap="wrap" useFlexGap>
        <Typography variant="caption" sx={{ fontFamily:'monospace', minWidth:72 }}>{fmt(Number(snap.pausedAt||0))}</Typography>
        <Button size="small" variant="outlined" onClick={()=>{ acts.setStart(); setSnap((window as any).__funLegacy.getTransportSnapshot()) }}>Set Start</Button>
        <Button size="small" variant="outlined" onClick={()=>{ acts.setEnd(); setSnap((window as any).__funLegacy.getTransportSnapshot()) }}>Set End</Button>
        <Button size="small" variant="outlined" onClick={()=>{ acts.setLoopEnd(); setSnap((window as any).__funLegacy.getTransportSnapshot()) }}>Loop End</Button>
        <Button size="small" variant="outlined" onClick={()=>{ acts.addBookmark(); setSnap((window as any).__funLegacy.getTransportSnapshot()) }}>Add Bookmark</Button>
      </Stack>
      <Typography variant="caption" sx={{ color:'text.secondary', whiteSpace:'nowrap' }}>
        S {fmt(Number(snap.markerStart ?? 0))} | E {fmt(Number(snap.markerEnd ?? 0))} | L {fmt(Number(snap.markerLoopEnd ?? 0))} | Bm { (snap.bookmarks||[]).length }
      </Typography>
    </Stack>
  )
  return createPortal(content, target)
}
