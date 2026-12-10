import React, { useState, useEffect, useCallback, useRef } from 'react';
import { 
  X, 
  Play, 
  Bookmark, 
  Check, 
  Search, 
  ArrowUpDown, 
  Layers,
  Sparkles,
  Loader2,
  RefreshCw,
  Radio,
  ChevronDown,
  ChevronUp,
  Newspaper,
  ExternalLink,
  Compass,
  Download,
  Trash2,
  HardDrive,
  ShieldAlert,
  Globe,
  ArrowRightLeft
} from 'lucide-react';
import { getFallbackCover, fetchMangaDetails, fetchMangaRecommendations, fetchMangaNews, cleanTitle, decodeHtml, deduplicateChapters, getReliableCoverUrl, fetchLiveCover, isMachineId, unwrapProxyUrl, KNOWN_SERIES_TITLES, isRedundantChapterTitle } from '../services/mangaApi';
import { sanitizeSafeUrl } from '../../server/htmlUtils.js';
import { searchNsfwSources, searchAllInstalledSources } from '../services/extensionManager';
import { getReadChaptersForManga, syncBookmarkLatestChapter } from '../services/storage';
import { downloadChapterOffline, getDownloadedChaptersForManga, getDownloadedChaptersForMangaByAliases, deleteDownloadedChapter } from '../services/downloadManager';

