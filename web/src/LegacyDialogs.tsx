import { useEffect, useState } from 'react'
import { Dialog, DialogContent } from '@mui/material'

const assignHtml = "<div style=\"width:min(920px,96vw);max-height:85vh;overflow:hidden;background:#1f252d;color:#eee;border:1px solid #556;padding:12px;font:13px Tahoma,sans-serif;display:flex;flex-direction:column;gap:8px\">\n      <div style=\"display:flex;justify-content:space-between;align-items:center\"><b id=\"assignFxTitle\">Device Browser</b><button id=\"assignFxClose\">X</button></div>\n      <input id=\"assignFxSearch\" placeholder=\"Search devices by name or category...\" style=\"width:100%;padding:8px;background:#111;color:#eee;border:1px solid #555\" />\n      <div style=\"display:grid;grid-template-columns:180px 1fr 260px;gap:8px;min-height:360px;max-height:60vh\">\n        <div id=\"assignFxShelves\" style=\"overflow:auto;border:1px solid #445;background:#181d24;padding:4px\"></div>\n        <div id=\"assignFxList\" style=\"overflow:auto;border:1px solid #445;background:#181d24;padding:6px;display:grid;grid-template-columns:1fr;gap:6px;align-content:start\"></div>\n        <div style=\"overflow:auto;border:1px solid #445;background:#181d24;padding:10px;display:flex;flex-direction:column;gap:8px\"><div style=\"font-size:11px;color:#9fd3ff;font-weight:700\">DETAILS</div><div id=\"assignFxDetails\" style=\"font-size:12px;color:#d7dde5;line-height:1.45\">Select a device.</div><div style=\"margin-top:auto;display:flex;gap:8px;justify-content:flex-end\"><button id=\"assignFxAdd\" style=\"padding:8px 12px;font-weight:700\">Add</button></div></div>\n      </div>\n      <div style=\"display:flex;gap:8px;justify-content:flex-end\"><button id=\"assignFxClear\">Clear Slot</button><button id=\"assignFxCancel\">Cancel</button></div>\n    </div>"
const fxHtml = "<div style=\"width:min(520px,94vw);background:#1b1f27;color:#eee;border:1px solid #556;padding:12px;box-shadow:0 10px 30px rgba(0,0,0,.6);font:13px Tahoma, sans-serif\">\n      <div id=\"fxTitle\" style=\"font-weight:bold;margin-bottom:8px\">Effect</div>\n      <div style=\"display:flex;gap:8px;margin-bottom:8px;align-items:center\">Preset: <select id=\"fxPreset\" style=\"flex:1;background:#111;color:#eee;border:1px solid #555;padding:4px\"></select> <button id=\"fxApplyPreset\">Load</button></div>\n      <div id=\"fxParams\"></div>\n      <div style=\"margin-top:10px;display:flex;gap:8px;justify-content:flex-end\">\n        <button id=\"fxPreview\">Preview (apply)</button>\n        <button id=\"fxCancel\">Cancel</button>\n        <button id=\"fxOk\">OK</button>\n      </div>\n      <div style=\"margin-top:8px;color:#aaa;font-size:11px\">Plugin standard: .wasm + .json + .png icon + .presets.json</div>\n    </div>"

export function LegacyDialogs() {
  const [assignOpen, setAssignOpen] = useState(false)
  const [fxOpen, setFxOpen] = useState(false)
  const [namePrompt, setNamePrompt] = useState<{title:string; label:string; value:string; resolve:(v:string|null)=>void} | null>(null)
  useEffect(() => {
    ;(window as any).__funUi = (window as any).__funUi || {}
    const ui = (window as any).__funUi
    ui.openAssignFx = () => setAssignOpen(true)
    ui.closeAssignFx = () => setAssignOpen(false)
    ui.openFx = () => setFxOpen(true)
    ui.closeFx = () => setFxOpen(false)
    ui.promptName = (opts:{title?:string; label?:string; defaultValue?:string}) => new Promise<string|null>((resolve) => {
      setNamePrompt({ title: opts?.title || 'Name', label: opts?.label || 'Name', value: opts?.defaultValue || '', resolve })
    })
  }, [])
  const closeName = (v:string|null) => { const r = namePrompt?.resolve; setNamePrompt(null); r?.(v) }
  return (
    <>
      <Dialog open={assignOpen} onClose={() => setAssignOpen(false)} maxWidth={false} PaperProps={{ sx: { bgcolor: 'transparent', boxShadow: 'none', overflow: 'visible', m: 2 } }}>
        <DialogContent sx={{ p: 0, overflow: 'visible' }}>
          <div id="assignFxModal" style={{ display: assignOpen ? 'block' : 'none' }} dangerouslySetInnerHTML={{ __html: assignHtml }} />
        </DialogContent>
      </Dialog>
      <Dialog open={fxOpen} onClose={() => setFxOpen(false)} maxWidth={false} PaperProps={{ sx: { bgcolor: 'transparent', boxShadow: 'none', overflow: 'visible', m: 2 } }}>
        <DialogContent sx={{ p: 0, overflow: 'visible' }}>
          <div id="fxModal" style={{ display: fxOpen ? 'flex' : 'none' }} dangerouslySetInnerHTML={{ __html: fxHtml }} />
        </DialogContent>
      </Dialog>
      <Dialog open={!!namePrompt} onClose={() => closeName(null)}>
        <DialogContent sx={{ minWidth: 360, display:'flex', flexDirection:'column', gap:2 }}>
          <div style={{ fontWeight:700, fontSize:16 }}>{namePrompt?.title || 'Name'}</div>
          <label style={{ display:'flex', flexDirection:'column', gap:6, fontSize:13 }}>
            <span>{namePrompt?.label || 'Name'}</span>
            <input autoFocus value={namePrompt?.value || ''} onChange={(e)=>setNamePrompt(p=>p?{...p, value:e.target.value}:p)} style={{ padding:'10px', fontSize:14, border:'1px solid #888', borderRadius:4 }} onKeyDown={(e)=>{ if(e.key==='Enter') closeName(namePrompt?.value?.trim()||null); if(e.key==='Escape') closeName(null); }} />
          </label>
          <div style={{ display:'flex', justifyContent:'flex-end', gap:8 }}>
            <button onClick={()=>closeName(null)}>Cancel</button>
            <button onClick={()=>closeName(namePrompt?.value?.trim()||null)} style={{ fontWeight:700 }}>Create</button>
          </div>
        </DialogContent>
      </Dialog>
    </>
  )
}
