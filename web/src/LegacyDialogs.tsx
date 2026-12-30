import { useEffect, useState } from 'react'
import { Dialog, DialogContent } from '@mui/material'

const assignHtml = "<div style=\"width:min(720px,96vw);max-height:85vh;overflow:auto;background:#1f252d;color:#eee;border:1px solid #556;padding:12px;font:13px Tahoma,sans-serif\">\n      <div style=\"display:flex;justify-content:space-between;align-items:center;margin-bottom:8px\"><b id=\"assignFxTitle\">Assign Effect</b><button id=\"assignFxClose\">X</button></div>\n      <input id=\"assignFxSearch\" placeholder=\"Search effects...\" style=\"width:100%;margin-bottom:8px;padding:6px;background:#111;color:#eee;border:1px solid #555\" />\n      <div id=\"assignFxList\" style=\"display:grid;grid-template-columns:1fr 1fr;gap:6px;max-height:60vh;overflow:auto;padding-right:4px\"></div>\n      <div style=\"margin-top:10px;display:flex;gap:8px;justify-content:flex-end\"><button id=\"assignFxClear\">Clear Slot</button><button id=\"assignFxCancel\">Cancel</button></div>\n    </div>"
const fxHtml = "<div style=\"width:min(520px,94vw);background:#1b1f27;color:#eee;border:1px solid #556;padding:12px;box-shadow:0 10px 30px rgba(0,0,0,.6);font:13px Tahoma, sans-serif\">\n      <div id=\"fxTitle\" style=\"font-weight:bold;margin-bottom:8px\">Effect</div>\n      <div style=\"display:flex;gap:8px;margin-bottom:8px;align-items:center\">Preset: <select id=\"fxPreset\" style=\"flex:1;background:#111;color:#eee;border:1px solid #555;padding:4px\"></select> <button id=\"fxApplyPreset\">Load</button></div>\n      <div id=\"fxParams\"></div>\n      <div style=\"margin-top:10px;display:flex;gap:8px;justify-content:flex-end\">\n        <button id=\"fxPreview\">Preview (apply)</button>\n        <button id=\"fxCancel\">Cancel</button>\n        <button id=\"fxOk\">OK</button>\n      </div>\n      <div style=\"margin-top:8px;color:#aaa;font-size:11px\">Plugin standard: .wasm + .json + .png icon + .presets.json</div>\n    </div>"

export function LegacyDialogs() {
  const [assignOpen, setAssignOpen] = useState(false)
  const [fxOpen, setFxOpen] = useState(false)
  useEffect(() => {
    ;(window as any).__funUi = (window as any).__funUi || {}
    const ui = (window as any).__funUi
    ui.openAssignFx = () => setAssignOpen(true)
    ui.closeAssignFx = () => setAssignOpen(false)
    ui.openFx = () => setFxOpen(true)
    ui.closeFx = () => setFxOpen(false)
  }, [])
  return (
    <>
      <Dialog open={assignOpen} onClose={() => setAssignOpen(false)} maxWidth="sm" fullWidth>
        <DialogContent sx={{ p: 0, bgcolor: '#1f252d' }}>
          <div id="assignFxModal" style={{ display: assignOpen ? 'block' : 'none' }}>
            <div dangerouslySetInnerHTML={{ __html: assignHtml }} />
          </div>
        </DialogContent>
      </Dialog>
      <Dialog open={fxOpen} onClose={() => setFxOpen(false)} maxWidth="sm" fullWidth>
        <DialogContent sx={{ p: 0, bgcolor: '#1f252d' }}>
          <div id="fxModal" style={{ display: fxOpen ? 'block' : 'none' }}>
            <div dangerouslySetInnerHTML={{ __html: fxHtml }} />
          </div>
        </DialogContent>
      </Dialog>
    </>
  )
}
