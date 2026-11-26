import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { BrowserRouter } from 'react-router-dom'
import { Analytics } from '@vercel/analytics/react'
import { SpeedInsights } from '@vercel/speed-insights/react'
import './index.css'
import App from './App.tsx'
import { initNativeAuth } from './lib/nativeAuth'
import { registerSW } from './lib/push'
import { loadLearnedWeights } from './lib/ledger'
import { applyTheme } from './lib/theme'

applyTheme()
registerSW()
initNativeAuth()
// Pesos modelo/mercado aprendidos no registo global (ficam guardados; os cálculos seguintes já os usam).
loadLearnedWeights().catch(() => {})

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <BrowserRouter>
      <App />
      <Analytics />
      <SpeedInsights />
    </BrowserRouter>
  </StrictMode>,
)
