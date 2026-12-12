# Chai Docs

A minimal browser-based writing space inspired by the supplied reference. Built with React, Vite, and CodeMirror 6.

## Features

- CodeMirror editor with line numbers and Markdown language support
- Vim keybindings toggle
- Line wrapping toggle
- Light/dark theme
- Raw (unwrapped) text display toggle
- Autosaves the current document in browser local storage
- Shareable snapshot links (the document text is encoded in the URL fragment)

## Requirements

- macOS with Node.js 20.19+ or 22.12+
- npm

`better-sqlite3` uses a native Node.js module. Install dependencies on the Mac
instead of copying `node_modules` from Windows or another operating system.

## Run locally on macOS

From the project directory, install dependencies:

```bash
npm ci
```

Run the collaboration server in one Terminal window:

```bash
npm run server
```

In a second Terminal window, start the Vite development server:

```bash
npm run dev
```

Open the local URL printed by Vite, usually http://localhost:5173. The app uses
the server on port 3001 for live collaboration and SQLite persistence.

## Production build

```bash
npm run build
npm run start
```

The production site is generated in `dist/` and served with the collaboration
server at http://localhost:3001. `npm run preview` previews only the static
Vite build; it does not provide the WebSocket collaboration server.

## Deploy free on Vercel

1. Create a GitHub repository, for example `chai-docs`.
2. From this project folder run:

   ```bash
   git init
   git add .
   git commit -m "Initial Chai Docs project"
   git branch -M main
   git remote add origin https://github.com/YOUR_USERNAME/chai-docs.git
   git push -u origin main
   ```

3. Sign in at https://vercel.com using GitHub.
4. Choose **Add New → Project**, import `chai-docs`.
5. Keep the defaults:
   - Framework preset: Vite
   - Build command: `npm run build`
   - Output directory: `dist`
6. Click **Deploy**. Vercel gives you a public HTTPS URL.
7. Future `git push` operations to `main` automatically trigger a new deployment.

`vercel.json` provides SPA routing fallback.

## Important sharing note

This starter shares a **snapshot** by encoding the document text in the URL fragment. The fragment is not sent to the hosting server. Anyone with the link can read the text, so do not put secrets or private information in a shared document. The app does not yet provide server-side accounts, collaborative editing, or permanent cloud storage.
