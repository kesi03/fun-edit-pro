import { useEffect, useState } from 'react'
import { createPortal } from 'react-dom'
import { Box } from '@mui/material'
import { Timeline } from '../timeline/react'

type Snap = any
type Acts = any

export function ArrangementView(){
  const [snap, setSnap] = useState<Snap|null>(null)
  const [mountEl, setMountEl] = useState<HTMLElement|null>(null)
  useEffect(()=>{
    const find = () => document.getElementById('arrangementMount')
    const pull = () => {
      try {
        const L = (window as any).__funLegacy
        if (L?.getTrackListSnapshot) { setMountEl(find()); setSnap({ tracks: L.getTrackListSnapshot(), transport: L.getTransportSnapshot?.() }) }
      } catch {}
    }
    pull()
    ;(window as any).__funUi = (window as any).__funUi || {}
    ;(window as any).__funUi.renderArrangementReact = pull
    const id = window.setInterval(pull, 200)
    return () => window.clearInterval(id)
  }, [])
  const target = mountEl || (typeof document !== 'undefined' ? document.getElementById('arrangementMount') : null)
  if(!snap || !target) return null
  const ts = snap.tracks || {}
  const tracks = (ts.tracks || []).filter((t:any)=>!(t.kind==='group'||t.kind==='parallel'||t.busId))
  const duration = Math.max(10, Number(snap.transport?.duration || 0) + 5)
  const pos = Number(snap.transport?.pausedAt || 0)
  const source = { getSnapshot: ()=> Number((window as any).__funLegacy?.getTransportSnapshot?.()?.pausedAt ?? pos), subscribe:(cb:()=>void)=>{ const id=window.setInterval(cb,100); return ()=>window.clearInterval(id) } }
  const content = (
    <Box sx={{ height:'100%', minHeight:320, bgcolor:'#0d1420', border:'1px solid #40516a', borderRadius:1, overflow:'hidden' }}>
      <Timeline.Root duration={duration} source={source as any} style={{ height:'100%' }}>
        <Timeline.Ruler aria-label="Timeline" style={{ height:24, background:'#24324a', color:'#d7e4f7', borderBottom:'1px solid #4a5f7d' }} />
        <Timeline.Viewport style={{ height:'calc(100% - 24px)', overflow:'auto' }}>
          {tracks.map((t:any, i:number) => (
            <Timeline.Track key={i} style={{ minHeight:64, borderBottom:'1px solid #31445f', position:'relative' }}>
              <Timeline.Lane style={{ minHeight:64, position:'relative' }} onClick={()=> (window as any).__funLegacy?.trackListActions?.selectTrack?.(tracks.indexOf(t))}>
                {(t.clips||[]).map((c:any, ci:number)=> (
                  <Timeline.Clip key={ci} style={{ position:'absolute', left:`${(Number(c.start||0)/duration)*100}%`, width:`${(Number(c.duration||1)/duration)*100}%`, top:8, height:44, background:'#2f6fb8', border:'1px solid #eaf6ff', color:'#fff', fontSize:11, padding:'2px 6px', borderRadius:3, overflow:'hidden' }}>
                    {c.name || 'Clip'}
                  </Timeline.Clip>
                ))}
              </Timeline.Lane>
            </Timeline.Track>
          ))}
          <Timeline.Playhead style={{ position:'absolute', top:0, bottom:0, width:2, background:'#ff4b4b', pointerEvents:'none' }} />
        </Timeline.Viewport>
      </Timeline.Root>
    </Box>
  )
  return createPortal(content, target)
}
