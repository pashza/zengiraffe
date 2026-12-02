import { Analytics } from '@vercel/analytics/react';
import { SpeedInsights } from '@vercel/speed-insights/react';
import { useEffect, useRef } from 'react';
import { usePostureRuntime } from '@/hooks/usePostureRuntime';
import { checkAutostartLaunch, isTauri } from '@/native/tauriBridge';
import { useAppStore } from '@/store/useAppStore';
import { Landing } from '@/ui/Landing';
import { Monitor } from '@/ui/Monitor';
import { Settings } from '@/ui/Settings';
import { SetupWizard } from '@/ui/SetupWizard';
import { Stats } from '@/ui/Stats';
import { Toast } from '@/ui/Toast';

export default function App() {
  const screen = useAppStore((s) => s.screen);
  const runtime = usePostureRuntime();
  const autostartTried = useRef(false);

  // Desktop autostart: resume monitoring in tray when already calibrated
  useEffect(() => {
    if (autostartTried.current) return;
    if (!isTauri()) return;
    autostartTried.current = true;

    void (async () => {
      if (!(await checkAutostartLaunch())) return;
      const { calibration, setScreen, setToast } = useAppStore.getState();
      if (!calibration) return;

      try {
        await runtime.startCamera();
        await runtime.ensureMl();
        runtime.startMonitoring();
        setScreen('monitor');
      } catch (e) {
        // Camera permission may need the window open once — stay on landing quietly
        setToast(
          e instanceof Error
            ? e.message
            : 'Could not start camera on autostart — open the window once',
        );
      }
    })();
  }, [runtime]);

  return (
    <div className="app-shell min-h-full bg-[var(--color-bg)] text-[var(--color-text)]">
      {screen === 'landing' && <Landing runtime={runtime} />}
      {screen === 'setup' && <SetupWizard runtime={runtime} />}
      {screen === 'monitor' && <Monitor runtime={runtime} />}
      {screen === 'settings' && <Settings runtime={runtime} />}
      {screen === 'stats' && <Stats runtime={runtime} />}
      <Toast />
      {!isTauri() && (
        <>
          <Analytics />
          <SpeedInsights />
        </>
      )}
    </div>
  );
}
