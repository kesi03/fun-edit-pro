import { useEffect, useState } from 'react'
import { Dialog, DialogContent } from '@mui/material'

const innerHtml = "<div style=\"width:min(760px,96vw);max-height:85vh;overflow:auto;background:#1f252d;color:#eee;border:1px solid #556;padding:12px;font:13px Tahoma,sans-serif\">\n      <div style=\"display:flex;justify-content:space-between;align-items:center;margin-bottom:8px\"><b>Plugin Manager</b><button id=\"pluginMgrClose\">X</button></div>\n      <div style=\"margin-bottom:8px;color:#bbb;font-size:12px\">Bundled plugins load from the app. Imported .zip/.json/.wasm/.js packages are saved as browser slots (IndexedDB).</div>\n      <div style=\"display:flex;gap:6px;margin-bottom:8px\"><button id=\"pluginMgrTabImported\">Imported</button><button id=\"pluginMgrTabBundled\">Bundled</button></div>\n      <div id=\"pluginMgrList\"></div>\n      <div id=\"pluginMgrDrop\" style=\"margin-top:10px;padding:10px;border:1px dashed #688;color:#bcd;background:#1a2028;text-align:center\">Drop plugin .zip / .json+.wasm+.js files here</div>\n      <div style=\"margin-top:10px;display:flex;gap:8px;justify-content:flex-end;flex-wrap:wrap\"><button id=\"pluginMgrImport\">Import Package...</button><button id=\"pluginMgrFolder\">Import Folder...</button><button id=\"pluginMgrReconnectFolder\">Reconnect Folder</button><button id=\"pluginMgrOpenHome\">Open Plugins Folder</button><button id=\"pluginMgrRefresh\">Refresh</button></div>\n    </div>"

export function PluginManagerDialog() {
  const [open, setOpen] = useState(false)
  useEffect(() => {
    ;(window as any).__funUi = (window as any).__funUi || {}
    ;(window as any).__funUi.openPluginManager = () => setOpen(true)
    ;(window as any).__funUi.closePluginManager = () => setOpen(false)
  }, [])
  return (
    <Dialog open={open} onClose={() => setOpen(false)} maxWidth="md" fullWidth PaperProps={{ sx: { bgcolor: 'transparent', boxShadow: 'none', overflow: 'visible' } }}>
      <DialogContent sx={{ p: 0, overflow: 'visible' }}>
        <div id="pluginMgrModal" style={{ display: open ? 'block' : 'none' }} dangerouslySetInnerHTML={{ __html: innerHtml }} />
      </DialogContent>
    </Dialog>
  )
}
