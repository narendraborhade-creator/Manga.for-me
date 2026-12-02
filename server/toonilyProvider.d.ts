export interface ToonilyListingItem {
  id: string;
  rawId: string;
  title: string;
  englishTitle: string;
  coverUrl: string;
  rawCoverUrl: string;
  sourceName: string;
  homeUrl: string;
  mangaUrl: string;
  status: string;
  latestChapter: string | null;
  tags: string[];
  contentWarning: string;
  isNsfw: boolean;
}

export interface ToonilyListingResult {
  items: ToonilyListingItem[];
  sourceId: string;
  sourceName: string;
  sourceUrl: string;
  cloudflareBlocked: boolean;
  error: string | null;
}

export interface ToonilyChapterItem {
  id: string;
  chapter: string;
  title: string;
  sourceUrl?: string;
}

export interface ToonilyDetailsResult {
  id: string;
  rawId?: string;
  postId?: string;
  title: string;
  englishTitle?: string;
  coverUrl: string;
  rawCoverUrl?: string;
  description?: string;
  author?: string;
  status?: string;
  tags?: string[];
  sourceName: string;
  homeUrl: string;
  mangaUrl: string;
  contentWarning: string;
  isNsfw: boolean;
  chapters: ToonilyChapterItem[];
  totalChapters: number;
  latestChapter?: string | null;
  cloudflareBlocked?: boolean;
  error?: string | null;
}

export interface ToonilyPageItem {
  pageNumber: number;
  url: string;
  originalUrl: string;
}

export interface ToonilyReadResult {
  chapterId: string;
  totalPages: number;
  pages: ToonilyPageItem[];
  sourceUrl: string;
  cloudflareBlocked?: boolean;
  warning?: string | null;
}

export const TOONILY_BASE_URL: string;
export function isAllowedToonilyUrl(rawUrl?: string): boolean;
export function resolveToonilySeriesUrl(mangaIdOrUrl?: string, baseOverride?: string): string;
export function resolveToonilyChapterUrl(chapterIdOrUrl?: string, mangaId?: string, chNum?: string, baseOverride?: string): string;
export function parseToonilyListingHtml(html?: string, baseUrl?: string): ToonilyListingItem[];
export function parseToonilyDetailsHtml(html?: string, seriesUrl?: string, mangaId?: string): ToonilyDetailsResult | null;
export function extractToonilyChaptersFromHtml(sourceHtml?: string, seriesUrl?: string, seriesToken?: string): ToonilyChapterItem[];
export function parseToonilyChapterPagesHtml(html?: string, chapterUrl?: string, chapterId?: string): ToonilyPageItem[];
export function getToonilyListingsDetailed(mode?: string, query?: string, page?: number, baseOverride?: string): Promise<ToonilyListingResult>;
export function getToonilyListings(mode?: string, query?: string, page?: number, baseOverride?: string): Promise<ToonilyListingItem[]>;
export function getToonilyDetails(mangaIdOrUrl?: string, refresh?: boolean, baseOverride?: string): Promise<ToonilyDetailsResult>;
export function getToonilyChapterPages(chapterIdOrUrl?: string, mangaId?: string, chNum?: string, baseOverride?: string): Promise<ToonilyReadResult>;
