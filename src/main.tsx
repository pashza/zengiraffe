import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { unlockZenAudio } from '@/audio/zenChime';
import { isTauri } from '@/native/tauriBridge';
import App from './App';
import './index.css';
import { registerSW } from 'virtual:pwa-register';

if (!isTauri()) {
  registerSW({ immediate: true });
}

// Keep AudioContext alive-friendly: resume on any first pointer (covers setup clicks)
if (typeof window !== 'undefined') {
  const once = () => {
    void unlockZenAudio();
    window.removeEventListener('pointerdown', once);
  };
  window.addEventListener('pointerdown', once, { passive: true });
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
