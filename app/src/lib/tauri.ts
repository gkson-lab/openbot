// The desktop shell's features, with stand-ins for running the interface in a browser during development.
import { invoke } from '@tauri-apps/api/core';
import { listen } from '@tauri-apps/api/event';

export const inTauri = typeof window !== 'undefined' && '__TAURI_INTERNALS__' in window;

export interface EngineInfo {
  port: number;
  token: string;
  ready: boolean;
  error?: string | null;
}

/** Where the engine listens. In the app the shell starts it; in a browser it is whatever VITE_ENGINE_URL says. */
export async function engineInfo(): Promise<EngineInfo> {
  if (!inTauri) {
    const url = new URL(import.meta.env.VITE_ENGINE_URL ?? 'http://127.0.0.1:8787');
    return { port: Number(url.port), token: import.meta.env.VITE_ENGINE_TOKEN ?? 'dev', ready: true };
  }
  return invoke<EngineInfo>('engine_info');
}

export function onEngine(event: 'engine-ready' | 'engine-exit', f: (payload: unknown) => void): () => void {
  if (!inTauri) return () => {};
  let off: (() => void) | null = null;
  let dead = false;
  void listen(event, (e) => f(e.payload)).then((u) => (dead ? u() : (off = u)));
  return () => {
    dead = true;
    off?.();
  };
}

export async function restartEngine(): Promise<void> {
  if (inTauri) await invoke('restart_engine');
}

/** Keeps a key in the OS keychain (the app) and hands it to the engine. In a browser it goes to the engine only. */
export async function setSecret(name: string, value: string | null, put: (name: string, value: string | null) => Promise<void>): Promise<void> {
  if (inTauri) await invoke('set_secret', { name, value });
  else await put(name, value);
}

export async function pickFolder(): Promise<string | null> {
  if (!inTauri) return window.prompt('Folder path')?.trim() || null;
  const { open } = await import('@tauri-apps/plugin-dialog');
  const r = await open({ directory: true, multiple: false });
  return typeof r === 'string' ? r : null;
}

export async function pickFile(): Promise<string | null> {
  if (!inTauri) return window.prompt('File path')?.trim() || null;
  const { open } = await import('@tauri-apps/plugin-dialog');
  const r = await open({ directory: false, multiple: false });
  return typeof r === 'string' ? r : null;
}

export async function openUrl(url: string): Promise<void> {
  if (!inTauri) {
    window.open(url, '_blank', 'noopener');
    return;
  }
  const { openUrl: open } = await import('@tauri-apps/plugin-opener');
  await open(url);
}

/** Saves text to a file the person picks. */
export async function saveText(name: string, text: string): Promise<boolean> {
  if (!inTauri) {
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([text], { type: 'text/yaml' }));
    a.download = name;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
    return true;
  }
  const { save } = await import('@tauri-apps/plugin-dialog');
  const path = await save({ defaultPath: name });
  if (!path) return false;
  await invoke('write_text_file', { path, contents: text });
  return true;
}
