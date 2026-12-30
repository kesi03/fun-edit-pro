import { Button, ButtonGroup } from '@mui/material'
import { createRoot, type Root } from 'react-dom/client'

const roots = new WeakMap<HTMLElement, Root>()

export type MuiBtnSpec = { label: string; onClick: () => void; color?: 'inherit'|'primary'|'secondary'|'success'|'error'|'info'|'warning'; variant?: 'text'|'outlined'|'contained'; active?: boolean; title?: string }

export function mountButtonGroup(el: HTMLElement, buttons: MuiBtnSpec[], size: 'small'|'medium'|'large'='small') {
  let root = roots.get(el)
  if (!root) { root = createRoot(el); roots.set(el, root) }
  root.render(
    <ButtonGroup size={size} variant="outlined" sx={{ flexWrap:'wrap' }}>
      {buttons.map((b, i) => (
        <Button key={i} onClick={b.onClick} color={b.active ? (b.color || 'primary') : 'inherit'} variant={b.active ? 'contained' : (b.variant || 'outlined')} title={b.title}>{b.label}</Button>
      ))}
    </ButtonGroup>
  )
}
