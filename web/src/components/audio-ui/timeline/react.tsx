import React, { createContext, useContext, useEffect, useRef } from 'react'

type Ctx = { duration:number; source:{getSnapshot:()=>number; subscribe?:(cb:()=>void)=>()=>void}; onPositionChange?:(s:number)=>void; step?:number }
const TimelineCtx = createContext<Ctx | null>(null)

function Root({ className, duration, onPositionChange, source, step=1, children }: any) {
  return <TimelineCtx.Provider value={{ duration, onPositionChange, source, step }}><div className={className} style={{ position:'relative' }}>{children}</div></TimelineCtx.Provider>
}

function Ruler({ className, 'aria-label': ariaLabel, getAriaValueText, children, onPointerDown, ...rest }: any) {
  const ctx = useContext(TimelineCtx)!
  const ref = useRef<HTMLDivElement>(null)
  const seek = (clientX:number) => {
    const el = ref.current; if(!el) return;
    const r = el.getBoundingClientRect();
    const ratio = Math.min(1, Math.max(0, (clientX - r.left) / Math.max(1, r.width)));
    ctx.onPositionChange?.(ratio * (ctx.duration || 0));
  }
  return (
    <div ref={ref} role="slider" aria-label={ariaLabel} aria-valuemin={0} aria-valuemax={ctx.duration||0}
      tabIndex={0} className={className} {...rest}
      onPointerDown={(e:any)=>{ (e.currentTarget as any).setPointerCapture?.(e.pointerId); seek(e.clientX); }}
      onPointerMove={(e:any)=>{ if(e.buttons===1) seek(e.clientX); }}
      onKeyDown={(e:any)=>{
        const cur = ctx.source.getSnapshot() || 0;
        if(e.key==='ArrowRight') ctx.onPositionChange?.(Math.min(ctx.duration, cur + (ctx.step||1)));
        if(e.key==='ArrowLeft') ctx.onPositionChange?.(Math.max(0, cur - (ctx.step||1)));
        if(e.key==='Home') ctx.onPositionChange?.(0);
        if(e.key==='End') ctx.onPositionChange?.(ctx.duration);
      }}
    >{children}</div>
  )
}

function Playhead({ className, style, everyFrame }: any) {
  const ctx = useContext(TimelineCtx)!
  const ref = useRef<HTMLDivElement>(null)
  useEffect(() => {
    let raf = 0
    const paint = () => {
      const el = ref.current; if(!el) return
      const pos = ctx.source.getSnapshot() || 0
      const dur = ctx.duration || 1
      const offset = Math.min(1, Math.max(0, pos / dur))
      el.style.setProperty('--timeline-offset', String(offset))
      el.style.setProperty('--timeline-unit', '100%')
      el.style.left = `calc(${offset * 100}% )`
      if (everyFrame) raf = requestAnimationFrame(paint)
    }
    paint()
    if (!everyFrame) {
      const unsub = ctx.source.subscribe?.(paint)
      return () => { unsub?.() }
    }
    return () => cancelAnimationFrame(raf)
  }, [ctx, everyFrame])
  return <div ref={ref} className={className} style={style} />
}

export const Timeline = { Root, Ruler, Playhead }
