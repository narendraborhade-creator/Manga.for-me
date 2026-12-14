import { sanitizeSafeUrl } from '../../server/htmlUtils.js';

// LocalStorage Keys
const KEYS = {
  BOOKMARKS: 'kuroneko_bookmarks_v1',
  HISTORY: 'kuroneko_history_v1',
  LAST_READ: 'kuroneko_last_read_v1',
  READER_SETTINGS: 'kuroneko_reader_settings_v1',
  UPDATES: 'kuroneko_chapter_updates_v1',
  UPDATE_SETTINGS: 'kuroneko_update_settings_v1',
  CATEGORIES: 'kuroneko_categories_v1',
  LIBRARY_DISPLAY_MODE: 'kuroneko_library_display_mode_v1',
  LIBRARY_SORT: 'kuroneko_library_sort_v1',
  TRACKING: 'kuroneko_tracking_v1',
};

// Default reader settings
export const DEFAULT_SETTINGS = {
  readingMode: 'webtoon', // 'webtoon' (vertical strip) | 'single' | 'double'
  dataSaver: false,
  fitMode: 'full', // 'full' (phone fit edge-to-edge) | 'width' (800px) | 'wide' (1020px)
  pageGap: 0, // 0 = continuous seamless strip with 0px gap
  readingDirection: 'ltr', // 'ltr' | 'rtl' (for single/double)
  continuousScroll: true, // Infinite continuous chapter scrolling (like Mihon)
  autoScrollSpeed: 2, // 1 = slow, 2 = normal, 3 = fast, 4 = turbo
  brightness: 100, // 40..100
  warmTint: 0, // 0..40 amber eye-care overlay opacity %
  zoomScale: 1, // 1 | 1.15 | 1.3 | 1.5
};

// Safe JSON parser
function safeGet(key, fallback) {
  try {
    const item = localStorage.getItem(key);
    return item ? JSON.parse(item) : fallback;
  } catch (e) {
    console.error(`Error loading ${key} from storage:`, e);
    return fallback;
  }
}

function safeSet(key, value) {
  try {
    localStorage.setItem(key, JSON.stringify(value));
    return true;
  } catch (e) {
    console.error(`Error saving ${key} to storage:`, e);
    return false;
  }
}

