/**
 * Browser-safe Tauri bridge.
 * If Tauri is present, use native notifications + autostart + OS info.
 * Falls back to web APIs when running as PWA or browser.
 */

export function isTauri(): boolean {
  return typeof window !== 'undefined' && '__TAURI_INTERNALS__' in window;
}

export async function nativeNotify(
  title: string,
  body: string,
  autoCloseMs = 5000,
): Promise<boolean> {
  if (!isTauri()) return false;
  try {
    const mod = await import('@tauri-apps/plugin-notification');
    let granted = await mod.isPermissionGranted();
    if (!granted) {
      const p = await mod.requestPermission();
      granted = p === 'granted';
    }
    if (granted) {
      const id = Math.floor(Math.random() * 2147483647);
      mod.sendNotification({ id, title, body });
      if (autoCloseMs > 0) {
        setTimeout(() => {
          void mod.removeActive([{ id }]).catch(() => {});
        }, autoCloseMs);
      }
      return true;
    }
  } catch (e) {
    console.warn('native notify failed', e);
  }
  return false;
}

export async function getAutostart(): Promise<boolean> {
  if (!isTauri()) return false;
  try {
    const mod = await import('@tauri-apps/plugin-autostart');
    return await mod.isEnabled();
  } catch {
    return false;
  }
}

export async function setAutostart(enabled: boolean): Promise<void> {
  if (!isTauri()) {
    throw new Error('Autostart is only available in the desktop app');
  }
  const mod = await import('@tauri-apps/plugin-autostart');
  if (enabled) await mod.enable();
  else await mod.disable();
}

export async function getOsType(): Promise<'windows' | 'macos' | 'linux' | 'unknown'> {
  if (!isTauri()) return 'unknown';
  try {
    const mod = await import('@tauri-apps/plugin-os');
    const t = mod.type();
    return t as 'windows' | 'macos' | 'linux' | 'unknown';
  } catch {
    return 'unknown';
  }
}

/** True when launched via OS autostart (window may start hidden). */
export function isAutostartLaunch(): boolean {
  if (typeof window === 'undefined') return false;
  try {
    const q = new URLSearchParams(window.location.search);
    if (q.get('autostart') === '1') return true;
  } catch {
    /* ignore */
  }
  return (window as unknown as { __ZEN_AUTOSTART__?: boolean }).__ZEN_AUTOSTART__ === true;
}

export async function checkAutostartLaunch(): Promise<boolean> {
  if (isAutostartLaunch()) return true;
  if (!isTauri()) return false;
  try {
    const { invoke } = await import('@tauri-apps/api/core');
    return Boolean(await invoke<boolean>('is_autostart'));
  } catch {
    return false;
  }
}

export async function showMainWindow(): Promise<void> {
  if (!isTauri()) return;
  try {
    const { getCurrentWindow } = await import('@tauri-apps/api/window');
    const w = getCurrentWindow();
    await w.show();
    await w.setFocus();
  } catch {
    /* ignore */
  }
}
