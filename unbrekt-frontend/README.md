# Unbrekt Web Console (Frontend)

The modern web application and developer console for **Unbrekt**, built with React 19, Vite, and Tailwind CSS v4.

---

## Features

- **Interactive Blast Radius Topology Graph:**
  - n8n/Langflow-inspired node canvas with dynamic SVG cubic Bézier curves connecting Upstream Protocols, Tool Schemas, Mapped AI Agents, and Target Workflows.
  - Interactive mouse drag/pan (laptop) and touch-pan (mobile/tablet) navigation.
  - Zoom controls ranging from 20% to 140% with 1-click view reset.
  - Bidirectional hover path tracing and embedded zero-shift telemetry status bar.
- **Project & Dependency Sentinel:**
  - Real-time monitoring of MCP servers, OpenAPI endpoints, and JSON schemas.
  - Side-by-side JSON schema diff visualizer with color-coded additions, deletions, and risk ratings.
- **Alert Dispatch & Routing:**
  - Configuration console for instant Slack Webhooks and Email notifications via Resend.
- **Editorial Cyber-Minimalist Theme:**
  - Custom design tokens: Obsidian Black (`#0D0D0C`), Cyber Lime Accent (`#C8F031`), Warm Paper (`#F3F1EA`), Stone Neutral (`#DCD8CB`), and Danger Coral (`#D8341B`).
  - Fluid responsive layouts tailored for 1024px laptops, tablets, and mobile screens.

---

## Tech Stack

- **Framework:** React 19 + TypeScript
- **Bundler:** Vite
- **Styling:** Tailwind CSS v4
- **Animation & UI:** Motion (`motion/react`)
- **Icons:** Lucide React
- **Routing:** React Router v7

---

## Getting Started

### Prerequisites

- Node.js >= 20.0.0
- npm >= 9.0.0

### Installation & Run

From the repository root:

```bash
# Run the frontend dev server (default port: 5174)
npm run dev:frontend
```

Or from within `unbrekt-frontend`:

```bash
cd unbrekt-frontend
npm install
npm run dev
```

### Build for Production

```bash
npm run build
```
The production bundle will be generated in `unbrekt-frontend/dist/`.
