import React, { useState, useEffect, useMemo, useCallback, useRef, lazy, Suspense } from 'react';
import Navbar from './components/Navbar';
import ContinueReadingBanner from './components/ContinueReadingBanner';
import HeroCarousel from './components/HeroCarousel';
import MangaCard from './components/MangaCard';
import CommandPalette from './components/CommandPalette';

// Code-split heavy views and modals for optimal Core Web Vitals (LCP/FID) and minimal initial bundle size
const MangaDetailModal = lazy(() => import('./components/MangaDetailModal'));
const MangaReader = lazy(() => import('./components/MangaReader'));
const LibraryView = lazy(() => import('./components/LibraryView'));
const HistoryView = lazy(() => import('./components/HistoryView'));
const BackupModal = lazy(() => import('./components/BackupModal'));
const ExtensionsView = lazy(() => import('./components/ExtensionsView'));
const UpdatesView = lazy(() => import('./components/UpdatesView'));
const MoreView = lazy(() => import('./components/MoreView'));
const ResponsiveHeroBanner = lazy(() => import('./components/ui/responsive-hero-banner'));
import { getInstalledExtensions, isNsfwAllowed, setNsfwAllowed, fetchToonilySourceManga } from './services/extensionManager';
import logoImg from './assets/logo.png';

import { 
  fetchPopularManga, 
  searchManga,
  fetchMangaNews,
  getFallbackCover
} from './services/mangaApi';

import { 
  getBookmarks, 
  setBookmark, 
  removeBookmark, 
  getBookmarkStatus,
  isBookmarked as checkIsBookmarked,
  getLastRead, 
  getHistory,
  removeFromHistory,
  getUpdates,
  getUpdateSettings,
  importData,
  decodeDataFromUrl
} from './services/storage';
import { sanitizeSafeUrl } from '../server/htmlUtils.js';
import { checkAllLibraryUpdates } from './services/updateService';

import { 
  BookOpen, 
  Flame, 
  Sparkles, 
  Star, 
  Loader2,
  Filter,
  Play,
  Bookmark,
  History,
  Radio,
  Bell,
  X,
  SlidersHorizontal,
  Search,
  Newspaper,
  ExternalLink,
  Layers,
  ShieldAlert
} from 'lucide-react';

const GENRES = [
  'All',
  'Action',
  'Adventure',
  'Comedy',
  'Drama',
  'Fantasy',
  'Horror',
  'Mystery',
  'Romance',
  'Sci-Fi',
  'Slice of Life',
  'Supernatural',
];

const SOURCES = [
  { id: 'All', label: 'All Sources', badge: 'Multi-Feed' },
  { id: 'WeebCentral', label: 'WeebCentral', badge: '15k+ Ch.1' },
  { id: 'MangaKatana', label: 'MangaKatana', badge: '30k+ HQ' },
  { id: 'Flame', label: 'Flame Comics', badge: 'Weekly Action' },
  { id: 'Thunder', label: 'Thunder Scans', badge: 'New Releases' },
  { id: 'MangaDex', label: 'MangaDex', badge: 'Official/Scans' },
  { id: 'Asura', label: 'Asura Scans', badge: 'Fast Manhwa' },
  { id: 'Vortex', label: 'Vortex Scans', badge: 'High-Speed' },
  { id: 'MangaKakalot', label: 'MangaKakalot', badge: 'Classic Archive' },
  { id: 'Webtoon', label: 'Webtoons', badge: 'Full-Color' },
  { id: 'MangaPill', label: 'MangaPill', badge: 'Mirror CDN' },
  { id: 'Toonily', label: 'Toonily', badge: '18+ Webtoon' },
];

function matchesSource(manga, filterSource) {
  if (!filterSource || filterSource === 'All') return true;
  const target = filterSource.toLowerCase();
  const isWeebCentralUlid = /^[0-9a-hjkmnp-tv-z]{26}$/i.test(manga.id || '');
  const src = (
    manga.sourceName || (
      manga.id?.startsWith('kat:') ? 'MangaKatana' :
      manga.id?.startsWith('toonily:') ? 'Toonily' :
      manga.id?.startsWith('m18:') ? 'Manga18fx' :
      manga.id?.startsWith('flame:') ? 'Flame Comics' :
      manga.id?.startsWith('thunder:') ? 'Thunder Scans' :
      manga.id?.startsWith('asura:') ? 'Asura Scans' :
      manga.id?.startsWith('vortex:') ? 'Vortex Scans' :
      (manga.id?.startsWith('wc:') || isWeebCentralUlid) ? 'WeebCentral' :
      manga.id?.startsWith('md:') ? 'MangaDex' :
      manga.id?.startsWith('mk:') ? 'MangaKakalot' :
      manga.id?.startsWith('webtoon:') ? 'Webtoon' : 'MangaPill'
    )
  ).toLowerCase();
  if (target === 'webtoon' && (src.includes('webtoon') || manga.tags?.some(t => /webtoon|manhwa/i.test(t)) || manga.genres?.some(g => /webtoon|manhwa/i.test(g)))) {
    return true;
  }
  if (src.includes(target) || target.includes(src)) return true;
  if (Array.isArray(manga.alternativeSources)) {
    return manga.alternativeSources.some((alt) => {
      const a = (alt || '').toLowerCase();
      return a.includes(target) || target.includes(a);
    });
  }
  return false;
}

