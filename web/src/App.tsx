import { useEffect, useRef, useState } from 'react'
import { AppBar, Box, Button, IconButton, Toolbar, Typography, Menu, MenuItem, Divider, Tooltip } from '@mui/material'
import FolderOpenIcon from '@mui/icons-material/FolderOpen'
import SaveIcon from '@mui/icons-material/Save'
import PlayArrowIcon from '@mui/icons-material/PlayArrow'
import StopIcon from '@mui/icons-material/Stop'
import FiberManualRecordIcon from '@mui/icons-material/FiberManualRecord'
import LoopIcon from '@mui/icons-material/Loop'
import ExtensionIcon from '@mui/icons-material/Extension'
import GraphicEqIcon from '@mui/icons-material/GraphicEq'
import ContentCutIcon from '@mui/icons-material/ContentCut'
import ContentCopyIcon from '@mui/icons-material/ContentCopy'
import ContentPasteIcon from '@mui/icons-material/ContentPaste'
import { initLegacyApp } from './legacy-app'
import { PluginManagerDialog } from './PluginManagerDialog'
import { LegacyDialogs } from './LegacyDialogs'
import { TransportBar } from './TransportBar'
import { mountButtonGroup } from './muiMount'
import { MixerPanel } from './MixerPanel'
import { TrackListPanel } from './TrackListPanel'
import { TransportBar } from './components/audio-ui/transport/TransportBar'
import { ArrangementView } from './components/audio-ui/arrangement/ArrangementView'

function clickId(id: string) { (document.getElementById(id) as HTMLElement | null)?.click() }
function clickSel(sel: string) { (document.querySelector(sel) as HTMLElement | null)?.click() }
function openPluginManager() { const ui=(window as any).__funUi?.openPluginManager; if (ui) { ui(); return } const f=(window as any).__funLegacy?.openPluginManager; if (f) void f(); else clickId('btnPluginManager') }

