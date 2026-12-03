// The interface's shared state: one small store, read with useApp(selector) so a screen only redraws for what it uses.
import { useSyncExternalStore } from 'react';
import { api } from './api.ts';
import type { Chat, Connector, Health, ModelList, Persona, Pull, Role, Settings, Think } from './types.ts';

export type View = 'chat' | 'agents' | 'memory' | 'connectors' | 'models' | 'settings';

export interface Toast {
  id: number;
  text: string;
  kind: 'info' | 'error';
}

export interface AppState {
  engine: 'starting' | 'ready' | 'lost';
  engineError: string | null;
  view: View;
  /** The open chat; null is a new, empty chat. */
  chatId: string | null;
  chats: Chat[];
  roles: Role[];
  personas: Persona[];
  models: ModelList | null;
  settings: Settings;
  health: Health | null;
  pulls: Record<string, Pull>;
  connectors: Connector[];
  toasts: Toast[];
  /** What the next new chat starts with. */
  draft: { roleId: string; personaId: string | null; model: string | null; think: Think; deepSearch: boolean };
  /** Text to put back in the composer after a send failed. */
  restore: { text: string; files: File[] } | null;
}

const EMPTY_SETTINGS: Settings = { think: null, profanity: null, 'persona.custom': null, 'user.name': null, 'role.default': null, 'model.default': null, theme: null, 'motion.reduced': null, 'secret.unlocked': null };

let state: AppState = {
  engine: 'starting',
  engineError: null,
  view: 'chat',
  chatId: null,
  chats: [],
  roles: [],
  personas: [],
  models: null,
  settings: EMPTY_SETTINGS,
  health: null,
  pulls: {},
  connectors: [],
  toasts: [],
  draft: { roleId: 'openbot', personaId: null, model: null, think: 'off', deepSearch: false },
  restore: null,
};
const listeners = new Set<() => void>();

export const getState = () => state;
export function setState(patch: Partial<AppState> | ((s: AppState) => Partial<AppState>)): void {
  state = { ...state, ...(typeof patch === 'function' ? patch(state) : patch) };
  for (const l of listeners) l();
}
const subscribe = (l: () => void) => {
  listeners.add(l);
  return () => listeners.delete(l);
};

export function useApp<T>(select: (s: AppState) => T): T {
  return useSyncExternalStore(subscribe, () => select(state));
}

let toastId = 0;
export function toast(text: string, kind: Toast['kind'] = 'info'): void {
  const id = ++toastId;
  setState((s) => ({ toasts: [...s.toasts, { id, text, kind }] }));
  setTimeout(() => setState((s) => ({ toasts: s.toasts.filter((t) => t.id !== id) })), kind === 'error' ? 7000 : 3500);
}
export const fail = (e: unknown) => toast((e as Error).message || String(e), 'error');

/* ---------- loading from the engine ---------- */

export const refreshChats = async () => setState({ chats: await api<Chat[]>('/chats') });
export const refreshRoles = async () => setState({ roles: await api<Role[]>('/roles') });
export const refreshModels = async () => setState({ models: await api<ModelList>('/models') });
export const refreshHealth = async () => setState({ health: await api<Health>('/health') });
export const refreshConnectors = async () => setState({ connectors: (await api<{ connectors: Connector[] }>('/connectors')).connectors });
export async function refreshSettings(): Promise<void> {
  const settings = await api<Settings>('/settings');
  setState((s) => ({ settings, draft: { ...s.draft, think: settings.think ?? s.draft.think, roleId: settings['role.default'] ?? s.draft.roleId } }));
}

export async function loadAll(): Promise<void> {
  const [chats, roles, personas, settings, pulls] = await Promise.all([api<Chat[]>('/chats'), api<Role[]>('/roles'), api<Persona[]>('/personas'), api<Settings>('/settings'), api<Pull[]>('/models/pulls')]);
  setState((s) => ({
    chats,
    roles,
    personas,
    settings,
    pulls: Object.fromEntries(pulls.map((p) => [p.name, p])),
    draft: { ...s.draft, think: settings.think ?? 'off', roleId: settings['role.default'] ?? 'openbot' },
  }));
  // The slower ones fill in when they arrive.
  void refreshModels().catch(() => {});
  void refreshHealth().catch(() => {});
  void refreshConnectors().catch(() => {});
}

export async function saveSetting(key: keyof Settings, value: unknown): Promise<void> {
  await api('/settings', { method: 'PATCH', json: { [key]: value } });
  setState((s) => ({ settings: { ...s.settings, [key]: value } }));
}

export function openChat(id: string | null): void {
  setState({ view: 'chat', chatId: id });
}

export const roleById = (id: string | undefined) => state.roles.find((r) => r.id === id);