function getSourceBucket(id = '') {
  const s = String(id || '').toLowerCase();
  const colon = s.indexOf(':');
  if (colon > 0) return s.slice(0, colon);
  if (/^[0-9]+\//.test(s)) return 'mp';
  return '';
}

// ----------------- BOOKMARKS & LIBRARY -----------------
function getNormalizedMangaKey(id, title, englishTitle) {
  const raw = englishTitle || title || id || '';
  return raw
    .toLowerCase()
    .replace(/^(vortex|asura|webtoon|weebcentral|mangadex|mangakakalot|kakamanga|mangapill|toonily|wc|mk|md|kat|m18)\s*:\s*/i, '')
    .replace(/[^a-z0-9]+/g, '');
}

export const getBookmarks = () => {
  const raw = safeGet(KEYS.BOOKMARKS, {});
  const cleaned = {};
  for (const [key, b] of Object.entries(raw)) {
    if (!b || (!b.id && !b.title)) continue;
    cleaned[key] = b;
  }
  return cleaned;
};

export const setBookmark = (mangaId, mangaData, status = 'reading') => {
  if (!mangaId || !mangaData) return getBookmarks();
  const bookmarks = getBookmarks();
  const existingEntry = bookmarks[mangaId];
  let preservedCategory = existingEntry?.category || null;

  // Coalesce only explicit aliases or identical source+normalized-title keys (preserving user's category)
  const targetNorm = getNormalizedMangaKey(mangaId, mangaData.title, mangaData.englishTitle);
  const targetBucket = getSourceBucket(mangaId);
  for (const [k, existing] of Object.entries(bookmarks)) {
    if (k === mangaId) continue;
    const isExplicitAlias = (existing.aliasId && existing.aliasId === mangaId) || (mangaData.aliasId && mangaData.aliasId === k);
    const sameBucketTitle = targetBucket && getSourceBucket(k) === targetBucket && targetNorm &&
      getNormalizedMangaKey(existing.id, existing.title, existing.englishTitle) === targetNorm;
    if (isExplicitAlias || sameBucketTitle) {
      if (!preservedCategory && existing.category) preservedCategory = existing.category;
      delete bookmarks[k];
    }
  }

  const safeCover = sanitizeSafeUrl(mangaData.coverUrl || existingEntry?.coverUrl || '', { allowSafeImageData: true });
  const resolvedCategory = mangaData.category !== undefined ? (mangaData.category || null) : preservedCategory;

  bookmarks[mangaId] = {
    id: mangaId,
    aliasId: mangaData.aliasId || existingEntry?.aliasId || null,
    title: mangaData.title || existingEntry?.title || 'Manga',
    englishTitle: mangaData.englishTitle ?? existingEntry?.englishTitle ?? null,
    coverUrl: safeCover,
    latestChapter: mangaData.latestChapter || existingEntry?.latestChapter || 'Unknown',
    status, // 'reading', 'plan_to_read', 'completed', 'on_hold', 'favorite'
    category: resolvedCategory,
    updatedAt: new Date().toISOString(),
    rating: mangaData.rating ?? existingEntry?.rating ?? null,
  };
  safeSet(KEYS.BOOKMARKS, bookmarks);
  return bookmarks;
};

export const syncBookmarkLatestChapter = (mangaId, latestChapter, meta = {}) => {
  if (!mangaId || !latestChapter) return false;
  const bookmarks = getBookmarks();
  const targetNorm = getNormalizedMangaKey(mangaId, meta.title, meta.englishTitle);
  let targetKey = bookmarks[mangaId] ? mangaId : null;
  if (!targetKey) {
    for (const [k, b] of Object.entries(bookmarks)) {
      if (b.aliasId === mangaId || (targetNorm && getNormalizedMangaKey(b.id, b.title, b.englishTitle) === targetNorm)) {
        targetKey = k;
        break;
      }
    }
  }
  if (!targetKey) return false;
  const existing = bookmarks[targetKey];
  const nextNum = parseFloat(String(latestChapter).replace(/[^0-9.]/g, '')) || 0;
  const prevNum = parseFloat(String(existing.latestChapter || '').replace(/[^0-9.]/g, '')) || 0;
  if (nextNum > 0 && nextNum <= prevNum && existing.latestChapter && existing.latestChapter !== 'Unknown') {
    return false;
  }
  bookmarks[targetKey] = {
    ...existing,
    latestChapter: String(latestChapter),
    updatedAt: new Date().toISOString(),
  };
  safeSet(KEYS.BOOKMARKS, bookmarks);
  return true;
};

export const removeBookmark = (mangaId, title = '', englishTitle = '') => {
  const bookmarks = getBookmarks();
  const targetNorm = getNormalizedMangaKey(mangaId, title, englishTitle);
  delete bookmarks[mangaId];

  for (const [k, b] of Object.entries(bookmarks)) {
    if (b.aliasId === mangaId || (title && targetNorm && getNormalizedMangaKey(b.id, b.title, b.englishTitle) === targetNorm)) {
      delete bookmarks[k];
    }
  }

  safeSet(KEYS.BOOKMARKS, bookmarks);
  return bookmarks;
};

export const isBookmarked = (mangaId, title = '', englishTitle = '') => {
  if (!mangaId) return false;
  const bookmarks = getBookmarks();
  if (bookmarks[mangaId]) return true;
  const targetNorm = getNormalizedMangaKey(mangaId, title, englishTitle);
  return Object.values(bookmarks).some(
    (b) => b.aliasId === mangaId || (targetNorm && getNormalizedMangaKey(b.id, b.title, b.englishTitle) === targetNorm)
  );
};

export const getBookmarkStatus = (mangaId, title = '', englishTitle = '') => {
  if (!mangaId) return null;
  const bookmarks = getBookmarks();
  if (bookmarks[mangaId]) return bookmarks[mangaId].status;
  const targetNorm = getNormalizedMangaKey(mangaId, title, englishTitle);
  const found = Object.values(bookmarks).find(
    (b) => b.aliasId === mangaId || (targetNorm && getNormalizedMangaKey(b.id, b.title, b.englishTitle) === targetNorm)
  );
  return found?.status || null;
};

// ----------------- READING HISTORY & TRACKING -----------------
export const getHistory = () => safeGet(KEYS.HISTORY, []);

export const getLastRead = () => safeGet(KEYS.LAST_READ, null);

export const recordReadingProgress = ({
  mangaId,
  mangaTitle,
  mangaEnglishTitle = null,
  coverUrl,
  chapterId,
  chapterNumber,
  chapterTitle = '',
  totalChapters = null,
  currentPage = 1,
  totalPages = 1,
}) => {
  const timestamp = new Date().toISOString();
  const lastReadObj = {
    mangaId,
    mangaTitle,
    mangaEnglishTitle: mangaEnglishTitle || null,
    coverUrl,
    chapterId,
    chapterNumber,
    chapterTitle,
    totalChapters,
    currentPage,
    totalPages,
    updatedAt: timestamp,
  };

  // Update Last Read
  safeSet(KEYS.LAST_READ, lastReadObj);

  // Update History List
  const history = getHistory();
  const existingIdx = history.findIndex((item) => item.mangaId === mangaId);

  // Maintain list of read chapters for this manga
  let readChapters = [];
  if (existingIdx !== -1) {
    readChapters = history[existingIdx].readChapters || [];
    if (!readChapters.includes(chapterId)) {
      readChapters.push(chapterId);
    }
    history.splice(existingIdx, 1);
  } else {
    readChapters = [chapterId];
  }

  const updatedEntry = {
    ...lastReadObj,
    readChapters,
  };

  // Add to top of history
  history.unshift(updatedEntry);

  // Keep up to 100 recent items in history
  if (history.length > 100) {
    history.length = 100;
  }

  safeSet(KEYS.HISTORY, history);

  if (typeof window !== 'undefined') {
    try {
      window.dispatchEvent(
        new CustomEvent('kuroneko:reading_progress_updated', {
          detail: { lastRead: lastReadObj, history },
        })
      );
    } catch {
      // Ignore if not in browser environment
    }
  }

  return { lastRead: lastReadObj, history };
};

export const getReadChaptersForManga = (mangaId) => {
  const history = getHistory();
  const entry = history.find((item) => item.mangaId === mangaId);
  return entry ? entry.readChapters || [] : [];
};

export const clearHistory = () => {
  safeSet(KEYS.HISTORY, []);
  safeSet(KEYS.LAST_READ, null);
};

export const removeFromHistory = (mangaId) => {
  let history = getHistory();
  history = history.filter((item) => item.mangaId !== mangaId);
  safeSet(KEYS.HISTORY, history);

  const lastRead = getLastRead();
  if (lastRead && lastRead.mangaId === mangaId) {
    safeSet(KEYS.LAST_READ, history.length > 0 ? history[0] : null);
  }
};

// ----------------- READER SETTINGS -----------------
export const getReaderSettings = () => {
  const saved = safeGet(KEYS.READER_SETTINGS, {});
  // Migrate legacy default gap (8 or 10) to 0 for continuous seamless reading
  if (saved.pageGap === 8 || saved.pageGap === 10) {
    saved.pageGap = 0;
  }
  if (saved.readingMode === 'double') {
    saved.readingMode = 'spread';
  }
  return { ...DEFAULT_SETTINGS, ...saved };
};

export const saveReaderSettings = (settings) => {
  safeSet(KEYS.READER_SETTINGS, settings);
};

// ----------------- EXPORT / IMPORT BACKUP -----------------
export const exportData = () => {
  return JSON.stringify(
    {
      version: 2,
      bookmarks: getBookmarks(),
      history: getHistory(),
      lastRead: getLastRead(),
      readerSettings: getReaderSettings(),
      categories: getCategories(),
      libraryDisplayMode: getLibraryDisplayMode(),
      librarySort: getLibrarySort(),
      tracking: getMihonTracking(),
      exportedAt: new Date().toISOString(),
    },
    null,
    2
  );
};

export const importData = (jsonString) => {
  try {
    const data = JSON.parse(jsonString);
    if (!data || typeof data !== 'object' || Array.isArray(data)) return false;

    const cleanCover = (u) => {
      if (!u || typeof u !== 'string') return '';
      if (u.startsWith('/api/image-proxy?')) return u;
      return sanitizeSafeUrl(u, { allowSafeImageData: true }) || '';
    };

    if (data.bookmarks && typeof data.bookmarks === 'object' && !Array.isArray(data.bookmarks)) {
      const sanitizedBookmarks = {};
      for (const [k, b] of Object.entries(data.bookmarks)) {
        if (!k || !b || typeof b !== 'object' || k === '__proto__' || k === 'constructor') continue;
        sanitizedBookmarks[k] = {
          ...b,
          id: String(b.id || k),
          title: String(b.title || 'Manga'),
          coverUrl: cleanCover(b.coverUrl),
        };
      }
      safeSet(KEYS.BOOKMARKS, sanitizedBookmarks);
    }
    if (Array.isArray(data.history)) {
      const sanitizedHistory = data.history
        .filter((h) => h && typeof h === 'object' && h.mangaId)
        .slice(0, 100)
        .map((h) => ({ ...h, coverUrl: cleanCover(h.coverUrl) }));
      safeSet(KEYS.HISTORY, sanitizedHistory);
    }
    if (data.lastRead && typeof data.lastRead === 'object' && data.lastRead.mangaId) {
      safeSet(KEYS.LAST_READ, { ...data.lastRead, coverUrl: cleanCover(data.lastRead.coverUrl) });
    }
    if (data.readerSettings && typeof data.readerSettings === 'object' && !Array.isArray(data.readerSettings)) {
      safeSet(KEYS.READER_SETTINGS, { ...DEFAULT_SETTINGS, ...data.readerSettings });
    }
    if (Array.isArray(data.updates)) {
      safeSet(KEYS.UPDATES, data.updates.slice(0, 50));
    }
    if (Array.isArray(data.categories)) {
      const cleanCats = data.categories
        .filter((c) => typeof c === 'string' && c.trim() && c.trim().toLowerCase() !== 'downloads')
        .map((c) => c.trim());
      if (cleanCats.length > 0) saveCategories(cleanCats);
    }
    if (typeof data.libraryDisplayMode === 'string') saveLibraryDisplayMode(data.libraryDisplayMode);
    if (typeof data.librarySort === 'string') saveLibrarySort(data.librarySort);
    if (data.tracking && typeof data.tracking === 'object' && !Array.isArray(data.tracking)) {
      saveMihonTracking(data.tracking);
    }
    return true;
  } catch (e) {
    console.error('Failed to import data:', e);
    return false;
  }
};

// Encode JSON data safely into base64 for 1-click URL transfer
export const encodeDataForUrl = (jsonString) => {
  try {
    return btoa(
      encodeURIComponent(jsonString).replace(/%([0-9A-F]{2})/g, (_, p1) =>
        String.fromCharCode(parseInt(p1, 16))
      )
    );
  } catch (e) {
    console.error('encodeDataForUrl error:', e);
    return null;
  }
};

// Decode base64 URL payload into JSON string
export const decodeDataFromUrl = (b64String) => {
  try {
    return decodeURIComponent(
      atob(b64String)
        .split('')
        .map((c) => '%' + ('00' + c.charCodeAt(0).toString(16)).slice(-2))
        .join('')
    );
  } catch (e) {
    console.error('decodeDataFromUrl error:', e);
    return null;
  }
};

// ----------------- CHAPTER UPDATES & NOTIFICATIONS -----------------
export const getUpdates = () => safeGet(KEYS.UPDATES, []);

export const saveUpdates = (updates) => {
  safeSet(KEYS.UPDATES, updates);
};

export const addUpdateNotification = (notif) => {
  const updates = getUpdates();
  // Don't duplicate exact same manga and chapter notification
  const exists = updates.some(
    (u) => u.mangaId === notif.mangaId && String(u.chapterNumber) === String(notif.chapterNumber)
  );
  if (!exists) {
    const newEntry = {
      id: `${notif.mangaId}_ch_${notif.chapterNumber}_${Date.now()}`,
      ...notif,
      detectedAt: new Date().toISOString(),
      read: false,
    };
    updates.unshift(newEntry);
    // Keep max 50 recent update notifications
    if (updates.length > 50) updates.length = 50;
    saveUpdates(updates);
    return newEntry;
  }
  return null;
};

export const markUpdateAsRead = (updateId) => {
  const updates = getUpdates();
  const updated = updates.map((u) => (u.id === updateId ? { ...u, read: true } : u));
  saveUpdates(updated);
  return updated;
};

export const markAllUpdatesAsRead = () => {
  const updates = getUpdates();
  const updated = updates.map((u) => ({ ...u, read: true }));
  saveUpdates(updated);
  return updated;
};

export const clearUpdates = () => {
  safeSet(KEYS.UPDATES, []);
};

export const getUpdateSettings = () => {
  return safeGet(KEYS.UPDATE_SETTINGS, {
    autoCheck: true,
    intervalMinutes: 15,
    browserNotifications: false,
    lastCheckedAt: null,
  });
};

export const saveUpdateSettings = (settings) => {
  safeSet(KEYS.UPDATE_SETTINGS, settings);
};

// ----------------- MIHON CATEGORIES & DISPLAY -----------------
export const DEFAULT_CATEGORIES = [
  'All',
  'Reading',
  'Plan to Read',
  'Completed',
  'On Hold',
  'Favorites',
];

export const getCategories = () => {
  return safeGet(KEYS.CATEGORIES, DEFAULT_CATEGORIES);
};

export const saveCategories = (categories) => {
  safeSet(KEYS.CATEGORIES, categories);
  if (typeof window !== 'undefined') {
    try {
      window.dispatchEvent(new CustomEvent('kuroneko:categories_updated', { detail: { categories } }));
    } catch {}
  }
};

export const addCategory = (name) => {
  if (!name || !name.trim()) return getCategories();
  const trimmed = name.trim();
  if (trimmed.toLowerCase() === 'downloads') return getCategories();
  const cats = getCategories();
  if (!cats.some((c) => c.toLowerCase() === trimmed.toLowerCase())) {
    cats.push(trimmed);
    saveCategories(cats);
  }
  return cats;
};

export const deleteCategory = (name) => {
  const cats = getCategories().filter((c) => c !== name && c !== 'All');
  saveCategories(cats);
  return cats;
};

export const getLibraryDisplayMode = () => {
  return safeGet(KEYS.LIBRARY_DISPLAY_MODE, 'comfortable'); // 'comfortable' | 'compact' | 'cover_only' | 'list'
};

export const saveLibraryDisplayMode = (mode) => {
  safeSet(KEYS.LIBRARY_DISPLAY_MODE, mode);
};

export const getLibrarySort = () => {
  return safeGet(KEYS.LIBRARY_SORT, 'alpha_asc'); // 'alpha_asc' | 'alpha_desc' | 'unread' | 'total_ch' | 'last_read'
};

export const saveLibrarySort = (sort) => {
  safeSet(KEYS.LIBRARY_SORT, sort);
};

// ----------------- MIHON TRACKING (ANILIST / MAL) -----------------
export const getMihonTracking = () => {
  return safeGet(KEYS.TRACKING, {
    anilist: { connected: false, username: '', token: '' },
    mal: { connected: false, username: '' },
  });
};

export const saveMihonTracking = (tracking) => {
  safeSet(KEYS.TRACKING, tracking);
};

