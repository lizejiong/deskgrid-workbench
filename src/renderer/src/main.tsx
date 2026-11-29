import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { App } from './App'
import './styles.css'

const view = new URLSearchParams(location.search).get('view') === 'float' ? 'float' : 'main'
document.documentElement.dataset.window = view
if (view === 'float') document.title = '桌格 · 桌面倒计时'

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App view={view} />
  </StrictMode>
)