export function App() {
  const topRef = useRef<HTMLDivElement>(null)
  const transportRef = useRef<HTMLDivElement>(null)
  const [fileAnchor, setFileAnchor] = useState<null|HTMLElement>(null)
  const [editAnchor, setEditAnchor] = useState<null|HTMLElement>(null)
  const [viewAnchor, setViewAnchor] = useState<null|HTMLElement>(null)
  const [fxAnchor, setFxAnchor] = useState<null|HTMLElement>(null)

  useEffect(() => {
    ;(window as any).__funUi = (window as any).__funUi || {}
    ;(window as any).__funUi.mountButtonGroup = mountButtonGroup
    const top = topRef.current
    if (!top || (top as any).__init) return
    ;(top as any).__init = true
    initLegacyApp(top, transportRef.current)
  }, [])

  const closeAll = () => { setFileAnchor(null); setEditAnchor(null); setViewAnchor(null); setFxAnchor(null) }
  const doMenu = (menu: string, action: string) => {
    closeAll()
    const el = document.querySelector(`.dropdown-item[data-menu="${menu}"][data-action="${action}"]`) as HTMLElement | null
    el?.click()
  }

  return (
    <Box sx={{ height: '100vh', display: 'flex', flexDirection: 'column', bgcolor: 'background.default' }}>
      <AppBar position="static" color="default" elevation={1} sx={{ bgcolor: '#1a1f26', borderBottom: '1px solid #333' }}>
        <Toolbar variant="dense" sx={{ gap: 0.5, minHeight: 44 }}>
          <GraphicEqIcon sx={{ mr: 1, color: 'primary.main' }} />
          <Typography variant="subtitle2" sx={{ mr: 2, fontWeight: 700, color: '#dbe7ff' }}>Fun Edit Pro</Typography>
          <Button color="inherit" size="small" onClick={(e)=>setFileAnchor(e.currentTarget)}>File</Button>
          <Button color="inherit" size="small" onClick={(e)=>setEditAnchor(e.currentTarget)}>Edit</Button>
          <Button color="inherit" size="small" onClick={(e)=>setViewAnchor(e.currentTarget)}>View</Button>
          <Button color="inherit" size="small" onClick={(e)=>setFxAnchor(e.currentTarget)}>Effects</Button>
          <Divider orientation="vertical" flexItem sx={{ mx: 1 }} />
          <Tooltip title="Open"><IconButton size="small" color="inherit" onClick={()=>clickId('btnOpen')}><FolderOpenIcon fontSize="small" /></IconButton></Tooltip>
          <Tooltip title="Save project"><IconButton size="small" color="inherit" onClick={()=>clickId('btnSaveProject')}><SaveIcon fontSize="small" /></IconButton></Tooltip>
          <Divider orientation="vertical" flexItem sx={{ mx: 1 }} />
          <Tooltip title="Play/Pause"><IconButton size="small" color="primary" onClick={()=>clickId('btnPlay')}><PlayArrowIcon /></IconButton></Tooltip>
          <Tooltip title="Stop"><IconButton size="small" color="inherit" onClick={()=>clickId('btnStop')}><StopIcon /></IconButton></Tooltip>
          <Tooltip title="Record"><IconButton size="small" sx={{ color: '#ff7a7a' }} onClick={()=>clickId('btnRecord')}><FiberManualRecordIcon fontSize="small" /></IconButton></Tooltip>
          <Tooltip title="Loop"><IconButton size="small" color="inherit" onClick={()=>clickId('btnLoop')}><LoopIcon fontSize="small" /></IconButton></Tooltip>
          <Box sx={{ flex: 1 }} />
          <Tooltip title="Plugin Manager"><IconButton size="small" color="inherit" onClick={openPluginManager}><ExtensionIcon fontSize="small" /></IconButton></Tooltip>
          <Tooltip title="Cut"><IconButton size="small" color="inherit" onClick={()=>doMenu('edit','cut')}><ContentCutIcon fontSize="small" /></IconButton></Tooltip>
          <Tooltip title="Copy"><IconButton size="small" color="inherit" onClick={()=>doMenu('edit','copy')}><ContentCopyIcon fontSize="small" /></IconButton></Tooltip>
          <Tooltip title="Paste"><IconButton size="small" color="inherit" onClick={()=>doMenu('edit','paste')}><ContentPasteIcon fontSize="small" /></IconButton></Tooltip>
        </Toolbar>
      </AppBar>

      <Menu anchorEl={fileAnchor} open={!!fileAnchor} onClose={closeAll}>
        <MenuItem onClick={()=>doMenu('file','new')}>New</MenuItem>
        <MenuItem onClick={()=>{closeAll(); clickId('btnOpen')}}>Open Audio...</MenuItem>
        <MenuItem onClick={()=>{closeAll(); clickId('btnSaveProject')}}>Save Project</MenuItem>
        <MenuItem onClick={()=>{closeAll(); clickId('btnLoadProject')}}>Load Project</MenuItem>
        <Divider />
        <MenuItem onClick={()=>{closeAll(); openPluginManager()}}>Plugin Manager...</MenuItem>
        <Divider />
        <MenuItem onClick={()=>{closeAll(); clickId('btnExport')}}>Export Mixdown...</MenuItem>
      </Menu>
      <Menu anchorEl={editAnchor} open={!!editAnchor} onClose={closeAll}>
        <MenuItem onClick={()=>doMenu('edit','undo')}>Undo</MenuItem>
        <MenuItem onClick={()=>doMenu('edit','redo')}>Redo</MenuItem>
        <Divider />
        <MenuItem onClick={()=>doMenu('edit','cut')}>Cut</MenuItem>
        <MenuItem onClick={()=>doMenu('edit','copy')}>Copy</MenuItem>
        <MenuItem onClick={()=>doMenu('edit','paste')}>Paste</MenuItem>
        <MenuItem onClick={()=>doMenu('edit','delete')}>Delete</MenuItem>
        <MenuItem onClick={()=>doMenu('edit','selectAll')}>Select All</MenuItem>
      </Menu>
      <Menu anchorEl={viewAnchor} open={!!viewAnchor} onClose={closeAll}>
        <MenuItem onClick={()=>doMenu('view','multitrack')}>Multitrack</MenuItem>
        <MenuItem onClick={()=>doMenu('view','edit')}>Edit / Waveform</MenuItem>
        <MenuItem onClick={()=>doMenu('view','mixer')}>Mixer</MenuItem>
        <Divider />
        <MenuItem onClick={()=>doMenu('view','zoomIn')}>Zoom In</MenuItem>
        <MenuItem onClick={()=>doMenu('view','zoomOut')}>Zoom Out</MenuItem>
      </Menu>
      <Menu anchorEl={fxAnchor} open={!!fxAnchor} onClose={closeAll}>
        <MenuItem onClick={()=>{closeAll(); openPluginManager()}}>Plugin Manager...</MenuItem>
        <Divider />
        <MenuItem onClick={()=>doMenu('effects','amplify')}>Amplify / Gain</MenuItem>
        <MenuItem onClick={()=>doMenu('effects','normalize')}>Normalize</MenuItem>
        <MenuItem onClick={()=>doMenu('effects','reverse')}>Reverse</MenuItem>
        <MenuItem onClick={()=>doMenu('effects','fadeIn')}>Fade In</MenuItem>
        <MenuItem onClick={()=>doMenu('effects','fadeOut')}>Fade Out</MenuItem>
      </Menu>

      <Box sx={{ flex: 1, minHeight: 0, overflow: 'hidden', '& #menuBar': { display: 'none' } }}>
        <div ref={topRef} style={{ height: '100%' }} />
      </Box>
      <div ref={transportRef}><ArrangementView />
      <TransportBar /></div>
      <div className="status" id="status">Ready. 0:00.000</div>
      <PluginManagerDialog />
      <ArrangementView />
      <TransportBar />
      <LegacyDialogs />
      <MixerPanel />
      <TrackListPanel />
    </Box>
  )
}
