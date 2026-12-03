// The local API the desktop app talks to: HTTP on 127.0.0.1, with answers and downloads streamed as server-sent
// events. Every request needs the token the app was given at launch, so other programs on this PC can't use it.
import { timingSafeEqual } from 'node:crypto';
import { stringify } from 'yaml';
import { z } from 'zod';
import type { Decision } from './approvals.ts';
import { BusyError, SendBody } from './chat.ts';
import type { Engine } from './engine.ts';
import { VERSION } from './engine.ts';
import { chooseContext, ollamaAdvice } from './hardware.ts';
import { SHARED } from './memory.ts';
import { searchRegistry } from './tools/registry.ts';
import type { EngineEvent, Think } from './types.ts';
import { THINK } from './types.ts';
import { InputError } from './util.ts';

export const ORIGINS = ['tauri://localhost', 'http://tauri.localhost', 'https://tauri.localhost', 'http://localhost:1420', 'http://127.0.0.1:1420'];

class HttpError extends Error {
  constructor(
    readonly status: number,
    message: string,
  ) {
    super(message);
  }
}
const notFound = (what = 'That') => new HttpError(404, `${what} doesn't exist.`);

/** Settings the app may change, and what each may hold. */
const SETTINGS = {
  think: z.enum(THINK as [Think, ...Think[]]),
  profanity: z.boolean(),
  'persona.custom': z.string().max(4000),
  'user.name': z.string().max(80),
  'role.default': z.string().max(40),
  'model.default': z.string().max(200),
  theme: z.enum(['dark', 'light', 'system']),
  'motion.reduced': z.boolean(),
  'secret.unlocked': z.boolean(),
} as const;

type Handler = (req: Request, p: Record<string, string>, url: URL) => Promise<Response> | Response;

const json = (data: unknown, status = 200) => Response.json(data, { status });
const sse = (body: ReadableStream<Uint8Array>) => new Response(body, { headers: { 'content-type': 'text/event-stream', 'cache-control': 'no-cache', connection: 'keep-alive' } });

async function body<T>(req: Request, schema: z.ZodType<T>): Promise<T> {
  let raw: unknown = {};
  const text = await req.text();
  if (text.trim()) {
    try {
      raw = JSON.parse(text);
    } catch {
      throw new HttpError(400, 'The request body is not JSON.');
    }
  }
  const r = schema.safeParse(raw);
  if (!r.success) throw new HttpError(400, z.prettifyError(r.error));
  return r.data;
}

/** A stream of engine events as server-sent events, until the client goes away. */
function eventStream(subscribe: (send: (e: EngineEvent) => void) => () => void): ReadableStream<Uint8Array> {
  const enc = new TextEncoder();
  let stop = () => {};
  return new ReadableStream({
    start(c) {
      const ping = setInterval(() => c.enqueue(enc.encode(': ping\n\n')), 15000);
      const off = subscribe((e) => c.enqueue(enc.encode(`data: ${JSON.stringify(e)}\n\n`)));
      c.enqueue(enc.encode(': open\n\n'));
      stop = () => (clearInterval(ping), off());
    },
    cancel: () => stop(),
  });
}

interface Pull {
  name: string;
  status: string;
  completed: number;
  total: number;
  error?: string;
  done: boolean;
  controller: AbortController;
}

