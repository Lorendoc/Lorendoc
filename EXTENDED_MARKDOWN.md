# Extended Markdown

Use the Visual Editor controls or paste the examples below into Source. Preview,
View Documentation and exported sites use the same Markdown. Place each marker
on its own line. Match the opening colon count at the end and use more colons
for the outer block when nesting. To show the syntax literally, wrap the example
in a longer code fence.

## Callouts

Use note, info, tip, warning or danger. Add a title in brackets to override the
default.

<!-- prettier-ignore -->
```markdown
:::note
Available since version 2.0.
:::

:::info
The server uses port 3000 by default.
:::

:::tip[Quick installation]
Use the [installation guide](./installation.md).
:::

:::warning
Restart the server after changing the configuration.
:::

:::danger
This operation permanently deletes all data.
:::
```

## Code fence metadata

Line numbers start at 10 here. Highlights count from the first source line, so
the displayed lines 10, 12 and 13 are highlighted. Copy includes only the
original code.

<!-- prettier-ignore -->
````markdown
```typescript title="server.ts" lineNumbers start=10 highlight="1,3-4" wrap
import Fastify from "fastify";

const app = Fastify();
await app.listen({ port: 3000 });
```
````

## Existing captions

Existing captions still work. A marked title takes precedence over a title on
the opening fence. Keep the blank lines around the fenced code.

<!-- prettier-ignore -->
````markdown
%% title
Initialize the **client**

```rust lineNumbers
let client = Client::new();
```

%% description
Connects to the [Gateway](https://example.com).
%% /description
````

## Code tabs

Each fence becomes a tab. Omit the tab label to use the language. Copy uses the
active example. Mermaid stays literal inside code tabs.

<!-- prettier-ignore -->
````markdown
:::code-tabs

```bash tab="npm"
npm install lorendoc
```

```bash tab="yarn"
yarn add lorendoc
```

:::
````

## Content tabs

Use a separate tab for each Markdown body. Left and Right cycle through tabs.
Home and End select the first and last. With scripts disabled all panels stay
visible.

<!-- prettier-ignore -->
````markdown
::::tabs

:::tab[Windows]
Open PowerShell and run:

```powershell
.\install.ps1
```
:::

:::tab[Linux]
Run the installation script:

```bash
./install.sh
```
:::

::::
````

## Cards and card groups

Use a standalone card or group cards into one to four columns. The default is
two. Link destinations follow ordinary Markdown rules. Available icons are book,
rocket, code, settings, github and cloud.

<!-- prettier-ignore -->
```markdown
:::card[Open source]{icon="github"}
Lorendoc is distributed under the MIT license.
:::

::::cards{columns=2}

:::card[Getting started]{href="./start.md" icon="rocket"}
Create your first documentation project.
:::

:::card[Configuration]{href="./config.md" icon="settings"}
Configure your application.
:::

::::
```

## Accordions

Remove the open flag to start collapsed. Each section works independently,
including without JavaScript.

<!-- prettier-ignore -->
```markdown
:::accordion[Advanced configuration]{open}
Edit the **server** settings and restart the application.
:::
```

## Mermaid

Diagrams render locally. Use a content tab for a rendered diagram. Invalid or
blocked diagrams and browsers without JavaScript show the source.

<!-- prettier-ignore -->
````markdown
```mermaid title="Application architecture"
flowchart LR
    A[Editor] --> B[Markdown Engine]
    B --> C[Viewer]
    B --> D[Static Builder]
```
````

## Limits

Documents can contain up to 1 MiB of UTF-8 text and eight nested containers. Use
double quotes for string attributes. Unknown settings produce warnings. Raw
HTML, diagram configuration overrides, interactive diagram actions and external
resources inside diagrams are disabled.

A diagram can use up to 16 KiB, 200 lines, 512 UTF-16 units per line, 1,200
tokens and 100 edge markers. The five-second rendering deadline includes loading
the local renderer. A busy browser can delay the timer.
