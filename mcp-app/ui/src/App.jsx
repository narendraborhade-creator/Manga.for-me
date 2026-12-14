import React, { useEffect, useRef, useState } from 'react';
import { App, applyDocumentTheme, applyHostStyleVariables } from '@modelcontextprotocol/ext-apps';
import {
  BookOpen,
  Bookmark,
  History,
  Search,
  ChevronLeft,
  ChevronRight,
  RefreshCw,
  MessageSquare,
  Paperclip,
  Loader2,
  ExternalLink,
} from 'lucide-react';

function SafeImage({ app, src, alt, className, style }) {
  const [imgSrc, setImgSrc] = useState(src || '');
  const triedProxy = useRef(false);

  useEffect(() => {
    setImgSrc(src || '');
    triedProxy.current = false;
  }, [src]);

  if (!imgSrc) {
    return <div className={className} style={{ ...style, background: '#141724' }} />;
  }

  return (
    <img
      src={imgSrc}
      alt={alt || ''}
      className={className}
      style={style}
      referrerPolicy="no-referrer"
      onError={async () => {
        if (triedProxy.current || !app || !src || src.startsWith('data:')) return;
        triedProxy.current = true;
        try {
          const res = await app.callServerTool({
            name: 'app_fetch_image',
            arguments: { url: src },
          });
          const dataUrl = res?.structuredContent?.dataUrl;
          if (dataUrl) setImgSrc(dataUrl);
        } catch {}
      }}
    />
  );
}

