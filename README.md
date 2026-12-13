# ✦ Persona Forge

**A persona generator for [SillyTavern](https://github.com/SillyTavern/SillyTavern) and [Marinara Engine](https://github.com/Pasta-Devs/Marinara-Engine).** Build the character *you* play in AI roleplay, let any OpenAI-compatible model fill in the details, and export files that import straight into your front-end.

### ▶ [Open Persona Forge in your browser](https://outphaze.github.io/Persona-Forge/)

Nothing to install. Or download [`persona-forge.html`](persona-forge.html) and open it locally: it is a single file that works offline (apart from the AI calls).

---

## Features

- **🧭 Step-by-step wizard.** New here? The wizard walks you through a persona a few questions at a time: front-end, setting, basics, your idea, personality, looks, the 🔥 Spicy section, your link to `{{char}}`, then lets the AI write the rest and hands you the export files. Every question is optional, with one-click suggestions. It opens automatically the first time, and the **🧭 Wizard** button brings it back.
- **Full editor** with 80+ fields across Identity, Appearance, Personality, Spicy / Intimate (18+), Background, Roleplay Use and your own custom fields.
- **AI generation, field by field.** Tick the fields you want written. Unticked fields with text are kept as fixed facts, and text in a ticked field is treated as rough notes to expand. Shift+click **Generate** for a guided prompt with a direction, tone, detail level and spice level.
- **Guide the AI your way.** A main guidance prompt (with a sensible default you can edit or reset) goes with every generation, and the **✎ guide** button on any field lets you steer just that field, like "make it tragic" or "mention her older sister". The wizard has both too.
- **Lore context.** Load the character card(s) and lorebooks you will chat with (SillyTavern / V2 / V3 cards, Marinara exports, World Info, plain notes). The AI uses them as background so your persona fits the world and has a believable link to `{{char}}`. Lore is never copied into the export.
- **Portraits.** Upload, drag in or paste an image, or generate one with an OpenAI-compatible image API or Stable Diffusion WebUI (A1111 / Forge).
- **Exports for both front-ends** (details below), plus PNGs that carry the whole form so you can reopen and keep editing.
- **Import** Persona Forge files, Marinara persona exports, SillyTavern persona backups and any character card. Text from other tools can be sorted into fields by the AI.
- **Private by design.** No server and no account. Personas, settings and API keys are saved only in your own browser.

## Using it

1. Open the [web app](https://outphaze.github.io/Persona-Forge/) (or the downloaded HTML file).
2. Click **⚙** and connect a text model. Any OpenAI-compatible `/chat/completions` API works: OpenRouter, OpenAI, DeepSeek, Anthropic, KoboldCpp, text-generation-webui, LM Studio, Ollama, TabbyAPI…
3. Follow the **🧭 Wizard**, or fill in the full editor and press **✦ Generate**.
4. Export and import into your front-end.

### Getting a persona into SillyTavern

- **Persona backup + avatar** (recommended): Persona Management → **Restore** → pick the `.json`. Then **Change Persona Image** → pick the `.png`.
- **Card PNG:** import it as a character, then use **Convert to Persona**.

### Getting a persona into Marinara Engine

- **Persona file (.json):** Personas → **Import**. The file includes the avatar and every Marinara field (`{ type: "marinara_persona", version: 1, data: {...} }`).

## Your API keys

Settings, including API keys, are saved in your browser's local storage so you only enter them once. They are stored unencrypted on your device and are only ever sent to the API addresses you enter. On a shared computer, untick **Save API keys in this browser** in ⚙ settings and they are forgotten when you close the tab.

## Local AI servers (CORS)

The app talks to APIs straight from your browser. Hosted APIs (OpenRouter, OpenAI…) just work. Local servers need cross-origin requests allowed:

| Server | How |
| --- | --- |
| KoboldCpp, LM Studio | allowed by default |
| text-generation-webui | start with `--api` |
| Ollama | set `OLLAMA_ORIGINS=*` |
| SD WebUI (A1111 / Forge) | start with `--api --cors-allow-origins=*` |

Browsers block an `https://` page from calling plain `http://` addresses on some setups. If the web version can't reach your local server, download `persona-forge.html` and open it locally, or serve it with `python -m http.server 8000` and open `http://localhost:8000/persona-forge.html`.

## Development

There is no framework and no dependencies.

```
src/            the app as separate files (index.html, style.css, fields.js, png.js, app.js)
tools/build.mjs bundles src/ into the single-file persona-forge.html
```

Edit files in `src/` (open `src/index.html` to test), then run `node tools/build.mjs` and commit both. Every push to `main` rebuilds the app and deploys it to GitHub Pages through `.github/workflows/pages.yml`.

## License

[MIT](LICENSE)