export default function App() {
  // Navigation & Search
  const [activeTab, setActiveTab] = useState('manga'); // 'manga' | 'sources' | 'library' | 'history'
  // Hero Display Mode ('carousel' | 'banner')
  const [heroStyle, setHeroStyle] = useState(() => {
    try {
      return localStorage.getItem('kuroneko_hero_style') || 'banner';
    } catch {
      return 'banner';
    }
  });

  const toggleHeroStyle = useCallback(() => {
    setHeroStyle((prev) => {
      const next = prev === 'banner' ? 'carousel' : 'banner';
      try {
        localStorage.setItem('kuroneko_hero_style', next);
      } catch {}
      return next;
    });
  }, []);

  const [searchQuery, setSearchQuery] = useState('');
  const [selectedGenre, setSelectedGenre] = useState('All');
  const [selectedSource, setSelectedSource] = useState('All'); // 'All' | 'WeebCentral' | 'Webtoon' | 'MangaPill'
  const [installedSourcesCount, setInstalledSourcesCount] = useState(8);
  const [nsfwAllowed, setNsfwAllowedState] = useState(() => isNsfwAllowed());
  const [nsfwLaunchState, setNsfwLaunchState] = useState({ subTab: null, query: '', nonce: 0 });

  // Local Storage States
  const [bookmarks, setBookmarks] = useState({});
  const [history, setHistory] = useState([]);
  const [lastRead, setLastRead] = useState(null);
  const [updates, setUpdates] = useState([]);
  const [activeToast, setActiveToast] = useState(null);
  const [dismissContinueBanner, setDismissContinueBanner] = useState(false);

  // Modals & Reader
  const [selectedMangaId, setSelectedMangaId] = useState(null);
  const [selectedMangaCover, setSelectedMangaCover] = useState('');
  const [selectedMangaPreview, setSelectedMangaPreview] = useState(null);

  const handleOpenMangaDetails = useCallback((id, coverUrl = '', mangaMeta = null) => {
    setSelectedMangaId(id);
    setSelectedMangaCover(coverUrl || mangaMeta?.coverUrl || '');
    setSelectedMangaPreview(mangaMeta && typeof mangaMeta === 'object' ? mangaMeta : null);
  }, []);

  const scrollToCatalog = useCallback(() => {
    requestAnimationFrame(() => {
      setTimeout(() => {
        const el = document.getElementById('manga-catalog') || document.getElementById('browse-results-grid');
        if (el) {
          const navOffset = 80;
          const rect = el.getBoundingClientRect();
          const targetY = rect.top + (window.scrollY || window.pageYOffset || document.documentElement.scrollTop || 0) - navOffset;
          window.scrollTo({
            top: Math.max(0, targetY),
            behavior: 'smooth'
          });
        } else {
          window.scrollTo({ top: 520, behavior: 'smooth' });
        }
      }, 50);
    });
  }, []);

  const [readerState, setReaderState] = useState({
    active: false,
    mangaId: null,
    chapterId: null,
    chapterNumber: null,
    mangaTitle: '',
    mangaEnglishTitle: null,
    coverUrl: '',
  });
  const [isBackupOpen, setIsBackupOpen] = useState(false);
  const [isCommandPaletteOpen, setIsCommandPaletteOpen] = useState(false);

  // Global Ctrl+K / Cmd+K listener for 21st.dev Command Palette
  useEffect(() => {
    const handleGlobalKeyDown = (e) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setIsCommandPaletteOpen((prev) => !prev);
      }
    };
    window.addEventListener('keydown', handleGlobalKeyDown);
    return () => window.removeEventListener('keydown', handleGlobalKeyDown);
  }, []);

  // Manga Hub Data
  const [allMangaList, setAllMangaList] = useState([]);
  const [popularManga, setPopularManga] = useState([]);
  const [latestManga, setLatestManga] = useState([]);
  const [topRatedManga, setTopRatedManga] = useState([]);
  const [searchMangaList, setSearchMangaList] = useState([]);
  const [mangaNews, setMangaNews] = useState([]);
  const [loadingManga, setLoadingManga] = useState(true);
  const [searchingManga, setSearchingManga] = useState(false);
  const [directSourceItems, setDirectSourceItems] = useState([]);
  const [loadingDirectSource, setLoadingDirectSource] = useState(false);
  const [directSourceError, setDirectSourceError] = useState(null);
  const [directSourceReloadTick, setDirectSourceReloadTick] = useState(0);

  // Refresh Storage Data
  const refreshStorageData = useCallback(() => {
    setBookmarks(getBookmarks());
    setHistory(getHistory());
    setLastRead(getLastRead());
    setUpdates(getUpdates());
    try {
      setInstalledSourcesCount(getInstalledExtensions().length);
      setNsfwAllowedState(isNsfwAllowed());
    } catch {}
  }, []);

  const handleOpenNsfwSearch = useCallback((query = '') => {
    setNsfwAllowed(true);
    setNsfwAllowedState(true);
    setNsfwLaunchState({
      subTab: 'nsfw',
      query: String(query || '').trim(),
      nonce: Date.now()
    });
    setActiveTab('nsfw');
    if (typeof window !== 'undefined') {
      window.scrollTo({ top: 0, behavior: 'smooth' });
    }
  }, []);

  const handleToggleNsfw = useCallback(() => {
    const next = !isNsfwAllowed();
    setNsfwAllowed(next);
    setNsfwAllowedState(next);
    if (!next) {
      setActiveTab((prev) => (prev === 'nsfw' ? 'manga' : prev));
      setSelectedSource((prev) => (prev === 'Toonily' ? 'All' : prev));
    }
  }, []);

  useEffect(() => {
    refreshStorageData();

    const handleExtUpdate = () => {
      try {
        setInstalledSourcesCount(getInstalledExtensions().length);
        setNsfwAllowedState(isNsfwAllowed());
      } catch {}
    };
    window.addEventListener('mihon:extension_update', handleExtUpdate);

    // Listen for real-time reading progress updates from MangaReader
    const handleProgressUpdate = () => {
      refreshStorageData();
    };
    window.addEventListener('kuroneko:reading_progress_updated', handleProgressUpdate);

    // Check for 1-click sync data in URL hash (e.g. migrating across domains)
    if (window.location.hash && window.location.hash.startsWith('#sync_data=')) {
      try {
        const encoded = window.location.hash.replace('#sync_data=', '');
        const jsonStr = decodeDataFromUrl(encoded);
        window.history.replaceState(null, '', window.location.pathname);
        if (jsonStr) {
          const proceed = window.confirm(
            'KuroNeko Library Sync:\nDo you want to import bookmarks and reading history from this link?'
          );
          if (proceed) {
            const success = importData(jsonStr);
            if (success) {
              refreshStorageData();
              setActiveToast({
                chapterId: 'sync-complete',
                chapterNumber: 'Sync Success',
                mangaTitle: 'Library Data Restored',
                mangaEnglishTitle: 'Your library bookmarks and reading history were successfully imported.',
                coverUrl: getFallbackCover('Sync Complete'),
              });
            }
          }
        }
      } catch (err) {
        console.error('Failed to parse sync data from URL hash:', err);
      }
    }

    return () => {
      window.removeEventListener('mihon:extension_update', handleExtUpdate);
      window.removeEventListener('kuroneko:reading_progress_updated', handleProgressUpdate);
    };
  }, [refreshStorageData]);

  // Background Periodic Chapter Updates Engine
  useEffect(() => {
    let isMounted = true;
    const settings = getUpdateSettings();
    const intervalMs = Math.max((settings.intervalMinutes || 15), 5) * 60 * 1000;

    // Grace period initial check after 3.5s
    const initialTimer = setTimeout(() => {
      checkAllLibraryUpdates((newDrop) => {
        if (!isMounted) return;
        setActiveToast(newDrop);
        refreshStorageData();
      }).then(() => {
        if (isMounted) refreshStorageData();
      });
    }, 3500);

    // Regular interval checking
    const intervalId = setInterval(() => {
      checkAllLibraryUpdates((newDrop) => {
        if (!isMounted) return;
        setActiveToast(newDrop);
        refreshStorageData();
      }).then(() => {
        if (isMounted) refreshStorageData();
      });
    }, intervalMs);

    return () => {
      isMounted = false;
      clearTimeout(initialTimer);
      clearInterval(intervalId);
    };
  }, [refreshStorageData]);

  // Fetch Initial Manga Catalog
  useEffect(() => {
    let isMounted = true;
    setLoadingManga(true);

    fetchPopularManga()
      .then((pop) => {
        if (!isMounted) return;
        setAllMangaList(pop);
        setPopularManga(pop.slice(0, 12));
        setLatestManga(pop.slice(12, 24).length > 0 ? pop.slice(12, 24) : pop.slice(0, 12));
        setTopRatedManga(pop.slice(24, 36).length > 0 ? pop.slice(24, 36) : pop.slice(0, 12));
        setLoadingManga(false);
      })
      .catch((err) => {
        console.error('Failed to load initial manga:', err);
        if (isMounted) setLoadingManga(false);
      });

    fetchMangaNews('', 6)
      .then((news) => {
        if (!isMounted) return;
        if (Array.isArray(news)) {
          setMangaNews(news);
        }
      })
      .catch(() => {});

    return () => {
      isMounted = false;
    };
  }, []);

  // Handle Search Debounce (cancellable + guaranteed loading reset)
  useEffect(() => {
    if (selectedSource === 'Toonily' || (!searchQuery.trim() && selectedGenre === 'All')) {
      setSearchMangaList((prev) => (prev.length > 0 ? [] : prev));
      setSearchingManga(false);
      return;
    }

    let cancelled = false;
    const timer = setTimeout(() => {
      setSearchingManga(true);
      const query = searchQuery.trim() || (selectedGenre !== 'All' ? selectedGenre : '');
      searchManga(query)
        .then((res) => {
          if (!cancelled) {
            setSearchMangaList(Array.isArray(res) ? res : []);
          }
        })
        .catch(() => {
          if (!cancelled) {
            setSearchMangaList([]);
          }
        })
        .finally(() => {
          if (!cancelled) {
            setSearchingManga(false);
          }
        });
    }, 450);

    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [searchQuery, selectedGenre, selectedSource]);

  // Direct Live Source Browse (Toonily) from Website & App Browse Bar
  useEffect(() => {
    if (selectedSource !== 'Toonily') {
      setDirectSourceItems([]);
      setLoadingDirectSource(false);
      setDirectSourceError(null);
      return;
    }

    let cancelled = false;
    const delayMs = searchQuery.trim() ? 350 : 0;
    const timer = setTimeout(async () => {
      setLoadingDirectSource(true);
      setDirectSourceError(null);
      try {
        const q = searchQuery.trim() || (selectedGenre !== 'All' ? selectedGenre : '');
        const list = await fetchToonilySourceManga(q ? 'search' : 'popular', q);
        if (cancelled) return;
        setDirectSourceItems(Array.isArray(list) ? list : []);
        setDirectSourceError(list?.sourceError || null);
      } catch (err) {
        if (cancelled) return;
        setDirectSourceItems([]);
        setDirectSourceError({
          sourceId: 'toonily',
          sourceName: 'Toonily',
          sourceUrl: 'https://toonily.com/',
          cloudflareBlocked: false,
          error: err?.message || 'Could not load catalog from Toonily.',
        });
      } finally {
        if (!cancelled) setLoadingDirectSource(false);
      }
    }, delayMs);

    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [selectedSource, searchQuery, selectedGenre, directSourceReloadTick]);

  // Bookmarking handlers
  const handleToggleBookmark = useCallback((manga) => {
    if (bookmarks[manga.id]) {
      removeBookmark(manga.id);
    } else {
      setBookmark(manga.id, manga, 'reading');
    }
    refreshStorageData();
  }, [bookmarks, refreshStorageData]);

  const handleSetBookmark = useCallback((mangaId, mangaData, status) => {
    setBookmark(mangaId, mangaData, status);
    refreshStorageData();
  }, [refreshStorageData]);

  const handleRemoveBookmark = useCallback((mangaId) => {
    removeBookmark(mangaId);
    refreshStorageData();
  }, [refreshStorageData]);

  // Open Reader
  const handleOpenReader = (mangaId, chapterId, chapterNumber, mangaTitle, coverUrl, mangaEnglishTitle = null) => {
    setReaderState({
      active: true,
      mangaId,
      chapterId,
      chapterNumber,
      mangaTitle,
      mangaEnglishTitle,
      coverUrl,
    });
  };

  // Change Chapter in Reader
  const handleChangeChapter = (newChapterId, newChapterNumber) => {
    setReaderState((prev) => ({
      ...prev,
      chapterId: newChapterId,
      chapterNumber: newChapterNumber,
    }));
    refreshStorageData();
  };

  // Close Reader (Returns back to manga details or previous view)
  const handleCloseReader = () => {
    setReaderState((prev) => ({ ...prev, active: false }));
    refreshStorageData();
  };

  // Go Directly to Home Screen from Reader / Modals / Subviews
  const handleGoHome = useCallback(() => {
    setReaderState((prev) => ({ ...prev, active: false }));
    setSelectedMangaId(null);
    setIsBackupOpen(false);
    setActiveTab('manga');
    setSearchQuery('');
    setSelectedGenre('All');
    setSelectedSource('All');
    refreshStorageData();
    if (typeof window !== 'undefined') {
      if (window.history.state?.appScreen === 'subview') {
        window.history.replaceState({ appScreen: 'home' }, '');
      }
      window.scrollTo({ top: 0, behavior: 'smooth' });
    }
  }, [refreshStorageData]);

  // Mobile Device Back Button & Step-by-Step Navigation Integration
  const isSubView = isCommandPaletteOpen || readerState.active || Boolean(selectedMangaId) || isBackupOpen || Boolean(searchQuery.trim()) || selectedGenre !== 'All' || selectedSource !== 'All' || activeTab !== 'manga';
  const isSubViewRef = useRef(false);

  const handleStepBack = useCallback(() => {
    if (isCommandPaletteOpen) {
      setIsCommandPaletteOpen(false);
      return true;
    }
    if (isBackupOpen) {
      setIsBackupOpen(false);
      return true;
    }
    if (readerState.active) {
      setReaderState((prev) => ({ ...prev, active: false }));
      refreshStorageData();
      return true;
    }
    if (selectedMangaId) {
      setSelectedMangaId(null);
      setSelectedMangaCover('');
      setSelectedMangaPreview(null);
      return true;
    }
    if (searchQuery.trim() || selectedGenre !== 'All' || selectedSource !== 'All') {
      setSearchQuery('');
      setSelectedGenre('All');
      setSelectedSource('All');
      if (typeof window !== 'undefined') window.scrollTo({ top: 0, behavior: 'smooth' });
      return true;
    }
    if (activeTab !== 'manga') {
      setActiveTab('manga');
      if (typeof window !== 'undefined') window.scrollTo({ top: 0, behavior: 'smooth' });
      return true;
    }
    return false;
  }, [isCommandPaletteOpen, isBackupOpen, readerState.active, selectedMangaId, searchQuery, selectedGenre, selectedSource, activeTab, refreshStorageData]);

  const handleStepBackRef = useRef(handleStepBack);
  useEffect(() => {
    handleStepBackRef.current = handleStepBack;
  }, [handleStepBack]);

  useEffect(() => {
    isSubViewRef.current = isSubView;
  }, [isSubView]);

  useEffect(() => {
    if (typeof window === 'undefined') return undefined;
    window.__kuronekoStepBack = () => handleStepBackRef.current();
    return () => {
      if (window.__kuronekoStepBack) delete window.__kuronekoStepBack;
    };
  }, []);

  useEffect(() => {
    if (typeof window === 'undefined' || window.AndroidBridge) return;

    if (!window.history.state || !window.history.state.appScreen) {
      window.history.replaceState({ appScreen: 'home' }, '');
    }

    if (isSubView) {
      if (window.history.state?.appScreen !== 'subview') {
        window.history.pushState({ appScreen: 'subview' }, '');
      }
    } else {
      if (window.history.state?.appScreen === 'subview') {
        window.history.replaceState({ appScreen: 'home' }, '');
      }
    }
  }, [isSubView]);

  useEffect(() => {
    if (typeof window === 'undefined') return;

    const handlePopState = () => {
      // User pressed browser back button or used swipe-to-back gesture
      if (isSubViewRef.current) {
        handleStepBackRef.current();
      }
    };

    window.addEventListener('popstate', handlePopState);
    return () => window.removeEventListener('popstate', handlePopState);
  }, []);

  // Featured Spotlight Items for Hero Carousel (Manga & Webtoons exclusively)
  const spotlightItems = popularManga.slice(0, 5);

  // Memoized O(1) lookups for performance
  const historyMap = useMemo(() => {
    const map = {};
    history.forEach((entry) => {
      map[entry.mangaId] = entry;
    });
    return map;
  }, [history]);

  const handleOpenHistoryMangaDetails = useCallback((id) => {
    const item = historyMap[id];
    handleOpenMangaDetails(id, item?.coverUrl);
  }, [handleOpenMangaDetails, historyMap]);

  // Centralized body scroll lock when modal or reader is active to prevent scroll fighting
  useEffect(() => {
    const isOverlayOpen = readerState.active || Boolean(selectedMangaId) || isBackupOpen;
    if (isOverlayOpen) {
      document.body.style.overflow = 'hidden';
    } else {
      document.body.style.overflow = '';
      document.body.style.touchAction = '';
    }
    return () => {
      document.body.style.overflow = '';
      document.body.style.touchAction = '';
    };
  }, [readerState.active, selectedMangaId, isBackupOpen]);

  return (
    <div className="min-h-screen w-full max-w-full overflow-x-hidden bg-[#080a0f] text-slate-100 flex flex-col font-['Plus_Jakarta_Sans',sans-serif]">
      {/* Navbar */}
      <Navbar
        activeTab={activeTab}
        setActiveTab={setActiveTab}
        searchQuery={searchQuery}
        setSearchQuery={setSearchQuery}
        selectedGenre={selectedGenre}
        selectedSource={selectedSource}
        onResetFilters={() => {
          setSearchQuery('');
          setSelectedGenre('All');
          setSelectedSource('All');
        }}
        bookmarksCount={Object.keys(bookmarks).length}
        installedSourcesCount={installedSourcesCount}
        lastRead={lastRead}
        onOpenReader={handleOpenReader}
        onOpenBackup={() => setIsBackupOpen(true)}
        unreadUpdatesCount={updates.filter((u) => !u.read).length}
        onSelectManga={handleOpenMangaDetails}
        onOpenCommandPalette={() => setIsCommandPaletteOpen(true)}
        nsfwAllowed={nsfwAllowed}
        onOpenNsfwSearch={handleOpenNsfwSearch}
        onToggleNsfw={handleToggleNsfw}
      />

      {/* Main Container */}
      <main className="flex-1 max-w-7xl w-full mx-auto px-4 sm:px-6 lg:px-8 pt-4 pb-28 sm:py-8 space-y-6 sm:space-y-8">
        
        {/* Continue Reading Shelf (Multi-item dynamic mission control carousel) */}
        {(lastRead || history.length > 0) && !dismissContinueBanner && activeTab !== 'history' && (
          <ContinueReadingBanner
            lastRead={lastRead}
            history={history}
            onOpenReader={handleOpenReader}
            onOpenMangaDetails={(mangaId, cover) => handleOpenMangaDetails(mangaId, cover)}
            onDismiss={() => setDismissContinueBanner(true)}
            onRemoveFromHistory={(mangaId) => {
              removeFromHistory(mangaId);
              refreshStorageData();
            }}
          />
        )}

        {/* --------------------- TAB 1: MANGA HUB --------------------- */}
        {activeTab === 'manga' && (() => {
          const isDirectWebSource = selectedSource === 'Toonily';
          const isFilterActive = selectedGenre !== 'All' || selectedSource !== 'All' || Boolean(searchQuery.trim());
          const isSearching = Boolean(searchQuery.trim()) || selectedGenre !== 'All' || selectedSource !== 'All';
          const effectiveSearchList = isDirectWebSource
            ? directSourceItems
            : ((Boolean(searchQuery.trim()) || selectedGenre !== 'All')
                ? searchMangaList
                : (allMangaList.length > 0 ? allMangaList : [...popularManga, ...latestManga, ...topRatedManga]));
          const displayedMatchingCount = isSearching
            ? effectiveSearchList.filter((m) => matchesSource(m, selectedSource)).length
            : (
                popularManga.filter((m) => matchesSource(m, selectedSource)).length +
                latestManga.filter((m) => matchesSource(m, selectedSource)).length +
                topRatedManga.filter((m) => matchesSource(m, selectedSource)).length
              );

          return (
            <div className="space-y-8 animate-fadeIn">
              {/* Refined 21st.dev Filter Bar */}
              {isFilterActive && (
                <div className="flex flex-wrap items-center gap-2 p-3 sm:p-3.5 rounded-2xl bg-[#0c1017]/90 backdrop-blur-xl border border-white/10 shadow-lg text-xs animate-fadeIn">
                  <div className="flex items-center gap-1.5 text-rose-400 font-semibold flex-shrink-0">
                    <SlidersHorizontal className="w-3.5 h-3.5 text-rose-500" />
                    <span>Active Filters:</span>
                  </div>

                  {searchQuery.trim() && (
                    <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-xl bg-white/5 border border-white/10 text-slate-200 font-medium">
                      <Search className="w-3 h-3 text-rose-400" />
                      <span>Search: "{searchQuery.trim()}"</span>
                      <button
                        onClick={() => setSearchQuery('')}
                        className="ml-1 p-0.5 rounded-full hover:bg-white/10 text-slate-400 hover:text-white transition-colors cursor-pointer"
                        title="Remove search query"
                      >
                        <X className="w-3 h-3" />
                      </button>
                    </span>
                  )}

                  {selectedGenre !== 'All' && (
                    <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-xl bg-rose-500/10 border border-rose-500/30 text-rose-300 font-medium">
                      <Filter className="w-3 h-3 text-rose-400" />
                      <span>Genre: {selectedGenre}</span>
                      <button
                        onClick={() => setSelectedGenre('All')}
                        className="ml-1 p-0.5 rounded-full hover:bg-rose-500/20 text-rose-400 hover:text-white transition-colors cursor-pointer"
                        title="Remove genre filter"
                      >
                        <X className="w-3 h-3" />
                      </button>
                    </span>
                  )}

                  {selectedSource !== 'All' && (
                    <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-xl bg-rose-500/10 border border-rose-500/30 text-rose-300 font-medium">
                      <Radio className="w-3 h-3 text-rose-400" />
                      <span>Source: {SOURCES.find((s) => s.id === selectedSource)?.label || selectedSource}</span>
                      <button
                        onClick={() => setSelectedSource('All')}
                        className="ml-1 p-0.5 rounded-full hover:bg-rose-500/20 text-rose-400 hover:text-white transition-colors cursor-pointer"
                        title="Remove source filter"
                      >
                        <X className="w-3 h-3" />
                      </button>
                    </span>
                  )}

                  <div className="ml-auto flex items-center gap-2.5 flex-shrink-0">
                    <span className="text-[11px] text-slate-400 hidden sm:inline-block">
                      {displayedMatchingCount} titles matched
                    </span>
                    <button
                      onClick={() => {
                        setSearchQuery('');
                        setSelectedGenre('All');
                        setSelectedSource('All');
                      }}
                      className="px-2.5 py-1 rounded-xl bg-rose-600/15 hover:bg-rose-600/25 border border-rose-500/30 text-rose-300 hover:text-white text-xs font-semibold transition-all flex items-center gap-1 cursor-pointer"
                    >
                      <X className="w-3 h-3" />
                      <span>Clear All</span>
                    </button>
                  </div>
                </div>
              )}

              {/* Genre Filter Chips with 21st.dev Rounded Pills */}
              <div className="flex items-center gap-2 overflow-x-auto pb-2 scrollbar-none">
                <div className="flex items-center gap-1.5 text-xs text-slate-400 font-semibold mr-1 flex-shrink-0">
                  <Filter className="w-3.5 h-3.5 text-rose-500" />
                  <span>Genre:</span>
                </div>
                {GENRES.map((genre) => {
                  const isSelected = selectedGenre === genre;
                  return (
                    <button
                      key={genre}
                      onClick={() => setSelectedGenre(genre)}
                      className={`px-3.5 py-1.5 rounded-full text-xs font-semibold whitespace-nowrap transition-all cursor-pointer flex items-center gap-1.5 ${
                        isSelected
                          ? 'bg-rose-600 text-white shadow-md shadow-rose-600/30 font-bold'
                          : 'bg-slate-900/80 text-slate-400 hover:text-white hover:bg-slate-800 border border-white/10'
                      }`}
                    >
                      {isSelected && <span className="w-1.5 h-1.5 rounded-full bg-white animate-pulse" />}
                      <span>{genre}</span>
                    </button>
                  );
                })}
              </div>

              {/* Source Selection Bar */}
              <div className="flex items-center gap-2 overflow-x-auto pb-2 scrollbar-none">
                <div className="flex items-center gap-1.5 text-xs text-rose-400 font-semibold mr-1 flex-shrink-0">
                  <Radio className="w-3.5 h-3.5 text-rose-500" />
                  <span>Source:</span>
                </div>
                {SOURCES.map((s) => {
                  const isSelected = selectedSource === s.id;
                  return (
                    <button
                      key={s.id}
                      onClick={() => setSelectedSource(s.id)}
                      className={`px-3 py-1.5 rounded-xl text-xs font-semibold whitespace-nowrap transition-all cursor-pointer flex items-center gap-1.5 ${
                        isSelected
                          ? 'bg-rose-600 text-white shadow-md shadow-rose-600/30 font-bold'
                          : 'bg-slate-900/80 text-slate-400 hover:text-white hover:bg-slate-800 border border-white/10'
                      }`}
                    >
                      {isSelected && <span className="w-1.5 h-1.5 rounded-full bg-white animate-pulse" />}
                      <span>{s.label}</span>
                      {s.badge && (
                        <span className={`text-[9px] px-1.5 py-0.5 rounded-md ${
                          isSelected ? 'bg-black/30 text-white font-bold' : 'bg-white/5 text-slate-400'
                        }`}>
                          {s.badge}
                        </span>
                      )}
                    </button>
                  );
                })}

                <button
                  type="button"
                  onClick={() => {
                    setActiveTab('sources');
                    window.scrollTo({ top: 0, behavior: 'smooth' });
                  }}
                  className="px-3 py-1.5 rounded-xl text-xs font-semibold whitespace-nowrap transition-all cursor-pointer flex items-center gap-1.5 bg-cyan-950/60 hover:bg-cyan-900/60 text-cyan-300 hover:text-white border border-cyan-500/30"
                  title="Open Sources & Extensions Deck"
                >
                  <Layers className="w-3.5 h-3.5 text-cyan-400" />
                  <span>All Extensions ({installedSourcesCount})</span>
                </button>

                {nsfwAllowed && (
                  <button
                    type="button"
                    onClick={() => handleOpenNsfwSearch(searchQuery)}
                    className="px-3 py-1.5 rounded-xl text-xs font-bold whitespace-nowrap transition-all cursor-pointer flex items-center gap-1.5 bg-rose-950/60 hover:bg-rose-900/70 text-rose-300 hover:text-white border border-rose-500/35"
                    title="Open 18+ NSFW Sources Search"
                  >
                    <ShieldAlert className="w-3.5 h-3.5 text-rose-400" />
                    <span>18+ NSFW Search</span>
                  </button>
                )}
              </div>

              {/* If Not Searching: Show Hero Carousel & Categories */}
              {!isSearching ? (
                <>
                  {/* Hero Spotlight & 21st.dev Responsive Hero Banner */}
                  {spotlightItems.length > 0 && (
                    <div className="relative mb-6">
                      <div className="flex items-center justify-between mb-2.5 px-1">
                        <span className="text-[11px] font-bold uppercase tracking-wider text-slate-400 flex items-center gap-1.5">
                          <Sparkles className="w-3.5 h-3.5 text-rose-500" />
                          Spotlight Showcase
                        </span>
                        <button
                          type="button"
                          onClick={toggleHeroStyle}
                          className="text-xs font-semibold px-3 py-1 rounded-full bg-white/5 hover:bg-white/10 text-slate-300 hover:text-white border border-white/10 transition-all flex items-center gap-1.5 shadow-sm active:scale-95"
                          title="Toggle Hero Design Style"
                        >
                          <Sparkles className="w-3 h-3 text-rose-400" />
                          {heroStyle === 'banner' ? 'Switch to Compact Carousel' : 'Switch to 21st.dev Cinematic Hero'}
                        </button>
                      </div>

                      {heroStyle === 'banner' ? (
                        <Suspense fallback={<div className="h-[460px] rounded-3xl bg-slate-900/60 animate-pulse border border-white/10" />}>
                          <ResponsiveHeroBanner
                            logoUrl={logoImg}
                            showHeader={false}
                            posterImageUrl={spotlightItems[0]?.coverUrl}
                            backgroundImageUrl={spotlightItems[0]?.bannerUrl || spotlightItems[0]?.coverUrl || 'https://images.unsplash.com/photo-1579783900882-c0d3dad7b119?q=80&w=2000&auto=format&fit=crop'}
                            title={spotlightItems[0]?.englishTitle || spotlightItems[0]?.title || 'Universe of Manga'}
                            titleLine2={spotlightItems[0]?.author ? `by ${spotlightItems[0]?.author}` : 'Official Release'}
                            onTitleClick={() => handleOpenMangaDetails(spotlightItems[0]?.id, spotlightItems[0]?.coverUrl)}
                            description={spotlightItems[0]?.description || 'Experience the highest quality scans, lightning-fast rendering, and complete chapter archives.'}
                            badgeLabel={spotlightItems[0]?.status || 'Trending'}
                            badgeText={spotlightItems[0]?.latestChapter ? `Ch. ${spotlightItems[0]?.latestChapter} Available Now` : 'Top Rated Masterwork'}
                            navLinks={[
                              {
                                label: "Home",
                                isActive: activeTab === 'manga' && selectedSource === 'All' && selectedGenre === 'All' && !searchQuery.trim(),
                                onClick: () => {
                                  setActiveTab('manga');
                                  setSelectedGenre('All');
                                  setSelectedSource('All');
                                  setSearchQuery('');
                                  window.scrollTo({ top: 0, behavior: 'smooth' });
                                }
                              },
                              {
                                label: "Manga Catalog",
                                isActive: activeTab === 'manga' && selectedSource === 'All' && selectedGenre === 'All' && !searchQuery.trim(),
                                onClick: () => {
                                  setActiveTab('manga');
                                  setSelectedSource('All');
                                  setSelectedGenre('All');
                                  setSearchQuery('');
                                  scrollToCatalog();
                                }
                              },
                              {
                                label: "Trending Webtoons",
                                isActive: activeTab === 'manga' && selectedSource === 'Webtoon',
                                onClick: () => {
                                  setActiveTab('manga');
                                  setSelectedSource('Webtoon');
                                  setSearchQuery('');
                                  scrollToCatalog();
                                }
                              },
                              {
                                label: "Latest Chapters",
                                isActive: activeTab === 'updates',
                                onClick: () => {
                                  setActiveTab('updates');
                                  window.scrollTo({ top: 0, behavior: 'smooth' });
                                }
                              },
                              {
                                label: "Library",
                                isActive: activeTab === 'library',
                                onClick: () => {
                                  setActiveTab('library');
                                  window.scrollTo({ top: 0, behavior: 'smooth' });
                                }
                              }
                            ]}
                            ctaButtonText="Start Reading"
                            onCtaClick={() => handleOpenMangaDetails(spotlightItems[0]?.id, spotlightItems[0]?.coverUrl)}
                            primaryButtonText="Explore Catalog"
                            onPrimaryClick={scrollToCatalog}
                            secondaryButtonText={bookmarks[spotlightItems[0]?.id] ? 'Saved in Library' : 'Add to Library'}
                            onSecondaryClick={() => spotlightItems[0] && handleToggleBookmark(spotlightItems[0])}
                            partnersTitle="Connected Multi-Source Manga Providers"
                            partners={[
                              {
                                name: "WeebCentral",
                                onClick: () => {
                                  setSelectedSource('WeebCentral');
                                  scrollToCatalog();
                                }
                              },
                              {
                                name: "MangaKatana",
                                onClick: () => {
                                  setSelectedSource('MangaKatana');
                                  scrollToCatalog();
                                }
                              },
                              {
                                name: "MangaDex",
                                onClick: () => {
                                  setSelectedSource('MangaDex');
                                  scrollToCatalog();
                                }
                              },
                              {
                                name: "Asura Scans",
                                onClick: () => {
                                  setSelectedSource('Asura');
                                  scrollToCatalog();
                                }
                              },
                              {
                                name: "Flame Comics",
                                onClick: () => {
                                  setSelectedSource('Flame');
                                  scrollToCatalog();
                                }
                              }
                            ]}
                            className="rounded-3xl border border-white/10 shadow-2xl overflow-hidden mb-6"
                          />
                        </Suspense>
                      ) : (
                        <HeroCarousel
                          items={spotlightItems}
                          onSelectManga={handleOpenMangaDetails}
                          isBookmarkedFn={(id) => !!bookmarks[id]}
                          onToggleBookmark={handleToggleBookmark}
                        />
                      )}
                    </div>
                  )}

                  {/* Section 1: Most Popular / Trending Manga */}
                  <section id="manga-catalog" className="space-y-4 scroll-mt-24">
                    <div className="flex items-center justify-between">
                      <div className="flex items-center gap-2.5">
                        <div className="p-2 rounded-xl bg-rose-600/20 text-rose-400 border border-rose-500/30">
                          <Flame className="w-5 h-5 fill-rose-500 text-rose-500" />
                        </div>
                        <div>
                          <h2 className="text-xl font-extrabold text-white tracking-tight">
                            Most Popular Manga
                          </h2>
                          <p className="text-xs text-slate-400">
                            Fan favorites and trending masterworks {selectedSource !== 'All' ? `• Filtered by ${selectedSource}` : ''}
                          </p>
                        </div>
                      </div>
                    </div>

                    {loadingManga ? (
                      <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 xl:grid-cols-6 gap-4">
                        {Array.from({ length: 6 }).map((_, i) => (
                          <div key={i} className="aspect-[3/4.2] rounded-2xl bg-slate-900 animate-pulse" />
                        ))}
                      </div>
                    ) : (
                      <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 xl:grid-cols-6 gap-4 sm:gap-5">
                        {popularManga
                          .filter((m) => matchesSource(m, selectedSource))
                          .map((manga) => {
                            const hist = historyMap[manga.id];
                            return (
                              <MangaCard
                                key={manga.id}
                                manga={manga}
                                onSelect={handleOpenMangaDetails}
                                isBookmarked={!!bookmarks[manga.id]}
                                onToggleBookmark={handleToggleBookmark}
                                readChaptersCount={hist?.readChaptersCount || 0}
                                lastReadChapter={hist?.chapterNumber || null}
                              />
                            );
                          })}
                      </div>
                    )}
                  </section>

                  {/* Real-Time Manga News & Release Announcements */}
                  {mangaNews.length > 0 && (
                    <section className="space-y-3 pt-2">
                      <div className="flex items-center justify-between">
                        <div className="flex items-center gap-2">
                          <div className="p-1.5 rounded-lg bg-amber-500/20 text-amber-400 border border-amber-500/30">
                            <Newspaper className="w-4 h-4 text-amber-400" />
                          </div>
                          <div>
                            <h2 className="text-base sm:text-lg font-bold text-white tracking-tight flex items-center gap-2 font-['Outfit']">
                              <span>Latest Manga News & Industry Updates</span>
                              <span className="w-2 h-2 rounded-full bg-amber-400 animate-pulse" />
                            </h2>
                            <p className="text-[11px] text-slate-400">
                              Real-time breaking news, chapter release dates, and anime adaptation announcements
                            </p>
                          </div>
                        </div>
                      </div>

                      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
                        {mangaNews.slice(0, 3).map((item) => (
                          <a
                            key={item.id}
                            href={/^https?:\/\//i.test(item.link || '') ? item.link : '#'}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="group p-3.5 rounded-2xl bg-slate-900/60 hover:bg-slate-900 border border-white/10 hover:border-amber-400/40 transition-all flex flex-col justify-between cursor-pointer"
                          >
                            <div>
                              <div className="flex items-center justify-between text-[10px] font-mono text-slate-400 mb-1.5">
                                <span className="px-1.5 py-0.5 rounded-md bg-amber-500/15 text-amber-300 font-semibold border border-amber-500/30">
                                  {item.source}
                                </span>
                                <span>{item.pubDate}</span>
                              </div>
                              <h3 className="text-xs sm:text-sm font-bold text-slate-200 group-hover:text-amber-300 line-clamp-2 leading-snug transition-colors">
                                {item.title}
                              </h3>
                            </div>
                            <div className="mt-2.5 pt-2 border-t border-white/5 flex items-center justify-between text-[11px] text-slate-400 group-hover:text-amber-300 font-mono">
                              <span>READ_ARTICLE</span>
                              <ExternalLink className="w-3 h-3" />
                            </div>
                          </a>
                        ))}
                      </div>
                    </section>
                  )}

                  {/* Section 2: Latest Chapter Releases */}
                  <section className="space-y-4 pt-4">
                    <div className="flex items-center justify-between">
                      <div className="flex items-center gap-2.5">
                        <div className="p-2 rounded-xl bg-amber-500/20 text-amber-400 border border-amber-500/30">
                          <Sparkles className="w-5 h-5 text-amber-400" />
                        </div>
                        <div>
                          <h2 className="text-xl font-extrabold text-white tracking-tight">
                            Latest Chapter Updates
                          </h2>
                          <p className="text-xs text-slate-400">
                            Freshly scanned chapters ready to read right now {selectedSource !== 'All' ? `• Filtered by ${selectedSource}` : ''}
                          </p>
                        </div>
                      </div>
                    </div>

                    <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 xl:grid-cols-6 gap-4 sm:gap-5">
                      {latestManga
                        .filter((m) => matchesSource(m, selectedSource))
                        .map((manga) => {
                          const hist = historyMap[manga.id];
                          return (
                            <MangaCard
                              key={manga.id}
                              manga={manga}
                              onSelect={handleOpenMangaDetails}
                              isBookmarked={!!bookmarks[manga.id]}
                              onToggleBookmark={handleToggleBookmark}
                              readChaptersCount={hist?.readChaptersCount || 0}
                              lastReadChapter={hist?.chapterNumber || null}
                            />
                          );
                        })}
                    </div>
                  </section>

                  {/* Section 3: Highest Rated All-Time */}
                  <section className="space-y-4 pt-4">
                    <div className="flex items-center justify-between">
                      <div className="flex items-center gap-2.5">
                        <div className="p-2 rounded-xl bg-violet-500/20 text-violet-400 border border-violet-500/30">
                          <Star className="w-5 h-5 fill-violet-400 text-violet-400" />
                        </div>
                        <div>
                          <h2 className="text-xl font-extrabold text-white tracking-tight">
                            Top Rated of All Time
                          </h2>
                          <p className="text-xs text-slate-400">
                            Critically acclaimed manga sagas {selectedSource !== 'All' ? `• Filtered by ${selectedSource}` : ''}
                          </p>
                        </div>
                      </div>
                    </div>

                    <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 xl:grid-cols-6 gap-4 sm:gap-5">
                      {topRatedManga
                        .filter((m) => matchesSource(m, selectedSource))
                        .map((manga) => {
                          const hist = historyMap[manga.id];
                          return (
                            <MangaCard
                              key={manga.id}
                              manga={manga}
                              onSelect={handleOpenMangaDetails}
                              isBookmarked={!!bookmarks[manga.id]}
                              onToggleBookmark={handleToggleBookmark}
                              readChaptersCount={hist?.readChaptersCount || 0}
                              lastReadChapter={hist?.chapterNumber || null}
                            />
                          );
                        })}
                    </div>
                  </section>
                </>
              ) : (
                /* Search / Filter Results for Manga */
                <div id="browse-results-grid" className="space-y-6 scroll-mt-24">
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-b border-white/5 pb-4">
                    <div>
                      <h2 className="text-xl font-bold text-white flex items-center gap-2">
                        <Sparkles className="w-5 h-5 text-cyan-400" />
                        <span>Search & Filter Results</span>
                      </h2>
                      <p className="text-xs text-slate-400 mt-1">
                        {searchQuery ? `Showing results for "${searchQuery}"` : (selectedGenre !== 'All' ? `Filtered by ${selectedGenre}` : `All titles from ${selectedSource}`)}
                        {selectedSource !== 'All' && selectedGenre === 'All' ? '' : (selectedSource !== 'All' ? ` • Source: ${selectedSource}` : '')}
                      </p>
                    </div>

                    <button
                      onClick={() => {
                        setSearchQuery('');
                        setSelectedGenre('All');
                        setSelectedSource('All');
                      }}
                      className="text-xs text-rose-400 hover:text-rose-300 font-semibold px-2.5 py-1.5 rounded-lg border border-rose-500/30 bg-rose-500/10 hover:bg-rose-500/20 transition-all flex items-center gap-1 self-start sm:self-auto cursor-pointer"
                    >
                      <X className="w-3.5 h-3.5" />
                      <span>Reset Filters</span>
                    </button>
                  </div>

                  {(searchingManga || (isDirectWebSource && loadingDirectSource)) ? (
                    <div className="py-24 flex flex-col items-center justify-center gap-2">
                      <Loader2 className="w-8 h-8 text-rose-500 animate-spin" />
                      <p className="text-xs text-slate-400">
                        {isDirectWebSource
                          ? 'Fetching titles from Toonily (https://toonily.com/)...'
                          : 'Searching Keiyoushi & Multi-Source Library...'}
                      </p>
                    </div>
                  ) : effectiveSearchList.filter((m) => matchesSource(m, selectedSource)).length === 0 ? (
                    <div className="py-20 px-4 text-center text-slate-400 text-sm space-y-3">
                      <p className="font-medium text-slate-200">
                        {isDirectWebSource && directSourceError?.cloudflareBlocked
                          ? 'Toonily requested Cloudflare verification.'
                          : (isDirectWebSource && directSourceError?.error)
                            ? directSourceError.error
                            : 'No manga found matching the active filters.'}
                      </p>
                      {isDirectWebSource && (
                        <p className="text-xs text-slate-400 max-w-md mx-auto">
                          KuroNeko keeps Toonily isolated to its own catalog so SFW titles are never substituted silently.
                        </p>
                      )}
                      <div className="flex flex-wrap items-center justify-center gap-2 pt-1">
                        {isDirectWebSource && (
                          <>
                            <button
                              type="button"
                              onClick={() => {
                                const target = sanitizeSafeUrl(directSourceError?.sourceUrl, { allowHttp: true }) || 'https://toonily.com/';
                                if (typeof window !== 'undefined' && window.AndroidBridge?.openWebView) {
                                  window.AndroidBridge.openWebView(target, 'Toonily');
                                } else if (typeof window !== 'undefined') {
                                  window.open(target, '_blank', 'noopener,noreferrer');
                                }
                              }}
                              className="px-4 py-1.5 rounded-xl bg-rose-500/20 border border-rose-500/40 text-rose-300 text-xs font-semibold hover:bg-rose-500/30 transition-all cursor-pointer"
                            >
                              Open Toonily in WebView
                            </button>
                            <button
                              type="button"
                              onClick={() => setDirectSourceReloadTick((n) => n + 1)}
                              className="px-4 py-1.5 rounded-xl bg-white/5 border border-white/15 text-slate-200 text-xs font-semibold hover:bg-white/10 transition-all cursor-pointer"
                            >
                              Retry Toonily
                            </button>
                          </>
                        )}
                        <button
                          onClick={() => {
                            setSearchQuery('');
                            setSelectedGenre('All');
                            setSelectedSource('All');
                          }}
                          className="px-4 py-1.5 rounded-xl bg-cyan-500/20 border border-cyan-500/40 text-cyan-300 text-xs font-semibold hover:bg-cyan-500/30 transition-all cursor-pointer"
                        >
                          Clear Active Filters
                        </button>
                      </div>
                    </div>
                  ) : (
                    <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 xl:grid-cols-6 gap-4 sm:gap-5">
                      {effectiveSearchList
                        .filter((manga) => matchesSource(manga, selectedSource))
                        .map((manga) => {
                          const hist = historyMap[manga.id];
                          return (
                            <MangaCard
                              key={manga.id}
                              manga={manga}
                              onSelect={handleOpenMangaDetails}
                              isBookmarked={!!bookmarks[manga.id]}
                              onToggleBookmark={handleToggleBookmark}
                              readChaptersCount={hist?.readChaptersCount || 0}
                              lastReadChapter={hist?.chapterNumber || null}
                            />
                          );
                        })}
                    </div>
                  )}
                </div>
              )}
            </div>
          );
        })()}

        {/* --------------------- TAB 2-6: SUSPENSE WRAPPED VIEWS --------------------- */}
        <Suspense
          fallback={
            <div className="flex flex-col items-center justify-center min-h-[45vh] text-slate-400 gap-3 py-16">
              <Loader2 className="w-8 h-8 animate-spin text-rose-500" />
              <span className="text-xs font-semibold tracking-wide text-slate-400">Loading module...</span>
            </div>
          }
        >
          {(activeTab === 'sources' || activeTab === 'nsfw') && (
            <ExtensionsView
              onSelectManga={handleOpenMangaDetails}
              onOpenReader={handleOpenReader}
              initialSubTab={activeTab === 'nsfw' ? 'nsfw' : 'sources'}
              initialNsfwQuery={activeTab === 'nsfw' ? nsfwLaunchState.query : ''}
              launchKey={activeTab === 'nsfw' ? nsfwLaunchState.nonce : 0}
            />
          )}

          {activeTab === 'updates' && (
            <UpdatesView
              onSelectManga={handleOpenMangaDetails}
              onOpenReader={handleOpenReader}
              onGoToBrowse={() => setActiveTab('manga')}
            />
          )}

          {activeTab === 'library' && (
            <LibraryView
              bookmarks={bookmarks}
              onSelectManga={(id, cover, m) => handleOpenMangaDetails(id, cover || bookmarks[id]?.coverUrl, m || bookmarks[id])}
              onOpenReader={handleOpenReader}
              onRemoveBookmark={handleRemoveBookmark}
              onUpdateStatus={handleSetBookmark}
              onOpenBackup={() => setIsBackupOpen(true)}
            />
          )}

          {activeTab === 'history' && (
            <HistoryView
              history={history}
              onOpenReader={handleOpenReader}
              onOpenMangaDetails={handleOpenHistoryMangaDetails}
              onRefreshHistory={refreshStorageData}
            />
          )}

          {activeTab === 'more' && (
            <MoreView
              onOpenBackup={() => setIsBackupOpen(true)}
              onGoToSources={() => setActiveTab('sources')}
              onGoToBrowse={() => setActiveTab('manga')}
              onOpenNsfwSection={() => handleOpenNsfwSearch('')}
            />
          )}
        </Suspense>

      </main>

      {/* --------------------- MODALS & FULLSCREEN VIEWS (SUSPENSE LAZY LOADED) --------------------- */}
      <Suspense fallback={null}>
        {/* Manga Detail Modal */}
        {selectedMangaId && (
          <MangaDetailModal
            mangaId={selectedMangaId}
            initialCoverUrl={selectedMangaCover}
            initialManga={selectedMangaPreview}
            onClose={() => {
              setSelectedMangaId(null);
              setSelectedMangaCover('');
              setSelectedMangaPreview(null);
            }}
            onOpenReader={handleOpenReader}
            onSelectManga={handleOpenMangaDetails}
            isBookmarked={checkIsBookmarked(selectedMangaId)}
            bookmarkStatus={getBookmarkStatus(selectedMangaId)}
            onSetBookmark={handleSetBookmark}
            onRemoveBookmark={handleRemoveBookmark}
            lastReadChapter={
              historyMap[selectedMangaId]?.chapterNumber || null
            }
          />
        )}

        {/* Interactive Manga Reader */}
        {readerState.active && (
          <MangaReader
            mangaId={readerState.mangaId}
            chapterId={readerState.chapterId}
            chapterNumber={readerState.chapterNumber}
            mangaTitle={readerState.mangaTitle}
            mangaEnglishTitle={readerState.mangaEnglishTitle}
            coverUrl={readerState.coverUrl}
            onClose={handleCloseReader}
            onGoHome={handleGoHome}
            onChangeChapter={handleChangeChapter}
          />
        )}

        {/* Backup & Restore Modal */}
        <BackupModal
          isOpen={isBackupOpen}
          onClose={() => setIsBackupOpen(false)}
          onRefreshData={refreshStorageData}
        />
      </Suspense>

      {/* 21st.dev Signature Command Palette (Ctrl+K / ⌘K) */}
      <CommandPalette
        isOpen={isCommandPaletteOpen}
        onClose={() => setIsCommandPaletteOpen(false)}
        onNavigate={(tab) => {
          setActiveTab(tab);
          window.scrollTo({ top: 0, behavior: 'smooth' });
        }}
        onSelectManga={handleOpenMangaDetails}
        bookmarks={bookmarks}
        history={history}
        popularList={popularManga}
      />

      {/* Floating Real-Time Update Alert Toast */}
      {activeToast && (
        <div className="fixed top-20 sm:top-24 right-3 sm:right-6 left-3 sm:left-auto z-50 max-w-sm sm:w-auto bg-[#0c1017]/95 border border-amber-500/40 rounded-2xl shadow-2xl p-3.5 sm:p-4 flex items-center gap-3 backdrop-blur-xl animate-fadeIn text-white">
          <div className="w-12 h-16 rounded-xl overflow-hidden bg-slate-950 flex-shrink-0 border border-white/10 shadow-md">
            <img
              src={activeToast.coverUrl}
              alt={activeToast.mangaTitle}
              referrerPolicy="no-referrer"
              className="w-full h-full object-cover"
              onError={(e) => {
                e.target.src = getFallbackCover(activeToast.mangaTitle);
              }}
            />
          </div>
          <div className="flex-1 min-w-0">
            <span className="text-[10px] font-black uppercase tracking-wider text-amber-400 flex items-center gap-1">
              <Sparkles className="w-3 h-3 fill-amber-400 text-amber-400 animate-pulse" />
              New Chapter Released
            </span>
            <h4 className="font-bold text-xs text-white truncate mt-0.5" title={activeToast.mangaEnglishTitle || activeToast.mangaTitle}>
              {activeToast.mangaEnglishTitle || activeToast.mangaTitle}
            </h4>
            <p className="text-[11px] text-slate-300 font-medium">
              Chapter {activeToast.chapterNumber} is ready to read!
            </p>
          </div>
          <div className="flex flex-col gap-1.5 flex-shrink-0">
            <button
              onClick={() => {
                handleOpenReader(
                  activeToast.mangaId,
                  activeToast.chapterId,
                  activeToast.chapterNumber,
                  activeToast.mangaTitle,
                  activeToast.coverUrl,
                  activeToast.mangaEnglishTitle
                );
                setActiveToast(null);
              }}
              className="px-3 py-1.5 rounded-xl bg-gradient-to-r from-rose-600 to-rose-500 hover:from-rose-500 hover:to-rose-400 text-white font-bold text-xs shadow-md shadow-rose-600/30 flex items-center gap-1 transition-all"
            >
              <Play className="w-3 h-3 fill-white" />
              <span>Read</span>
            </button>
            <button
              onClick={() => setActiveToast(null)}
              className="text-[10px] text-slate-400 hover:text-slate-200 text-center py-0.5"
            >
              Dismiss
            </button>
          </div>
        </div>
      )}

      {/* Footer */}
      <footer className="border-t border-white/5 py-8 mt-12 mb-20 md:mb-0 text-center text-xs text-slate-500 bg-[#06080c]">
        <div className="max-w-7xl mx-auto px-4 flex flex-col sm:flex-row items-center justify-between gap-4">
          <div className="flex items-center gap-2.5 font-['Outfit'] font-bold text-slate-400">
            <img src={logoImg || './logo.png'} alt="KuroNeko Logo" className="w-6 h-6 rounded-lg object-cover border border-white/10 shadow-sm" onError={(e) => { e.currentTarget.src = './logo.png'; }} />
            <span>KuroNeko • 黒猫</span>
            <span className="text-slate-600">|</span>
            <span className="font-normal text-slate-500">Manga & Webtoon Terminal</span>
          </div>
          <p>
            Powered by high-speed public community manga scrapers & readers (MangaKatana, WeebCentral, MangaDex).
          </p>
        </div>
      </footer>

      {/* Mobile Bottom Navigation Bar (Phone-Optimized, Safe-Area aware, Modern Editorial Style) */}
      {!readerState.active && (
        <nav className="md:hidden fixed bottom-0 left-0 right-0 z-40 bg-[#080a11]/95 backdrop-blur-2xl border-t border-white/10 px-1.5 py-1.5 pb-[calc(0.5rem+env(safe-area-inset-bottom))] shadow-2xl">
          <div className="grid grid-cols-6 items-center justify-around max-w-md mx-auto">
            {[
              { id: 'library', label: 'Library', icon: Bookmark, badge: Object.keys(bookmarks).length || null },
              { id: 'updates', label: 'Updates', icon: Bell, badge: updates.filter((u) => !u.read).length || null },
              { id: 'manga', label: 'Browse', icon: BookOpen },
              { id: 'sources', label: 'Sources', icon: Layers, badge: installedSourcesCount || null },
              { id: 'history', label: 'History', icon: History, badge: history.length || null },
              { id: 'more', label: 'More', icon: SlidersHorizontal },
            ].map((tab) => {
              const Icon = tab.icon;
              const isActive = activeTab === tab.id;
              return (
                <button
                  key={tab.id}
                  onClick={() => {
                    setActiveTab(tab.id);
                    window.scrollTo({ top: 0, behavior: 'smooth' });
                  }}
                  aria-label={tab.label}
                  className={`flex flex-col items-center justify-center py-1 px-0.5 rounded-xl transition-all relative ${
                    isActive
                      ? 'text-rose-400 font-semibold'
                      : 'text-slate-400 hover:text-slate-200'
                  }`}
                >
                  <div className="relative">
                    <Icon className={`w-4.5 h-4.5 ${isActive ? 'text-rose-500' : ''}`} />
                    {tab.badge ? (
                      <span className="absolute -top-1 -right-2 px-1 text-[8px] font-bold rounded-full bg-rose-600 text-white min-w-[13px] text-center border border-white/20">
                        {tab.badge > 99 ? '99+' : tab.badge}
                      </span>
                    ) : null}
                  </div>
                  <span className="text-[10px] mt-0.5 tracking-tight font-medium truncate max-w-full">
                    {tab.label}
                  </span>
                </button>
              );
            })}
          </div>
        </nav>
      )}
    </div>
  );
}
