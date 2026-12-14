import React, { useState, useEffect, useRef, useCallback } from 'react';
import { Loader2, AlertCircle, ExternalLink, Sparkles, Globe, ShieldAlert } from 'lucide-react';
import { fetchChapterPages, fetchMangaChapters, getChapterSourceUrl, cleanTitle } from '../services/mangaApi';
import { sanitizeSafeUrl } from '../../server/htmlUtils.js';
import {
  recordReadingProgress,
  getReaderSettings,
  saveReaderSettings,
  getReadChaptersForManga,
  isBookmarked,
  setBookmark,
  removeBookmark
} from '../services/storage';
import { revokeChapterObjectUrls } from '../services/downloadManager';

import ChapterSelectionModal from './reader/ChapterSelectionModal';
import ReaderSettingsModal from './reader/ReaderSettingsModal';
import KeyboardHelpModal from './reader/KeyboardHelpModal';
import AutoScrollHud from './reader/AutoScrollHud';
import ReaderBottomHud from './reader/ReaderBottomHud';
import SinglePageView from './reader/SinglePageView';
import WebtoonView from './reader/WebtoonView';

export default function MangaReader({
  mangaId,
  chapterId,
  chapterNumber,
  mangaTitle,
  mangaEnglishTitle = null,
  coverUrl,
  onClose,
  onGoHome,
  onChangeChapter
}) {
  // Loaded chapters in continuous reading sequence
  const [loadedChapters, setLoadedChapters] = useState([]);
  const loadedChaptersRef = useRef([]);

  useEffect(() => {
    loadedChaptersRef.current = loadedChapters;
  }, [loadedChapters]);

  const [allChapters, setAllChapters] = useState([]);
  const allChaptersRef = useRef([]);

  useEffect(() => {
    allChaptersRef.current = allChapters;
  }, [allChapters]);

  const [initialLoading, setInitialLoading] = useState(true);
  const [chapterSourceUrl, setChapterSourceUrl] = useState(null);
  const [initialError, setInitialError] = useState(null);
  const [initialCloudflareBlocked, setInitialCloudflareBlocked] = useState(false);

  // Safety watchdog: prevent infinite spinner buffering if network stalls
  useEffect(() => {
    if (!initialLoading) return;
    // Extended safety timeout to avoid premature interruption of high-res image parsing
    const safetyTimer = setTimeout(() => {
      setInitialLoading(false);
      setInitialError((prev) => prev || 'Chapter loading took longer than expected. Tap below to retry or choose another chapter.');
    }, 25000);
    return () => clearTimeout(safetyTimer);
  }, [initialLoading]);

  // Next chapter auto-loading state
  const [isLoadingNext, setIsLoadingNext] = useState(false);
  const isLoadingNextRef = useRef(false);
  const [nextChapterError, setNextChapterError] = useState(null);

  // Previous chapter loading state
  const [isLoadingPrev, setIsLoadingPrev] = useState(false);

  // Active tracking in current viewport
  const [activeChapterId, setActiveChapterId] = useState(chapterId);
  const [activeChapterNumber, setActiveChapterNumber] = useState(chapterNumber);
  const [activePageNumber, setActivePageNumber] = useState(1);
  const [activeTotalPages, setActiveTotalPages] = useState(1);

  const activeChapterIdRef = useRef(chapterId);
  const activePageNumberRef = useRef(1);
  const currentHandledChapterIdRef = useRef(chapterId);
  const prefetchedChaptersRef = useRef(new Map());
  const prefetchInFlightRef = useRef(new Set());

  useEffect(() => {
    activeChapterIdRef.current = activeChapterId;
  }, [activeChapterId]);

  // Single page mode page tracker
  const [singlePageNum, setSinglePageNum] = useState(1);
  const [isReloadingChapter, setIsReloadingChapter] = useState(false);

  // Live upstream chapter update detection & notification state
  const [isCheckingUpdates, setIsCheckingUpdates] = useState(false);
  const [newChapterAlert, setNewChapterAlert] = useState(null);
  const isMountedRef = useRef(true);
  const updateCheckSeqRef = useRef(0);
  const chapterLoadSeqRef = useRef(0);

  useEffect(() => {
    isMountedRef.current = true;
    return () => {
      isMountedRef.current = false;
    };
  }, []);

  const checkForNewChapters = useCallback(async (_isManual = false) => {
    if (!mangaId || (typeof navigator !== 'undefined' && navigator.onLine === false)) return;
    const reqSeq = ++updateCheckSeqRef.current;
    const targetMangaId = mangaId;
    setIsCheckingUpdates(true);
    try {
      const freshList = await fetchMangaChapters(targetMangaId, 'asc', true);
      if (!isMountedRef.current || reqSeq !== updateCheckSeqRef.current) return;
      if (freshList && freshList.length > 0) {
        setAllChapters((prev) => {
          const existingIds = new Set(prev.map((c) => String(c.id)));
          const existingNums = new Set(prev.map((c) => String(c.chapter).replace(/[^0-9.]/g, '')));

          const newChapters = freshList.filter(
            (c) => !existingIds.has(String(c.id)) && !existingNums.has(String(c.chapter).replace(/[^0-9.]/g, ''))
          );

          if (newChapters.length > 0) {
            const merged = [...prev, ...newChapters].sort((a, b) => {
              const numA = parseFloat(a.chapter) || 0;
              const numB = parseFloat(b.chapter) || 0;
              return numA - numB;
            });
            const latestNew = newChapters[newChapters.length - 1];
            setNewChapterAlert({
              chapter: latestNew.chapter,
              id: latestNew.id,
              count: newChapters.length,
              title: latestNew.title || '',
            });
            return merged;
          }
          return prev;
        });
      }
    } catch (err) {
      console.warn('Live chapter update check failed:', err);
    } finally {
      if (isMountedRef.current && reqSeq === updateCheckSeqRef.current) {
        setIsCheckingUpdates(false);
      }
    }
  }, [mangaId]);

  // Periodic chapter update watchdog (every 45s while reading)
  useEffect(() => {
    if (!mangaId) return;
    const interval = setInterval(() => {
      checkForNewChapters(false);
    }, 45000);
    return () => clearInterval(interval);
  }, [mangaId, checkForNewChapters]);

  // Read chapters list for checkmark indicators
  const [readChapterIds, setReadChapterIds] = useState([]);
  const [chapterFilter, setChapterFilter] = useState('');
  const [chapterSortAsc, setChapterSortAsc] = useState(true);
  const [showHelpModal, setShowHelpModal] = useState(false);

  const handleHome = onGoHome || onClose;

  // Bookmarking integration
  const [bookmarked, setBookmarked] = useState(() => mangaId ? isBookmarked(mangaId) : false);

  useEffect(() => {
    setBookmarked(mangaId ? isBookmarked(mangaId) : false);
  }, [mangaId]);

  const toggleBookmark = (e) => {
    e?.stopPropagation?.();
    if (!mangaId) return;
    if (bookmarked) {
      removeBookmark(mangaId);
      setBookmarked(false);
    } else {
      setBookmark(mangaId, {
        id: mangaId,
        title: mangaTitle,
        englishTitle: mangaEnglishTitle,
        coverUrl: coverUrl,
        currentChapter: activeChapterNumber,
        updatedAt: new Date().toISOString(),
      });
      setBookmarked(true);
    }
  };

  // Clock & Battery Indicator
  const [clockTime, setClockTime] = useState(() => {
    const d = new Date();
    return d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
  });
  const [batteryLevel, setBatteryLevel] = useState(null);

  useEffect(() => {
    let active = true;
    let batteryObj = null;
    let updateBat = null;
    const timer = setInterval(() => {
      const d = new Date();
      setClockTime(d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }));
    }, 15000);

    if (typeof navigator !== 'undefined' && 'getBattery' in navigator) {
      navigator.getBattery().then((battery) => {
        if (!active || !battery) return;
        batteryObj = battery;
        updateBat = () => {
          if (active) setBatteryLevel(Math.round(battery.level * 100));
        };
        updateBat();
        battery.addEventListener('levelchange', updateBat);
      }).catch(() => {});
    }

    return () => {
      active = false;
      clearInterval(timer);
      if (batteryObj && updateBat) {
        try {
          batteryObj.removeEventListener('levelchange', updateBat);
        } catch {}
      }
    };
  }, []);

  // Settings
  const [settings, setSettings] = useState(() => {
    const saved = getReaderSettings() || {};
    const effectiveGap = (saved.pageGap === 8 || saved.pageGap === 10) ? 0 : (saved.pageGap ?? 0);
    const safeMode = saved.readingMode === 'double' ? 'spread' : (saved.readingMode || 'webtoon');
    return {
      theme: saved.theme || 'oled',
      readingMode: ['webtoon', 'single', 'spread'].includes(safeMode) ? safeMode : 'webtoon',
      fitMode: saved.fitMode || 'full',
      pageGap: effectiveGap,
      readingDirection: saved.readingDirection || 'ltr',
      autoScrollSpeed: saved.autoScrollSpeed || 2,
      brightness: saved.brightness ?? 100,
      warmTint: saved.warmTint ?? 0,
      zoomScale: saved.zoomScale ?? 1,
      continuousScroll: saved.continuousScroll !== undefined ? saved.continuousScroll : true,
      tapZones: saved.tapZones !== undefined ? saved.tapZones : true,
      visualFilter: saved.visualFilter || 'normal',
    };
  });

  const readStartTimeRef = useRef(0);
  const [readDurationMins, setReadDurationMins] = useState(1);

  useEffect(() => {
    if (!readStartTimeRef.current) {
      readStartTimeRef.current = Date.now();
    }
    const paceTimer = setInterval(() => {
      const elapsed = Math.max(1, Math.round((Date.now() - (readStartTimeRef.current || Date.now())) / 60000));
      setReadDurationMins(elapsed);
    }, 20000);
    return () => clearInterval(paceTimer);
  }, []);

  const readingPace = (activePageNumber / Math.max(1, readDurationMins)).toFixed(1);

  const [showSettingsMenu, setShowSettingsMenu] = useState(false);
  const [showChapterMenu, setShowChapterMenu] = useState(false);
  const [controlsVisible, setControlsVisible] = useState(true);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [isAutoScrolling, setIsAutoScrolling] = useState(false);

  // Sync menu state refs inside effect to satisfy react compiler
  const showSettingsMenuRef = useRef(showSettingsMenu);
  const showChapterMenuRef = useRef(showChapterMenu);
  const showHelpModalRef = useRef(showHelpModal);

  useEffect(() => {
    showSettingsMenuRef.current = showSettingsMenu;
    showChapterMenuRef.current = showChapterMenu;
    showHelpModalRef.current = showHelpModal;
  }, [showSettingsMenu, showChapterMenu, showHelpModal]);

  // DOM References
  const containerRef = useRef(null);
  const bottomSentinelRef = useRef(null);
  const controlsTimeoutRef = useRef(null);
  const autoScrollRef = useRef(null);
  const scrollRafRef = useRef(null);
  const lastScrollTimestampRef = useRef(0);
  const touchStartPosRef = useRef({ x: 0, y: 0, time: 0 });

  // Lock body scroll while reading so gestures only scroll manga pages and never the background website
  useEffect(() => {
    document.body.style.overflow = 'hidden';

    return () => {
      document.body.style.overflow = '';
      document.body.style.touchAction = '';
    };
  }, []);

  // Auto-hide controls after idle
  const rescheduleControls = useCallback((duration = 5000) => {
    setControlsVisible(true);
    if (controlsTimeoutRef.current) {
      clearTimeout(controlsTimeoutRef.current);
    }
    controlsTimeoutRef.current = setTimeout(() => {
      if (!showSettingsMenuRef.current && !showChapterMenuRef.current && !showHelpModalRef.current) {
        setControlsVisible(false);
      }
    }, duration);
  }, []);

  // Show controls briefly on initial chapter load so user sees title/chapter, then auto-hide
  useEffect(() => {
    rescheduleControls(3500);
    return () => {
      if (controlsTimeoutRef.current) clearTimeout(controlsTimeoutRef.current);
    };
  }, [rescheduleControls]);

  const handleTouchStart = (e) => {
    if (isAutoScrolling) {
      setIsAutoScrolling(false);
    }
    const touch = e.touches?.[0];
    if (touch) {
      touchStartPosRef.current = { x: touch.clientX, y: touch.clientY, time: Date.now() };
    }
  };

  // Handle click/tap on canvas: toggle controls on/off (ignoring scroll releases & drags)
  const handleReaderTap = (e) => {
    if (e.target.closest('button, input, select, a, .glass-panel, [role="dialog"], .glass-nav, .slider-thumb')) {
      return;
    }
    if (isAutoScrolling) {
      setIsAutoScrolling(false);
    }
    // If user was just scrolling within the last 280ms, ignore (it was a scroll release, not an intentional tap)
    if (Date.now() - lastScrollTimestampRef.current < 280) {
      return;
    }
    // If touch moved more than 8px, it was a drag gesture
    if (touchStartPosRef.current.time && Date.now() - touchStartPosRef.current.time < 600) {
      const touch = e.touches?.[0] || e.changedTouches?.[0];
      if (touch) {
        const dx = touch.clientX - touchStartPosRef.current.x;
        const dy = touch.clientY - touchStartPosRef.current.y;
        if (Math.hypot(dx, dy) > 8) {
          return;
        }
      }
    }

    setControlsVisible((prev) => {
      if (prev) {
        if (controlsTimeoutRef.current) {
          clearTimeout(controlsTimeoutRef.current);
          controlsTimeoutRef.current = null;
        }
        return false;
      } else {
        rescheduleControls(5000);
        return true;
      }
    });
  };

  const updateSetting = (key, value) => {
    const updated = { ...settings, [key]: value };
    setSettings(updated);
    saveReaderSettings(updated);
  };

  const toggleFullscreen = () => {
    if (!document.fullscreenElement) {
      document.documentElement.requestFullscreen().catch(console.error);
      setIsFullscreen(true);
    } else {
      if (document.exitFullscreen) {
        document.exitFullscreen().catch(console.error);
      }
      setIsFullscreen(false);
    }
  };

  const scrollToTop = () => {
    if (containerRef.current) {
      containerRef.current.scrollTo({ top: 0, behavior: 'smooth' });
    }
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  // Current active chapter position in allChapters list
  const currentActiveIndex = allChapters.findIndex(
    (c) => String(c.id) === String(activeChapterId)
  );
  const prevChapter = currentActiveIndex > 0 ? allChapters[currentActiveIndex - 1] : null;
  const nextChapter = currentActiveIndex !== -1 && currentActiveIndex < allChapters.length - 1 
    ? allChapters[currentActiveIndex + 1] 
    : null;

  // Next chapter to auto-load at bottom of stream
  const lastLoadedChapter = loadedChapters[loadedChapters.length - 1];
  const lastLoadedIndex = lastLoadedChapter 
    ? allChapters.findIndex((c) => String(c.id) === String(lastLoadedChapter.id))
    : -1;
  const nextChapterToLoad = (lastLoadedIndex !== -1 && lastLoadedIndex < allChapters.length - 1)
    ? allChapters[lastLoadedIndex + 1]
    : null;
  const hasNextChapterToLoad = Boolean(nextChapterToLoad);

  // Previous chapter before the first loaded chapter
  const firstLoadedChapter = loadedChapters[0];
  const firstLoadedIndex = firstLoadedChapter
    ? allChapters.findIndex((c) => String(c.id) === String(firstLoadedChapter.id))
    : -1;
  const prevChapterToLoad = firstLoadedIndex > 0 ? allChapters[firstLoadedIndex - 1] : null;

  // Initial Chapter Load / Prop Change
  useEffect(() => {
    if (chapterId && String(chapterId) === String(currentHandledChapterIdRef.current) && loadedChaptersRef.current.length > 0) {
      return;
    }

    currentHandledChapterIdRef.current = chapterId;
    let isMounted = true;
    setInitialLoading(true);
    setInitialError(null);
    setInitialCloudflareBlocked(false);
    setActiveChapterId(chapterId);
    setActiveChapterNumber(chapterNumber);
    setActivePageNumber(1);
    setSinglePageNum(1);
    setLoadedChapters([]);
    setNextChapterError(null);

    if (mangaId) {
      setReadChapterIds(getReadChaptersForManga(mangaId));
    }

    const initialSourceUrl = getChapterSourceUrl(mangaId, chapterId, chapterNumber, mangaTitle);
    setChapterSourceUrl(initialSourceUrl);

    fetchChapterPages(chapterId, mangaId, chapterNumber, mangaTitle)
      .then((data) => {
        if (!isMounted) return;
        if (data?.sourceUrl) {
          setChapterSourceUrl(data.sourceUrl);
        }
        if (!data || !data.pages || data.pages.length === 0) {
          setInitialCloudflareBlocked(Boolean(data?.cloudflareBlocked));
          setInitialError(data?.warning || `Could not load Chapter ${chapterNumber} pages from this source.`);
          setInitialLoading(false);
          return;
        }
        setInitialCloudflareBlocked(false);

        setLoadedChapters([
          {
            id: chapterId,
            chapter: chapterNumber,
            title: '',
            pages: data.pages || [],
          },
        ]);
        setActiveTotalPages(data.pages?.length || 1);
        setInitialLoading(false);

        recordReadingProgress({
          mangaId,
          mangaTitle,
          mangaEnglishTitle,
          coverUrl,
          chapterId,
          chapterNumber,
          currentPage: 1,
          totalPages: data.pages?.length || 1,
        });
      })
      .catch((err) => {
        if (!isMounted) return;
        console.error('Error fetching initial chapter pages:', err);
        setInitialError('Failed to load chapter pages. The chapter might be momentarily busy or unavailable.');
        setInitialLoading(false);
      });

    fetchMangaChapters(mangaId, 'asc')
      .then((chapList) => {
        if (isMounted) {
          setAllChapters(chapList);
          const currentMeta = chapList.find((c) => String(c.id) === String(chapterId));
          if (currentMeta && currentMeta.title) {
            setLoadedChapters((prev) =>
              prev.map((c) => (String(c.id) === String(chapterId) ? { ...c, title: currentMeta.title } : c))
            );
          }
        }
      })
      .catch(console.error);

    return () => {
      isMounted = false;
      if (controlsTimeoutRef.current) clearTimeout(controlsTimeoutRef.current);
      if (autoScrollRef.current) cancelAnimationFrame(autoScrollRef.current);
      if (scrollRafRef.current) cancelAnimationFrame(scrollRafRef.current);
      revokeChapterObjectUrls(chapterId);
    };
  }, [chapterId, chapterNumber, mangaId, coverUrl, mangaEnglishTitle, mangaTitle]);

  // Proactive Lookahead Page Preloader
  useEffect(() => {
    if (loadedChapters.length === 0) return;
    const activeCh = loadedChapters.find((ch) => String(ch.id) === String(activeChapterId)) || loadedChapters[0];
    if (!activeCh || !activeCh.pages || activeCh.pages.length === 0) return;

    const currentIdx = activeCh.pages.findIndex((p) => p.pageNumber === activePageNumber);
    const start = Math.max(0, currentIdx);
    const end = Math.min(activeCh.pages.length, start + 6);

    for (let i = start; i < end; i++) {
      const p = activeCh.pages[i];
      if (p?.url) {
        const img = new Image();
        img.src = p.url;
      }
    }
  }, [activeChapterId, activePageNumber, loadedChapters]);

  // Background Next-Chapter Preloader (fetches pages & warms initial images at >= 65% chapter progress)
  useEffect(() => {
    if (!nextChapter?.id || !mangaId) return;
    const total = Math.max(1, activeTotalPages || 1);
    const nearEnd = activePageNumber / total >= 0.65 || total - activePageNumber <= 3;
    if (!nearEnd) return;

    const targetId = String(nextChapter.id);
    if (
      loadedChapters.some((c) => String(c.id) === targetId) ||
      prefetchedChaptersRef.current.has(targetId) ||
      prefetchInFlightRef.current.has(targetId)
    ) {
      return;
    }

    prefetchInFlightRef.current.add(targetId);
    fetchChapterPages(nextChapter.id, mangaId, nextChapter.chapter, mangaTitle)
      .then((data) => {
        if (data && Array.isArray(data.pages) && data.pages.length > 0) {
          if (prefetchedChaptersRef.current.size >= 3) {
            const oldestKey = prefetchedChaptersRef.current.keys().next().value;
            prefetchedChaptersRef.current.delete(oldestKey);
          }
          prefetchedChaptersRef.current.set(targetId, data);
          data.pages.slice(0, 3).forEach((p) => {
            if (p?.url) {
              const preloadImg = new Image();
              preloadImg.src = p.url;
            }
          });
        }
      })
      .catch(() => {})
      .finally(() => {
        prefetchInFlightRef.current.delete(targetId);
      });
  }, [activeChapterId, activePageNumber, activeTotalPages, nextChapter, loadedChapters, mangaId, mangaTitle]);

  // Seamless Next Chapter Auto-loader
  const loadNextChapter = useCallback(async () => {
    if (isLoadingNextRef.current) return;
    if (!settings.continuousScroll || settings.readingMode !== 'webtoon') return;

    const currentChaps = loadedChaptersRef.current;
    const allChaps = allChaptersRef.current;
    if (currentChaps.length === 0 || allChaps.length === 0) return;

    // Concurrency / Lookahead Guard: Never load more than 1 chapter ahead of current active reading position!
    const activeId = activeChapterIdRef.current;
    const activeLoadedIdx = currentChaps.findIndex((c) => String(c.id) === String(activeId));
    if (activeLoadedIdx !== -1 && (currentChaps.length - 1) > activeLoadedIdx) {
      return;
    }

    const last = currentChaps[currentChaps.length - 1];
    const lastIdx = allChaps.findIndex((c) => String(c.id) === String(last.id));
    if (lastIdx === -1 || lastIdx >= allChaps.length - 1) {
      checkForNewChapters(false);
      return;
    }

    const nextChap = allChaps[lastIdx + 1];
    if (currentChaps.some((c) => String(c.id) === String(nextChap.id))) {
      return;
    }

    isLoadingNextRef.current = true;
    setIsLoadingNext(true);
    setNextChapterError(null);

    try {
      const nextKey = String(nextChap.id);
      const cachedNext = prefetchedChaptersRef.current.get(nextKey);
      const data = cachedNext || await fetchChapterPages(nextChap.id, mangaId, nextChap.chapter, mangaTitle);
      if (cachedNext) prefetchedChaptersRef.current.delete(nextKey);
      if (!data || !data.pages || data.pages.length === 0) {
        throw new Error(data?.warning || 'Pages for this chapter are currently synchronizing.');
      }

      setLoadedChapters((prev) => {
        if (prev.length === 0 || String(prev[prev.length - 1].id) !== String(last.id)) return prev;
        if (prev.some((c) => String(c.id) === String(nextChap.id))) return prev;
        return [
          ...prev,
          {
            id: nextChap.id,
            chapter: nextChap.chapter,
            title: nextChap.title || '',
            pages: data.pages,
          },
        ];
      });
    } catch (err) {
      console.error('Failed to auto-load next chapter:', err);
      setNextChapterError({
        chapter: nextChap,
        message: err.message || 'Failed to load chapter',
      });
    } finally {
      isLoadingNextRef.current = false;
      setIsLoadingNext(false);
    }
  }, [settings.continuousScroll, settings.readingMode, mangaId, mangaTitle, checkForNewChapters]);

  // Load Previous Chapter
  const loadPrevChapter = async () => {
    if (isLoadingPrev || !prevChapterToLoad) return;
    setIsLoadingPrev(true);

    try {
      const data = await fetchChapterPages(prevChapterToLoad.id, mangaId, prevChapterToLoad.chapter, mangaTitle);
      if (!data || !data.pages || data.pages.length === 0) {
        throw new Error('Pages unavailable for previous chapter');
      }

      const container = containerRef.current;
      const oldScrollHeight = container ? container.scrollHeight : 0;
      const oldScrollTop = container ? container.scrollTop : 0;

      setLoadedChapters((prev) => [
        {
          id: prevChapterToLoad.id,
          chapter: prevChapterToLoad.chapter,
          title: prevChapterToLoad.title || '',
          pages: data.pages,
        },
        ...prev,
      ]);

      requestAnimationFrame(() => {
        if (container) {
          const heightDiff = container.scrollHeight - oldScrollHeight;
          container.scrollTop = oldScrollTop + heightDiff;
        }
      });
    } catch (err) {
      console.error('Error loading previous chapter:', err);
    } finally {
      setIsLoadingPrev(false);
    }
  };

  // Jump directly to a selected chapter
  const jumpToChapter = useCallback((targetChapterId, targetChapterNumber) => {
    setShowChapterMenu(false);

    const existingEl = document.getElementById(`chapter-${targetChapterId}`);
    if (existingEl && containerRef.current) {
      const containerRect = containerRef.current.getBoundingClientRect();
      const elRect = existingEl.getBoundingClientRect();
      const offsetTop = elRect.top - containerRect.top + containerRef.current.scrollTop;
      containerRef.current.scrollTo({ top: offsetTop, behavior: 'smooth' });
      currentHandledChapterIdRef.current = targetChapterId;
      setActiveChapterId(targetChapterId);
      setActiveChapterNumber(targetChapterNumber);
      if (onChangeChapter) {
        onChangeChapter(targetChapterId, targetChapterNumber);
      }
      return;
    }

    const reqSeq = ++chapterLoadSeqRef.current;
    (loadedChaptersRef.current || []).forEach((ch) => revokeChapterObjectUrls(ch?.id));
    currentHandledChapterIdRef.current = targetChapterId;
    setInitialLoading(true);
    setInitialError(null);
    setInitialCloudflareBlocked(false);
    setLoadedChapters([]);
    setNextChapterError(null);
    setActiveChapterId(targetChapterId);
    setActiveChapterNumber(targetChapterNumber);
    setActivePageNumber(1);
    setSinglePageNum(1);

    if (containerRef.current) {
      containerRef.current.scrollTo({ top: 0, behavior: 'instant' });
    }

    const newSourceUrl = getChapterSourceUrl(mangaId, targetChapterId, targetChapterNumber, mangaTitle);
    setChapterSourceUrl(newSourceUrl);

    const prefetchedJump = prefetchedChaptersRef.current.get(String(targetChapterId));
    if (prefetchedJump) {
      prefetchedChaptersRef.current.delete(String(targetChapterId));
    }

    (prefetchedJump ? Promise.resolve(prefetchedJump) : fetchChapterPages(targetChapterId, mangaId, targetChapterNumber, mangaTitle))
      .then((data) => {
        if (!isMountedRef.current || reqSeq !== chapterLoadSeqRef.current) return;
        if (data?.sourceUrl) {
          setChapterSourceUrl(data.sourceUrl);
        }
        if (!data || !data.pages || data.pages.length === 0) {
          setInitialCloudflareBlocked(Boolean(data?.cloudflareBlocked));
          setInitialError(data?.warning || `Could not load Chapter ${targetChapterNumber} pages from this source.`);
          setInitialLoading(false);
          return;
        }
        setInitialCloudflareBlocked(false);

        const chapMeta = allChaptersRef.current.find((c) => String(c.id) === String(targetChapterId));
        setLoadedChapters([
          {
            id: targetChapterId,
            chapter: targetChapterNumber,
            title: chapMeta?.title || '',
            sourceUrl: data.sourceUrl || newSourceUrl,
            pages: data.pages,
          },
        ]);
        setActiveTotalPages(data.pages.length);
        setInitialLoading(false);

        recordReadingProgress({
          mangaId,
          mangaTitle,
          mangaEnglishTitle,
          coverUrl,
          chapterId: targetChapterId,
          chapterNumber: targetChapterNumber,
          currentPage: 1,
          totalPages: data.pages.length,
        });

        if (onChangeChapter) {
          onChangeChapter(targetChapterId, targetChapterNumber);
        }
      })
      .catch((err) => {
        if (!isMountedRef.current || reqSeq !== chapterLoadSeqRef.current) return;
        console.error('Error jumping to chapter:', err);
        setInitialError('Failed to load chapter pages. Please try again.');
        setInitialLoading(false);
      });
  }, [onChangeChapter, mangaId, mangaTitle, mangaEnglishTitle, coverUrl]);

  const handleReloadCurrentChapter = useCallback(async () => {
    const targetChapId = activeChapterIdRef.current || chapterId;
    if (!targetChapId || isReloadingChapter) return;
    setIsReloadingChapter(true);
    try {
      const data = await fetchChapterPages(targetChapId, mangaId, activeChapterNumber, mangaTitle);
      if (data && data.pages && data.pages.length > 0) {
        setInitialError(null);
        setInitialCloudflareBlocked(false);
        setLoadedChapters((prev) => {
          if (prev.length === 0) {
            const chapMeta = allChaptersRef.current.find((c) => String(c.id) === String(targetChapId));
            return [{
              id: targetChapId,
              chapter: activeChapterNumber,
              title: chapMeta?.title || '',
              pages: data.pages,
            }];
          }
          return prev.map((c) =>
            String(c.id) === String(targetChapId)
              ? { ...c, pages: data.pages }
              : c
          );
        });
        setActiveTotalPages(data.pages.length);
      } else if (data) {
        setInitialCloudflareBlocked(Boolean(data.cloudflareBlocked));
        if (data.warning) setInitialError(data.warning);
      }
    } catch (err) {
      console.error('Error reloading chapter:', err);
    } finally {
      setIsReloadingChapter(false);
    }
  }, [chapterId, isReloadingChapter, mangaId, mangaTitle, activeChapterNumber]);

  const openChapterInWebView = useCallback((targetUrl) => {
    const safeUrl = sanitizeSafeUrl(targetUrl, { allowHttp: true });
    if (!safeUrl || typeof window === 'undefined') return;
    if (window.AndroidBridge && typeof window.AndroidBridge.openWebView === 'function') {
      window.AndroidBridge.openWebView(safeUrl, `${cleanTitle(mangaTitle || 'Chapter')} Ch. ${activeChapterNumber || chapterNumber}`);
      return;
    }
    window.open(safeUrl, '_blank', 'noopener,noreferrer');
  }, [mangaTitle, activeChapterNumber, chapterNumber]);

  useEffect(() => {
    if (typeof window === 'undefined' || !initialError) return undefined;
    const handleWebViewReturned = () => {
      handleReloadCurrentChapter();
    };
    window.addEventListener('kuroneko:webview_returned', handleWebViewReturned);
    return () => window.removeEventListener('kuroneko:webview_returned', handleWebViewReturned);
  }, [initialError, handleReloadCurrentChapter]);

  // Track scroll position in Webtoon mode & auto-hide controls on scroll
  const handleScroll = useCallback(() => {
    lastScrollTimestampRef.current = Date.now();

    // Auto-hide HUD controls immediately when scrolling/reading
    if (controlsTimeoutRef.current) {
      clearTimeout(controlsTimeoutRef.current);
      controlsTimeoutRef.current = null;
    }
    setControlsVisible((prev) => {
      if (prev && !showSettingsMenuRef.current && !showChapterMenuRef.current && !showHelpModalRef.current) {
        return false;
      }
      return prev;
    });

    const container = containerRef.current;
    if (!container) return;

    if (settings.readingMode === 'webtoon') {
      const remaining = container.scrollHeight - (container.scrollTop + container.clientHeight);
      if (remaining < 600 && settings.continuousScroll && !isLoadingNextRef.current) {
        loadNextChapter();
      }

      // Throttle page element calculations via requestAnimationFrame to prevent layout thrashing and maintain 60/120fps
      if (scrollRafRef.current) return;
      scrollRafRef.current = requestAnimationFrame(() => {
        scrollRafRef.current = null;
        if (!containerRef.current) return;

        const cont = containerRef.current;
        const midY = cont.clientHeight / 2;
        const pageEls = cont.querySelectorAll('.manga-page');
        for (let i = 0; i < pageEls.length; i++) {
          const el = pageEls[i];
          const rect = el.getBoundingClientRect();
          if (rect.top <= midY && rect.bottom >= midY) {
            const chId = el.getAttribute('data-chapter-id');
            const chNum = el.getAttribute('data-chapter-number');
            const pNum = Number(el.getAttribute('data-page-number'));
            const tot = Number(el.getAttribute('data-total-pages'));

            if (chId && chNum && pNum) {
              if (activeChapterIdRef.current !== chId || activePageNumberRef.current !== pNum) {
                activeChapterIdRef.current = chId;
                activePageNumberRef.current = pNum;
                currentHandledChapterIdRef.current = chId;
                setActiveChapterId(chId);
                setActiveChapterNumber(chNum);
                setActivePageNumber(pNum);
                if (tot) setActiveTotalPages(tot);

                recordReadingProgress({
                  mangaId,
                  mangaTitle,
                  mangaEnglishTitle,
                  coverUrl,
                  chapterId: chId,
                  chapterNumber: chNum,
                  currentPage: pNum,
                  totalPages: tot || 1,
                });

                if (onChangeChapter && chId !== chapterId) {
                  onChangeChapter(chId, chNum);
                }
              }
            }
            break;
          }
        }
      });
    }
  }, [settings.readingMode, settings.continuousScroll, loadNextChapter, mangaId, mangaTitle, mangaEnglishTitle, coverUrl, onChangeChapter, chapterId]);

  // Attach scroll listeners to auto-hide controls while reading/scrolling
  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;
    container.addEventListener('scroll', handleScroll, { passive: true });
    return () => {
      container.removeEventListener('scroll', handleScroll);
    };
  }, [handleScroll]);

  // IntersectionObserver for Bottom Sentinel
  useEffect(() => {
    if (!settings.continuousScroll || settings.readingMode !== 'webtoon') return;
    const sentinel = bottomSentinelRef.current;
    if (!sentinel) return;

    const observer = new IntersectionObserver(
      (entries) => {
        if (entries[0].isIntersecting) {
          loadNextChapter();
        }
      },
      {
        root: containerRef.current,
        rootMargin: '500px',
      }
    );

    observer.observe(sentinel);
    return () => observer.disconnect();
  }, [loadedChapters.length, settings.continuousScroll, settings.readingMode, loadNextChapter]);

  // Auto-Scroll Engine
  useEffect(() => {
    if (!isAutoScrolling || settings.readingMode !== 'webtoon') {
      if (autoScrollRef.current) {
        cancelAnimationFrame(autoScrollRef.current);
        autoScrollRef.current = null;
      }
      return;
    }

    const speedMap = { 1: 45, 2: 95, 3: 175, 4: 280 };
    const currentSpeedLevel = settings.autoScrollSpeed || 2;
    const pixelsPerSecond = speedMap[currentSpeedLevel] || 95;

    let lastTime = (typeof performance !== 'undefined' ? performance.now() : Date.now());
    let scrollAccumulator = 0;
    let running = true;

    const tick = (now) => {
      if (!running) return;

      const deltaSeconds = Math.min((now - lastTime) / 1000, 0.1);
      lastTime = now;

      scrollAccumulator += pixelsPerSecond * deltaSeconds;

      if (scrollAccumulator >= 1) {
        const movePixels = Math.floor(scrollAccumulator);
        scrollAccumulator -= movePixels;

        const container = containerRef.current;
        if (container) {
          container.scrollTop += movePixels;

          const remainingBottom = container.scrollHeight - (container.scrollTop + container.clientHeight);
          if (remainingBottom < 1600 && hasNextChapterToLoad && !isLoadingNextRef.current) {
            loadNextChapter();
          }
        }
      }

      autoScrollRef.current = requestAnimationFrame(tick);
    };

    autoScrollRef.current = requestAnimationFrame(tick);

    return () => {
      running = false;
      if (autoScrollRef.current) {
        cancelAnimationFrame(autoScrollRef.current);
        autoScrollRef.current = null;
      }
    };
  }, [isAutoScrolling, settings.readingMode, settings.autoScrollSpeed, hasNextChapterToLoad, loadNextChapter]);

  // Single Page Next / Prev helpers
  const handleSinglePageNext = useCallback(() => {
    const currentChapter =
      loadedChapters.find((c) => String(c.id) === String(activeChapterId)) || loadedChapters[0];
    const totalPages = currentChapter?.pages?.length || 1;
    const step = settings.readingMode === 'spread' ? 2 : 1;
    if (singlePageNum + step <= totalPages) {
      const nextP = singlePageNum + step;
      setSinglePageNum(nextP);
      setActivePageNumber(nextP);
      recordReadingProgress({
        mangaId,
        mangaTitle,
        mangaEnglishTitle,
        coverUrl,
        chapterId: activeChapterId,
        chapterNumber: activeChapterNumber,
        currentPage: nextP,
        totalPages,
      });
    } else if (nextChapter) {
      jumpToChapter(nextChapter.id, nextChapter.chapter);
    }
  }, [settings.readingMode, loadedChapters, singlePageNum, nextChapter, mangaId, mangaTitle, mangaEnglishTitle, coverUrl, activeChapterId, activeChapterNumber, jumpToChapter]);

  const handleSinglePagePrev = useCallback(() => {
    const step = settings.readingMode === 'spread' ? 2 : 1;
    if (singlePageNum > 1) {
      const prevP = Math.max(1, singlePageNum - step);
      setSinglePageNum(prevP);
      setActivePageNumber(prevP);
      recordReadingProgress({
        mangaId,
        mangaTitle,
        mangaEnglishTitle,
        coverUrl,
        chapterId: activeChapterId,
        chapterNumber: activeChapterNumber,
        currentPage: prevP,
        totalPages: activeTotalPages,
      });
    } else if (prevChapter) {
      jumpToChapter(prevChapter.id, prevChapter.chapter);
    }
  }, [settings.readingMode, singlePageNum, prevChapter, mangaId, mangaTitle, mangaEnglishTitle, coverUrl, activeChapterId, activeChapterNumber, activeTotalPages, jumpToChapter]);

  // Jump directly to a specific page
  const scrollToPage = useCallback((pageNum) => {
    const targetPage = Math.max(1, Math.min(pageNum, activeTotalPages || 1));
    setActivePageNumber(targetPage);

    if (settings.readingMode === 'single' || settings.readingMode === 'spread') {
      setSinglePageNum(targetPage);
      recordReadingProgress({
        mangaId,
        mangaTitle,
        mangaEnglishTitle,
        coverUrl,
        chapterId: activeChapterId,
        chapterNumber: activeChapterNumber,
        currentPage: targetPage,
        totalPages: activeTotalPages,
      });
      return;
    }

    const pageEl = document.getElementById(`page-${activeChapterId}-${targetPage}`)
      || document.querySelector(`[data-page-number="${targetPage}"][data-chapter-id="${activeChapterId}"]`);

    const container = containerRef.current;
    if (pageEl && container) {
      const containerRect = container.getBoundingClientRect();
      const elRect = pageEl.getBoundingClientRect();
      const offsetTop = elRect.top - containerRect.top + container.scrollTop;
      container.scrollTo({ top: offsetTop, behavior: 'smooth' });
    } else if (container) {
      const ratio = (targetPage - 1) / Math.max(1, (activeTotalPages - 1));
      container.scrollTo({
        top: container.scrollHeight * ratio,
        behavior: 'smooth',
      });
    }
  }, [settings.readingMode, activeTotalPages, activeChapterId, mangaId, mangaTitle, mangaEnglishTitle, coverUrl, activeChapterNumber]);

  const handleNextPage = useCallback(() => {
    if (settings.readingMode === 'single' || settings.readingMode === 'spread') {
      handleSinglePageNext();
    } else {
      if (activePageNumber < activeTotalPages) {
        scrollToPage(activePageNumber + 1);
      } else if (nextChapter) {
        jumpToChapter(nextChapter.id, nextChapter.chapter);
      }
    }
  }, [settings.readingMode, handleSinglePageNext, activePageNumber, activeTotalPages, scrollToPage, nextChapter, jumpToChapter]);

  const handlePrevPage = useCallback(() => {
    if (settings.readingMode === 'single' || settings.readingMode === 'spread') {
      handleSinglePagePrev();
    } else {
      if (activePageNumber > 1) {
        scrollToPage(activePageNumber - 1);
      } else if (prevChapter) {
        jumpToChapter(prevChapter.id, prevChapter.chapter);
      }
    }
  }, [settings.readingMode, handleSinglePagePrev, activePageNumber, scrollToPage, prevChapter, jumpToChapter]);

  // Keyboard Navigation
  useEffect(() => {
    const handleKeyDown = (e) => {
      if (e.target.tagName === 'INPUT' || e.target.tagName === 'TEXTAREA') return;

      if (e.key === 'ArrowRight' || e.key === 'd' || e.key === ' ') {
        if (settings.readingMode === 'single' || settings.readingMode === 'spread') {
          if (settings.readingDirection === 'rtl') {
            handleSinglePagePrev();
          } else {
            handleSinglePageNext();
          }
        }
      } else if (e.key === 'ArrowLeft' || e.key === 'a') {
        if (settings.readingMode === 'single' || settings.readingMode === 'spread') {
          if (settings.readingDirection === 'rtl') {
            handleSinglePageNext();
          } else {
            handleSinglePagePrev();
          }
        }
      } else if (e.key === 'f' || e.key === 'F') {
        toggleFullscreen();
      } else if (e.key === 's' || e.key === 'S') {
        setShowSettingsMenu((prev) => !prev);
      } else if (e.key === '?' || (e.shiftKey && e.key === '/')) {
        setShowHelpModal((prev) => !prev);
      } else if (e.key === 'Escape') {
        if (showHelpModal) setShowHelpModal(false);
        else if (showSettingsMenu) setShowSettingsMenu(false);
        else if (showChapterMenu) setShowChapterMenu(false);
        else onClose();
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [settings.readingMode, settings.readingDirection, handleSinglePageNext, handleSinglePagePrev, onClose, showHelpModal, showSettingsMenu, showChapterMenu]);

  // Theme background styles
  const themeBg = 
    settings.theme === 'oled' 
      ? 'bg-black' 
      : settings.theme === 'sepia' 
      ? 'bg-[#181512]' 
      : 'bg-[#06080e]';

  // Reading progress percentage
  const progressPercent = Math.min(100, Math.max(0, Math.round((activePageNumber / Math.max(activeTotalPages, 1)) * 100)));

  return (
    <div className={`fixed inset-0 z-50 ${themeBg} text-slate-100 overflow-hidden w-full h-full select-none`}>
      {/* Top 2px Reading Progress Bar */}
      <div className="fixed top-0 left-0 right-0 h-[2.5px] bg-white/10 z-[60] pointer-events-none">
        <div 
          className="h-full bg-gradient-to-r from-rose-600 via-rose-500 to-amber-400 transition-all duration-150 shadow-sm shadow-rose-500/50"
          style={{ width: `${progressPercent}%` }}
        />
      </div>

      {/* Chapter Selection Modal */}
      <ChapterSelectionModal
        isOpen={showChapterMenu}
        onClose={() => setShowChapterMenu(false)}
        allChapters={allChapters}
        activeChapterId={activeChapterId}
        readChapterIds={readChapterIds}
        chapterFilter={chapterFilter}
        setChapterFilter={setChapterFilter}
        chapterSortAsc={chapterSortAsc}
        setChapterSortAsc={setChapterSortAsc}
        onJumpToChapter={jumpToChapter}
      />

      {/* Reader Settings Modal */}
      <ReaderSettingsModal
        isOpen={showSettingsMenu}
        onClose={() => setShowSettingsMenu(false)}
        settings={settings}
        updateSetting={updateSetting}
        isAutoScrolling={isAutoScrolling}
        setIsAutoScrolling={setIsAutoScrolling}
        toggleFullscreen={toggleFullscreen}
        isFullscreen={isFullscreen}
        onOpenHelpModal={() => {
          setShowSettingsMenu(false);
          setShowHelpModal(true);
        }}
      />

      {/* Keyboard Shortcuts Help Modal */}
      <KeyboardHelpModal
        isOpen={showHelpModal}
        onClose={() => setShowHelpModal(false)}
      />

      {/* Warm Eye-Care Overlay */}
      {(settings.warmTint ?? 0) > 0 && (
        <div
          className="pointer-events-none fixed inset-0 z-[55] transition-opacity duration-200"
          style={{
            backgroundColor: `rgba(255, 168, 64, ${Math.min(0.4, (settings.warmTint ?? 0) / 100)})`,
            mixBlendMode: 'multiply',
          }}
        />
      )}

      {/* Scrollable Canvas for Manga Pages */}
      <div 
        ref={containerRef}
        onClick={handleReaderTap}
        onTouchStart={handleTouchStart}
        className={`absolute inset-0 overflow-y-scroll overscroll-y-contain selection:bg-rose-500 selection:text-white transition-colors duration-300 w-full h-full ${
          settings.visualFilter === 'oled' ? 'reader-filter-oled' :
          settings.visualFilter === 'sepia' ? 'reader-filter-sepia' :
          settings.visualFilter === 'invert' ? 'reader-filter-invert' :
          settings.visualFilter === 'night' ? 'reader-filter-night' : ''
        }`}
        style={{ 
          WebkitOverflowScrolling: 'touch',
          touchAction: 'pan-y',
          filter: `brightness(${settings.brightness ?? 100}%)`
        }}
      >
        <main
          className="min-h-screen pt-4 sm:pt-6 pb-36 sm:pb-40 w-full flex flex-col items-center justify-start origin-top transition-transform duration-200"
          style={
            (settings.zoomScale ?? 1) > 1
              ? { transform: `scale(${settings.zoomScale})`, width: `${100 / settings.zoomScale}%`, marginInline: 'auto' }
              : undefined
          }
        >
          {newChapterAlert && (
            <div className="fixed top-16 left-1/2 -translate-x-1/2 z-50 bg-gradient-to-r from-emerald-600 via-teal-600 to-emerald-500 text-white px-4 py-2.5 rounded-2xl shadow-2xl flex items-center gap-3 border border-emerald-400/40 animate-in fade-in slide-in-from-top-4 select-none">
              <Sparkles className="w-4 h-4 text-emerald-200 animate-pulse" />
              <span className="text-xs font-bold">New Chapter {newChapterAlert.chapter} just released!</span>
              <button
                type="button"
                onClick={() => {
                  jumpToChapter(newChapterAlert.id, newChapterAlert.chapter);
                  setNewChapterAlert(null);
                }}
                className="px-3 py-1 bg-white text-emerald-800 rounded-xl text-xs font-black hover:bg-emerald-50 active:scale-95 transition-all shadow-md cursor-pointer"
              >
                Read Now →
              </button>
              <button
                type="button"
                onClick={() => setNewChapterAlert(null)}
                className="p-1 text-emerald-200 hover:text-white cursor-pointer"
              >
                ✕
              </button>
            </div>
          )}
          {initialLoading ? (
            <div className="flex flex-col items-center justify-center py-36 gap-3">
              <Loader2 className="w-12 h-12 text-rose-500 animate-spin" />
              <p className="text-sm text-slate-300 font-bold">
                Fetching Chapter {chapterNumber} Pages...
              </p>
            </div>
          ) : initialError ? (
            <div className="max-w-lg w-full mx-auto p-6 sm:p-8 rounded-3xl bg-[#090d1a]/95 border border-rose-500/30 text-center space-y-5 my-auto shadow-2xl backdrop-blur-2xl glass-card">
              <div className={`w-16 h-16 rounded-2xl border flex items-center justify-center mx-auto shadow-lg ${
                initialCloudflareBlocked
                  ? 'bg-amber-500/15 border-amber-500/40 text-amber-400 shadow-amber-500/20'
                  : 'bg-rose-500/15 border-rose-500/40 text-rose-400 shadow-rose-500/20'
              }`}>
                {initialCloudflareBlocked ? (
                  <ShieldAlert className="w-8 h-8 text-amber-400" />
                ) : (
                  <AlertCircle className="w-8 h-8 animate-pulse text-rose-400" />
                )}
              </div>
              <div className="space-y-2">
                <div className={`inline-flex items-center gap-1.5 px-3 py-1 rounded-full border font-mono text-[10px] uppercase tracking-wider ${
                  initialCloudflareBlocked
                    ? 'bg-amber-950/80 border-amber-500/30 text-amber-300'
                    : 'bg-rose-950/80 border-rose-500/30 text-rose-300'
                }`}>
                  <Sparkles className="w-3 h-3" />
                  <span>{initialCloudflareBlocked ? 'CLOUDFLARE VERIFICATION REQUIRED' : 'SOURCE CHAPTER RECOVERY'}</span>
                </div>
                <h3 className="text-lg sm:text-xl font-black text-white tracking-tight">
                  Chapter {activeChapterNumber || chapterNumber}
                </h3>
                <p className="text-xs sm:text-sm text-slate-300 leading-relaxed max-w-md mx-auto">
                  {initialError || `${cleanTitle(mangaTitle || 'Manga')} Chapter ${activeChapterNumber || chapterNumber} could not be loaded from this source.`}
                </p>
              </div>

              {(() => {
                const targetUrl = chapterSourceUrl || getChapterSourceUrl(mangaId, activeChapterId || chapterId, activeChapterNumber || chapterNumber, mangaTitle);
                return (
                  <div className="pt-2 space-y-3">
                    <div className="flex flex-col sm:flex-row gap-2.5">
                      <button
                        type="button"
                        onClick={() => {
                          setInitialLoading(true);
                          setInitialError(null);
                          setInitialCloudflareBlocked(false);
                          jumpToChapter(activeChapterId || chapterId, activeChapterNumber || chapterNumber);
                        }}
                        className="flex-1 py-3.5 px-6 rounded-2xl text-sm font-black text-white bg-gradient-to-r from-rose-600 via-pink-600 to-rose-500 hover:from-rose-500 hover:to-pink-500 shadow-xl shadow-rose-600/30 flex items-center justify-center gap-2.5 transition-all transform hover:-translate-y-0.5 active:translate-y-0 text-center tracking-wide group cursor-pointer"
                      >
                        <Sparkles className="w-4 h-4 text-white group-hover:scale-110 transition-transform" />
                        <span>RETRY CHAPTER {activeChapterNumber || chapterNumber} IN-APP</span>
                      </button>

                      {targetUrl && (
                        <button
                          type="button"
                          onClick={() => openChapterInWebView(targetUrl)}
                          className="py-3.5 px-5 rounded-2xl text-sm font-bold text-amber-300 bg-amber-500/15 hover:bg-amber-500/25 border border-amber-500/40 flex items-center justify-center gap-2 transition-all cursor-pointer shadow-lg"
                        >
                          <Globe className="w-4 h-4" />
                          <span>{initialCloudflareBlocked ? 'Verify in WebView' : 'Open WebView'}</span>
                        </button>
                      )}

                      {targetUrl && (
                        <a
                          href={targetUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="py-3.5 px-4 rounded-2xl text-sm font-bold text-cyan-300 bg-cyan-950/60 hover:bg-cyan-900/60 border border-cyan-500/30 flex items-center justify-center gap-2 transition-all cursor-pointer shadow-lg hover:shadow-cyan-500/20"
                          title="Open in External Browser"
                        >
                          <ExternalLink className="w-4 h-4" />
                        </a>
                      )}
                    </div>

                    <div className="flex flex-wrap justify-center gap-2 pt-1">
                      {nextChapter && (
                        <button
                          type="button"
                          onClick={() => jumpToChapter(nextChapter.id, nextChapter.chapter)}
                          className="px-4 py-2 rounded-xl text-xs font-bold bg-white/10 hover:bg-cyan-500/20 hover:text-cyan-300 text-white transition-all cursor-pointer border border-white/10"
                        >
                          Next (Ch {nextChapter.chapter}) [▶]
                        </button>
                      )}
                      {prevChapter && (
                        <button
                          type="button"
                          onClick={() => jumpToChapter(prevChapter.id, prevChapter.chapter)}
                          className="px-4 py-2 rounded-xl text-xs font-bold bg-white/5 hover:bg-white/10 text-slate-300 transition-all cursor-pointer border border-white/5"
                        >
                          Prev (Ch {prevChapter.chapter}) [◀]
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => setShowChapterMenu(true)}
                        className="px-4 py-2 rounded-xl text-xs font-bold bg-white/5 hover:bg-white/10 text-slate-300 border border-white/10 transition-all cursor-pointer"
                      >
                        Choose Chapter
                      </button>
                      <button
                        type="button"
                        onClick={handleHome}
                        className="px-4 py-2 rounded-xl text-xs font-bold bg-transparent hover:bg-white/5 text-slate-400 transition-all cursor-pointer"
                      >
                        Close Reader
                      </button>
                    </div>
                  </div>
                );
              })()}
            </div>
          ) : (
            <>
              {/* 1. Webtoon Mode */}
              {settings.readingMode === 'webtoon' && (
                <WebtoonView
                  prevChapterToLoad={prevChapterToLoad}
                  loadPrevChapter={loadPrevChapter}
                  isLoadingPrev={isLoadingPrev}
                  loadedChapters={loadedChapters}
                  settings={settings}
                  bottomSentinelRef={bottomSentinelRef}
                  hasNextChapterToLoad={hasNextChapterToLoad}
                  nextChapterError={nextChapterError}
                  isLoadingNext={isLoadingNext}
                  nextChapterToLoad={nextChapterToLoad}
                  loadNextChapter={loadNextChapter}
                  activeChapterNumber={activeChapterNumber}
                  handleHome={handleHome}
                  onClose={onClose}
                  prevChapter={prevChapter}
                  nextChapter={nextChapter}
                  jumpToChapter={jumpToChapter}
                  checkForNewChapters={checkForNewChapters}
                  isCheckingUpdates={isCheckingUpdates}
                  newChapterAlert={newChapterAlert}
                />
              )}

              {/* 2. Single Page & Double Page Spread Mode */}
              {(settings.readingMode === 'single' || settings.readingMode === 'spread') && (
                <SinglePageView
                  loadedChapters={loadedChapters}
                  activeChapterId={activeChapterId}
                  singlePageNum={singlePageNum}
                  setSinglePageNum={setSinglePageNum}
                  setActivePageNumber={setActivePageNumber}
                  handleSinglePagePrev={handleSinglePagePrev}
                  handleSinglePageNext={handleSinglePageNext}
                  handleReaderTap={handleReaderTap}
                  prevChapter={prevChapter}
                  nextChapter={nextChapter}
                  settings={settings}
                />
              )}
            </>
          )}
        </main>
      </div>

      {/* Floating Auto-Scroll HUD Controller */}
      <AutoScrollHud
        isAutoScrolling={isAutoScrolling}
        setIsAutoScrolling={setIsAutoScrolling}
        autoScrollSpeed={settings.autoScrollSpeed}
        updateSetting={updateSetting}
      />

      {/* Floating Bottom HUD */}
      <ReaderBottomHud
        controlsVisible={controlsVisible}
        isAutoScrolling={isAutoScrolling}
        mangaTitle={mangaTitle}
        mangaEnglishTitle={mangaEnglishTitle}
        activeChapterNumber={activeChapterNumber}
        settings={settings}
        clockTime={clockTime}
        batteryLevel={batteryLevel}
        bookmarked={bookmarked}
        toggleBookmark={toggleBookmark}
        showSettingsMenu={showSettingsMenu}
        setShowSettingsMenu={setShowSettingsMenu}
        setControlsVisible={setControlsVisible}
        activeTotalPages={activeTotalPages}
        activePageNumber={activePageNumber}
        handlePrevPage={handlePrevPage}
        handleNextPage={handleNextPage}
        scrollToPage={scrollToPage}
        prevChapter={prevChapter}
        nextChapter={nextChapter}
        handleHome={handleHome}
        onClose={onClose}
        jumpToChapter={jumpToChapter}
        showChapterMenu={showChapterMenu}
        setShowChapterMenu={setShowChapterMenu}
        scrollToTop={scrollToTop}
        handleReloadChapter={handleReloadCurrentChapter}
        isReloadingChapter={isReloadingChapter}
        readPages={loadedChapters[0]?.pages || []}
        readDurationMins={readDurationMins}
        readingPace={readingPace}
      />
    </div>
  );
}
