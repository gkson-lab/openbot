# openbot app design

Reading this as: a desktop chat app for people who run AI models on their own PC and leave it open all day. It is built in openbot's near-black and electric-blue language with a glossy bot-face motif, at dial ENERGY 2 / RHYTHM 2 / MOTION 2.

Direction from the owner: Grok-style (a near-black screen, little chrome, a big centered composer, glossy semi-3D icons) with openbot's own name, marks and colors, matching the website's bot icons. No xAI or Grok marks.

Dial: ENERGY 2 / RHYTHM 2 / MOTION 2

## Decisions and reasons

- **Palette: the website's, so the app and the site read as one product.**
  - Dark (the default):
    - background `#08090c`
    - surfaces `#0e1015` and `#161920`
    - ink `#eef1f6`, muted `#8b93a5`
    - lines are ink at 12% and 22%
    - accent `#4466ff` (fills), with `#8199ff` for accent text on dark
  - Light:
    - background `#ecf0f6`, surface `#ffffff`
    - ink `#0b0e15`, muted `#5a6275`
    - lines are ink at 14%
    - accent `#3355ee`
- **The accent marks only what's active or actionable.** Only these use it:
  - the send button
  - a mode that is switched on (Think, DeepSearch)
  - the selected chat or screen
  - focus rings and links

  An idle screen is almost entirely ink on black, so blue showing up means something is on.
- **Three status colors, only for permissions.** Allow is green `#3ccf91`, ask is amber `#ffb547` and deny is red `#ff5a5f`. They appear in the permission switches, on approval cards and in the steps list. Elsewhere, an error is ink text with a red dot, not a red panel.
- **Light and dark both ship; System is the default.** The app is left open all day, so it follows the OS. The setting offers System, Dark and Light.
- **Type: Geist for words, Geist Mono for machine facts, Bricolage Grotesque for the greeting.**
  - Geist is the body text.
  - Geist Mono is for model names, token counts, timings, file paths, code and tool calls: anything the machine said rather than a person.
  - Bricolage Grotesque, the website's display face, appears in exactly two places: the empty-chat greeting and each screen's title. It is the one link to the site's big headlines without turning a working app into a poster.
  - All three are bundled, so the app works offline.
- **Sentence case everywhere.** Labels are set by weight and size, never with wide-tracked capitals.
- **Layout: Grok's.** A slim sidebar holds:
  - New chat
  - the chat list (grouped Today, Yesterday, Earlier)
  - the five screens: Agents, Memory, Connectors, Models, Settings

  The chat column is 760 px at most. An empty chat puts one big composer in the middle of the screen under the greeting; after the first message it slides to the bottom and stays there.
- **The composer is the focal point of the chat screen.** It is a 24 px-radius field that grows with its text. Under the text sit:
  - attach
  - the agent chip and the personality chip
  - the Think and DeepSearch toggles
  - the model picker
  - send

  Everything a turn depends on is visible before you press Enter, so nothing about an answer is a surprise.
- **Identity motif: the bot face.** Every agent is a glossy rounded head with a dark glass face, glowing eyes, ear pods and a piece of gear that says what it does:
  - Coder: a headset
  - Planner: a hard hat
  - Researcher: a monocle
  - Writer: a beret

  These are the website's bots drawn as layered SVG, using the same five fields an agent's role file has: body, eyes, accent, finish and gear. Faces mark who answered each message, the agent chip, the agent list and approval cards, so it's clear at a glance which agent is asking for what.
- **Semi-3D icons for things you choose; line glyphs for chrome.** About 30 icons are layered SVG with one shared light from the top left:
  - a gradient body
  - an inner rim highlight
  - one specular spot
  - a soft contact shadow

  They're used for the screens, the modes, attach, the personalities and the connector categories. Small chrome (close, copy, menu, chevrons, stop) is a 1.5 px line glyph, so the glossy icons stay special.
- **Radius scale: 6 / 10 / 16 / 24.**
  - 6: chips and code.
  - 10: buttons and inputs.
  - 16: cards and panels.
  - 24: the composer.

  Bubbles are not pills. The person's messages sit in a 16 px-radius surface, and the agent's answers sit on the page with no bubble, as in Grok.
- **Shadow only on things above the page.** That means the composer, menus, dialogs and toasts. Cards sit flat with a 1 px line.
- **Reasoning is shown, folded.** "Thought for 12 s" is a one-line row above the answer that opens to the model's reasoning in muted mono text. The row breathes while the model thinks.
- **Tool use is shown as steps, never hidden.** A small list sits under the answer, one line per step: "Searched the web for …", "Read example.com", "Asked Writer". Each line has the agent's face and a result mark. A step that needs permission shows as an approval card in the chat with three choices, Allow once, Always allow for this agent, and Deny, and with the exact command or file named.
- **DeepSearch shows its sources.** Numbered source cards sit under the answer, and the [n] marks in the text link to them.
- **Spacing.** The base is 4 px. Inside a message, things are 8 to 12 px apart. Messages are 28 px apart, so each turn reads as one block.
- **Motion.**
  - Answers stream in as they are written, with no typewriter effect added on top.
  - The composer slides from the center to the bottom in 320 ms on the first message.
  - The "thinking" row breathes (opacity 0.55 to 1, 1.6 s) while reasoning streams.
  - Bot faces blink every few seconds and wink when hovered. The big face on the empty screen turns slightly toward the cursor (8° at most).
  - Menus fade and rise 4 px in 140 ms.
  - Reduced motion (the OS setting, or Settings) stops the blinking, the turning, the breathing and the slide.
- **States.** Each screen says what is going on and what to do next:
  - **Starting:** the engine is starting. A bot face with "Starting openbot…".
  - **Engine lost:** the engine stopped answering. A banner with Restart.
  - **Ollama not running:** shown in the composer and on Models, with how to start or install it.
  - **No model downloaded:** the composer offers Qwen3 4B with a Download button.
  - **Empty:** no chats, no memories, no connectors. One line on what goes here and the action that fills it.
  - **Error in a turn:** the error, in plain words, with Retry. What you typed is put back in the composer.
- **Hidden extra.** The code ↑ ↑ ↓ ↓ ← → ← → B A unlocks the Prototype look (black shell, square red eyes), the same secret as on the website.
