import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import '@fontsource/inter/400.css';
import '@fontsource/inter/500.css';
import '@fontsource/doto/700.css';
import '@/features/tools/noteFonts.css';
import '@/styles/globals.css';
import { startDistribution } from '@/features/settings/updates';
import { App } from '@/app/App';

const rootElement = document.getElementById('root');

if (!rootElement) {
  throw new Error('Elemento #root não encontrado.');
}

void startDistribution(() => {
  createRoot(rootElement).render(
    <StrictMode>
      <App />
    </StrictMode>,
  );
}).catch(() => {
  rootElement.textContent = 'Não foi possível abrir o Nexora. Verifique o iniciador e recarregue a página.';
});