export default function MangaDetailModal({
  mangaId,
  initialCoverUrl = null,
  initialManga = null,
  onClose,
  onOpenReader,
  onSelectManga,
  isBookmarked,
  bookmarkStatus,
  onSetBookmark,
  onRemoveBookmark,
  lastReadChapter
}) {
  const [activeMangaId, setActiveMangaId] = useState(mangaId);
  const [manga, setManga] = useState(null);
  const [chapters, setChapters] = useState([]);
  const [recommendations, setRecommendations] = useState([]);
  const [mangaNews, setMangaNews] = useState([]);
  const [loading, setLoading] = useState(true);
  const [loadingChapters, setLoadingChapters] = useState(true);
  const [loadingRecs, setLoadingRecs] = useState(false);
  const [loadingNews, setLoadingNews] = useState(false);
  const [modalTab, setModalTab] = useState('chapters'); // 'chapters' | 'news'
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [chapterSort, setChapterSort] = useState('desc'); // 'asc' | 'desc'
  const [chapterSearch, setChapterSearch] = useState('');
  const [readChapterIds, setReadChapterIds] = useState([]);
  const [visibleChapterCount, setVisibleChapterCount] = useState(200);
  const [isExpandedSynopsis, setIsExpandedSynopsis] = useState(false);
  const [downloadedMap, setDownloadedMap] = useState({});
  const [activeDownloadingId, setActiveDownloadingId] = useState(null);
  const [activeDownloadPct, setActiveDownloadPct] = useState(0);
  const [isBatchDownloading, setIsBatchDownloading] = useState(false);
  const [batchProgressText, setBatchProgressText] = useState('');
  const [downloadedOnly, setDownloadedOnly] = useState(false);
  const [downloadErrorMsg, setDownloadErrorMsg] = useState(null);
  const [showMigrateModal, setShowMigrateModal] = useState(false);
  const [migrateLoading, setMigrateLoading] = useState(false);
  const [migrateMatches, setMigrateMatches] = useState([]);
  const [migrateQuery, setMigrateQuery] = useState('');
  const scrollContainerRef = React.useRef(null);
  const initialMangaRef = React.useRef(initialManga);
  useEffect(() => {
    initialMangaRef.current = initialManga;
  }, [initialManga]);

  const isMountedRef = React.useRef(true);
  const chapterSortRef = React.useRef(chapterSort);
  const loadSeqRef = React.useRef(0);
  const downloadSessionRef = React.useRef(0);
  useEffect(() => {
    chapterSortRef.current = chapterSort;
  }, [chapterSort]);
  useEffect(() => {
    isMountedRef.current = true;
    return () => {
      isMountedRef.current = false;
      downloadSessionRef.current += 1;
    };
  }, []);

  const loadMangaDataRef = useRef(null);

  const refreshDownloadedMap = useCallback(() => {
    const primaryId = manga?.id || activeMangaId;
    if (!primaryId) {
      setDownloadedMap({});
      return;
    }
    const map = { ...(getDownloadedChaptersForManga(primaryId) || {}) };
    if (activeMangaId && activeMangaId !== primaryId) {
      Object.assign(map, getDownloadedChaptersForManga(activeMangaId) || {});
    }
    setDownloadedMap(map);
  }, [manga?.id, activeMangaId]);

  useEffect(() => {
    refreshDownloadedMap();
    if (typeof window === 'undefined') return undefined;
    window.addEventListener('kuroneko:downloads_updated', refreshDownloadedMap);
    return () => window.removeEventListener('kuroneko:downloads_updated', refreshDownloadedMap);
  }, [refreshDownloadedMap]);

  const computeProgressPct = (prog, total) => {
    if (typeof prog === 'number' && typeof total === 'number' && total > 0) {
      return Math.max(0, Math.min(100, Math.round((prog / total) * 100)));
    }
    if (typeof prog === 'number') {
      return Math.max(0, Math.min(100, Math.round(prog)));
    }
    if (prog && typeof prog.percent === 'number') {
      return Math.max(0, Math.min(100, Math.round(prog.percent)));
    }
    if (prog && prog.total > 0) {
      return Math.max(0, Math.min(100, Math.round(((prog.current || prog.loaded || 0) / prog.total) * 100)));
    }
    return 0;
  };

  const handleDownloadChapter = async (e, chap) => {
    if (e) e.stopPropagation();
    if (!chap || !manga || activeDownloadingId || isBatchDownloading) return;

    const sessionId = downloadSessionRef.current;
    setDownloadErrorMsg(null);
    setActiveDownloadingId(chap.id);
    setActiveDownloadPct(0);

    try {
      const targetManga = {
        ...manga,
        id: manga.id || activeMangaId,
        coverUrl: initialCoverUrl || manga.coverUrl
      };
      const res = await downloadChapterOffline(targetManga, chap, (prog, total) => {
        if (isMountedRef.current && downloadSessionRef.current === sessionId) {
          setActiveDownloadPct(computeProgressPct(prog, total));
        }
      });
      if (isMountedRef.current && downloadSessionRef.current === sessionId) {
        refreshDownloadedMap();
        if (!res?.success) {
          setDownloadErrorMsg(res?.error || `Could not download Chapter ${chap.chapter}.`);
        }
      }
    } catch (err) {
      if (isMountedRef.current && downloadSessionRef.current === sessionId) {
        setDownloadErrorMsg(err?.message || `Failed to download Chapter ${chap.chapter}.`);
      }
    } finally {
      if (isMountedRef.current && downloadSessionRef.current === sessionId) {
        setActiveDownloadingId(null);
        setActiveDownloadPct(0);
      }
    }
  };

  const handleDeleteDownloadedChapter = async (e, chap) => {
    if (e) e.stopPropagation();
    if (!chap?.id) return;
    setDownloadErrorMsg(null);
    try {
      await deleteDownloadedChapter(chap.id);
      if (isMountedRef.current) {
        refreshDownloadedMap();
      }
    } catch (err) {
      if (isMountedRef.current) {
        setDownloadErrorMsg(err?.message || 'Failed to delete offline chapter.');
      }
    }
  };

  useEffect(() => {
    downloadSessionRef.current += 1;
    setActiveMangaId(mangaId);
    setVisibleChapterCount(200);
    setIsExpandedSynopsis(false);
    setDownloadErrorMsg(null);
    setActiveDownloadingId(null);
    setActiveDownloadPct(0);
    setIsBatchDownloading(false);
    setBatchProgressText('');
    if (scrollContainerRef.current) {
      scrollContainerRef.current.scrollTo({ top: 0, behavior: 'instant' });
    }
  }, [mangaId]);

  const handleSelectRecommendation = (rec) => {
    if (!rec || !rec.id || String(rec.id) === String(activeMangaId)) return;
    downloadSessionRef.current += 1;
    initialMangaRef.current = rec;
    setActiveMangaId(rec.id);
    setManga(null);
    setChapters([]);
    setLoading(true);
    setLoadingChapters(true);
    setDownloadErrorMsg(null);
    setActiveDownloadingId(null);
    setActiveDownloadPct(0);
    setIsBatchDownloading(false);
    setBatchProgressText('');
    setShowMigrateModal(false);
    if (scrollContainerRef.current) {
      scrollContainerRef.current.scrollTop = 0;
      scrollContainerRef.current.scrollTo({ top: 0, behavior: 'instant' });
    }
    if (onSelectManga) {
      onSelectManga(rec.id, rec.coverUrl || '', rec);
    }
    loadMangaDataRef.current?.(false, rec.id);
  };

  const openSourceInWebView = (targetUrl, title) => {
    const safeUrl = sanitizeSafeUrl(targetUrl, { allowHttp: true });
    if (!safeUrl || typeof window === 'undefined') return;
    if (window.AndroidBridge && typeof window.AndroidBridge.openWebView === 'function') {
      window.AndroidBridge.openWebView(safeUrl, title || 'Source Browser');
      return;
    }
    window.open(safeUrl, '_blank', 'noopener,noreferrer');
  };

  const handleOpenMigratePicker = async (customQ = null) => {
    const baseTitle = cleanTitle(customQ !== null ? customQ : (manga?.englishTitle || manga?.title || initialMangaRef.current?.title || ''));
    setMigrateQuery(baseTitle);
    setShowMigrateModal(true);
    if (!baseTitle) {
      setMigrateMatches([]);
      return;
    }
    setMigrateLoading(true);
    setMigrateMatches([]);
    try {
      const isNsfwSeries = Boolean(
        manga?.isNsfw ||
        initialMangaRef.current?.isNsfw ||
        manga?.contentWarning === 'CONTENT_WARNING_NSFW' ||
        /^(m18|manga18|manga18fx|toonily|ext):/i.test(String(activeMangaId || ''))
      );
      const streamed = [];
      const seenStream = new Set();
      const onMatchStream = (_srcName, list) => {
        if (!Array.isArray(list) || list.length === 0 || !isMountedRef.current) return;
        let added = false;
        for (const item of list) {
          if (!item || !item.id || item.id === activeMangaId || seenStream.has(item.id)) continue;
          seenStream.add(item.id);
          streamed.push(item);
          added = true;
        }
        if (added) setMigrateMatches([...streamed].slice(0, 80));
      };
      const matches = isNsfwSeries
        ? await searchNsfwSources(baseTitle, onMatchStream)
        : await searchAllInstalledSources(baseTitle, onMatchStream);
      if (isMountedRef.current) {
        const finalMerged = [...streamed];
        for (const m of (matches || [])) {
          if (m && m.id && m.id !== activeMangaId && !seenStream.has(m.id)) {
            seenStream.add(m.id);
            finalMerged.push(m);
          }
        }
        setMigrateMatches(finalMerged.slice(0, 80));
      }
    } catch {
      if (isMountedRef.current) setMigrateMatches([]);
    } finally {
      if (isMountedRef.current) setMigrateLoading(false);
    }
  };

  // Close modal on Escape key press
  useEffect(() => {
    const handleKeyDown = (e) => {
      if (e.key === 'Escape') {
        onClose();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => {
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [onClose]);

  // Fetch manga details and chapters
  const loadMangaData = useCallback((forceRefresh = false, targetId = null) => {
    const currentId = targetId || activeMangaId;
    if (!currentId) return;
    const reqSeq = ++loadSeqRef.current;

    const applyOfflineFallback = (targetSeriesId) => {
      const preview = initialMangaRef.current;
      const aliases = Array.isArray(preview?.aliases) ? preview.aliases : [];
      const offlineMap = getDownloadedChaptersForMangaByAliases(targetSeriesId, aliases) || {};
      const offlineVals = Object.values(offlineMap);
      if (offlineVals.length === 0) return false;
      const sortDir = chapterSortRef.current;
      const firstMeta = offlineVals[0];
      setManga({
        id: targetSeriesId,
        title: firstMeta.mangaTitle || preview?.title || 'Offline Manga',
        englishTitle: firstMeta.mangaTitle || preview?.englishTitle || 'Offline Manga',
        coverUrl: initialCoverUrl || firstMeta.coverUrl || preview?.coverUrl || '',
        sourceName: firstMeta.sourceName || 'Offline',
        status: 'Offline Saved',
        tags: ['Offline'],
        description: 'Viewing offline downloaded chapters stored on this device.'
      });
      const offlineChapters = offlineVals.map((m) => ({
        id: m.chapterId,
        chapter: m.chapterNumber || '1',
        title: m.chapterTitle || '',
        group: m.sourceName || 'Offline Saved',
        publishedAt: m.downloadedAt || null
      })).sort((a, b) => {
        const numA = parseFloat(a.chapter) || 0;
        const numB = parseFloat(b.chapter) || 0;
        return sortDir === 'asc' ? numA - numB : numB - numA;
      });
      setChapters(offlineChapters);
      return true;
    };

    if (forceRefresh) {
      setIsRefreshing(true);
    } else {
      setLoading(true);
      setLoadingChapters(true);
    }

    // Load read chapters from history
    const readList = getReadChaptersForManga(currentId);
    setReadChapterIds(readList);

    fetchMangaDetails(currentId, forceRefresh)
      .then((data) => {
        if (!isMountedRef.current || reqSeq !== loadSeqRef.current) return;
        const preview = (initialMangaRef.current && String(initialMangaRef.current.id || '') === String(currentId))
          ? initialMangaRef.current
          : null;
        if (data) {
          const isGenericTitle = (t) => !t || /^(manga|manga series|extension manga|series)$/i.test(String(t).trim());
          const mergedData = {
            ...(preview || {}),
            ...data,
            id: data.id || currentId,
            title: !isGenericTitle(data.title) ? data.title : (preview?.title || data.title || 'Manga'),
            englishTitle: !isGenericTitle(data.englishTitle) ? data.englishTitle : (preview?.englishTitle || preview?.title || data.title),
            coverUrl: (data.coverUrl && !String(data.coverUrl).startsWith('data:image/svg+xml'))
              ? data.coverUrl
              : (preview?.coverUrl || initialCoverUrl || data.coverUrl),
            sourceName: (data.sourceName && data.sourceName !== 'Extension Source')
              ? data.sourceName
              : (preview?.sourceName || data.sourceName || 'Source'),
            homeUrl: data.homeUrl || preview?.homeUrl || '',
            mangaUrl: data.mangaUrl || preview?.mangaUrl || '',
            isNsfw: Boolean(data.isNsfw || preview?.isNsfw || data.contentWarning === 'CONTENT_WARNING_NSFW' || /^(m18|manga18|manga18fx|toonily|ext):/i.test(String(currentId))),
          };
          setManga(mergedData);
          const sortDir = chapterSortRef.current;
          if (mergedData.chapters && Array.isArray(mergedData.chapters) && mergedData.chapters.length > 0) {
            const uniqueChapters = deduplicateChapters(mergedData.chapters);
            const highestCh = uniqueChapters.reduce((best, ch) => {
              const n = parseFloat(ch.chapter);
              return !isNaN(n) && n > best ? n : best;
            }, -1);
            if (highestCh > 0) {
              syncBookmarkLatestChapter(mergedData.id || currentId, String(highestCh), {
                title: mergedData.title,
                englishTitle: mergedData.englishTitle,
              });
            }
            const sorted = uniqueChapters.sort((a, b) => {
              const numA = parseFloat(a.chapter);
              const numB = parseFloat(b.chapter);
              if (!isNaN(numA) && !isNaN(numB)) {
                if (numA !== numB) {
                  return sortDir === 'asc' ? numA - numB : numB - numA;
                }
              }
              return 0;
            });
            setChapters(sorted);
          } else if (!forceRefresh && !mergedData.cloudflareBlocked && !mergedData.error && (typeof navigator === 'undefined' || navigator.onLine !== false)) {
            // Auto-heal once only when not already explicitly blocked/errored and online
            loadMangaDataRef.current?.(true, currentId);
            return;
          } else {
            const offlineMap = getDownloadedChaptersForManga(currentId) || {};
            const offlineVals = Object.values(offlineMap);
            if (offlineVals.length > 0) {
              const offlineChapters = offlineVals.map((m) => ({
                id: m.chapterId,
                chapter: m.chapterNumber || '1',
                title: m.chapterTitle || '',
                group: m.sourceName || 'Offline Saved',
                publishedAt: m.downloadedAt || null
              })).sort((a, b) => {
                const numA = parseFloat(a.chapter) || 0;
                const numB = parseFloat(b.chapter) || 0;
                return sortDir === 'asc' ? numA - numB : numB - numA;
              });
              setChapters(offlineChapters);
            } else {
              setChapters([]);
            }
          }

          // Fetch suggestions & recommendations (disabled for explicit 18+ sources so SFW catalog never leaks)
          if (!mergedData.isNsfw) {
            setLoadingRecs(true);
            fetchMangaRecommendations(currentId, mergedData.tags || [], 8, { isNsfw: false })
              .then(recs => {
                if (isMountedRef.current && reqSeq === loadSeqRef.current) {
                  setRecommendations(recs || []);
                }
              })
              .catch(() => {
                if (isMountedRef.current && reqSeq === loadSeqRef.current) setRecommendations([]);
              })
              .finally(() => {
                if (isMountedRef.current && reqSeq === loadSeqRef.current) setLoadingRecs(false);
              });
          } else {
            setRecommendations([]);
            setLoadingRecs(false);
          }

          // Fetch latest industry news & release updates for this manga
          setLoadingNews(true);
          fetchMangaNews(mergedData.englishTitle || mergedData.title, 8)
            .then(news => {
              if (isMountedRef.current && reqSeq === loadSeqRef.current) {
                setMangaNews(news || []);
              }
            })
            .catch(() => {
              if (isMountedRef.current && reqSeq === loadSeqRef.current) setMangaNews([]);
            })
            .finally(() => {
              if (isMountedRef.current && reqSeq === loadSeqRef.current) setLoadingNews(false);
            });
        } else {
          applyOfflineFallback(currentId);
        }
      })
      .catch((err) => {
        console.error('loadMangaData error:', err);
        if (isMountedRef.current && reqSeq === loadSeqRef.current) {
          applyOfflineFallback(currentId);
        }
      })
      .finally(() => {
        if (isMountedRef.current && reqSeq === loadSeqRef.current) {
          setLoading(false);
          setLoadingChapters(false);
          setIsRefreshing(false);
        }
      });
  }, [activeMangaId, initialCoverUrl]);

  useEffect(() => {
    loadMangaDataRef.current = loadMangaData;
    loadMangaData(false);
  }, [loadMangaData]);

  useEffect(() => {
    if (typeof window === 'undefined') return undefined;
    const handleWebViewReturned = () => {
      if (activeMangaId) {
        loadMangaData(true, activeMangaId);
      }
    };
    window.addEventListener('kuroneko:webview_returned', handleWebViewReturned);
    return () => window.removeEventListener('kuroneko:webview_returned', handleWebViewReturned);
  }, [activeMangaId, loadMangaData]);

  // Handle sort change
  const toggleSort = () => {
    const newSort = chapterSort === 'asc' ? 'desc' : 'asc';
    chapterSortRef.current = newSort;
    setChapterSort(newSort);
    const sorted = [...chapters].sort((a, b) => {
      const numA = parseFloat(a.chapter);
      const numB = parseFloat(b.chapter);
      if (!isNaN(numA) && !isNaN(numB)) {
        if (numA !== numB) {
          return newSort === 'asc' ? numA - numB : numB - numA;
        }
      }
      return 0;
    });
    setChapters(sorted);
  };

  // Filter chapters based on search query and Downloaded Only toggle
  const downloadedCount = chapters.length > 0
    ? chapters.filter((c) => Boolean(c && downloadedMap[c.id])).length
    : Object.keys(downloadedMap).length;

  const filteredChapters = chapters.filter((c) => {
    if (!c) return false;
    if (downloadedOnly && !downloadedMap[c.id]) return false;
    if (!chapterSearch) return true;
    const q = chapterSearch.toLowerCase().trim();
    return (
      (c.chapter && String(c.chapter).toLowerCase().includes(q)) ||
      (c.title && String(c.title).toLowerCase().includes(q)) ||
      (c.group && String(c.group).toLowerCase().includes(q))
    );
  });

  // Calculate first and latest chapters numerically
  const sortedByNumAsc = [...chapters].sort(
    (a, b) => (parseFloat(a.chapter) || 0) - (parseFloat(b.chapter) || 0)
  );
  const firstChapter = sortedByNumAsc.length > 0 ? sortedByNumAsc[0] : null;
  const latestChapter = sortedByNumAsc.length > 0 ? sortedByNumAsc[sortedByNumAsc.length - 1] : null;

  const nextUnreadToDownload = React.useMemo(() => {
    const lastNum = lastReadChapter ? parseFloat(lastReadChapter) : NaN;
    const unread = sortedByNumAsc.filter((c) => {
      if (!c || downloadedMap[c.id]) return false;
      if (readChapterIds.includes(c.id)) return false;
      if (!isNaN(lastNum)) {
        const chNum = parseFloat(c.chapter);
        if (!isNaN(chNum) && chNum <= lastNum) return false;
      }
      return true;
    });
    if (unread.length > 0) return unread.slice(0, 5);
    return sortedByNumAsc.filter((c) => c && !downloadedMap[c.id]).slice(0, 5);
  }, [sortedByNumAsc, downloadedMap, readChapterIds, lastReadChapter]);

  const handleDownloadNextUnread = async () => {
    if (!manga || activeDownloadingId || isBatchDownloading || nextUnreadToDownload.length === 0) return;
    const sessionId = downloadSessionRef.current;
    setDownloadErrorMsg(null);
    setIsBatchDownloading(true);
    const queue = [...nextUnreadToDownload];
    const targetManga = {
      ...manga,
      id: manga.id || activeMangaId,
      coverUrl: initialCoverUrl || manga.coverUrl
    };
    let failedCount = 0;

    try {
      for (let i = 0; i < queue.length; i++) {
        if (!isMountedRef.current || downloadSessionRef.current !== sessionId) break;
        const chap = queue[i];
        setBatchProgressText(`${i + 1}/${queue.length}`);
        setActiveDownloadingId(chap.id);
        setActiveDownloadPct(0);
        try {
          const res = await downloadChapterOffline(targetManga, chap, (prog, total) => {
            if (isMountedRef.current && downloadSessionRef.current === sessionId) {
              setActiveDownloadPct(computeProgressPct(prog, total));
            }
          });
          if (!res?.success) failedCount++;
        } catch {
          failedCount++;
        }
        if (isMountedRef.current && downloadSessionRef.current === sessionId) {
          refreshDownloadedMap();
        }
      }
      if (failedCount > 0 && isMountedRef.current && downloadSessionRef.current === sessionId) {
        setDownloadErrorMsg(`${failedCount} chapter(s) could not be downloaded offline.`);
      }
    } finally {
      if (isMountedRef.current && downloadSessionRef.current === sessionId) {
        setActiveDownloadingId(null);
        setActiveDownloadPct(0);
        setIsBatchDownloading(false);
        setBatchProgressText('');
        refreshDownloadedMap();
      }
    }
  };

  const resumeChapterObj = lastReadChapter
    ? chapters.find((c) => String(c.chapter) === String(lastReadChapter))
    : null;

  const targetStartChapter = resumeChapterObj || firstChapter;

  const formatDate = (val) => {
    if (!val) return null;
    const d = new Date(val);
    if (!isNaN(d.getTime())) {
      return d.toLocaleDateString(undefined, { year: 'numeric', month: 'short', day: 'numeric' });
    }
    return String(val);
  };

  // When searching, show all matches; otherwise limit to visibleChapterCount
  const displayedChapters = chapterSearch.trim()
    ? filteredChapters
    : filteredChapters.slice(0, visibleChapterCount);

  if (!mangaId) return null;

  return (
    <div 
      className="fixed inset-0 z-50 flex items-center justify-center p-2 sm:p-4 md:p-6 bg-black/85 backdrop-blur-md overflow-y-auto animate-fadeIn"
      onClick={onClose}
    >
      <div 
        className="relative w-full max-w-4xl h-[94vh] max-h-[94vh] sm:h-[88vh] sm:max-h-[88vh] bg-[#0c101d] border border-white/10 rounded-2xl sm:rounded-3xl shadow-2xl flex flex-col overflow-hidden animate-fadeIn"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Pinned Top Navigation Bar */}
        <header className="relative z-30 flex items-center justify-between px-4 sm:px-6 py-3 border-b border-white/[0.08] bg-[#090d18]/95 backdrop-blur-md flex-shrink-0">
          <div className="flex items-center gap-2 text-xs font-medium text-slate-400 select-none">
            <span className="w-2 h-2 rounded-full bg-rose-500" />
            <span>Manga & Manhwa Universe</span>
          </div>

          <button
            type="button"
            aria-label="Close details"
            onClick={onClose}
            className="p-1.5 sm:p-2 rounded-xl bg-white/5 hover:bg-rose-600 text-slate-300 hover:text-white border border-white/10 hover:border-rose-500/40 backdrop-blur-md transition-all shadow-sm cursor-pointer flex items-center gap-1.5 flex-shrink-0"
            title="Close modal (Esc)"
          >
            <X className="w-4 h-4 sm:w-4.5 sm:h-4.5" />
            <span className="text-xs font-medium">Close</span>
          </button>
        </header>

        {/* Unified Scrollable Body */}
        <div 
          ref={scrollContainerRef}
          className="flex-1 min-h-0 overflow-y-auto overscroll-contain scrollbar-thin scrollbar-thumb-slate-700 scrollbar-track-transparent divide-y divide-white/5"
          style={{ WebkitOverflowScrolling: 'touch', touchAction: 'pan-y' }}
        >
          {loading ? (
            <div className="flex flex-col items-center justify-center py-28 gap-3">
              <Loader2 className="w-10 h-10 text-rose-500 animate-spin" />
              <p className="text-sm text-slate-400">Loading series details & chapters...</p>
            </div>
          ) : !manga ? (
            <div className="p-12 text-center text-slate-400">
              <p>Could not load manga information.</p>
              <button 
                onClick={onClose} 
                className="mt-4 px-4 py-2 rounded-xl bg-white/10 text-white text-sm hover:bg-white/20 transition-all"
              >
                Close
              </button>
            </div>
          ) : (
            <>
              {/* Header Banner & Metadata Section */}
              <section className="relative p-5 sm:p-8 bg-gradient-to-b from-slate-900/90 to-[#0c1017]">
                {/* Blurred background cover image */}
                {(() => {
                  const safeBannerBg = sanitizeSafeUrl(initialCoverUrl || manga.coverUrl, { allowSafeImageData: true });
                  return safeBannerBg ? (
                    <div
                      className="absolute inset-0 bg-cover bg-center opacity-20 blur-2xl pointer-events-none"
                      style={{ backgroundImage: `url("${safeBannerBg.replace(/"/g, '%22')}")` }}
                    />
                  ) : null;
                })()}

                <div className="relative z-10 flex flex-col sm:flex-row gap-5 sm:gap-6 items-center sm:items-start text-center sm:text-left">
                  {/* Cover Art */}
                  <div className="w-32 sm:w-44 flex-shrink-0 rounded-2xl overflow-hidden shadow-2xl border border-white/10 aspect-[3/4.2] bg-slate-950 mx-auto sm:mx-0">
                    <img
                      src={getReliableCoverUrl(manga?.title, initialCoverUrl || manga?.coverUrl, {
                        isNsfw: Boolean(manga?.isNsfw || manga?.contentWarning === 'CONTENT_WARNING_NSFW'),
                      })}
                      alt={manga.title}
                      referrerPolicy="no-referrer"
                      className="w-full h-full object-cover"
                      onError={async (e) => {
                        const target = e.target;
                        const title = manga.englishTitle || manga.title;
                        const isNsfwSeries = Boolean(manga.isNsfw || manga.contentWarning === 'CONTENT_WARNING_NSFW');

                        if (target.dataset.fallbackApplied === 'true') {
                          return;
                        }

                        // Step 1: If current src has /api/image-proxy, unwrap and try direct URL
                        const unwrapped = unwrapProxyUrl(target.src);
                        if (unwrapped && unwrapped !== target.src) {
                          target.src = unwrapped;
                          return;
                        }

                        // Step 2: Try initialCoverUrl if different
                        if (initialCoverUrl) {
                          const directInitial = unwrapProxyUrl(initialCoverUrl);
                          if (target.src !== directInitial && !directInitial.includes('nocover')) {
                            target.src = directInitial;
                            return;
                          }
                        }

                        // Step 3: Try verified known cover (SFW catalog only)
                        if (!isNsfwSeries) {
                          const reliable = getReliableCoverUrl(title, null, { isNsfw: false });
                          if (reliable && target.src !== reliable && !reliable.startsWith('data:')) {
                            target.src = reliable;
                            return;
                          }
                        }

                        // Step 4: Try Weserv CDN image proxy for cross-origin loading
                        const raw = unwrapProxyUrl(manga.rawCoverUrl || manga.coverUrl || initialCoverUrl);
                        if (raw && !raw.startsWith('data:')) {
                          const weserv = `https://images.weserv.nl/?url=${encodeURIComponent(raw)}`;
                          if (target.src !== weserv) {
                            target.src = weserv;
                            return;
                          }
                        }

                        // Step 5: Live AniList cover lookup (SFW only so NSFW covers never swap)
                        target.dataset.fallbackApplied = 'true';
                        if (!isNsfwSeries) {
                          try {
                            const live = await fetchLiveCover(title);
                            if (live && live !== target.src) {
                              target.src = live;
                              return;
                            }
                          } catch {}
                        }

                        target.src = getFallbackCover(manga.title, manga.author);
                      }}
                    />
                  </div>

                  {/* Details */}
                  <div className="flex-1 min-w-0">
                    <div className="flex flex-wrap items-center justify-center sm:justify-start gap-1.5 sm:gap-2 mb-2">
                      <span className={`px-2.5 py-0.5 rounded-md text-[11px] font-bold uppercase tracking-wider ${
                        String(manga.status || '').toLowerCase() === 'completed'
                          ? 'bg-emerald-500/20 text-emerald-400 border border-emerald-500/30'
                          : 'bg-rose-500/20 text-rose-400 border border-rose-500/30'
                      }`}>
                        {manga.status}
                      </span>

                      {manga.year && (
                        <span className="px-2 py-0.5 rounded-md text-[11px] text-slate-400 bg-white/5 border border-white/5">
                          {manga.year}
                        </span>
                      )}

                      <span className="px-2 py-0.5 rounded-md text-[11px] text-slate-400 bg-white/5 border border-white/5">
                        {chapters.length} Chapters
                      </span>

                      {(() => {
                        const src = manga.sourceName || (
                          manga.id?.startsWith('kat:') ? 'MangaKatana' :
                          manga.id?.startsWith('toonily:') ? 'Toonily' :
                          manga.id?.startsWith('m18:') ? 'Manga18fx' :
                          manga.id?.startsWith('nh:') || manga.id?.startsWith('nhentai:') ? 'NHentai' :
                          manga.id?.startsWith('ext:') ? 'Extension Source' :
                          manga.id?.startsWith('flame:') ? 'Flame Comics' :
                          manga.id?.startsWith('thunder:') ? 'Thunder Scans' :
                          manga.id?.startsWith('asura:') ? 'Asura Scans' :
                          manga.id?.startsWith('vortex:') ? 'Vortex Scans' :
                          (manga.id?.startsWith('wc:') || /^[0-9a-hjkmnp-tv-z]{26}$/i.test(manga.id || '')) ? 'WeebCentral' :
                          manga.id?.startsWith('md:') ? 'MangaDex' :
                          manga.id?.startsWith('mk:') ? 'MangaKakalot' :
                          manga.id?.startsWith('webtoon:') ? 'Webtoon' : 'MangaPill'
                        );
                        const colorClass = 
                          src === 'Flame Comics' || src === 'Flame' ? 'text-orange-400 bg-orange-500/10 border-orange-500/30' :
                          src === 'Thunder Scans' || src === 'Thunder' ? 'text-yellow-400 bg-yellow-500/10 border-yellow-500/30' :
                          src === 'Asura Scans' || src === 'Asura' ? 'text-violet-400 bg-violet-500/10 border-violet-500/30' :
                          src === 'Vortex Scans' || src === 'Vortex' ? 'text-indigo-400 bg-indigo-500/10 border-indigo-500/30' :
                          src === 'Toonily' ? 'text-pink-400 bg-pink-500/10 border-pink-500/30' :
                          src === 'MangaDex' ? 'text-amber-400 bg-amber-500/10 border-amber-500/30' :
                          src === 'MangaKakalot' ? 'text-sky-400 bg-sky-500/10 border-sky-500/30' :
                          src === 'Webtoon' ? 'text-emerald-400 bg-emerald-500/10 border-emerald-500/30' :
                          src === 'WeebCentral' ? 'text-cyan-400 bg-cyan-500/10 border-cyan-500/30' :
                          'text-rose-400 bg-rose-500/10 border-rose-500/30';
                        return (
                          <span className={`px-2 py-0.5 rounded-md text-[11px] font-bold border ${colorClass}`}>
                            {src}
                          </span>
                        );
                      })()}
                    </div>

                    <h2 className="text-xl sm:text-2xl md:text-3xl font-bold text-white tracking-tight mb-1 font-['Outfit']">
                      {(() => {
                        let displayTitle = cleanTitle(manga.englishTitle || manga.title);
                        if (isMachineId(displayTitle)) {
                          displayTitle = cleanTitle(manga.title);
                        }
                        if (isMachineId(displayTitle)) {
                          const rawId = String(manga.id || activeMangaId || '').replace(/^wc:/i, '').toLowerCase();
                          displayTitle = KNOWN_SERIES_TITLES[rawId] || 'Manga Series';
                        }
                        return displayTitle;
                      })()}
                    </h2>

                    {manga.englishTitle && !isMachineId(manga.title) && manga.englishTitle.toLowerCase() !== manga.title.toLowerCase() && (
                      <div className="flex items-center justify-center sm:justify-start gap-2 mb-2">
                        <span className="px-1.5 py-0.5 rounded text-[10px] font-mono uppercase bg-white/10 text-zinc-300 border border-white/5 font-semibold">
                          Original Title
                        </span>
                        <span className="text-xs sm:text-sm text-zinc-300 font-medium truncate max-w-xs">
                          {cleanTitle(manga.title)}
                        </span>
                      </div>
                    )}

                    {(() => {
                      let authorText = decodeHtml(manga.author || '');
                      if (!authorText || authorText === 'Manga' || authorText === 'Author' || authorText.toLowerCase() === 'unknown author') {
                        authorText = 'Top Artist';
                      }
                      return (
                        <p className="text-xs sm:text-sm text-slate-400 mb-3 flex items-center justify-center sm:justify-start gap-2">
                          <span className="text-slate-300 font-medium">By {authorText}</span>
                        </p>
                      );
                    })()}

                    {/* Tags */}
                    <div className="flex flex-wrap justify-center sm:justify-start gap-1.5 mb-3">
                      {(manga.tags || []).map((t, i) => (
                        <span key={i} className="text-[11px] text-slate-300 bg-white/5 border border-white/5 px-2 py-0.5 rounded-md">
                          {t}
                        </span>
                      ))}
                    </div>

                    {/* Multi-Source Stream Switcher */}
                    {manga.availableSources && manga.availableSources.length > 1 && (
                      <div className="flex items-center justify-center sm:justify-start gap-1.5 flex-wrap mb-3.5 p-2 rounded-xl bg-slate-950/80 border border-cyan-500/25">
                        <span className="text-[10px] font-mono font-bold uppercase text-cyan-400 flex items-center gap-1 mr-1">
                          <Radio className="w-3 h-3 text-cyan-400 animate-pulse" /> Source Stream:
                        </span>
                        {manga.availableSources.map((src) => {
                          const isSelected = src.id === activeMangaId;
                          return (
                            <button
                              key={src.id}
                              type="button"
                              onClick={() => {
                                if (src.id !== activeMangaId) {
                                  downloadSessionRef.current += 1;
                                  setActiveDownloadingId(null);
                                  setActiveDownloadPct(0);
                                  setIsBatchDownloading(false);
                                  setBatchProgressText('');
                                  setActiveMangaId(src.id);
                                }
                              }}
                              className={`px-2.5 py-1 rounded-lg text-xs font-semibold font-mono transition-all flex items-center gap-1.5 cursor-pointer ${
                                isSelected
                                  ? 'btn-holo text-white shadow-md shadow-cyan-500/30 ring-1 ring-white/30'
                                  : 'bg-white/5 hover:bg-white/10 text-slate-300 border border-white/10 hover:border-cyan-500/30'
                              }`}
                              title={`Switch to ${src.sourceName} chapter feed`}
                            >
                              <span>{src.sourceName}</span>
                              {src.totalChapters ? (
                                <span className="text-[10px] opacity-80">({src.totalChapters} Ch)</span>
                              ) : null}
                            </button>
                          );
                        })}
                      </div>
                    )}

                    {/* Action Buttons: Read Now, Read Latest & Bookmark status selector */}
                    <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2.5 sm:gap-3 w-full sm:w-auto">
                      {targetStartChapter && (
                        <button
                          onClick={() => {
                            onClose();
                            onOpenReader(
                              manga.id,
                              targetStartChapter.id,
                              targetStartChapter.chapter,
                              manga.title,
                              initialCoverUrl || manga.coverUrl,
                              manga.englishTitle || null
                            );
                          }}
                          className="w-full sm:w-auto px-5 sm:px-6 py-2.5 rounded-xl text-xs sm:text-sm font-bold text-white btn-holo shadow-lg transition-all flex items-center justify-center gap-2 cursor-pointer"
                        >
                          <Play className="w-4 h-4 fill-white" />
                          <span>
                            {resumeChapterObj ? `Resume Ch. ${resumeChapterObj.chapter} [▶]` : `Start Ch. ${targetStartChapter.chapter} [▶]`}
                          </span>
                        </button>
                      )}

                      {latestChapter && (!targetStartChapter || String(latestChapter.id) !== String(targetStartChapter.id)) && (
                        <button
                          onClick={() => {
                            onClose();
                            onOpenReader(
                              manga.id,
                              latestChapter.id,
                              latestChapter.chapter,
                              manga.title,
                              initialCoverUrl || manga.coverUrl,
                              manga.englishTitle || null
                            );
                          }}
                          className="w-full sm:w-auto px-5 sm:px-6 py-2.5 rounded-xl text-xs sm:text-sm font-bold text-white bg-gradient-to-r from-amber-500 to-orange-500 hover:from-amber-400 hover:to-orange-400 shadow-lg shadow-amber-500/30 transition-all flex items-center justify-center gap-2 border border-amber-400/30 cursor-pointer"
                        >
                          <Sparkles className="w-4 h-4 fill-white text-white" />
                          <span>Read Latest (Ch. {latestChapter.chapter})</span>
                        </button>
                      )}

                      {/* Bookmark Status Selector */}
                      <div className="relative inline-flex items-center w-full sm:w-auto">
                        <select
                          value={isBookmarked ? (bookmarkStatus || 'reading') : 'none'}
                          onChange={(e) => {
                            const val = e.target.value;
                            if (val === 'none') {
                              onRemoveBookmark(manga.id);
                            } else {
                              onSetBookmark(manga.id, { ...manga, coverUrl: initialCoverUrl || manga.coverUrl }, val);
                            }
                          }}
                          className="w-full sm:w-auto appearance-none bg-slate-900 border border-white/10 text-slate-200 text-xs sm:text-sm font-semibold pl-8 pr-8 py-2.5 rounded-xl hover:border-rose-500/40 focus:outline-none focus:border-rose-500 cursor-pointer transition-all"
                        >
                          <option value="none">Not in Library</option>
                          <option value="reading">📖 Reading</option>
                          <option value="plan_to_read">📋 Plan to Read</option>
                          <option value="completed">✅ Completed</option>
                          <option value="on_hold">⏸️ On Hold</option>
                          <option value="favorite">⭐ Favorite</option>
                        </select>
                        <Bookmark className={`w-4 h-4 absolute left-2.5 pointer-events-none ${
                          isBookmarked ? 'text-rose-400 fill-rose-400' : 'text-slate-400'
                        }`} />
                      </div>

                      <button
                        type="button"
                        onClick={() => handleOpenMigratePicker()}
                        className="w-full sm:w-auto px-4 py-2.5 rounded-xl bg-slate-900 hover:bg-slate-800 text-cyan-300 border border-cyan-500/30 hover:border-cyan-400/60 text-xs sm:text-sm font-semibold inline-flex items-center justify-center gap-1.5 transition-all cursor-pointer"
                        title="Search this title across all enabled sources"
                      >
                        <ArrowRightLeft className="w-4 h-4 text-cyan-400" />
                        <span>Switch Source</span>
                      </button>
                    </div>
                  </div>
                </div>

                {/* External Directory Hubs (awesome-anime-sources) */}
                <div className="mt-4 pt-3 border-t border-cyan-500/20 flex flex-wrap items-center gap-2 text-[11px] font-mono">
                  <span className="text-cyan-400 font-bold flex items-center gap-1">
                    <Compass className="w-3.5 h-3.5 text-cyan-400" />
                    <span>SOURCES_INDEX:</span>
                  </span>
                  <a
                    href={`https://www.mangaupdates.com/series.html?search=${encodeURIComponent(cleanTitle(manga.englishTitle || manga.title))}`}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="px-2.5 py-1 rounded-lg bg-slate-900/90 hover:bg-slate-800 text-slate-300 hover:text-cyan-300 border border-white/10 hover:border-cyan-500/40 transition-all flex items-center gap-1.5 cursor-pointer shadow-sm"
                    title="View on MangaUpdates / Baka-Updates"
                  >
                    <span>MangaUpdates</span>
                    <ExternalLink className="w-3 h-3 opacity-70" />
                  </a>
                  <a
                    href={`https://mangadex.org/search?q=${encodeURIComponent(cleanTitle(manga.englishTitle || manga.title))}`}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="px-2.5 py-1 rounded-lg bg-slate-900/90 hover:bg-slate-800 text-slate-300 hover:text-cyan-300 border border-white/10 hover:border-cyan-500/40 transition-all flex items-center gap-1.5 cursor-pointer shadow-sm"
                    title="Search on MangaDex"
                  >
                    <span>MangaDex</span>
                    <ExternalLink className="w-3 h-3 opacity-70" />
                  </a>
                  <a
                    href={`https://anilist.co/search/manga?search=${encodeURIComponent(cleanTitle(manga.englishTitle || manga.title))}`}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="px-2.5 py-1 rounded-lg bg-slate-900/90 hover:bg-slate-800 text-slate-300 hover:text-cyan-300 border border-white/10 hover:border-cyan-500/40 transition-all flex items-center gap-1.5 cursor-pointer shadow-sm"
                    title="Track on AniList"
                  >
                    <span>AniList</span>
                    <ExternalLink className="w-3 h-3 opacity-70" />
                  </a>
                  <a
                    href={`https://myanimelist.net/manga.php?q=${encodeURIComponent(cleanTitle(manga.englishTitle || manga.title))}`}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="px-2.5 py-1 rounded-lg bg-slate-900/90 hover:bg-slate-800 text-slate-300 hover:text-cyan-300 border border-white/10 hover:border-cyan-500/40 transition-all flex items-center gap-1.5 cursor-pointer shadow-sm"
                    title="View on MyAnimeList"
                  >
                    <span>MyAnimeList</span>
                    <ExternalLink className="w-3 h-3 opacity-70" />
                  </a>
                </div>

                {/* Synopsis (Naturally flow without inner scroll trap) */}
                {manga.description && (
                  <div className="mt-5 sm:mt-6 pt-3 sm:pt-4 border-t border-white/5 text-xs sm:text-sm text-slate-300 leading-relaxed pr-1">
                    <p className="whitespace-pre-line">
                      {(() => {
                        let desc = manga.description;
                        if (desc.includes('being indexed') || desc.includes('being refreshed')) {
                          desc = `${cleanTitle(manga.englishTitle || manga.title)} chapters, synopsis, and latest updates are ready to read. Browse all available chapters below or select Read Latest to jump right into the story.`;
                        }
                        return isExpandedSynopsis || desc.length <= 360
                          ? desc
                          : `${desc.slice(0, 360)}...`;
                      })()}
                    </p>
                    {manga.description.length > 360 && (
                      <button
                        type="button"
                        onClick={() => setIsExpandedSynopsis(!isExpandedSynopsis)}
                        className="mt-1.5 text-xs text-cyan-400 hover:text-cyan-300 font-semibold font-mono flex items-center gap-1 cursor-pointer transition-colors"
                      >
                        {isExpandedSynopsis ? (
                          <>
                            <span>Show Less</span>
                            <ChevronUp className="w-3.5 h-3.5" />
                          </>
                        ) : (
                          <>
                            <span>Read Full Synopsis</span>
                            <ChevronDown className="w-3.5 h-3.5" />
                          </>
                        )}
                      </button>
                    )}
                  </div>
                )}
              </section>

              {/* Tabs: Chapters vs Latest News & Updates */}
              <div className="flex items-center gap-2 border-b border-white/10 px-4 sm:px-8 bg-[#080a0f] pt-4 font-mono">
                <button
                  type="button"
                  onClick={() => setModalTab('chapters')}
                  className={`pb-3 px-4 text-xs sm:text-sm font-bold flex items-center gap-2 border-b-2 transition-all cursor-pointer ${
                    modalTab === 'chapters'
                      ? 'border-cyan-400 text-cyan-300'
                      : 'border-transparent text-slate-400 hover:text-slate-200'
                  }`}
                >
                  <Layers className="w-4 h-4" />
                  <span>CHAPTERS ({filteredChapters.length})</span>
                </button>

                <button
                  type="button"
                  onClick={() => setModalTab('news')}
                  className={`pb-3 px-4 text-xs sm:text-sm font-bold flex items-center gap-2 border-b-2 transition-all cursor-pointer ${
                    modalTab === 'news'
                      ? 'border-amber-400 text-amber-300'
                      : 'border-transparent text-slate-400 hover:text-slate-200'
                  }`}
                >
                  <Newspaper className="w-4 h-4" />
                  <span>LATEST_NEWS ({mangaNews.length})</span>
                  {mangaNews.length > 0 && (
                    <span className="w-2 h-2 rounded-full bg-amber-400 animate-pulse" />
                  )}
                </button>
              </div>

              {/* Chapters Section */}
              {modalTab === 'chapters' && (
              <section className="p-4 sm:p-6 sm:px-8 bg-[#080a0f] space-y-4">
                <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3">
                  <div className="flex items-center gap-2 flex-wrap">
                    <h3 className="text-base font-bold text-white flex items-center gap-2 font-['Outfit']">
                      <Layers className="w-4 h-4 text-rose-500" />
                      <span>Chapters</span>
                      <span className="text-xs text-slate-400 font-normal">
                        ({filteredChapters.length} available)
                      </span>
                    </h3>

                    {latestChapter && (
                      <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[10px] font-bold bg-amber-500/10 text-amber-400 border border-amber-500/30">
                        <span className="w-1.5 h-1.5 rounded-full bg-amber-400 animate-pulse"></span>
                        Latest: Ch. {latestChapter.chapter}
                      </span>
                    )}

                    <button
                      onClick={() => loadMangaData(true)}
                      disabled={isRefreshing}
                      className="p-1.5 px-2.5 rounded-lg bg-white/5 hover:bg-white/10 text-slate-400 hover:text-white border border-white/5 text-xs flex items-center gap-1.5 transition-all disabled:opacity-50 ml-1 cursor-pointer"
                      title="Check for newest chapters directly from source"
                    >
                      <RefreshCw className={`w-3.5 h-3.5 ${isRefreshing ? 'animate-spin text-rose-400' : ''}`} />
                      <span className="text-[11px] font-semibold">{isRefreshing ? 'Updating...' : 'Check Updates'}</span>
                    </button>

                    <button
                      type="button"
                      onClick={handleDownloadNextUnread}
                      disabled={Boolean(activeDownloadingId) || isBatchDownloading || nextUnreadToDownload.length === 0}
                      className="p-1.5 px-2.5 rounded-lg bg-cyan-500/15 hover:bg-cyan-500/25 text-cyan-300 hover:text-white border border-cyan-500/30 text-xs flex items-center gap-1.5 transition-all disabled:opacity-45 cursor-pointer"
                      title="Download the next 5 unread chapters for offline reading"
                    >
                      {isBatchDownloading ? (
                        <Loader2 className="w-3.5 h-3.5 animate-spin text-cyan-300" />
                      ) : (
                        <Download className="w-3.5 h-3.5 text-cyan-400" />
                      )}
                      <span className="text-[11px] font-semibold">
                        {isBatchDownloading
                          ? `Downloading (${batchProgressText})...`
                          : 'Download Next 5 Unread'}
                      </span>
                    </button>

                    <button
                      type="button"
                      onClick={() => setDownloadedOnly((prev) => !prev)}
                      className={`p-1.5 px-2.5 rounded-lg border text-xs flex items-center gap-1.5 transition-all cursor-pointer ${
                        downloadedOnly
                          ? 'bg-emerald-500/20 border-emerald-500/40 text-emerald-300 font-bold shadow-sm'
                          : 'bg-slate-900 border-white/10 text-slate-300 hover:text-white hover:bg-slate-800'
                      }`}
                      title="Filter list to downloaded offline chapters only"
                    >
                      <HardDrive className={`w-3.5 h-3.5 ${downloadedOnly ? 'text-emerald-400' : 'text-slate-400'}`} />
                      <span className="text-[11px] font-semibold">Downloaded Only ({downloadedCount})</span>
                    </button>
                  </div>

                  <div className="flex items-center gap-2 w-full sm:w-auto">
                    {/* Chapter Search Filter */}
                    <div className="relative flex-1 sm:w-48">
                      <Search className="w-3.5 h-3.5 text-slate-500 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                      <input
                        type="text"
                        placeholder="Find chapter..."
                        value={chapterSearch}
                        onChange={(e) => setChapterSearch(e.target.value)}
                        className="w-full bg-slate-900 border border-white/10 rounded-lg pl-8 pr-3 py-1.5 text-xs text-slate-200 placeholder:text-slate-500 focus:outline-none focus:border-cyan-500 transition-all"
                      />
                    </div>

                    {/* Sort Order Toggle */}
                    <button
                      onClick={toggleSort}
                      className="p-1.5 px-2.5 rounded-lg bg-slate-900 border border-white/10 text-xs font-medium text-slate-300 hover:text-white hover:bg-slate-800 flex items-center gap-1 transition-all cursor-pointer flex-shrink-0"
                      title={`Sort: ${chapterSort === 'asc' ? 'Ascending' : 'Descending'}`}
                    >
                      <ArrowUpDown className="w-3.5 h-3.5" />
                      <span>{chapterSort === 'asc' ? 'Oldest' : 'Newest'}</span>
                    </button>
                  </div>
                </div>

                {downloadErrorMsg && (
                  <div className="px-3 py-2 rounded-xl bg-rose-500/15 border border-rose-500/30 text-rose-300 text-xs flex items-center justify-between gap-2">
                    <span>{downloadErrorMsg}</span>
                    <button
                      type="button"
                      onClick={() => setDownloadErrorMsg(null)}
                      className="text-rose-200 hover:text-white cursor-pointer"
                      aria-label="Dismiss download error"
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  </div>
                )}

                {/* Chapter Cards List (Natural flow, no nested scroll trap) */}
                <div className="space-y-1.5 rounded-2xl border border-white/10 bg-slate-950/60 p-2 sm:p-3">
                  {loadingChapters ? (
                    <div className="py-12 flex flex-col items-center justify-center gap-2 text-slate-500">
                      <Loader2 className="w-6 h-6 animate-spin text-rose-500" />
                      <span className="text-xs">Fetching English chapters...</span>
                    </div>
                  ) : filteredChapters.length === 0 ? (
                    <div className="py-10 px-4 text-center space-y-3">
                      <div className={`inline-flex p-3 rounded-2xl border ${
                        manga.cloudflareBlocked
                          ? 'bg-amber-500/15 border-amber-500/40 text-amber-400'
                          : 'bg-cyan-500/10 border-cyan-500/30 text-cyan-400'
                      }`}>
                        {manga.cloudflareBlocked ? (
                          <ShieldAlert className="w-6 h-6 text-amber-400" />
                        ) : (
                          <Layers className="w-6 h-6 animate-pulse" />
                        )}
                      </div>
                      <p className="text-sm font-semibold text-white">
                        {downloadedOnly
                          ? 'No downloaded chapters for this series yet'
                          : chapterSearch
                            ? `No chapters matching "${chapterSearch}"`
                            : manga.cloudflareBlocked
                              ? `${manga.sourceName || 'Source'} requested Cloudflare verification`
                              : `No chapters loaded from ${manga.sourceName || 'selected source'}`}
                      </p>
                      <p className="text-xs text-slate-400 max-w-md mx-auto leading-relaxed">
                        {downloadedOnly
                          ? 'Turn off "Downloaded Only" or tap the download button on any chapter to save it offline.'
                          : chapterSearch
                            ? 'Try a different chapter number or query.'
                            : (manga.error || `KuroNeko respects your selected source (${manga.sourceName || 'Source'}) and will not substitute a different manga or source automatically.`)}
                      </p>
                      {downloadedOnly ? (
                        <button
                          type="button"
                          onClick={() => setDownloadedOnly(false)}
                          className="px-4 py-2 rounded-xl text-xs font-bold bg-emerald-600 hover:bg-emerald-500 text-white shadow-md inline-flex items-center gap-2 cursor-pointer"
                        >
                          <span>Show All Chapters</span>
                        </button>
                      ) : (
                        <div className="flex flex-wrap items-center justify-center gap-2 pt-1">
                          {(manga.mangaUrl || manga.homeUrl) && (
                            <button
                              type="button"
                              onClick={() => openSourceInWebView(manga.mangaUrl || manga.homeUrl, manga.sourceName || manga.title)}
                              className="px-4 py-2 rounded-xl text-xs font-bold bg-amber-500/20 hover:bg-amber-500/30 text-amber-300 border border-amber-500/40 shadow-md inline-flex items-center gap-2 cursor-pointer"
                            >
                              <Globe className="w-3.5 h-3.5" />
                              <span>{manga.cloudflareBlocked ? 'Verify in WebView' : 'Open in WebView'}</span>
                            </button>
                          )}

                          <button
                            type="button"
                            onClick={() => {
                              setChapterSearch('');
                              loadMangaData(true);
                            }}
                            disabled={isRefreshing}
                            className="px-4 py-2 rounded-xl text-xs font-bold btn-holo text-white shadow-md inline-flex items-center gap-2 cursor-pointer disabled:opacity-50"
                          >
                            <RefreshCw className={`w-3.5 h-3.5 ${isRefreshing ? 'animate-spin' : ''}`} />
                            <span>{isRefreshing ? 'Checking Source...' : `Retry ${manga.sourceName || 'Source'}`}</span>
                          </button>

                          <button
                            type="button"
                            onClick={() => handleOpenMigratePicker()}
                            className="px-4 py-2 rounded-xl text-xs font-bold bg-white/5 hover:bg-white/10 text-slate-200 border border-white/15 inline-flex items-center gap-2 cursor-pointer"
                          >
                            <ArrowRightLeft className="w-3.5 h-3.5 text-cyan-400" />
                            <span>Search Another Source</span>
                          </button>
                        </div>
                      )}
                    </div>
                  ) : (
                    <>
                      {displayedChapters.map((chap) => {
                        const isRead = readChapterIds.includes(chap.id);
                        const isCurrentLastRead = String(chap.chapter) === String(lastReadChapter);
                        const isLatest = latestChapter && String(chap.chapter) === String(latestChapter.chapter);
                        const isDownloaded = Boolean(downloadedMap[chap.id]);
                        const isDownloadingThis = activeDownloadingId === chap.id;

                        return (
                          <div
                            key={chap.id}
                            onClick={() => {
                              onClose();
                              onOpenReader(
                                manga.id,
                                chap.id,
                                chap.chapter,
                                manga.title,
                                initialCoverUrl || manga.coverUrl,
                                manga.englishTitle || null
                              );
                            }}
                            className={`flex items-center justify-between p-3 rounded-xl border transition-all cursor-pointer group ${
                              isCurrentLastRead
                                ? 'bg-rose-500/10 border-rose-500/40 text-white'
                                : isLatest
                                ? 'bg-amber-500/10 border-amber-500/40 hover:border-amber-500/60 text-slate-200 hover:bg-amber-500/15'
                                : isRead
                                ? 'bg-slate-900/40 border-white/5 text-slate-400 hover:bg-slate-900 hover:text-slate-200'
                                : 'bg-slate-900/80 border-white/5 hover:border-white/20 text-slate-200 hover:bg-slate-850'
                            }`}
                          >
                            <div className="flex items-center gap-3 min-w-0">
                              <div className={`w-7 h-7 rounded-lg flex items-center justify-center flex-shrink-0 text-xs font-bold ${
                                isCurrentLastRead
                                  ? 'bg-rose-500 text-white'
                                  : isLatest
                                  ? 'bg-amber-500 text-slate-950 font-black'
                                  : isRead
                                  ? 'bg-emerald-500/20 text-emerald-400 border border-emerald-500/30'
                                  : 'bg-white/5 text-slate-400 group-hover:text-white'
                              }`}>
                                {isRead ? <Check className="w-4 h-4" /> : chap.chapter}
                              </div>

                              <div className="min-w-0">
                                <div className="flex items-center gap-2 flex-wrap">
                                  <span className={`font-semibold text-sm transition-colors ${
                                    isLatest ? 'text-amber-300 group-hover:text-amber-200 font-bold' : 'group-hover:text-rose-400'
                                  }`}>
                                    Chapter {chap.chapter}
                                  </span>

                                  {isLatest && (
                                    <span className="px-1.5 py-0.5 rounded text-[9px] font-black uppercase tracking-wider bg-amber-500/20 text-amber-300 border border-amber-500/40 animate-pulse">
                                      LATEST
                                    </span>
                                  )}

                                  {!isRedundantChapterTitle(chap.title, chap.chapter) && (
                                    <span className="text-xs text-slate-400 truncate max-w-[200px] sm:max-w-[320px]">
                                      • {chap.title.trim()}
                                    </span>
                                  )}
                                </div>

                                <div className="text-[11px] text-slate-500 flex items-center gap-2 mt-0.5">
                                  {chap.group && <span>{chap.group}</span>}
                                  {chap.publishedAt && (
                                    <span>• {formatDate(chap.publishedAt)}</span>
                                  )}
                                </div>
                              </div>
                            </div>

                            <div className="flex items-center gap-2 flex-shrink-0">
                              {isDownloadingThis ? (
                                <button
                                  type="button"
                                  onClick={(e) => e.stopPropagation()}
                                  className="px-2 py-1 rounded-lg bg-cyan-500/15 border border-cyan-500/30 text-cyan-300 text-[11px] font-mono font-bold flex items-center gap-1"
                                  title="Downloading chapter for offline reading"
                                >
                                  <Loader2 className="w-3.5 h-3.5 animate-spin text-cyan-400" />
                                  <span>{activeDownloadPct}%</span>
                                </button>
                              ) : isDownloaded ? (
                                <div
                                  onClick={(e) => e.stopPropagation()}
                                  className="flex items-center gap-1"
                                >
                                  <span
                                    className="px-2 py-1 rounded-lg bg-emerald-500/15 border border-emerald-500/30 text-emerald-300 text-[11px] font-semibold flex items-center gap-1"
                                    title="Saved offline"
                                  >
                                    <Check className="w-3.5 h-3.5 text-emerald-400" />
                                    <span className="hidden sm:inline">Offline</span>
                                  </span>
                                  <button
                                    type="button"
                                    onClick={(e) => handleDeleteDownloadedChapter(e, chap)}
                                    className="p-1.5 rounded-lg bg-slate-900 hover:bg-rose-500/20 text-slate-400 hover:text-rose-400 border border-white/10 hover:border-rose-500/30 transition-all cursor-pointer"
                                    title={`Delete downloaded Chapter ${chap.chapter}`}
                                    aria-label={`Delete downloaded Chapter ${chap.chapter}`}
                                  >
                                    <Trash2 className="w-3.5 h-3.5" />
                                  </button>
                                </div>
                              ) : (
                                <button
                                  type="button"
                                  onClick={(e) => handleDownloadChapter(e, chap)}
                                  disabled={Boolean(activeDownloadingId) || isBatchDownloading}
                                  className="p-1.5 rounded-lg bg-white/5 hover:bg-cyan-500/20 text-slate-400 hover:text-cyan-300 border border-white/10 hover:border-cyan-500/40 transition-all disabled:opacity-40 cursor-pointer"
                                  title={`Download Chapter ${chap.chapter} for offline reading`}
                                  aria-label={`Download Chapter ${chap.chapter}`}
                                >
                                  <Download className="w-3.5 h-3.5" />
                                </button>
                              )}

                              <span className="opacity-80 group-hover:opacity-100 text-xs font-bold text-rose-400 flex items-center gap-1 transition-opacity">
                                Read
                                <Play className="w-3 h-3 fill-rose-400" />
                              </span>
                            </div>
                          </div>
                        );
                      })}

                      {/* Pagination / Load More Controls for large archives */}
                      {!chapterSearch.trim() && filteredChapters.length > visibleChapterCount && (
                        <div className="pt-3 pb-1 flex flex-wrap items-center justify-center gap-2">
                          <button
                            type="button"
                            onClick={() => setVisibleChapterCount((prev) => prev + 100)}
                            className="px-4 py-2 rounded-xl bg-white/5 hover:bg-white/10 text-cyan-300 border border-cyan-500/30 text-xs font-semibold font-mono transition-all cursor-pointer"
                          >
                            Load More (+100)
                          </button>
                          <button
                            type="button"
                            onClick={() => setVisibleChapterCount(filteredChapters.length)}
                            className="px-4 py-2 rounded-xl btn-holo text-white text-xs font-semibold font-mono transition-all cursor-pointer"
                          >
                            Show All ({filteredChapters.length} Chapters)
                          </button>
                        </div>
                      )}
                    </>
                  )}
                </div>
              </section>
              )}

              {/* Latest News & Updates Tab */}
              {modalTab === 'news' && (
                <section className="p-4 sm:p-6 sm:px-8 bg-[#080a0f] space-y-4">
                  <div className="flex items-center justify-between">
                    <div className="flex items-center gap-2">
                      <Newspaper className="w-4 h-4 text-amber-400" />
                      <h3 className="text-base font-bold text-white font-['Outfit']">
                        Real-Time Manga News & Announcements
                      </h3>
                    </div>
                    <span className="text-xs text-slate-400 font-mono">
                      LIVE_WIRE
                    </span>
                  </div>

                  {loadingNews ? (
                    <div className="py-12 flex flex-col items-center justify-center gap-2 text-slate-400">
                      <Loader2 className="w-6 h-6 animate-spin text-amber-400" />
                      <span className="text-xs">Fetching verified industry news & release schedules...</span>
                    </div>
                  ) : mangaNews.length === 0 ? (
                    <div className="py-12 text-center text-slate-500 text-xs">
                      No recent news or announcements found for this title. Check back shortly for new updates.
                    </div>
                  ) : (
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5">
                      {mangaNews.map((newsItem) => (
                        <a
                          key={newsItem.id}
                          href={/^https?:\/\//i.test(newsItem.link || '') ? newsItem.link : '#'}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="group flex flex-col justify-between p-4 rounded-2xl bg-slate-900/60 hover:bg-slate-900 border border-white/10 hover:border-amber-400/50 transition-all hover:shadow-xl hover:shadow-amber-950/20 cursor-pointer"
                        >
                          <div>
                            <div className="flex items-center justify-between gap-2 mb-2">
                              <span className="px-2 py-0.5 rounded-md text-[10px] font-mono font-bold bg-amber-500/15 text-amber-300 border border-amber-500/30">
                                {newsItem.source}
                              </span>
                              <span className="text-[11px] text-slate-400 font-mono">
                                {newsItem.pubDate}
                              </span>
                            </div>
                            <h4 className="text-sm font-bold text-slate-100 group-hover:text-amber-300 transition-colors line-clamp-2 mb-1.5 leading-snug">
                              {newsItem.title}
                            </h4>
                            {newsItem.snippet && (
                              <p className="text-xs text-slate-400 line-clamp-2 leading-relaxed">
                                {newsItem.snippet}
                              </p>
                            )}
                          </div>
                          <div className="mt-3.5 pt-2.5 border-t border-white/5 flex items-center justify-between text-xs text-slate-400 group-hover:text-amber-300 font-mono">
                            <span className="text-[11px] font-semibold">READ_SOURCE_ARTICLE</span>
                            <ExternalLink className="w-3.5 h-3.5" />
                          </div>
                        </a>
                      ))}
                    </div>
                  )}
                </section>
              )}

              {/* Recommendations / Suggestions Section (never render SFW recommendations under 18+ source series) */}
              {(!manga.isNsfw || recommendations.length > 0) && (
              <section className="p-4 sm:p-6 sm:px-8 bg-[#080a0f] space-y-4 pb-20 sm:pb-24">
                <div className="flex items-center justify-between border-t border-white/5 pt-6">
                  <div className="flex items-center gap-2">
                    <Sparkles className="w-4 h-4 text-rose-400" />
                    <h3 className="font-extrabold text-base text-white font-['Outfit']">
                      You Might Also Like
                    </h3>
                  </div>
                  <span className="text-[11px] text-slate-500 font-medium">Smart Suggestions</span>
                </div>

                {loadingRecs ? (
                  <div className="flex items-center justify-center py-6 gap-2 text-xs text-slate-400">
                    <Loader2 className="w-4 h-4 text-rose-500 animate-spin" />
                    <span>Loading recommendations...</span>
                  </div>
                ) : recommendations.length > 0 ? (
                  <div className="grid grid-cols-2 xs:grid-cols-3 sm:grid-cols-4 md:grid-cols-6 gap-3">
                    {recommendations.slice(0, 6).map((rec) => (
                      <div
                        key={rec.id}
                        onClick={() => handleSelectRecommendation(rec)}
                        className="group cursor-pointer flex flex-col space-y-2 p-2.5 rounded-2xl bg-slate-900/70 hover:bg-slate-850 border border-white/10 hover:border-cyan-400/50 hover:shadow-xl hover:shadow-cyan-950/40 transition-all duration-300 hover:-translate-y-1 select-none"
                        title={`Open ${rec.englishTitle || rec.title}`}
                      >
                        <div className="relative aspect-[3/4] rounded-xl overflow-hidden bg-slate-950 border border-white/5 shadow-md">
                          <img
                            src={getReliableCoverUrl(rec.title, rec.coverUrl, { isNsfw: Boolean(rec.isNsfw) })}
                            alt={rec.title}
                            loading="lazy"
                            referrerPolicy="no-referrer"
                            className="w-full h-full object-cover group-hover:scale-110 transition-transform duration-500 ease-out"
                            onError={async (e) => {
                              const target = e.target;
                              const title = rec.englishTitle || rec.title;
                              if (target.dataset.fallbackApplied === 'true') return;
                              if (!rec.isNsfw) {
                                const reliable = getReliableCoverUrl(title, null, { isNsfw: false });
                                if (reliable && target.src !== reliable && !reliable.startsWith('data:')) {
                                  target.src = reliable;
                                  return;
                                }
                              }
                              target.dataset.fallbackApplied = 'true';
                              if (!rec.isNsfw) {
                                try {
                                  const live = await fetchLiveCover(title);
                                  if (live && live !== target.src) {
                                    target.src = live;
                                    return;
                                  }
                                } catch {}
                              }
                              target.src = getFallbackCover(rec.title);
                            }}
                          />
                          <div className="absolute inset-0 bg-gradient-to-t from-[#060810] via-transparent to-transparent opacity-70 group-hover:opacity-40 transition-opacity" />
                          <span className="absolute bottom-1.5 left-1.5 text-[9px] px-1.5 py-0.5 rounded-md bg-black/85 backdrop-blur-md text-cyan-300 font-mono font-bold border border-cyan-500/30">
                            {rec.sourceName || 'Manga'}
                          </span>
                          <div className="absolute inset-0 flex items-center justify-center opacity-0 group-hover:opacity-100 transition-opacity duration-200 pointer-events-none">
                            <span className="px-2.5 py-1 rounded-lg bg-rose-600 text-white font-mono text-[10px] font-bold shadow-xl shadow-rose-600/50 scale-90 group-hover:scale-100 transition-transform flex items-center gap-1">
                              OPEN [▶]
                            </span>
                          </div>
                        </div>
                        <h4 className="text-xs font-bold text-slate-200 group-hover:text-cyan-300 transition-colors line-clamp-2">
                          {rec.englishTitle || rec.title}
                        </h4>
                      </div>
                    ))}
                  </div>
                ) : null}
              </section>
              )}
            </>
          )}
        </div>

        {/* Manual Source Search / Migration Drawer (User Always Chooses Exact Match) */}
        {showMigrateModal && (
          <div className="fixed inset-0 z-[70] flex items-center justify-center p-4 bg-black/80 backdrop-blur-md">
            <div className="w-full max-w-2xl max-h-[84vh] bg-[#0c101d] border border-white/15 rounded-2xl shadow-2xl flex flex-col overflow-hidden">
              <div className="px-4 py-3 border-b border-white/10 flex items-center justify-between gap-2 bg-slate-900/90">
                <div className="flex items-center gap-2 text-sm font-bold text-white font-['Outfit']">
                  <ArrowRightLeft className="w-4 h-4 text-cyan-400" />
                  <span>Search Across Enabled Sources</span>
                </div>
                <button
                  type="button"
                  onClick={() => setShowMigrateModal(false)}
                  className="p-1.5 rounded-lg bg-white/5 hover:bg-rose-600 text-slate-300 hover:text-white cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  handleOpenMigratePicker(migrateQuery);
                }}
                className="p-3 border-b border-white/10 flex items-center gap-2 bg-slate-950/70"
              >
                <input
                  type="text"
                  value={migrateQuery}
                  onChange={(e) => setMigrateQuery(e.target.value)}
                  placeholder="Title to search across your enabled sources..."
                  className="flex-1 bg-slate-900 border border-white/10 rounded-xl px-3 py-2 text-xs text-white focus:outline-none focus:border-cyan-400"
                />
                <button
                  type="submit"
                  className="px-4 py-2 rounded-xl bg-cyan-600 hover:bg-cyan-500 text-white text-xs font-bold cursor-pointer"
                >
                  Search
                </button>
              </form>
              <div className="flex-1 overflow-y-auto p-3 space-y-2">
                {migrateLoading ? (
                  <div className="py-12 flex flex-col items-center gap-2 text-slate-400 text-xs">
                    <Loader2 className="w-6 h-6 animate-spin text-cyan-400" />
                    <span>Searching your enabled sources...</span>
                  </div>
                ) : migrateMatches.length === 0 ? (
                  <div className="py-10 text-center text-xs text-slate-400">
                    No matching titles found across your enabled sources. Enable more sources in the Sources tab and try again.
                  </div>
                ) : (
                  migrateMatches.map((cand, idx) => (
                    <button
                      key={`${cand.sourceName || 'src'}_${cand.id}_${idx}`}
                      type="button"
                      onClick={() => {
                        setShowMigrateModal(false);
                        handleSelectRecommendation(cand);
                      }}
                      className="w-full p-2.5 rounded-xl bg-slate-900/70 hover:bg-slate-800 border border-white/10 hover:border-cyan-400/50 flex items-center gap-3 text-left transition-all cursor-pointer"
                    >
                      <img
                        src={getReliableCoverUrl(cand.title, cand.coverUrl, { isNsfw: Boolean(cand.isNsfw) })}
                        alt={cand.title}
                        className="w-11 h-16 rounded-lg object-cover bg-slate-950 flex-shrink-0"
                        referrerPolicy="no-referrer"
                      />
                      <div className="flex-1 min-w-0">
                        <div className="text-xs font-bold text-white truncate">{cand.englishTitle || cand.title}</div>
                        <div className="text-[11px] font-mono text-cyan-300 mt-0.5">{cand.sourceName || 'Source'}</div>
                      </div>
                      <span className="px-2.5 py-1 rounded-lg bg-cyan-500/15 text-cyan-300 border border-cyan-500/30 text-[10px] font-bold flex-shrink-0">
                        Switch
                      </span>
                    </button>
                  ))
                )}
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
