import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { EditorView, keymap, lineNumbers } from "@codemirror/view";
import { EditorState } from "@codemirror/state";
import { defaultKeymap, history, historyKeymap } from "@codemirror/commands";
import { markdown } from "@codemirror/lang-markdown";
import { oneDark } from "@codemirror/theme-one-dark";
import { vim } from "@replit/codemirror-vim";
import { Copy, Check, FileText, Moon, Sun, Code2, WrapText, Keyboard, Users } from "lucide-react";
import * as Y from "yjs";
import { WebsocketProvider } from "y-websocket";
import { yCollab } from "y-codemirror.next";

const DEFAULT_TEXT = `# A quiet place to write

Welcome to **yapspace**.

Start writing here. Your work is saved automatically.

- Toggle Vim mode from the toolbar
- Turn line wrapping on or off
- Switch between light and dark themes
- Share the URL — anyone with the link can edit together
`;

function getSlug() {
  const path = window.location.pathname.replace(/\/+$/, "");
  return path === "" ? "home" : path.slice(1);
}

function Editor({ dark, wrap, vimMode, raw, ydoc, provider, editorRef }) {
  const hostRef = useRef(null);
  const viewRef = useRef(null);

  useEffect(() => {
    if (!hostRef.current || !ydoc || !provider) return;

    const ytext = ydoc.getText("content");
    const awareness = provider.awareness;

    const extensions = [
      lineNumbers(),
      markdown(),
      keymap.of([...defaultKeymap, ...historyKeymap]),
      yCollab(ytext, awareness, { undoManager: false }),
      EditorView.theme({
        "&": { height: "100%", fontSize: "15px" },
        ".cm-scroller": { overflow: "auto", fontFamily: "'SFMono-Regular', Consolas, monospace", lineHeight: "1.8" },
        ".cm-content": { padding: "30px 28px", minHeight: "100%" },
        ".cm-gutters": { border: "none" },
        ".cm-line": { paddingLeft: "4px" },
        "&.cm-focused": { outline: "none" }
      }),
      wrap ? EditorView.lineWrapping : [],
      dark ? oneDark : [],
      vimMode ? vim() : [],
      EditorView.updateListener.of((update) => {
        if (update.docChanged) {
          // Yjs sync handles the updates; no manual onChange needed
        }
      }),
    ].flat();

    const state = EditorState.create({ doc: ytext.toString(), extensions });
    const view = new EditorView({ state, parent: hostRef.current });
    viewRef.current = view;
    if (editorRef) editorRef.current = view;

    return () => {
      view.destroy();
      viewRef.current = null;
      if (editorRef) editorRef.current = null;
    };
    // Recreate editor when display modes change
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [dark, wrap, vimMode, !!(ydoc && provider)]);

  return <div className={`editor-shell ${raw ? "raw-mode" : ""}`} ref={hostRef} />;
}

export default function App() {
  const slug = useMemo(() => getSlug(), []);

  const ydocRef = useRef(null);
  const [provider, setProvider] = useState(null);
  const [connected, setConnected] = useState(false);
  const [peers, setPeers] = useState(1);
  const editorRef = useRef(null);

  const [dark, setDark] = useState(() => localStorage.getItem("chai-docs-theme") === "dark");
  const [wrap, setWrap] = useState(true);
  const [vimMode, setVimMode] = useState(false);
  const [raw, setRaw] = useState(false);
  const [copied, setCopied] = useState(false);

  // Init Yjs doc + WebSocket provider
  useEffect(() => {
    const ydoc = new Y.Doc();
    ydocRef.current = ydoc;

    // In dev (Vite), connect to the Express server directly; in production, same host
    const wsHost = import.meta.env.DEV ? "localhost:3001" : window.location.host;
    const wsUrl = `${window.location.protocol === "https:" ? "wss:" : "ws:"}//${wsHost}`;
    const wsProvider = new WebsocketProvider(wsUrl, slug, ydoc, {
      connect: true,
    });

    wsProvider.on("status", ({ status }) => {
      setConnected(status === "connected");
    });

    wsProvider.awareness.on("change", () => {
      setPeers(wsProvider.awareness.getStates().size || 1);
    });

    setProvider(wsProvider);

    return () => {
      wsProvider.destroy();
      ydoc.destroy();
    };
  }, [slug]);

  useEffect(() => {
    localStorage.setItem("chai-docs-theme", dark ? "dark" : "light");
    document.documentElement.dataset.theme = dark ? "dark" : "light";
  }, [dark]);

  const copyShareLink = useCallback(async () => {
    const url = window.location.href;
    try {
      await navigator.clipboard.writeText(url);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      window.prompt("Copy this link:", url);
    }
  }, []);

  const newDocument = () => {
    if (!window.confirm("Start a new blank document? Type a name for your new page.")) return;
    const name = window.prompt("Page name (e.g. meeting-notes):");
    if (!name) return;
    window.location.href = `${window.location.origin}/${name.replace(/\s+/g, "-")}`;
  };

  const wordCount = useMemo(() => {
    const text = ydocRef.current?.getText("content").toString() || "";
    return text.trim() ? text.trim().split(/\s+/).length : 0;
  }, [connected]); // re-count on reconnect — approximate

  const charCount = useMemo(() => {
    return ydocRef.current?.getText("content").toString().length || 0;
  }, [connected]);

  return (
    <main className={`app ${dark ? "dark" : "light"}`}>
      <header className="topbar">
        <a className="brand" href="/" aria-label="yapspace home">
          <span className="brand-mark"><FileText size={17} /></span>
          <span>yap<span className="brand-light">space</span></span>
        </a>
        <div className="top-actions">
          <span className="save-status">
            <span className={`live-dot ${connected ? "" : "offline"}`} />
            {connected ? `${peers} online` : "connecting..."}
          </span>
          <button className="icon-button" onClick={newDocument} title="New document" aria-label="New document"><FileText size={16} /></button>
          <button className="icon-button" onClick={() => setDark(!dark)} title="Toggle theme" aria-label="Toggle theme">
            {dark ? <Sun size={16} /> : <Moon size={16} />}
          </button>
          <button className="share-button" onClick={copyShareLink}>
            {copied ? <Check size={15} /> : <Copy size={15} />}
            {copied ? "Copied" : "Copy link"}
          </button>
        </div>
      </header>

      <section className="workspace">
        <div className="toolbar">
          <div className="toolbar-left">
            <button className={`tool ${vimMode ? "active" : ""}`} onClick={() => setVimMode(!vimMode)} title="Toggle Vim keybindings">
              <Keyboard size={14} /> vim
            </button>
            <button className={`tool ${wrap ? "active" : ""}`} onClick={() => setWrap(!wrap)} title="Toggle line wrapping">
              <WrapText size={14} /> wrap
            </button>
            <button className={`tool ${dark ? "active" : ""}`} onClick={() => setDark(!dark)} title="Toggle color theme">
              {dark ? <Moon size={14} /> : <Sun size={14} />} theme
            </button>
            <button className={`tool ${raw ? "active" : ""}`} onClick={() => setRaw(!raw)} title="Toggle plain text mode">
              <Code2 size={14} /> raw
            </button>
          </div>
          <div className="toolbar-right">
            <Users size={12} /><span>{peers} peer{peers !== 1 ? "s" : ""}</span>
            <span className="dot">·</span>
            <span>{wordCount} words</span><span className="dot">·</span><span>{charCount} chars</span>
          </div>
        </div>

        <div className="editor-card">
          <Editor
            dark={dark}
            wrap={wrap}
            vimMode={vimMode}
            raw={raw}
            ydoc={ydocRef.current}
            provider={provider}
            editorRef={editorRef}
          />
        </div>
        <footer className="footer">
          <span><span className={`live-dot ${connected ? "" : "offline"}`} /> {connected ? "Live — collaborative editing" : "Connecting..."}</span>
          <span className="footer-credit">Developed by Manibhushan</span>
          <span className="footer-slug">/{slug}</span>
        </footer>
      </section>
    </main>
  );
}