export function routes(engine: Engine): { method: string; pattern: RegExp; keys: string[]; handler: Handler; open?: boolean }[] {
  const table: { method: string; pattern: RegExp; keys: string[]; handler: Handler; open?: boolean }[] = [];
  const add = (method: string, path: string, handler: Handler, open = false) => {
    const keys: string[] = [];
    const pattern = new RegExp(`^${path.replace(/:(\w+)/g, (_, k: string) => (keys.push(k), '([^/]+)'))}$`);
    table.push({ method, pattern, keys, handler, open });
  };
  const pulls = new Map<string, Pull>();
  const pullView = (p: Pull) => ({ name: p.name, status: p.status, completed: p.completed, total: p.total, error: p.error, done: p.done });

  /* ---------- status ---------- */

  add('GET', '/health', async () => {
    const context = engine.hardware ? chooseContext(engine.hardware) : null;
    const ollama = await engine.ollama.status(context);
    const loadedContext = Math.max(0, ...ollama.loaded.map((m) => m.contextLength ?? 0));
    if (loadedContext) engine.knownContext = loadedContext;
    return json({ ok: true, version: VERSION, ollama, warnings: engine.config.warnings, port: engine.port });
  });

  add('GET', '/hardware', () => json({ hardware: engine.hardware, advice: engine.hardware ? ollamaAdvice(engine.hardware) : null }));

  /* ---------- models ---------- */

  add('GET', '/models', async () => {
    const installed = await engine.installed(true);
    const { models, errors } = await engine.gateway.list(engine.hardware, installed);
    return json({ models, errors, ollama: installed !== null, default: engine.store.setting('model.default', engine.config.models.default), vision: engine.config.models.vision, embeddings: engine.config.models.embeddings });
  });

  add('GET', '/models/pulls', () => json([...pulls.values()].map(pullView)));

  add('POST', '/models/pull', async (req) => {
    const { name } = await body(req, z.object({ name: z.string().min(1).max(200).regex(/^[\w.:/-]+$/) }));
    const id = name.replace(/^ollama\//, '');
    let p = pulls.get(id);
    if (!p || p.done) {
      p = { name: id, status: 'starting', completed: 0, total: 0, done: false, controller: new AbortController() };
      pulls.set(id, p);
      const cur = p;
      engine.emit({ type: 'pull', ...pullView(cur) });
      let last = 0;
      engine.ollama
        .pull(
          id,
          (pr) => {
            cur.status = pr.status;
            if (pr.total) cur.total = pr.total;
            if (pr.completed !== undefined) cur.completed = pr.completed;
            if (Date.now() - last > 250) {
              last = Date.now();
              engine.emit({ type: 'pull', ...pullView(cur) });
            }
          },
          cur.controller.signal,
        )
        .then(() => (cur.status = 'success'))
        .catch((e) => (cur.error = cur.controller.signal.aborted ? 'Cancelled.' : (e as Error).message))
        .finally(() => {
          cur.done = true;
          void engine.installed(true);
          engine.emit({ type: 'pull', ...pullView(cur) });
        });
    }
    return json(pullView(p), 202);
  });

  add('POST', '/models/pull/:name/cancel', (_req, p) => {
    const pull = pulls.get(decodeURIComponent(p.name!));
    if (!pull || pull.done) throw notFound('That download');
    pull.controller.abort();
    return json({ ok: true });
  });

  add('DELETE', '/models/:name', async (_req, p) => {
    await engine.ollama.remove(decodeURIComponent(p.name!).replace(/^ollama\//, ''));
    await engine.installed(true);
    return json({ ok: true });
  });

  /* ---------- chats ---------- */

  add('GET', '/chats', () => json(engine.chats.list()));

  add('POST', '/chats', async (req) => {
    const b = await body(req, z.object({ roleId: z.string().optional(), personaId: z.string().optional(), model: z.string().optional() }));
    return json(engine.chats.create(b), 201);
  });

  add('GET', '/chats/:id', (_req, p) => {
    const c = engine.chats.get(p.id!);
    if (!c) throw notFound('That chat');
    return json(c);
  });

  add('PATCH', '/chats/:id', async (req, p) => {
    const b = await body(req, z.object({ title: z.string().max(200).optional(), roleId: z.string().optional(), personaId: z.string().optional(), model: z.string().optional() }));
    if (!engine.store.chat(p.id!)) throw notFound('That chat');
    return json(engine.chats.update(p.id!, b));
  });

  add('DELETE', '/chats/:id', (_req, p) => {
    engine.chats.remove(p.id!);
    return json({ ok: true });
  });

  add('POST', '/chats/:id/messages', async (req, p) => {
    if (!engine.store.chat(p.id!)) throw notFound('That chat');
    const b = await body(req, SendBody);
    return sse(engine.chats.send(p.id!, b).stream());
  });

  add('POST', '/chats/:id/retry', async (req, p) => {
    if (!engine.store.chat(p.id!)) throw notFound('That chat');
    const b = await body(req, z.object({ model: z.string().optional(), think: z.enum(THINK as [Think, ...Think[]]).optional() }));
    return sse(engine.chats.retry(p.id!, b).stream());
  });

  add('GET', '/chats/:id/stream', (_req, p) => {
    const t = engine.chats.running(p.id!);
    return t ? sse(t.stream()) : new Response(null, { status: 204 });
  });

  add('POST', '/chats/:id/stop', (_req, p) => json({ stopped: engine.chats.stop(p.id!) }));

  add('DELETE', '/chats/:id/messages/:mid', (_req, p) => json({ deleted: engine.chats.truncate(p.id!, Number(p.mid)) }));

  add('GET', '/files/:id', (_req, p) => {
    const f = engine.store.file(Number(p.id));
    if (!f) throw notFound('That file');
    return new Response(new Uint8Array(f.data), { headers: { 'content-type': f.mime, 'content-disposition': `inline; filename="${encodeURIComponent(f.name)}"`, 'cache-control': 'private, max-age=31536000, immutable' } });
  });

  /* ---------- approvals ---------- */

  add('GET', '/approvals', () => json(engine.approvals.waiting()));

  add('POST', '/approvals/:id', async (req, p) => {
    const { decision } = await body(req, z.object({ decision: z.enum(['allow', 'always', 'deny']) }));
    if (!engine.approvals.decide(p.id!, decision as Decision)) throw new HttpError(410, 'That question was already answered, or the chat stopped.');
    return json({ ok: true });
  });

  /* ---------- agents and personalities ---------- */

  add('GET', '/roles', () => json(engine.roles.list()));

  add('POST', '/roles', async (req) => {
    const raw = await body(req, z.record(z.string(), z.unknown()));
    if (engine.roles.get(String(raw.id ?? ''))) throw new HttpError(409, `There is already an agent with the id ${raw.id}.`);
    return json(engine.roles.save(raw), 201);
  });

  add('PUT', '/roles/:id', async (req, p) => {
    const raw = await body(req, z.record(z.string(), z.unknown()));
    return json(engine.roles.save({ ...raw, id: p.id }));
  });

  add('DELETE', '/roles/:id', (_req, p) => {
    const r = engine.roles.remove(p.id!);
    if (r === 'missing') throw notFound('That agent');
    return json({ result: r });
  });

  add('POST', '/roles/import', async (req) => {
    const type = req.headers.get('content-type') ?? '';
    const text = type.includes('json') ? (await body(req, z.object({ yaml: z.string().max(100000) }))).yaml : await req.text();
    return json(engine.roles.importYaml(text), 201);
  });

  add('GET', '/roles/:id/export', (_req, p) => {
    const r = engine.roles.get(p.id!);
    if (!r) throw notFound('That agent');
    const { builtin: _b, changed: _c, folders: _f, ...def } = r;
    return new Response(`# openbot role\n${stringify(def)}`, { headers: { 'content-type': 'text/yaml', 'content-disposition': `attachment; filename="${r.id}.role.yaml"` } });
  });

  add('GET', '/personas', () => json(engine.config.personas));

  /* ---------- memory ---------- */

  add('GET', '/memory', (_req, _p, url) => {
    const scope = url.searchParams.get('scope') ?? undefined;
    return json(engine.memory.list(scope).map(({ embedding, ...m }) => ({ ...m, embedded: !!embedding })));
  });

  add('POST', '/memory', async (req) => {
    const b = await body(req, z.object({ scope: z.string().default(SHARED), text: z.string().min(1).max(1000) }));
    if (b.scope !== SHARED && !engine.roles.get(b.scope)) throw new HttpError(400, `There is no agent called ${b.scope}.`);
    const { row, updated } = await engine.memory.save(b.scope, b.text, null);
    const { embedding, ...m } = row;
    return json({ ...m, embedded: !!embedding, updated }, updated ? 200 : 201);
  });

  add('PATCH', '/memory/:id', async (req, p) => {
    const b = await body(req, z.object({ text: z.string().min(1).max(1000) }));
    if (!engine.store.memory(Number(p.id))) throw notFound('That memory');
    const { embedding, ...m } = await engine.memory.update(Number(p.id), b.text);
    return json({ ...m, embedded: !!embedding });
  });

  add('POST', '/memory/:id/promote', (_req, p) => {
    if (!engine.store.memory(Number(p.id))) throw notFound('That memory');
    const { embedding, ...m } = engine.memory.promote(Number(p.id));
    return json({ ...m, embedded: !!embedding });
  });

  add('DELETE', '/memory/:id', (_req, p) => {
    engine.memory.remove(Number(p.id));
    return json({ ok: true });
  });

  /* ---------- connectors ---------- */

  add('GET', '/connectors', () => json({ connectors: engine.connectors.list(), suggested: engine.config.connectors.suggested_searches }));

  add('GET', '/connectors/catalog', async (_req, _p, url) => {
    const q = url.searchParams.get('q') ?? '';
    if (q.trim().length < 2) throw new HttpError(400, 'Search for at least two letters.');
    try {
      return json(await searchRegistry(q, engine.web.fetch ?? fetch));
    } catch (e) {
      throw new HttpError(502, `The connector catalog couldn't be searched: ${(e as Error).message}`);
    }
  });

  add('POST', '/connectors', async (req) => json(engine.connectors.add(await body(req, z.record(z.string(), z.unknown()))), 201));

  add('PATCH', '/connectors/:id', async (req, p) => {
    const b = await body(
      req,
      z.object({ enabled: z.boolean().optional(), folders: z.array(z.string()).optional(), file: z.string().optional(), args: z.array(z.string()).optional(), env: z.record(z.string(), z.string()).optional(), url: z.string().optional(), name: z.string().optional() }),
    );
    if (!engine.connectors.get(p.id!)) throw notFound('That connector');
    return json(await engine.connectors.update(p.id!, b));
  });

  add('POST', '/connectors/:id/connect', async (_req, p) => {
    if (!engine.connectors.get(p.id!)) throw notFound('That connector');
    await engine.connectors.connect(p.id!);
    return json(engine.connectors.list().find((c) => c.id === p.id));
  });

  add('GET', '/connectors/:id/sign-in', (_req, p) => json({ url: engine.connectors.signInUrl(p.id!) }));

  add('DELETE', '/connectors/:id', async (_req, p) => {
    if (!engine.connectors.get(p.id!)) throw notFound('That connector');
    await engine.connectors.remove(p.id!);
    return json({ ok: true });
  });

  // The browser lands here after signing in to a connector. It carries no token, so it only accepts a sign-in openbot
  // started (the state must match).
  add(
    'GET',
    '/oauth/callback',
    async (_req, _p, url) => {
      const page = (title: string, text: string, status = 200) =>
        new Response(
          `<!doctype html><meta charset="utf-8"><title>${title}</title><body style="font:16px system-ui;background:#0b0c10;color:#eceae4;display:grid;place-items:center;height:100vh;margin:0"><div style="max-width:28rem;text-align:center"><h1 style="font-size:1.4rem">${title}</h1><p style="color:#a7a9b0">${text}</p></div>`,
          { status, headers: { 'content-type': 'text/html; charset=utf-8' } },
        );
      const esc = (s: string) => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
      const error = url.searchParams.get('error');
      if (error) return page('Not signed in', esc(url.searchParams.get('error_description') ?? error), 400);
      const code = url.searchParams.get('code');
      const state = url.searchParams.get('state');
      if (!code || !state) return page('Not signed in', 'The sign-in came back without a code.', 400);
      try {
        const name = await engine.connectors.finishSignIn(state, code);
        return page(`Signed in to ${esc(name)}`, 'You can close this tab and go back to openbot.');
      } catch (e) {
        return page('Not signed in', esc((e as Error).message), 400);
      }
    },
    true,
  );

  /* ---------- keys and settings ---------- */

  // Keys normally reach the engine from the OS keychain through the desktop app. These routes let the app (and
  // development without the desktop shell) set them directly; a key is never sent back, only whether it is set.
  add('GET', '/secrets', () => json({ set: engine.secrets.names().filter((n) => !n.endsWith(':oauth')) }));

  add('PUT', '/secrets/:name', async (req, p) => {
    const { value } = await body(req, z.object({ value: z.string().min(1).max(10000) }));
    engine.secrets.set(decodeURIComponent(p.name!), value.trim());
    return json({ ok: true });
  });

  add('DELETE', '/secrets/:name', (_req, p) => {
    engine.secrets.set(decodeURIComponent(p.name!), null);
    return json({ ok: true });
  });

  add('GET', '/settings', () => {
    const out: Record<string, unknown> = {};
    for (const k of Object.keys(SETTINGS)) out[k] = engine.store.setting(k, null);
    return json(out);
  });

  add('PATCH', '/settings', async (req) => {
    const b = await body(req, z.record(z.string(), z.unknown()));
    for (const [k, v] of Object.entries(b)) {
      const schema = SETTINGS[k as keyof typeof SETTINGS];
      if (!schema) throw new HttpError(400, `There is no setting called ${k}.`);
      const r = (schema as z.ZodType).safeParse(v);
      if (!r.success) throw new HttpError(400, `${k}: ${z.prettifyError(r.error)}`);
      engine.store.setSetting(k, r.data);
    }
    return json({ ok: true });
  });

  add('GET', '/usage', (_req, _p, url) => {
    const days = Math.min(365, Math.max(1, Number(url.searchParams.get('days') ?? 30)));
    return json(engine.store.usageByModel(new Date(Date.now() - days * 86400000).toISOString()));
  });

  add('GET', '/events', () => sse(eventStream((send) => engine.onEvent(send))));

  return table;
}

export interface ServeOptions {
  port: number;
  token: string;
  hostname?: string;
  origins?: string[];
}

export function handler(engine: Engine, o: { token: string; origins?: string[] }): (req: Request) => Promise<Response> {
  const table = routes(engine);
  const origins = o.origins ?? ORIGINS;
  const expected = Buffer.from(`Bearer ${o.token}`);
  const authorized = (req: Request, url: URL) => {
    const given = Buffer.from(req.headers.get('authorization') ?? (url.pathname.startsWith('/files/') && url.searchParams.get('token') ? `Bearer ${url.searchParams.get('token')}` : ''));
    return given.length === expected.length && timingSafeEqual(given, expected);
  };
  return async (req) => {
    const url = new URL(req.url);
    const origin = req.headers.get('origin');
    const cors: Record<string, string> = origin && origins.includes(origin) ? { 'access-control-allow-origin': origin, vary: 'origin' } : {};
    if (origin && !cors['access-control-allow-origin']) return new Response('Origin not allowed', { status: 403 });
    if (req.method === 'OPTIONS') {
      return new Response(null, { status: 204, headers: { ...cors, 'access-control-allow-methods': 'GET, POST, PUT, PATCH, DELETE, OPTIONS', 'access-control-allow-headers': 'authorization, content-type', 'access-control-max-age': '600' } });
    }
    let res: Response;
    try {
      const route = table.find((r) => r.method === req.method && r.pattern.test(url.pathname));
      if (!route) {
        const known = table.some((r) => r.pattern.test(url.pathname));
        throw new HttpError(known ? 405 : 404, known ? 'That method is not allowed here.' : 'There is nothing here.');
      }
      if (!route.open && !authorized(req, url)) throw new HttpError(401, 'The token is missing or wrong.');
      const m = route.pattern.exec(url.pathname)!;
      const params = Object.fromEntries(route.keys.map((k, i) => [k, m[i + 1]!]));
      res = await route.handler(req, params, url);
    } catch (e) {
      const status = e instanceof HttpError ? e.status : e instanceof BusyError ? 409 : e instanceof z.ZodError || e instanceof InputError ? 400 : 500;
      const message = e instanceof z.ZodError ? z.prettifyError(e) : (e as Error).message || String(e);
      res = json({ error: message }, status);
    }
    for (const [k, v] of Object.entries(cors)) res.headers.set(k, v);
    return res;
  };
}

export function serve(engine: Engine, o: ServeOptions) {
  return Bun.serve({ port: o.port, hostname: o.hostname ?? '127.0.0.1', idleTimeout: 0, fetch: handler(engine, o) });
}
