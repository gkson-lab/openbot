# openbot

The open-source AI that lives on your PC.

openbot is a desktop chatbot that runs open models (Qwen3, gpt-oss and others) on your own graphics card through Ollama. It only calls GPT, Claude or other services when you add a key for them. Every agent has a job, its own permissions and its own memory, and all of them share one memory.

**Status: early development.** The website comes first. The desktop app and its engine are being built next, so nothing here is a working chatbot yet.

## What's here

| Folder | What it is |
|---|---|
| `site/` | The product website, built with Vite, TypeScript, three.js, GSAP and Lenis |
| `docs/` | The built website, which GitHub Pages serves |
| `engine/` | The engine the desktop app runs: models, agents, memory and tools (in progress) |
| `config/` | Default settings: models, agents, personalities and connectors (in progress) |

## Planned for the app

- **Models.** Local models run through Ollama, with a check of what fits on your graphics card. GPT, Claude, OpenRouter or any OpenAI-compatible server work with your own key.
- **Agents.** Coder, Planner, Researcher and Writer come built in, and you can make your own. Each one has allow / ask / deny permissions and a private memory, and all of them share one memory.
- **Modes.** Think and DeepSearch modes, personalities, and image and file attachments.
- **Connectors.** Connectors use MCP and come from the public MCP registry.

## Run the website

```bash
cd site
npm install
npm run dev
```

`npm run build` type-checks the site and writes it to `site/dist`.

The site is live at https://gkson-lab.github.io/openbot/. GitHub Pages serves the `main` branch as it is, so the built site is kept in `docs/` and the top-level `index.html` forwards there. After changing the site, run `npm run pages` in `site/` and commit `docs/` with the change.

## Credits

- The "what fits on your card" arithmetic is ported from Onyx by GK Labs (MIT).
- Fonts are Bricolage Grotesque, Geist and Geist Mono (SIL Open Font License).

## License

MIT. See [LICENSE](LICENSE).
