import { Box, Button, Checkbox, FormControlLabel, Paper, Typography } from '@mui/material'
import SkipPreviousIcon from '@mui/icons-material/SkipPrevious'
import PlayArrowIcon from '@mui/icons-material/PlayArrow'
import PauseIcon from '@mui/icons-material/Pause'
import StopIcon from '@mui/icons-material/Stop'
import FiberManualRecordIcon from '@mui/icons-material/FiberManualRecord'

export function TransportBar() {
  return (
    <>
      <Paper id="bottomBar" className="transport" square elevation={2} sx={{ display:'flex', alignItems:'center', gap:1, px:1.5, py:0.75, bgcolor:'#1a1f27', borderTop:'1px solid #2f3947', flexWrap:'wrap' }}>
        <Button id="rewBtn" size="small" variant="outlined" sx={{ minWidth:44 }}><SkipPreviousIcon fontSize="small" /></Button>
        <Button id="playBtn2" size="small" variant="contained" color="primary" startIcon={<PlayArrowIcon />}>Play</Button>
        <Button id="pauseBtn" size="small" variant="outlined" startIcon={<PauseIcon />}>Pause</Button>
        <Button id="stopBtn2" size="small" variant="outlined" startIcon={<StopIcon />}>Stop</Button>
        <Button id="recordBtn" size="small" variant="outlined" color="error" startIcon={<FiberManualRecordIcon />}>Record</Button>
        <FormControlLabel control={<Checkbox id="loopChk" size="small" />} label={<Typography variant="body2">Loop</Typography>} sx={{ ml:0 }} />
        <Typography id="time" variant="body2" sx={{ fontFamily:'Consolas, monospace', color:'#9fffb3', minWidth:72 }}>0:00.000</Typography>
        <Typography id="markerReadout" variant="caption" sx={{ ml:1, color:'text.secondary' }} />
        <Box sx={{ ml:'auto', display:'flex', alignItems:'center', gap:1 }}>
          <Typography variant="caption" sx={{ color:'#9fb0c7' }}>Master</Typography>
          {(() => { const Knob: any = 'audio-ui-knob'; return <Knob id="masterKnob" value="100" min="0" max="150" step="1" size="sm" /> })()}
          <Typography variant="caption" sx={{ color:'#9fb0c7' }}>L/R</Typography>
          <Box sx={{ width:120, height:10, bgcolor:'#0b0f14', border:'1px solid #445' }}>
            <Box id="meterL" sx={{ height:4, width:'0%', bgcolor:'#2ecc71' }} />
            <Box id="meterR" sx={{ height:4, width:'0%', bgcolor:'#2ecc71', mt:'2px' }} />
          </Box>
        </Box>
      </Paper>

      <div id="ctxMenu" style={{ display:'none', position:'fixed', zIndex:999, background:'#1f1f1f', color:'#eee', border:'1px solid #555', minWidth:200, fontSize:13, boxShadow:'2px 2px 10px rgba(0,0,0,.6)' }}></div>

      <div id="eqGraphModal" style={{ display:'none', position:'fixed', inset:0, background:'rgba(0,0,0,.6)', zIndex:1001, alignItems:'center', justifyContent:'center' }}>
        <div style={{ width:'min(760px,96vw)', background:'#1b1f27', color:'#eee', border:'1px solid #667', padding:12, font:'13px Tahoma,sans-serif' }}>
          <div style={{ display:'flex', justifyContent:'space-between', alignItems:'center', marginBottom:8 }}><b>Spectrum EQ / Spectrograph</b><button id="eqGraphClose">X</button></div>
          <canvas id="eqGraphCanvas" width={720} height={280} style={{ width:'100%', maxWidth:720, background:'#111', border:'1px solid #555', display:'block', margin:'0 auto' }}></canvas>
          <div style={{ marginTop:8, display:'flex', gap:8, flexWrap:'wrap', alignItems:'center' }}>
            <label>LF <input id="eqLf" type="range" min={-18} max={18} defaultValue={0} /></label>
            <label>LMF <input id="eqLmf" type="range" min={-18} max={18} defaultValue={0} /></label>
            <label>HMF <input id="eqHmf" type="range" min={-18} max={18} defaultValue={0} /></label>
            <label>HF <input id="eqHf" type="range" min={-18} max={18} defaultValue={0} /></label>
            <button id="eqGraphApply">Apply 3-Band EQ</button>
          </div>
          <div style={{ marginTop:6, color:'#aaa', fontSize:11 }}>Drag points on the line to shape EQ (basic). Use Apply to render to selected clip.</div>
        </div>
      </div>
    </>
  )
}