export default function AppView() {
  const appRef = useRef(null);
  const [hostCaps, setHostCaps] = useState({});
  const [tab, setTab] = useState('discover');
  const [query, setQuery] = useState('');
  const [items, setItems] = useState([]);
  const [bookmarks, setBookmarks] = useState({});
  const [history, setHistory] = useState([]);
  const [loading, setLoading] = useState(false);

  const [selectedManga, setSelectedManga] = useState(null);
  const [detailsLoading, setDetailsLoading] = useState(false);

  const [readerState, setReaderState] = useState(null);
  const [readerLoading, setReaderLoading] = useState(false);
  const [statusNote, setStatusNote] = useState('');

  useEffect(() => {
    const app = new App({ name: 'KuroNeko', version: '2.0.0' }, {});
    appRef.current = app;

    app.ontoolinput = ({ arguments: args }) => {
      if (args?.tab) setTab(args.tab);
      if (typeof args?.query === 'string') setQuery(args.query);
      setLoading(true);
    };

    app.ontoolresult = (result) => {
      const sc = result?.structuredContent;
      if (sc) {
        if (sc.view) setTab(sc.view);
        if (typeof sc.query === 'string') setQuery(sc.query);
        if (Array.isArray(sc.items)) setItems(sc.items);
        if (sc.bookmarks) setBookmarks(sc.bookmarks);
        if (Array.isArray(sc.history)) setHistory(sc.history);
      }
      setLoading(false);
    };

    app.ontoolcancelled = () => {
      setLoading(false);
    };

    app.onhostcontextchanged = (ctx) => {
      if (ctx?.theme) applyDocumentTheme(ctx.theme);
      if (ctx?.styles?.variables) applyHostStyleVariables(ctx.styles.variables);
    };

    app.connect()
      .then(() => {
        const ctx = app.getHostContext();
        if (ctx?.theme) applyDocumentTheme(ctx.theme);
        if (ctx?.styles?.variables) applyHostStyleVariables(ctx.styles.variables);
        setHostCaps(app.getHostCapabilities() || {});
      })
      .catch(() => {});
  }, []);

  const handleSearch = async (e) => {
    if (e) e.preventDefault();
    if (!appRef.current) return;
    setLoading(true);
    setReaderState(null);
    setSelectedManga(null);
    setTab('discover');
    try {
      const res = await appRef.current.callServerTool({
        name: 'app_search',
        arguments: { query: query.trim() },
      });
      if (Array.isArray(res?.structuredContent?.items)) {
        setItems(res.structuredContent.items);
      }
    } catch {}
    setLoading(false);
  };

  const openDetails = async (manga, refresh = false) => {
    if (!manga?.id || !appRef.current) return;
    setSelectedManga(manga);
    setReaderState(null);
    setDetailsLoading(true);
    try {
      const res = await appRef.current.callServerTool({
        name: 'app_get_details',
        arguments: { mangaId: manga.id, refresh },
      });
      const details = res?.structuredContent?.details;
      if (details) {
        setSelectedManga({ ...manga, ...details });
      }
    } catch {}
    setDetailsLoading(false);
  };

  const toggleBookmark = async (manga) => {
    if (!manga?.id || !appRef.current) return;
    try {
      const res = await appRef.current.callServerTool({
        name: 'app_save_state',
        arguments: { action: 'toggle_bookmark', manga },
      });
      if (res?.structuredContent?.bookmarks) {
        setBookmarks(res.structuredContent.bookmarks);
      }
    } catch {}
  };

  const openChapter = async (manga, chap) => {
    if (!manga?.id || !chap?.id || !appRef.current) return;
    setReaderLoading(true);
    setReaderState({ manga, chapter: chap, pages: [], warning: '' });
    try {
      const res = await appRef.current.callServerTool({
        name: 'app_get_chapter_pages',
        arguments: {
          chapterId: chap.id,
          mangaId: manga.id,
          ch: String(chap.chapter || '1'),
          title: manga.englishTitle || manga.title || '',
        },
      });
      const sc = res?.structuredContent || {};
      setReaderState({
        manga,
        chapter: chap,
        pages: sc.pages || [],
        sourceUrl: sc.sourceUrl || '',
        warning: sc.warning || '',
      });
      const saveRes = await appRef.current.callServerTool({
        name: 'app_save_state',
        arguments: {
          action: 'record_progress',
          progress: {
            mangaId: manga.id,
            mangaTitle: manga.englishTitle || manga.title || 'Manga',
            coverUrl: manga.coverUrl || '',
            chapterId: chap.id,
            chapterNumber: String(chap.chapter || '1'),
            latestChapter: manga.latestChapter || '',
          },
        },
      });
      if (saveRes?.structuredContent?.history) {
        setHistory(saveRes.structuredContent.history);
      }
    } catch (err) {
      setReaderState({ manga, chapter: chap, pages: [], warning: err?.message || 'Failed to load chapter.' });
    }
    setReaderLoading(false);
  };

  const handleAttachContext = async (manga) => {
    if (!appRef.current || !hostCaps?.updateModelContext) return;
    try {
      await appRef.current.updateModelContext({
        content: [
          {
            type: 'text',
            text: `KuroNeko manga selected: "${manga.englishTitle || manga.title}" (ID: ${manga.id}, Latest Ch: ${manga.latestChapter || '?'})`,
            _meta: { 'com.google.antigravity/ui': { label: manga.englishTitle || manga.title } },
          },
        ],
      });
      setStatusNote('Attached manga to next chat message context.');
      setTimeout(() => setStatusNote(''), 3000);
    } catch {}
  };

  const handleSendToChat = async (manga) => {
    if (!appRef.current || !hostCaps?.message) return;
    try {
      await appRef.current.sendMessage({
        content: [
          {
            type: 'text',
            text: `Summarize or find similar manga to "${manga.englishTitle || manga.title}" (${manga.sourceName || 'Manga'}, Latest Ch. ${manga.latestChapter || '?'}).`,
          },
        ],
      });
    } catch {}
  };

  const renderGrid = (list) => {
    if (loading) {
      return (
        <div className="kn-empty">
          <Loader2 className="w-6 h-6 animate-spin" style={{ margin: '0 auto 8px' }} />
          Loading live manga catalog...
        </div>
      );
    }
    if (!list || list.length === 0) {
      return <div className="kn-empty">No manga titles here yet. Search above or bookmark from Discover!</div>;
    }
    return (
      <div className="kn-grid">
        {list.map((m) => (
          <div key={m.id || m.mangaId} className="kn-card" onClick={() => openDetails({ ...m, id: m.id || m.mangaId, title: m.title || m.mangaTitle })}>
            <div className="kn-cover-wrap">
              <SafeImage app={appRef.current} src={m.coverUrl} alt={m.title || m.mangaTitle} className="kn-cover" />
              <span className="kn-badge">
                {m.latestChapter ? `Ch. ${m.latestChapter}` : m.chapterNumber ? `Ch. ${m.chapterNumber}` : m.sourceName || 'Manga'}
              </span>
            </div>
            <div className="kn-card-body">
              <div className="kn-card-title">{m.englishTitle || m.title || m.mangaTitle}</div>
              <div className="kn-card-meta">
                <span>{m.sourceName || 'Source'}</span>
                <span>{bookmarks[m.id || m.mangaId] ? '★ Saved' : m.status || ''}</span>
              </div>
            </div>
          </div>
        ))}
      </div>
    );
  };

  const chapterList = selectedManga?.chapters || [];
  const activeChapIdx = readerState
    ? chapterList.findIndex((c) => String(c.id) === String(readerState.chapter?.id))
    : -1;
  const newerChap = activeChapIdx > 0 ? chapterList[activeChapIdx - 1] : null;
  const olderChap = activeChapIdx !== -1 && activeChapIdx < chapterList.length - 1 ? chapterList[activeChapIdx + 1] : null;

  return (
    <div className="kn-root">
      <div className="kn-shell">
        <div className="kn-topbar">
          <div className="kn-brand">
            <div className="kn-logo">黒</div>
            <div>
              <div className="kn-title">KuroNeko Reader</div>
              <div className="kn-sub">Multi-Source Manga & Webtoon Hub</div>
            </div>
          </div>
          <div className="kn-tabs">
            <button
              type="button"
              className={`kn-btn ${tab === 'discover' && !selectedManga && !readerState ? 'kn-btn-active' : ''}`}
              onClick={() => { setTab('discover'); setSelectedManga(null); setReaderState(null); }}
            >
              <BookOpen size={14} /> Discover
            </button>
            <button
              type="button"
              className={`kn-btn ${tab === 'library' && !selectedManga && !readerState ? 'kn-btn-active' : ''}`}
              onClick={() => { setTab('library'); setSelectedManga(null); setReaderState(null); }}
            >
              <Bookmark size={14} /> Library ({Object.keys(bookmarks).length})
            </button>
            <button
              type="button"
              className={`kn-btn ${tab === 'history' && !selectedManga && !readerState ? 'kn-btn-active' : ''}`}
              onClick={() => { setTab('history'); setSelectedManga(null); setReaderState(null); }}
            >
              <History size={14} /> History ({history.length})
            </button>
          </div>
        </div>

        {statusNote && (
          <div style={{ padding: '8px 12px', marginBottom: 10, borderRadius: 10, background: 'rgba(212,175,106,0.15)', border: '1px solid rgba(212,175,106,0.4)', fontSize: 12, color: '#fde68a' }}>
            {statusNote}
          </div>
        )}

        <form className="kn-searchbar" onSubmit={handleSearch}>
          <input
            className="kn-input"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search Solo Leveling, One Piece, Lookism..."
          />
          <button type="submit" className="kn-btn kn-btn-gold">
            <Search size={14} /> Search
          </button>
        </form>

        {readerState ? (
          <div className="kn-detail">
            <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: 8, marginBottom: 12 }}>
              <button type="button" className="kn-btn" onClick={() => setReaderState(null)}>
                <ChevronLeft size={14} /> Chapters
              </button>
              <strong style={{ fontSize: 13 }}>
                {readerState.manga.englishTitle || readerState.manga.title} • Ch. {readerState.chapter.chapter}
              </strong>
              <div style={{ display: 'flex', gap: 6 }}>
                {olderChap && (
                  <button type="button" className="kn-btn" onClick={() => openChapter(readerState.manga, olderChap)}>
                    <ChevronLeft size={14} /> Prev
                  </button>
                )}
                {newerChap && (
                  <button type="button" className="kn-btn kn-btn-gold" onClick={() => openChapter(readerState.manga, newerChap)}>
                    Next <ChevronRight size={14} />
                  </button>
                )}
              </div>
            </div>

            {readerLoading ? (
              <div className="kn-empty">Loading Chapter {readerState.chapter.chapter} pages...</div>
            ) : readerState.pages.length > 0 ? (
              <div className="kn-reader-pages">
                {readerState.pages.map((p, idx) => (
                  <SafeImage
                    key={`${p.pageNumber || idx}-${p.url}`}
                    app={appRef.current}
                    src={p.originalUrl || p.url}
                    alt={`Page ${p.pageNumber || idx + 1}`}
                    className="kn-reader-img"
                  />
                ))}
              </div>
            ) : (
              <div className="kn-empty">
                <p>{readerState.warning || 'Could not extract pages for this chapter.'}</p>
                {readerState.sourceUrl && hostCaps?.openLinks && (
                  <button type="button" className="kn-btn kn-btn-gold" onClick={() => appRef.current.openLink({ url: readerState.sourceUrl })}>
                    <ExternalLink size={14} /> Open Source Page
                  </button>
                )}
              </div>
            )}
          </div>
        ) : selectedManga ? (
          <div className="kn-detail">
            <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: 12, gap: 8, flexWrap: 'wrap' }}>
              <button type="button" className="kn-btn" onClick={() => setSelectedManga(null)}>
                <ChevronLeft size={14} /> Back
              </button>
              <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                <button type="button" className={`kn-btn ${bookmarks[selectedManga.id] ? 'kn-btn-gold' : ''}`} onClick={() => toggleBookmark(selectedManga)}>
                  <Bookmark size={14} /> {bookmarks[selectedManga.id] ? 'Saved' : 'Bookmark'}
                </button>
                <button type="button" className="kn-btn" onClick={() => openDetails(selectedManga, true)}>
                  <RefreshCw size={14} /> Sync Chapters
                </button>
                {hostCaps?.updateModelContext && (
                  <button type="button" className="kn-btn" onClick={() => handleAttachContext(selectedManga)}>
                    <Paperclip size={14} /> Attach
                  </button>
                )}
                {hostCaps?.message && (
                  <button type="button" className="kn-btn" onClick={() => handleSendToChat(selectedManga)}>
                    <MessageSquare size={14} /> Discuss
                  </button>
                )}
              </div>
            </div>

            <div className="kn-detail-head">
              <SafeImage app={appRef.current} src={selectedManga.coverUrl} alt={selectedManga.title} className="kn-detail-cover" />
              <div style={{ flex: 1, minWidth: 220 }}>
                <h2 style={{ margin: '0 0 6px', fontSize: 18 }}>{selectedManga.englishTitle || selectedManga.title}</h2>
                <div style={{ fontSize: 12, color: '#e5c985', marginBottom: 8 }}>
                  {selectedManga.sourceName || 'KuroNeko'} • {selectedManga.status || 'Ongoing'} • {chapterList.length || selectedManga.totalChapters || '?'} Chapters
                </div>
                <p style={{ margin: 0, fontSize: 12.5, color: '#cbd5e1', lineHeight: 1.5 }}>
                  {selectedManga.description || 'Select any chapter below to start reading seamlessly inside Antigravity.'}
                </p>
              </div>
            </div>

            {detailsLoading ? (
              <div className="kn-empty">Syncing live chapter list...</div>
            ) : (
              <div className="kn-ch-list">
                {chapterList.map((ch) => (
                  <button key={ch.id} type="button" className="kn-ch-item" onClick={() => openChapter(selectedManga, ch)}>
                    <span>Ch. {ch.chapter}</span>
                    <span style={{ color: '#e5c985', fontSize: 11 }}>Read →</span>
                  </button>
                ))}
              </div>
            )}
          </div>
        ) : tab === 'library' ? (
          renderGrid(Object.values(bookmarks))
        ) : tab === 'history' ? (
          renderGrid(history)
        ) : (
          renderGrid(items)
        )}
      </div>
    </div>
  );
}
