import React from 'react'
import { createRoot } from 'react-dom/client'
import { CssBaseline, ThemeProvider, createTheme } from '@mui/material'
import { App } from './App'
import './components/audio-ui/css/index.css'
import './style.css'

const theme = createTheme({
  palette: {
    mode: 'dark',
    primary: { main: '#4f83cc' },
    background: { default: '#1f2328', paper: '#2a2f36' },
  },
  shape: { borderRadius: 6 },
  typography: { fontFamily: 'Tahoma, Verdana, Segoe UI, sans-serif', fontSize: 12 },
})

createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <ThemeProvider theme={theme}>
      <CssBaseline />
      <App />
    </ThemeProvider>
  </React.StrictMode>
)
