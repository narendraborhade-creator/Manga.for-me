import dns from 'node:dns';
try { dns.setDefaultResultOrder?.('ipv4first'); } catch {}
import { 
  searchWebtoons, 
  getWebtoonDetails, 
  getWebtoonChapterPages, 
  WEBTOON_CATALOG 
} from './webtoonProvider.js';
import {
  searchWeebCentral,
  getPopularWeebCentral,
  getLatestUpdatesWeebCentral,
  getRecentlyAddedWeebCentral,
  getWeebCentralDetails,
  getWeebCentralChapterPages
} from './weebcentralProvider.js';
import {
  searchFlame,
  getPopularFlame,
  getFlameDetails,
  getFlameChapterPages
} from './flameProvider.js';
import {
  searchThunder,
  getPopularThunder,
  getThunderDetails,
  getThunderChapterPages
} from './thunderProvider.js';
import {
  searchAsura,
  getPopularAsura,
  getAsuraDetails,
  getAsuraChapterPages
} from './asuraProvider.js';
import {
  searchVortex,
  getPopularVortex,
  getVortexDetails,
  getVortexChapterPages
} from './vortexProvider.js';
import {
  searchMangaDex,
  getPopularMangaDex,
  getLatestMangaDex,
  getNewlyAddedMangaDex,
  getMangaDexDetails,
  getMangaDexChapterPages,
  getMangaDexRecommendations
} from './mangadexProvider.js';
import {
  getPopularMangaKakalot,
  getLatestMangaKakalot,
  searchMangaKakalot,
  getMangaKakalotDetails,
  getMangaKakalotChapterPages
} from './mangakakalotProvider.js';
import { getMangaNews } from './newsProvider.js';
import {
  searchMangaKatana,
  getPopularMangaKatana,
  getLatestMangaKatana,
  getMangaKatanaDetails,
  getMangaKatanaChapterPages
} from './mangakatanaProvider.js';
import { decodeHtml, cleanTitle, getFallbackCover, deduplicateChapters, detectChapterGaps, mergeAndDeduplicateChapters, isMachineId, isBlockedHtml as isBlockedHtmlServer } from './htmlUtils.js';
import {
  getToonilyListingsDetailed,
  getToonilyDetails,
  getToonilyChapterPages,
  isAllowedToonilyUrl
} from './toonilyProvider.js';

// Server-side provider for complete manga chapters and pages
const USER_AGENT = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36';

const HEADERS = {
  'User-Agent': USER_AGENT,
  'Accept': 'text/html,application/xhtml+xml,application/xml;q=0.9,image/avif,image/webp,*/*;q=0.8',
  'Accept-Language': 'en-US,en;q=0.9',
};

const BASE_URL = 'https://mangapill.com';

// In-memory cache to ensure fast responses
const cache = new Map();
const CACHE_TTL = 1000 * 60 * 15; // 15 minutes

function getCached(key) {
  const item = cache.get(key);
  if (item && Date.now() - item.time < CACHE_TTL) {
    return item.data;
  }
  return null;
}

function setCache(key, data) {
  cache.set(key, { data, time: Date.now() });
}

// Curated Top Masterpieces for Spotlight with verified high-res artwork and complete 1000+ chapter archives
export const FEATURED_MANGA = [
  {
    id: 'kat:one-piece.49',
    title: 'One Piece',
    latestChapter: '1198',
    totalChapters: 1209,
    coverUrl: 'https://s4.anilist.co/file/anilistcdn/media/manga/cover/large/bx30013-BeslEMqiPhlk.jpg',
    status: 'Ongoing',
    score: '9.3',
    year: '1997',
    author: 'Eiichiro Oda',
    description: 'Gol D. Roger was known as the "Pirate King", the strongest and most infamous being to have sailed the Grand Line. Monkey D. Luffy sets sail in search of the legendary One Piece treasure!',
    tags: ['Action', 'Adventure', 'Fantasy', 'Shounen'],
    sourceName: 'MangaKatana',
    provider: 'mangakatana',
  },
  {
    id: 'kat:berserk.1087',
    title: 'Berserk',
    latestChapter: '386',
    totalChapters: 404,
    coverUrl: 'https://s4.anilist.co/file/anilistcdn/media/manga/cover/large/bx30002-Cul4OeN7bYtn.jpg',
    status: 'Ongoing',
    score: '9.5',
    year: '1989',
    author: 'Kentaro Miura',
    description: 'Guts, known as the Black Swordsman, seeks sanctuary from demonic forces that pursue him and vengeance against the man who branded him an unholy sacrifice.',
    tags: ['Action', 'Dark Fantasy', 'Horror', 'Seinen'],
    sourceName: 'MangaKatana',
    provider: 'mangakatana',
  },
  {
    id: 'kat:chainsaw-man.21890',
    title: 'Chainsaw Man',
    latestChapter: '232',
    totalChapters: 232,
    coverUrl: 'https://s4.anilist.co/file/anilistcdn/media/manga/cover/large/bx105778-euxXZEIfDY2u.png',
    status: 'Ongoing',
    score: '8.9',
    year: '2018',
    author: 'Tatsuki Fujimoto',
    description: 'Denji is a young man living in poverty with his chainsaw demon Pochita, until an unholy union transforms him into Chainsaw Man!',
    tags: ['Action', 'Supernatural', 'Gore', 'Shounen'],
    sourceName: 'MangaKatana',
    provider: 'mangakatana',
  },
  {
    id: 'kat:jujutsu-kaisen.20224',
    title: 'Jujutsu Kaisen',
    latestChapter: '271',
    totalChapters: 271,
    coverUrl: 'https://s4.anilist.co/file/anilistcdn/media/manga/cover/large/bx101517-H3TdM3g5ZUe9.jpg',
    status: 'Completed',
    score: '8.8',
    year: '2018',
    author: 'Gege Akutami',
    description: 'Yuji Itadori swallows a cursed talisman—the finger of Ryomen Sukuna—and becomes caught in the deadly world of Jujutsu Sorcerers.',
    tags: ['Action', 'Supernatural', 'Dark Fantasy'],
    sourceName: 'MangaKatana',
    provider: 'mangakatana',
  },
  {
    id: 'kat:boruto-two-blue-vortex.27005',
    title: 'Boruto: Two Blue Vortex',
    latestChapter: '44',
    totalChapters: 44,
    coverUrl: 'https://s4.anilist.co/file/anilistcdn/media/manga/cover/large/bx168468-FEo5x1ZZyWj4.png',
    status: 'Ongoing',
    score: '8.7',
    year: '2023',
    author: 'Masashi Kishimoto',
    description: 'Three years have passed since the fateful memory distortion. Boruto Uzumaki returns as a rogue warrior facing Omnipotence.',
    tags: ['Action', 'Ninja', 'Shounen'],
    sourceName: 'MangaKatana',
    provider: 'mangakatana',
  },
  {
    id: 'kat:kagurabachi.27050',
    title: 'Kagurabachi',
    latestChapter: '70',
    totalChapters: 70,
    coverUrl: 'https://s4.anilist.co/file/anilistcdn/media/manga/cover/large/bx169355-5pqzh1Wb4NOQ.png',
    status: 'Ongoing',
    score: '8.9',
    year: '2023',
    author: 'Takeru Hokazono',
    description: 'Chihiro spends his days training under his swordsmith father until tragedy strikes. Armed with an enchanted katana, his quest for vengeance begins.',
    tags: ['Action', 'Supernatural', 'Swordplay'],
    sourceName: 'MangaKatana',
    provider: 'mangakatana',
  },
];

// Helper for fetch with timeout to prevent Vercel 10s hang
async function fetchWithTimeout(url, options = {}, timeoutMs = 4000) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(url, { ...options, signal: controller.signal });
    return res;
  } finally {
    clearTimeout(timer);
  }
}

// Quality ranking weights for providers (higher is better for complete unskipped chapters)
export const PROVIDER_QUALITY_SCORE = {
  weebcentral: 100,
  mangakatana: 98,
  flame: 95,
  thunder: 92,
  asura: 90,
  vortex: 85,
  mangakakalot: 80,
  mangadex: 75,
  webtoon: 65,
  mangapill: 95,
};

/**
 * Robust title normalization key to deduplicate identical series across different sources.
 * Strips bracketed tags, season annotations, trailing suffixes, and leading articles.
 */

export const KNOWN_CHAPTER_COUNTS = {
  'lookism': 633,
  'tower of god': 653,
  'wind breaker': 557,
  'eleceed': 425,
  'mercenary enrollment': 230,
  'teenage mercenary': 230,
  'nano machine': 230,
  'the beginning after the end': 190,
  'tbate': 190,
  'return of the mount hua sect': 150,
  'reincarnation of the suicidal battle god': 110,
  'doom breaker': 110,
  'reaper of the drifting moon': 215,
  'murim login': 190,
  'a fortune-telling princess': 176,
  'the despised stepmother begins her second life': 35,
  'the despised stepmother': 35,
  'the stepmother has left': 35,
  'the step mother has left': 35,
  'the step mother\'s began her second life': 35,
  'stepmother second life': 35,
  'stepmother': 35,
  'my in-laws are obsessed with me': 130,
  'my in laws are obsessed with me': 130,
  'solo leveling': 200,
  'omniscient reader': 240,
  'omniscient readers viewpoint': 240,
  'damn reincarnation': 85,
  'surviving the game as a barbarian': 100,
  'barbarian': 100,
  'the greatest estate developer': 180,
  'greatest estate developer': 180,
  'estate developer': 180,
  'one piece': 1120,
  'berserk': 376,
  'naruto': 700,
  'bleach': 686,
  'jujutsu kaisen': 271,
  'chainsaw man': 180,
  'death note': 108,
  'one-punch man': 215,
  'one punch man': 215,
  'tokyo ghoul': 143,
  'black clover': 375,
  'blue lock': 280,
  'sakamoto days': 190,
  'oshi no ko': 166,
  'haikyuu': 402,
  'dragon ball super': 103,
  'fortune-telling princess': 176,
  'fortune telling princess': 176,
  'world\'s strongest troll': 197,
  'worlds strongest troll': 197,
  'the world\'s strongest troll': 197,
  'the worlds strongest troll': 197,
  'world-s-strongest-troll': 197,
  'mount hua': 150,
  'demon slayer': 205,
  'attack on titan': 139,
  'hunter x hunter': 400,
  'spy x family': 105,
  'frieren': 135,
  'dandadan': 180,
  'kaiju no 8': 115,
  'vinland saga': 215,
  'vagabond': 327,
  'kingdom': 815,
  'overgeared': 230,
  'sss class suicide hunter': 120,
  'tomb raider king': 411,
  'magic emperor': 600,
  'martial peak': 3700,
  'tales of demons and gods': 480,
  'apotheosis': 1100,
  'leveling with the gods': 120,
  'pick me up': 115,
  'second life ranker': 170,
  'the boxer': 104,
  'sweet home': 141,
  'bastard': 94,
  'weak hero': 267,
  'god of high school': 572,
  'noblesse': 544,
  'hardcore leveling warrior': 320,
  'reformation of the deadbeat noble': 125,
  'swordmasters youngest son': 130,
  'standard of reincarnation': 115,
  'terminally ill genius dark knight': 95,
  'legend of the northern blade': 190,
  'peerless dad': 275,
  'gosu': 233,
  'poison dragon': 150,
  'lightning degree': 180,
  'wandering warrior of wudang': 140,
  'infinite mage': 95,
};

export function getKnownChapterCount(title) {
  if (!title) return null;
  const t = String(title).toLowerCase().replace(/[^a-z0-9]/g, ' ').replace(/\s+/g, ' ').trim();
  for (const [key, count] of Object.entries(KNOWN_CHAPTER_COUNTS)) {
    const cleanKey = key.toLowerCase().replace(/[^a-z0-9]/g, ' ').replace(/\s+/g, ' ').trim();
    if (t === cleanKey || t.includes(cleanKey) || cleanKey.includes(t)) return count;
  }
  return null;
}

// Direct alias resolution for top series with verified unskipped chapter archives
export const VERIFIED_COMPLETE_ALIASES = {
  // Top Jump & Masterpiece Mangas
  '2/one-piece': 'kat:one-piece.49',
  'one-piece': 'kat:one-piece.49',
  '1/berserk': 'kat:berserk.1087',
  'berserk': 'kat:berserk.1087',
  'wc:01J76XY7EF75DJNQCV04HTPDZK': 'kat:berserk.1087',
  '01J76XY7EF75DJNQCV04HTPDZK': 'kat:berserk.1087',
  '5/naruto': 'kat:naruto.1205',
  'naruto': 'kat:naruto.1205',
  '3/bleach': 'kat:bleach.47',
  'bleach': 'kat:bleach.47',
  '2085/jujutsu-kaisen': 'kat:jujutsu-kaisen.20224',
  'jujutsu-kaisen': 'kat:jujutsu-kaisen.20224',
  'wc:01J76XYCERXE60T7FKXVCCAQ0H': 'kat:jujutsu-kaisen.20224',
  '01J76XYCERXE60T7FKXVCCAQ0H': 'kat:jujutsu-kaisen.20224',
  '723/chainsaw-man': 'kat:chainsaw-man.21890',
  'chainsaw-man': 'kat:chainsaw-man.21890',
  'wc:01J76XYCRVY3QGYAMRR3STW941': 'kat:chainsaw-man.21890',
  '01J76XYCRVY3QGYAMRR3STW941': 'kat:chainsaw-man.21890',
  'boruto': 'kat:boruto-two-blue-vortex.27005',
  'boruto-two-blue-vortex': 'kat:boruto-two-blue-vortex.27005',
  'wc:01J76XYBNEJ5EGK9ZEP3YS0PMH': 'kat:boruto-two-blue-vortex.27005',
  '01J76XYBNEJ5EGK9ZEP3YS0PMH': 'kat:boruto-two-blue-vortex.27005',
  'kagurabachi': 'kat:kagurabachi.27050',
  'wc:01J76XYGGM22WZP7T4TKA4ZFAF': 'kat:kagurabachi.27050',
  '01J76XYGGM22WZP7T4TKA4ZFAF': 'kat:kagurabachi.27050',
  'kingdom': 'kat:kingdom.143',
  '8/kingdom': 'kat:kingdom.143',
  'solo-leveling': 'wc:01J76XYCPSY3C4BNPBRY8JMCBE',
  'webtoon:solo': 'wc:01J76XYCPSY3C4BNPBRY8JMCBE',
  'webtoon:solo-leveling': 'wc:01J76XYCPSY3C4BNPBRY8JMCBE',
  'omniscient-reader': 'wc:01J76XYDMWWJX3T4BFWR84FQQK',
  'webtoon:orv': 'wc:01J76XYDMWWJX3T4BFWR84FQQK',
  'webtoon:omniscient-reader': 'wc:01J76XYDMWWJX3T4BFWR84FQQK',
  'omniscient-readers-viewpoint': 'wc:01J76XYDMWWJX3T4BFWR84FQQK',

  // Top Webtoons & Manhwa with Complete Katana / Scanlation Archives
  'lookism': 'kat:lookism.693',
  'webtoon:lookism': 'kat:lookism.693',
  'wc:01J76XYBD282Y3XKX0KRGD64Q5': 'kat:lookism.693',
  '01J76XYBD282Y3XKX0KRGD64Q5': 'kat:lookism.693',
  'tower-of-god': 'kat:tower-of-god.465',
  'webtoon:tower-of-god': 'kat:tower-of-god.465',
  'wc:01J76XY7M0W9WWJ55VJYYB2J1S': 'kat:tower-of-god.465',
  '01J76XY7M0W9WWJ55VJYYB2J1S': 'kat:tower-of-god.465',
  'wind-breaker': 'kat:wind-breaker.467',
  'webtoon:wind-breaker': 'kat:wind-breaker.467',
  'wc:01J76XYA1TQYKV6W4BCMR2WD5M': 'kat:wind-breaker.467',
  '01J76XYA1TQYKV6W4BCMR2WD5M': 'kat:wind-breaker.467',
  'eleceed': 'kat:eleceed.115',
  'webtoon:eleceed': 'kat:eleceed.115',
  'wc:01J76XYD3Q2Q7HYYMB3FSDPSKC': 'kat:eleceed.115',
  '01J76XYD3Q2Q7HYYMB3FSDPSKC': 'kat:eleceed.115',
  'mercenary-enrollment': 'kat:mercenary-enrollment.25375',
  'webtoon:mercenary-enrollment': 'kat:mercenary-enrollment.25375',
  'teenage-mercenary': 'kat:mercenary-enrollment.25375',
  'wc:01J76XYEA95PG5AVMCKC9TK492': 'kat:mercenary-enrollment.25375',
  '01J76XYEA95PG5AVMCKC9TK492': 'kat:mercenary-enrollment.25375',

  // Reincarnation & Action manhwa
  'damn-reincarnation': 'wc:01J76XYG12YTB3J27FVBM256V8',
  'my-blasted-reincarnation': 'wc:01J76XYG12YTB3J27FVBM256V8',
  'my-blasted-reincarnated-life': 'wc:01J76XYG12YTB3J27FVBM256V8',
  'asura:damn-reincarnation-3ebcc5a9': 'wc:01J76XYG12YTB3J27FVBM256V8',
  'nano-machine': 'wc:01J76XYDT7H7ANER8KJG5R9SJV',
  'webtoon:nano-machine': 'wc:01J76XYDT7H7ANER8KJG5R9SJV',
  'asura:nano-machine-ab39de10': 'wc:01J76XYDT7H7ANER8KJG5R9SJV',
  'the-beginning-after-the-end': 'thunder:the-beginning-after-the-end',
  'tbate': 'thunder:the-beginning-after-the-end',
  'doom-breaker': 'wc:01J76XYEZ1BQJM22H3RREE1XMG',
  'reincarnation-of-the-suicidal-battle-god': 'wc:01J76XYEZ1BQJM22H3RREE1XMG',
  'asura:reincarnation-of-the-suicidal-battle-god-ab39de10': 'wc:01J76XYEZ1BQJM22H3RREE1XMG',
  'mount-hua': 'wc:01J76XYEVCSS5ANBCJZ4ZF9P65',
  'return-of-the-mount-hua-sect': 'wc:01J76XYEVCSS5ANBCJZ4ZF9P65',
  'asura:return-of-the-mount-hua-sect-ab39de10': 'wc:01J76XYEVCSS5ANBCJZ4ZF9P65',
  'reaper-of-the-drifting-moon': 'asura:reaper-of-the-drifting-moon-ab39de10',
  'murim-login': 'asura:murim-login-ab39de10',
  'barbarian': 'wc:01J76XYG976314R2DM2DKQRBGS',
  'surviving-game-barbarian': 'wc:01J76XYG976314R2DM2DKQRBGS',
  'asura:surviving-game-barbarian': 'wc:01J76XYG976314R2DM2DKQRBGS',
  'estate-developer': 'wc:01J76XYF6V9BDFSRRTY2C65SBS',
  'asura:greatest-estate-developer': 'wc:01J76XYF6V9BDFSRRTY2C65SBS',
  'my-in-laws-are-obsessed-with-me': 'wc:01J76XYFAESZTJT5AQ1SPFKYXR',
  'a-fortune-telling-princess': 'webtoon:fortune-telling-princess',
  'fortune-telling-princess': 'webtoon:fortune-telling-princess',
  'md:0ba6b85e-3e87-454a-b81d-1040468248e1': 'webtoon:fortune-telling-princess',
  'the-despised-stepmother-begins-her-second-life': 'webtoon:stepmother-second-life',
  'the-despised-stepmother': 'webtoon:stepmother-second-life',
  'stepmother-second-life': 'webtoon:stepmother-second-life',
  'the-stepmother-has-left': 'kat:a-stepmothers-fairy-tale.23902',
  'the stepmother has left': 'kat:a-stepmothers-fairy-tale.23902',
  'a-stepmothers-fairy-tale': 'kat:a-stepmothers-fairy-tale.23902',
  'the-fantasie-of-a-stepmother': 'kat:a-stepmothers-fairy-tale.23902',
  'a-stepmothers-marchen': 'kat:a-stepmothers-fairy-tale.23902',
  'wc:01J76XYDQ9JTWW4THBJWPXNJ9H': 'kat:a-stepmothers-fairy-tale.23902',
  '01J76XYDQ9JTWW4THBJWPXNJ9H': 'kat:a-stepmothers-fairy-tale.23902',
  'wc:01J76XY7KT7J224EBK6J816Y1Q': 'kat:one-punch-man.3262',
  '01J76XY7KT7J224EBK6J816Y1Q': 'kat:one-punch-man.3262',
  'wc:01J76XYD7E91K8QP6CY0Y53900': 'kat:blue-lock.22237',
  '01J76XYD7E91K8QP6CY0Y53900': 'kat:blue-lock.22237',
  'wc:01J76XYE3130E1W5HKTJ7VD912': 'kat:sakamoto-days.24831',
  '01J76XYE3130E1W5HKTJ7VD912': 'kat:sakamoto-days.24831',
  'wc:01J76XYE23859ZWDP7BJ520AKY': 'kat:the-beginning-after-the-end.21950',
  '01J76XYE23859ZWDP7BJ520AKY': 'kat:the-beginning-after-the-end.21950',
  'webtoon:ks:my-in-laws-are-obsessed-with-me': 'wc:01J76XYFAESZTJT5AQ1SPFKYXR',
  'md:c44b5b1d-60cf-4faf-be2c-0a807200358f': 'wc:01J76XYFAESZTJT5AQ1SPFKYXR',
  'c44b5b1d-60cf-4faf-be2c-0a807200358f': 'wc:01J76XYFAESZTJT5AQ1SPFKYXR',
  'wc:01J76XYFAESZTJT5AQ1SPFKYXR': 'wc:01J76XYFAESZTJT5AQ1SPFKYXR',
  '01J76XYFAESZTJT5AQ1SPFKYXR': 'wc:01J76XYFAESZTJT5AQ1SPFKYXR',
  'surviving-the-game-as-a-barbarian': 'asura:surviving-the-game-as-a-barbarian-ab39de10',
  'greatest-estate-developer': 'asura:the-greatest-estate-developer-ab39de10',
  'the-greatest-estate-developer': 'asura:the-greatest-estate-developer-ab39de10',
  'md:eee25eb6-591b-40a4-a2aa-f4ab68169795': 'thunder:forget-about-the-succession-im-here-to-heal',
  'eee25eb6-591b-40a4-a2aa-f4ab68169795': 'thunder:forget-about-the-succession-im-here-to-heal',
  'to-hell-with-being-heir': 'thunder:forget-about-the-succession-im-here-to-heal',

  // World's Strongest Troll (All 198 complete chapters)
  'asura:worlds-strongest-troll-f212c582': 'wc:01J76XYGVNHEER7G6M90C6YCTW',
  'asura:worlds-strongest-troll': 'wc:01J76XYGVNHEER7G6M90C6YCTW',
  'worlds-strongest-troll-f212c582': 'wc:01J76XYGVNHEER7G6M90C6YCTW',
  'worlds-strongest-troll': 'wc:01J76XYGVNHEER7G6M90C6YCTW',
  'world-s-strongest-troll': 'wc:01J76XYGVNHEER7G6M90C6YCTW',
  'the-worlds-strongest-troll': 'wc:01J76XYGVNHEER7G6M90C6YCTW',
  'the-world-s-strongest-troll': 'wc:01J76XYGVNHEER7G6M90C6YCTW',
  'wc:01J76XYGVNHEER7G6M90C6YCTW': 'wc:01J76XYGVNHEER7G6M90C6YCTW',
  '01J76XYGVNHEER7G6M90C6YCTW': 'wc:01J76XYGVNHEER7G6M90C6YCTW',
};

export function normalizeTitleKey(str) {
  if (!str) return '';
  return str
    .toLowerCase()
    .replace(/\s*[\(\[\{](?:official|fan colored|colored|webtoon|manhwa|manhua|novel|scanlation|book version)[\)\]\}]/gi, '')
    .replace(/\s*-\s*(?:official|fan colored|colored|webtoon|manhwa|manhua|novel|scanlation).*$/gi, '')
    .replace(/^(the|a|an)\s+/i, '')
    .replace(/\s*-(?:san|kun|chan|sama|dono)\b/gi, '')
    .replace(/\b([a-z0-9]{3,})(?:san|kun|chan|sama|dono)\b/gi, '$1')
    .replace(/\s*season\s*[0-9]+/gi, '')
    .replace(/\s*s[0-9]+\b/gi, '')
    .replace(/\s*part\s*[0-9]+/gi, '')
    .replace(/na honjaman level[\s-]*up/i, 'solo leveling')
    .replace(/omniscient reader['’]?s?(\s+viewpoint)?/i, 'omniscient reader')
    .replace(/reincarnation of the suicidal battle god/i, 'doom breaker')
    .replace(/my blasted reincarnat(ion|ed life)/gi, 'damn reincarnation')
    .replace(/bireomeogeul hwansaeng/gi, 'damn reincarnation')
    .replace(/(to hell with being heir.*|hugyeja neun moreugetgo healing.*|forget about the succession.*)/gi, 'forget about succession')
    .replace(/(jeomgwaeboneun gongnyeonim|fortune[\s-]*telling lady)/gi, 'fortune telling princess')
    .replace(/fortune[\s-]*telling princess/gi, 'fortune telling princess')
    .replace(/komi[\s-]*san wa komyushou desu/gi, 'komi cant communicate')
    .replace(/kaoru hana wa rin to saku/gi, 'fragrant flower blooms with dignity')
    .replace(/the fragrant flower blooms with dignity/gi, 'fragrant flower blooms with dignity')
    .replace(/sousou no frieren/gi, 'frieren beyond journeys end')
    .replace(/boku no hero academia/gi, 'my hero academia')
    .replace(/kimetsu no yaiba/gi, 'demon slayer')
    .replace(/shingeki no kyojin/gi, 'attack on titan')
    .replace(/[^\p{L}\p{N}\s]/gu, '')
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * Compute composite quality and completeness score for a manga card
 */

export function extractNumericChapter(val) {
  if (typeof val === 'number') return isNaN(val) ? 0 : val;
  if (!val) return 0;
  const match = String(val).match(/([0-9]+(?:\.[0-9]+)?)/);
  if (!match) return 0;
  const num = parseFloat(match[1]);
  if (num >= 1990 && num <= 2030) return 0; // Exclude year promos
  return isNaN(num) ? 0 : num;
}

export function computeSourceScore(item) {
  if (!item) return 0;
  const prov = item.provider || (
    item.id?.startsWith('wc:') ? 'weebcentral' :
    item.id?.startsWith('kat:') ? 'mangakatana' :
    item.id?.startsWith('flame:') ? 'flame' :
    item.id?.startsWith('thunder:') ? 'thunder' :
    item.id?.startsWith('md:') ? 'mangadex' :
    item.id?.startsWith('asura:') ? 'asura' :
    item.id?.startsWith('vortex:') ? 'vortex' :
    item.id?.startsWith('mk:') ? 'mangakakalot' :
    item.id?.startsWith('webtoon:') ? 'webtoon' : 'mangapill'
  );
  let score = PROVIDER_QUALITY_SCORE[prov] || 50;

  // Extract numeric chapter count from totalChapters or latestChapter
  const chCount = extractNumericChapter(item.totalChapters) || extractNumericChapter(item.latestChapter);

  if (chCount > 0) {
    // Strongly prioritize the source with the most complete and latest chapters (e.g. 54 vs 32)
    score += chCount * 10;
  }

  if (item.coverUrl && !item.coverUrl.includes('nocover') && !item.coverUrl.includes('placeholder')) {
    score += 15;
  }
  return score;
}

/**
 * Deduplicate manga titles across multiple sources and select the single BEST source entry.
 * Attaches alternative sources into `alternativeSources` so the user knows they exist without card duplication.
 */
export function groupAndSelectBestManga(list) {
  if (!list || !Array.isArray(list) || list.length === 0) return [];
  const groups = new Map();

  for (const item of list) {
    if (!item) continue;
    const key = normalizeTitleKey(item.englishTitle || item.title);
    if (!key) continue;

    if (!groups.has(key)) {
      groups.set(key, {
        best: item,
        alternatives: [],
      });
    } else {
      const entry = groups.get(key);
      const currentScore = computeSourceScore(entry.best);
      const newScore = computeSourceScore(item);

      if (newScore > currentScore) {
        entry.alternatives.push(entry.best);
        entry.best = item;
      } else {
        entry.alternatives.push(item);
      }
    }
  }

  return Array.from(groups.values()).map(g => {
    const allMatches = [g.best, ...g.alternatives];
    let maxCh = 0;
    let maxChStr = null;
    let bestItem = g.best;

    for (const m of allMatches) {
      if (m.id && VERIFIED_COMPLETE_ALIASES[bestItem.id] === m.id) {
        bestItem = m;
        break;
      }
    }

    for (const m of allMatches) {
      const num = extractNumericChapter(m.totalChapters) || extractNumericChapter(m.latestChapter);
      if (num > maxCh) {
        maxCh = num;
        maxChStr = m.latestChapter || String(Math.floor(num));
        // If an alternative source has substantially more chapters, upgrade the primary card!
        if (num > (extractNumericChapter(bestItem.totalChapters) || extractNumericChapter(bestItem.latestChapter)) + 5) {
          bestItem = m;
        }
      }
    }

    const knownCount = getKnownChapterCount(bestItem.englishTitle || bestItem.title);
    const latestChStr = bestItem.latestChapter || (maxCh > 0 ? (maxChStr || `Chapter ${maxCh}`) : (knownCount ? String(knownCount) : null));
    const totalCh = bestItem.totalChapters || (maxCh > 0 ? Math.floor(maxCh) : (knownCount || null));

    return {
      ...bestItem,
      latestChapter: latestChStr || bestItem.latestChapter,
      totalChapters: totalCh || bestItem.totalChapters,
      alternativeSourcesCount: g.alternatives.length,
      alternativeSources: g.alternatives.map(a => a.sourceName || a.provider || 'Alternative')
    };
  });
}

/**
 * Generate sanitized search query variants for reliable cross-provider lookups
 */
export function getQueryVariants(title) {
  if (!title) return [];
  const base = title
    .replace(/\s*[\(\[\{][^\)\]\}]+[\)\]\}]/g, '')
    .replace(/\s*-\s*(?:official|fan colored|colored|webtoon|manhwa|manhua|novel|scanlation).*$/i, '')
    .trim();
  const variants = new Set([base]);
  const noPunct = base.replace(/[^\w\s]/g, ' ').replace(/\s+/g, ' ').trim();
  variants.add(noPunct);
  const noArticle = base.replace(/^(the|a|an)\s+/i, '').trim();
  variants.add(noArticle);
  const shortened = base.replace(/['’]s\s+viewpoint/i, '').replace(/\s+viewpoint/i, '').trim();
  variants.add(shortened);
  return Array.from(variants).filter(v => v && v.length >= 2);
}

/**
 * Fetch Popular / Trending Manga with resilient catalog fallback
 */
export async function getPopularManga() {
  const cached = getCached('popular_manga_v5');
  if (cached && Array.isArray(cached) && cached.length > 0) return cached;

  // Build baseline list from featured masterpieces and webtoon catalog
  const seen = new Set();
  const baseList = [];

  // 1. Featured manga
  FEATURED_MANGA.forEach((feat) => {
    if (!seen.has(feat.id)) {
      seen.add(feat.id);
      baseList.push({
        ...feat,
        englishTitle: feat.englishTitle || null,
        sourceName: feat.sourceName || 'MangaPill',
        provider: feat.provider || 'mangapill',
      });
    }
  });

  // 2. Webtoons & Manhwa catalog (Stepmother, Fortune Telling Princess, Solo Leveling, ORV)
  WEBTOON_CATALOG.forEach((wt) => {
    if (!seen.has(wt.id)) {
      seen.add(wt.id);
      baseList.push({
        id: wt.id,
        title: wt.title,
        englishTitle: wt.englishTitle || null,
        coverUrl: wt.coverUrl,
        status: wt.status,
        author: wt.author,
        score: wt.score,
        year: wt.year,
        tags: wt.tags,
        description: wt.description,
        latestChapter: wt.latestChapter ? String(wt.latestChapter) : null,
        totalChapters: wt.totalChapters || null,
        sourceName: 'Webtoon',
        provider: 'webtoon',
      });
    }
  });

  try {
    const [katList, wcList, dexList, flameList, thunderList, asuraList, vortexList, mkList, scrapedList] = await Promise.all([
      getPopularMangaKatana(16).catch(() => []),
      getPopularWeebCentral(16).catch(() => []),
      getPopularMangaDex(12).catch(() => []),
      getPopularFlame(12).catch(() => []),
      getPopularThunder(12).catch(() => []),
      getPopularAsura().catch(() => []),
      getPopularVortex().catch(() => []),
      getPopularMangaKakalot().catch(() => []),
      (async () => {
        try {
          const res = await fetchWithTimeout(BASE_URL, { headers: HEADERS }, 3500);
          if (!res.ok) return [];
          const html = await res.text();
          const homeCardRegex = /<img\s+(?:data-)?src="([^"]+)"\s+alt="([^"]+)"[\s\S]*?<a\s+href="\/manga\/([0-9]+\/[^"]+)"[^>]*>([\s\S]*?)<\/a>/gi;
          let m;
          const list = [];
          while ((m = homeCardRegex.exec(html)) !== null) {
            const rawHomeCover = m[1];
            const coverUrl = rawHomeCover ? (rawHomeCover.startsWith("/api/image-proxy") ? rawHomeCover : `/api/image-proxy?url=${encodeURIComponent(rawHomeCover)}`) : "";
            const id = m[3];
            const innerA = m[4];
            if (seen.has(id)) continue;
            seen.add(id);
            const divs = [...innerA.matchAll(/<div[^>]*>([\s\S]*?)<\/div>/gi)].map((d) => d[1].replace(/<[^>]+>/g, '').trim());
            const rawTitle = divs[0] || '';
            const rawEnglish = divs.length > 1 ? divs[1] : null;
            list.push({
              id,
              title: cleanTitle(rawTitle),
              englishTitle: rawEnglish ? cleanTitle(rawEnglish) : null,
              coverUrl,
              status: 'Ongoing',
              author: 'Manga Artist',
              tags: ['Manga', 'Trending'],
              sourceName: 'MangaPill',
              provider: 'mangapill',
            });
          }
          return list;
        } catch {
          return [];
        }
      })(),
    ]);

    const merged = [
      ...baseList,
      ...wcList.slice(0, 16),
      ...katList.slice(0, 16),
      ...flameList.slice(0, 10),
      ...thunderList.slice(0, 10),
      ...dexList.slice(0, 10),
      ...asuraList.slice(0, 8),
      ...vortexList.slice(0, 8),
      ...mkList.slice(0, 10),
      ...scrapedList
    ];
    const deduplicated = groupAndSelectBestManga(merged);
    setCache('popular_manga_v5', deduplicated);
    return deduplicated;
  } catch (error) {
    console.warn('getPopularManga upstream warning, returning instant catalog:', error.message);
    const deduplicated = groupAndSelectBestManga(baseList);
    setCache('popular_manga_v5', deduplicated);
    return deduplicated;
  }
}

const SEARCH_SYNONYMS = {
  'my blasted reincarnation': ['my blasted reincarnated life', 'damn reincarnation'],
  'my blasted reincarnated life': ['my blasted reincarnation', 'damn reincarnation'],
  'damn reincarnation': ['my blasted reincarnated life', 'my blasted reincarnation'],
  'to hell with being heir': ['forget about the succession', 'to hell with being heir im going to heal'],
  'to hell with being heir im going to heal': ['forget about the succession', 'to hell with being heir'],
  'hugyeja neun moreugetgo healing': ['forget about the succession', 'to hell with being heir'],
  'hugyeja neun moreugetgo healing ina haryeomnida': ['forget about the succession', 'to hell with being heir'],
  'forget about the succession': ['to hell with being heir', 'hugyeja neun moreugetgo healing'],
  'forget about the succession im here to heal': ['to hell with being heir', 'hugyeja neun moreugetgo healing'],
  'solo leveling ragnarok': ['solo leveling: ragnarok', 'ragnarok'],
};

/**
 * Search Manga & Webtoons across prioritized sources
 * Ranked strictly by chapter completeness:
 * 1. WeebCentral (complete scanlation archives from Ch. 1, 15,000+ titles)
 * 2. Flame Comics (high-speed official scanlator for top weekly action manhwa)
 * 3. MangaDex (official & community scanlations with full chapters)
 * 4. MangaKakalot / KakaManga (deep back-catalog for classic/completed series)
 * 5. Asura Scans (fastest manhwa/manhua weekly chapters)
 * 6. Vortex Scans (high-speed manhwa/manhua scanlations)
 * 7. Webtoon (high-res verified color catalog)
 * 8. MangaPill (clean mirror fallback)
 */

/**
 * Compute search relevance score to prioritize exact matches and working series
 */
export function computeSearchRelevance(item, query) {
  if (!item) return -1000;
  const q = String(query || '').toLowerCase().trim();
  const cleanQ = q.replace(/[^a-z0-9]/g, '');
  const t = String(item.title || '').toLowerCase().trim();
  const et = String(item.englishTitle || '').toLowerCase().trim();
  const cleanT = t.replace(/[^a-z0-9]/g, '');
  const cleanEt = et.replace(/[^a-z0-9]/g, '');

  let score = 0;

  // Exact matches get supreme priority (+10,000)
  if (t === q || et === q || cleanT === cleanQ || cleanEt === cleanQ) {
    score += 10000;
  }
  // Title starts with query (+5,000)
  else if (t.startsWith(q) || et.startsWith(q)) {
    score += 5000;
  }
  // Full query occurs as a phrase in title (+3,000)
  else if (t.includes(q) || et.includes(q)) {
    score += 3000;
  }
  // Normalized query occurs (+1,500)
  else if (cleanT.includes(cleanQ) || cleanEt.includes(cleanQ)) {
    score += 1500;
  }

  // Severe penalty for pre-serialization, fan-colored duplicates, side stories if querying the main series
  if (t.includes('pre-serialization') || t.includes('fan colored') || t.includes('side story')) {
    score -= 2500;
  }

  // Bonus for sources with real chapters
  const ch = item.totalChapters || (item.latestChapter ? parseFloat(item.latestChapter) : 0);
  if (ch > 0) {
    score += Math.min(ch * 5, 1000);
  } else {
    score -= 1500; // Penalize 0-chapter entries heavily
  }

  return score;
}

export async function searchManga(query = '') {
  if (!query || !query.trim()) return getPopularManga();

  const trimmed = query.trim();
  const cacheKey = `search_v8_${trimmed.toLowerCase()}`;
  const cached = getCached(cacheKey);
  if (cached) return cached;

  // Handle "new manga", "latest", "new", "recent" intent to return the freshest released chapters and titles
  const isNewQuery = /^(new|new\s*manga|latest|latest\s*manga|new\s*releases?|recent|fresh|trending)$/i.test(trimmed);

  if (isNewQuery) {
    try {
      const [katPopular, wcLatest, wcAdded, dexLatest, dexAdded, flamePopular, thunderPop, asuraPop, vortexPop] = await Promise.all([
        getPopularMangaKatana(20).catch(() => []),
        getLatestUpdatesWeebCentral(20).catch(() => []),
        getRecentlyAddedWeebCentral(16).catch(() => []),
        getLatestMangaDex(20).catch(() => []),
        getNewlyAddedMangaDex(16).catch(() => []),
        getPopularFlame(16).catch(() => []),
        getPopularThunder(16).catch(() => []),
        getPopularAsura().catch(() => []),
        getPopularVortex().catch(() => []),
      ]);

      const seen = new Set();
      const freshList = [];
      const addFresh = (list, srcName) => {
        (list || []).forEach(item => {
          if (item && item.id && !seen.has(item.id)) {
            seen.add(item.id);
            freshList.push({
              ...item,
              sourceName: item.sourceName || srcName,
              tags: item.tags?.length ? item.tags : ['New Release'],
            });
          }
        });
      };

      addFresh(wcLatest, 'WeebCentral');
      addFresh(katPopular, 'MangaKatana');
      addFresh(dexLatest, 'MangaDex');
      addFresh(flamePopular, 'Flame Comics');
      addFresh(thunderPop, 'Thunder Scans');
      addFresh(asuraPop, 'Asura Scans');
      addFresh(wcAdded, 'WeebCentral');
      addFresh(dexAdded, 'MangaDex');
      addFresh(vortexPop, 'Vortex Scans');

      const deduplicated = groupAndSelectBestManga(freshList);
      setCache(cacheKey, deduplicated);
      return deduplicated;
    } catch (e) {
      console.warn('New manga search fallback:', e.message);
    }
  }

  try {
    const normQ = trimmed.toLowerCase();
    const expandedQueries = [trimmed];
    for (const [key, syns] of Object.entries(SEARCH_SYNONYMS)) {
      if (normQ.includes(key) || key.includes(normQ)) {
        syns.forEach(s => {
          if (!expandedQueries.includes(s)) expandedQueries.push(s);
        });
      }
    }

    const secondaryQuery = expandedQueries[1] || null;

    const [
      katMatches,
      weebCentralMatches,
      flameMatches,
      thunderMatches,
      dexMatches,
      mkMatches,
      asuraMatches,
      vortexMatches,
      webtoonMatches,
      mangapillMatches,
      extraWcMatches,
      extraThunderMatches,
      extraAsuraMatches,
      extraKatMatches
    ] = await Promise.all([
      searchMangaKatana(query).catch(() => []),
      searchWeebCentral(query).catch((e) => {
        console.error('searchWeebCentral error:', e.message);
        return [];
      }),
      searchFlame(query).catch((e) => {
        console.error('searchFlame error:', e.message);
        return [];
      }),
      searchThunder(query).catch((e) => {
        console.error('searchThunder error:', e.message);
        return [];
      }),
      searchMangaDex(query, 14).catch((e) => {
        console.error('searchMangaDex error:', e.message);
        return [];
      }),
      searchMangaKakalot(query).catch((e) => {
        console.error('searchMangaKakalot error:', e.message);
        return [];
      }),
      searchAsura(query).catch((e) => {
        console.error('searchAsura error:', e.message);
        return [];
      }),
      searchVortex(query).catch((e) => {
        console.error('searchVortex error:', e.message);
        return [];
      }),
      searchWebtoons(query).catch((e) => {
        console.error('searchWebtoons error:', e.message);
        return [];
      }),
      fetchMangaPillSearch(query).catch((e) => {
        console.error('fetchMangaPillSearch error:', e.message);
        return [];
      }),
      secondaryQuery ? searchWeebCentral(secondaryQuery).catch(() => []) : Promise.resolve([]),
      secondaryQuery ? searchThunder(secondaryQuery).catch(() => []) : Promise.resolve([]),
      secondaryQuery ? searchAsura(secondaryQuery).catch(() => []) : Promise.resolve([]),
      secondaryQuery ? searchMangaKatana(secondaryQuery).catch(() => []) : Promise.resolve([]),
    ]);

    const stopWords = new Set([
      'the', 'a', 'an', 'and', 'or', 'of', 'in', 'to', 'for', 'with', 'on', 'at', 'from', 'by', 'about', 'as',
      'into', 'like', 'through', 'after', 'over', 'between', 'out', 'against', 'during', 'without', 'before',
      'under', 'around', 'among', 'my', 'me', 'i', 'you', 'your', 'he', 'him', 'his', 'she', 'her', 'we', 'us',
      'our', 'they', 'them', 'their', 'it', 'its', 'is', 'am', 'are', 'was', 'were', 'be', 'been', 'being'
    ]);
    const allTokens = expandedQueries.flatMap(q => 
      q.toLowerCase().replace(/[^a-z0-9\s]/g, ' ').split(/\s+/).filter(t => t.length >= 2 && !stopWords.has(t))
    );

    const filterMatches = (list) => {
      if (!allTokens.length) return list;
      return list.filter(item => {
        if (!item) return false;
        const text = `${item.title || ''} ${item.englishTitle || ''} ${item.id || ''}`.toLowerCase();
        return allTokens.some(tok => text.includes(tok));
      });
    };

    const seen = new Set();
    const combined = [];

    // 1. MangaKatana matches (30,000+ complete HQ scanlations)
    filterMatches([...katMatches, ...extraKatMatches]).forEach((item) => {
      if (!seen.has(item.id)) {
        combined.push({ ...item, sourceName: 'MangaKatana', provider: 'mangakatana' });
        seen.add(item.id);
      }
    });

    // 2. WeebCentral matches (Ranked #1 for complete chapter scanlations)
    filterMatches([...weebCentralMatches, ...extraWcMatches]).forEach((item) => {
      if (!seen.has(item.id)) {
        combined.push({ ...item, sourceName: 'WeebCentral' });
        seen.add(item.id);
      }
    });

    // 2. Flame Comics matches (Ranked #2 for official weekly manhwa releases)
    filterMatches(flameMatches).forEach((item) => {
      if (!seen.has(item.id)) {
        combined.push({ ...item, sourceName: 'Flame Comics' });
        seen.add(item.id);
      }
    });

    // 3. Thunder Scans matches (Ranked for premium manhwa & fantasy chapters)
    filterMatches([...thunderMatches, ...extraThunderMatches]).forEach((item) => {
      if (!seen.has(item.id)) {
        combined.push({ ...item, sourceName: 'Thunder Scans' });
        seen.add(item.id);
      }
    });

    // 4. MangaDex matches (Ranked for official & high-quality scanlations)
    filterMatches(dexMatches).forEach((item) => {
      if (!seen.has(item.id)) {
        combined.push({ ...item, sourceName: 'MangaDex' });
        seen.add(item.id);
      }
    });

    // 5. MangaKakalot matches (Ranked for extensive catalog)
    filterMatches(mkMatches).forEach((item) => {
      if (!seen.has(item.id)) {
        combined.push({ ...item, sourceName: 'MangaKakalot' });
        seen.add(item.id);
      }
    });

    // 6. Asura Scans matches (Ranked for weekly manhwa)
    filterMatches([...asuraMatches, ...extraAsuraMatches]).forEach((item) => {
      if (!seen.has(item.id)) {
        combined.push({ ...item, sourceName: 'Asura Scans' });
        seen.add(item.id);
      }
    });

    // 7. Vortex Scans matches (Ranked for manhwa/manhua)
    filterMatches(vortexMatches).forEach((item) => {
      if (!seen.has(item.id)) {
        combined.push({ ...item, sourceName: 'Vortex Scans' });
        seen.add(item.id);
      }
    });

    // 8. Webtoon curated catalog matches (Stepmother, Solo Leveling, ORV)
    filterMatches(webtoonMatches).forEach((item) => {
      if (!seen.has(item.id)) {
        combined.push({ ...item, sourceName: item.sourceName || 'Webtoon' });
        seen.add(item.id);
      }
    });

    // 9. MangaPill matches (Ranked for fallback)
    filterMatches(mangapillMatches).forEach((item) => {
      if (!seen.has(item.id)) {
        combined.push({ ...item, sourceName: 'MangaPill' });
        seen.add(item.id);
      }
    });

    const deduplicated = groupAndSelectBestManga(combined);
    deduplicated.sort((a, b) => computeSearchRelevance(b, trimmed) - computeSearchRelevance(a, trimmed));
    setCache(cacheKey, deduplicated);
    return deduplicated;
  } catch (error) {
    console.error('searchManga error:', error);
    return [];
  }
}

/**
 * Fetch Search Results from MangaPill
 */
export async function fetchMangaPillSearch(query = '') {
  const url = `${BASE_URL}/search?q=${encodeURIComponent(query.trim())}`;
  const res = await fetchWithTimeout(url, { headers: HEADERS }, 6000);
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  const html = await res.text();

  const searchCardRegex = /<a\s+href="\/manga\/([0-9]+\/[^"]+)"\s+class="relative block"[^>]*>[\s\S]*?<img\s+(?:data-)?src="([^"]+)"[\s\S]*?<a\s+href="\/manga\/\1"\s+class="mb-2">([\s\S]*?)<\/a>/gi;

  let m;
  const list = [];
  const seen = new Set();

  while ((m = searchCardRegex.exec(html)) !== null) {
    const id = m[1];
    const rawSearchCover = m[2];
    const coverUrl = rawSearchCover ? (rawSearchCover.startsWith("/api/image-proxy") ? rawSearchCover : `/api/image-proxy?url=${encodeURIComponent(rawSearchCover)}`) : "";
    const innerTitleBlock = m[3];

    if (seen.has(id)) continue;
    seen.add(id);

    const divs = [...innerTitleBlock.matchAll(/<div[^>]*>([\s\S]*?)<\/div>/gi)].map((d) => d[1].replace(/<[^>]+>/g, '').trim());
    const rawTitle = divs[0] || '';
    const rawEnglish = divs.length > 1 ? divs[1] : null;

    const title = cleanTitle(rawTitle);
    const englishTitle = rawEnglish ? cleanTitle(rawEnglish) : null;

    list.push({
      id,
      title,
      englishTitle,
      coverUrl,
      status: 'Ongoing',
      author: 'Manga Artist',
      tags: ['Manga'],
      provider: 'mangapill',
      sourceName: 'MangaPill',
    });
  }

  // Filter out noisy MangaPill matches that only matched stop words like "The"
  const stopWords = new Set(['the', 'a', 'an', 'her', 'his', 'of', 'in', 'to', 'for', 's']);
  const queryTokens = query.toLowerCase().replace(/['’"”`]/g, '').split(/\s+/).filter((t) => !stopWords.has(t) && t.length > 1);

  if (queryTokens.length > 0) {
    return list.filter((item) => {
      const t = (item.title + ' ' + (item.englishTitle || '')).toLowerCase().replace(/['’"”`]/g, '');
      return queryTokens.some((tok) => t.includes(tok));
    });
  }

  return list;
}

async function resolveAvailableSources(title, currentId, currentSourceName, currentTotalChapters) {
  const sources = [
    {
      id: currentId,
      sourceName: currentSourceName || 'Primary',
      totalChapters: currentTotalChapters || 0,
      isCurrent: true,
    }
  ];

  if (!title) return sources;

  const cacheKey = `avail_src_${title.toLowerCase().replace(/[^a-z0-9]/g, '')}`;
  const cached = getCached(cacheKey);
  if (cached && Array.isArray(cached) && cached.length > 0) {
    return cached.map(s => ({ ...s, isCurrent: s.id === currentId }));
  }

  try {
    const clean = title.replace(/[^\w\s]/gi, ' ').trim();
    if (!clean || clean.length < 2) return sources;

    const [kat, wc, flame, thunder, md, mk, asura, vortex, pill] = await Promise.all([
      searchMangaKatana(clean).catch(() => []),
      searchWeebCentral(clean).catch(() => []),
      searchFlame(clean).catch(() => []),
      searchThunder(clean).catch(() => []),
      searchMangaDex(clean, 4).catch(() => []),
      searchMangaKakalot(clean).catch(() => []),
      searchAsura(clean).catch(() => []),
      searchVortex(clean).catch(() => []),
      fetchMangaPillSearch(clean).catch(() => []),
    ]);

    const targetNorm = normalizeTitleKey(title);
    const seenSources = new Set([sources[0].sourceName]);

    const addIfMatch = (item) => {
      if (!item || !item.id || item.id === currentId) return;
      const srcName = item.sourceName || (
        item.id?.startsWith('kat:') ? 'MangaKatana' :
        item.id?.startsWith('wc:') ? 'WeebCentral' :
        item.id?.startsWith('flame:') ? 'Flame Comics' :
        item.id?.startsWith('thunder:') ? 'Thunder Scans' :
        item.id?.startsWith('md:') ? 'MangaDex' :
        item.id?.startsWith('asura:') ? 'Asura Scans' :
        item.id?.startsWith('vortex:') ? 'Vortex Scans' :
        item.id?.startsWith('mk:') ? 'MangaKakalot' :
        item.id?.startsWith('webtoon:') ? 'Webtoon' : 'MangaPill'
      );
      if (seenSources.has(srcName)) return;
      const titleNorm = normalizeTitleKey(item.title);
      const engNorm = normalizeTitleKey(item.englishTitle);
      // Strictly match identical series to prevent mixing different mangas
      if (targetNorm && (titleNorm === targetNorm || engNorm === targetNorm)) {
        seenSources.add(srcName);
        const chCount = item.totalChapters || (item.latestChapter && !isNaN(parseFloat(item.latestChapter)) ? Math.floor(parseFloat(item.latestChapter)) : null);
        sources.push({
          id: item.id,
          sourceName: srcName,
          totalChapters: chCount,
          isCurrent: false,
        });
      }
    };

    kat.slice(0, 3).forEach(addIfMatch);
    wc.slice(0, 3).forEach(addIfMatch);
    flame.slice(0, 3).forEach(addIfMatch);
    thunder.slice(0, 3).forEach(addIfMatch);
    md.slice(0, 3).forEach(addIfMatch);
    mk.slice(0, 3).forEach(addIfMatch);
    asura.slice(0, 3).forEach(addIfMatch);
    vortex.slice(0, 3).forEach(addIfMatch);
    pill.slice(0, 3).forEach(addIfMatch);

    setCache(cacheKey, sources);
  } catch {}

  return sources;
}

/**
 * Verify that a candidate match from another provider actually represents the exact same series
 * (matches title, englishTitle, or any of the altTitles in Korean, Japanese, or English).
 * Strictly prevents intermixing or scraping chapters from unrelated series.
 */
export function isAuthenticSeriesMatch(details, match, matchDetails) {
  if (!details || !match) return false;

  const stopWords = new Set(['the', 'a', 'an', 'and', 'or', 'of', 'in', 'to', 'for', 'with', 'are', 'is', 'my', 'her', 'his', 'manga', 'series', 'official', 'colored', 'color', 'full', 'raw', 'uncensored', 'english', 'webtoon', 'manhwa', 'manhua', 'comic']);
  const toTokens = (s) => String(s || '').toLowerCase().replace(/[^a-z0-9\s]/g, ' ').split(/\s+/).filter(t => t.length > 1 && !stopWords.has(t));

  const targetRaws = [];
  const validTargets = new Set();
  const addTarget = (t) => {
    if (!t || typeof t !== 'string') return;
    targetRaws.push(t);
    const norm = normalizeTitleKey(t);
    if (norm) validTargets.add(norm);
    const rawClean = t.trim().toLowerCase();
    if (rawClean) validTargets.add(rawClean);
  };

  if (typeof details === 'string') {
    addTarget(details);
  } else {
    addTarget(details.title);
    addTarget(details.englishTitle);
    if (Array.isArray(details.altTitles)) {
      details.altTitles.forEach(addTarget);
    }
  }

  const matchTitles = [];
  if (typeof match === 'string') {
    matchTitles.push(match);
  } else {
    if (match.title) matchTitles.push(match.title);
    if (match.englishTitle) matchTitles.push(match.englishTitle);
  }
  if (matchDetails?.title) matchTitles.push(matchDetails.title);
  if (matchDetails?.englishTitle) matchTitles.push(matchDetails.englishTitle);
  if (Array.isArray(matchDetails?.altTitles)) {
    matchDetails.altTitles.forEach(t => matchTitles.push(t));
  }

  for (const mt of matchTitles) {
    if (!mt || typeof mt !== 'string') continue;
    const norm = normalizeTitleKey(mt);
    const rawClean = mt.trim().toLowerCase();
    if (validTargets.has(norm) || validTargets.has(rawClean)) {
      return true;
    }
    const mTokens = toTokens(mt);
    // Token-exact or strict substring match (never allow short substrings or sequel divergence)
    for (const rawT of targetRaws) {
      const vt = normalizeTitleKey(rawT);
      const tTokens = toTokens(rawT);
      if (tTokens.length > 0 && mTokens.length > 0 && tTokens.length <= 2) {
        const mSet = new Set(mTokens);
        if (tTokens.length === mTokens.length && tTokens.every(tok => mSet.has(tok))) {
          return true;
        }
      }
      if (vt && vt.length >= 8 && norm.length >= 8) {
        const ratio = Math.min(vt.length, norm.length) / Math.max(vt.length, norm.length);
        if (ratio >= 0.72 && (norm.includes(vt) || vt.includes(norm))) {
          return true;
        }
      }
    }
  }

  return false;
}

/**
 * Automatically heal manga with missing chapters OR upgrade to a source with more complete, latest chapters.
 * Cross-queries top scanlation providers (Thunder Scans, WeebCentral, Flame Comics, Asura Scans, Vortex Scans, MangaKakalot).
 * Strictly enforces isAuthenticSeriesMatch to prevent mixing different mangas.
 */
export async function autoHealAndUpgradeChapters(details, bypassCache = false) {
  if (!details) return details;

  let currentChapters = Array.isArray(details.chapters) ? deduplicateChapters(details.chapters) : [];
  let currentGaps = detectChapterGaps(currentChapters);
  const currentCount = currentChapters.length;
  const knownTarget = getKnownChapterCount(details.englishTitle || details.title);
  const targetMin = knownTarget || 100;

  // If already has complete chapters with 0 gaps meeting targetMin, no healing needed
  if (currentCount >= targetMin && currentGaps.length === 0) {
    return details;
  }

  // Build high-value search queries prioritizing English/Western titles
  const queryCandidates = [];
  const addQuery = (q) => {
    if (!q || typeof q !== 'string') return;
    const clean = q.replace(/\s*[\(\[\{][^\)\]\}]+[\)\]\}]/g, '').trim();
    if (clean.length >= 2 && !queryCandidates.includes(clean)) {
      queryCandidates.push(clean);
    }
    const noHyphen = clean.replace(/-/g, ' ').replace(/\s+/g, ' ').trim();
    if (noHyphen.length >= 2 && !queryCandidates.includes(noHyphen)) {
      queryCandidates.push(noHyphen);
    }
    const noSan = clean.replace(/-(?:san|kun|chan|sama|dono)\b/gi, '').trim();
    if (noSan.length >= 2 && !queryCandidates.includes(noSan)) {
      queryCandidates.push(noSan);
    }
    const noArticle = clean.replace(/^(the|a|an|my)\s+/i, '').replace(/-/g, ' ').replace(/\s+/g, ' ').trim();
    if (noArticle.length >= 3 && !queryCandidates.includes(noArticle)) {
      queryCandidates.push(noArticle);
    }
  };

  // 1. English title first
  if (details.englishTitle) addQuery(details.englishTitle);

  // 2. English / Latin altTitles
  if (Array.isArray(details.altTitles)) {
    const latinAlts = details.altTitles.filter(t => /^[a-zA-Z0-9\s'’.,!?-]+$/.test(t));
    latinAlts.forEach(addQuery);
  }

  // 3. Primary title
  if (details.title) addQuery(details.title);

  // 4. Any remaining altTitles
  if (Array.isArray(details.altTitles)) {
    details.altTitles.forEach(addQuery);
  }

  const candidateList = queryCandidates.slice(0, 2);
  let bestUpgrade = null;
  let maxFoundCount = currentCount;

  for (const query of candidateList) {
    try {
      const [katResults, thunderResults, flameResults, asuraResults, vortexResults, mkResults, webtoonResults] = await Promise.all([
        searchMangaKatana(query).catch(() => []),
        searchThunder(query).catch(() => []),
        searchFlame(query).catch(() => []),
        searchAsura(query).catch(() => []),
        searchVortex(query).catch(() => []),
        searchMangaKakalot(query).catch(() => []),
        searchWebtoons(query).catch(() => []),
      ]);

      // Balanced cross-provider candidate gathering: prioritize fast, working providers
      const providerMatches = [
        ...katResults.slice(0, 2),
        ...thunderResults.slice(0, 2),
        ...asuraResults.slice(0, 2),
        ...flameResults.slice(0, 2),
        ...vortexResults.slice(0, 2),
        ...mkResults.slice(0, 1),
        ...webtoonResults.slice(0, 1),
      ].filter(m => m && m.id && m.id !== details.id);

      // Parallelize detail fetching for maximum speed and zero timeout
      const detailPromises = providerMatches.slice(0, 6).map(async (match) => {
        try {
          if (match.id.startsWith('kat:')) return await getMangaKatanaDetails(match.id, bypassCache);
          if (match.id.startsWith('thunder:')) return await getThunderDetails(match.id, bypassCache);
          if (match.id.startsWith('asura:')) return await getAsuraDetails(match.id, bypassCache);
          if (match.id.startsWith('flame:')) return await getFlameDetails(match.id, bypassCache);
          if (match.id.startsWith('mk:')) return await getMangaKakalotDetails(match.id, bypassCache);
          if (match.id.startsWith('webtoon:')) return await getWebtoonDetails(match.id, bypassCache);
          if (match.id.startsWith('vortex:')) return await getVortexDetails(match.id, bypassCache);
        } catch {
          return null;
        }
        return null;
      });

      const resolvedList = (await Promise.all(detailPromises)).filter(Boolean);

      for (const matchDetails of resolvedList) {
        if (!matchDetails || !Array.isArray(matchDetails.chapters) || matchDetails.chapters.length === 0) continue;
        if (!isAuthenticSeriesMatch(details, { id: matchDetails.id, title: matchDetails.title }, matchDetails)) {
          continue;
        }

        const candidateChapters = deduplicateChapters(matchDetails.chapters);
        const candidateGaps = detectChapterGaps(candidateChapters);

        // 1. If candidate has significantly more chapters or current has 0 or fewer than target, adopt it as primary!
        const isBetterOrZero = currentCount === 0 || 
          (candidateChapters.length > maxFoundCount && candidateGaps.length <= Math.max(1, currentGaps.length)) ||
          (candidateChapters.length >= currentChapters.length + 10) ||
          (currentCount < targetMin && candidateChapters.length > currentCount);
        if (isBetterOrZero) {
          maxFoundCount = candidateChapters.length;
          currentChapters = candidateChapters;
          currentGaps = candidateGaps;
          bestUpgrade = {
            ...details,
            aliasId: matchDetails.id,
            sourceName: matchDetails.sourceName || details.sourceName,
            provider: matchDetails.provider || details.provider,
            chapters: candidateChapters,
            totalChapters: candidateChapters.length,
            latestChapter: candidateChapters[0]?.chapter || matchDetails.latestChapter || null,
            coverUrl: details.coverUrl && !details.coverUrl.includes('placeholder') ? details.coverUrl : matchDetails.coverUrl,
            description: details.description && details.description !== 'No synopsis available.' ? details.description : matchDetails.description,
          };
        } else if (currentGaps.length > 0) {
          // 2. Gap filling: merge chapters from candidate to bridge the missing chapters!
          const merged = mergeAndDeduplicateChapters(currentChapters, candidateChapters);
          const mergedGaps = detectChapterGaps(merged);
          if (mergedGaps.length < currentGaps.length || merged.length > currentChapters.length) {
            currentChapters = merged;
            currentGaps = mergedGaps;
            bestUpgrade = {
              ...(bestUpgrade || details),
              chapters: merged,
              totalChapters: merged.length,
              latestChapter: merged[0]?.chapter || details.latestChapter || null,
            };
          }
        }

        // If all gaps are sealed and chapters meet known target, stop searching
        if (currentGaps.length === 0 && currentChapters.length >= targetMin) {
          break;
        }
      }

      if (currentGaps.length === 0 && currentChapters.length >= targetMin) {
        break;
      }
    } catch (err) {
      console.warn('autoHealAndUpgradeChapters search step warning:', err.message);
    }
  }

  return bestUpgrade || {
    ...details,
    chapters: currentChapters,
    totalChapters: currentChapters.length,
    latestChapter: currentChapters[0]?.chapter || details.latestChapter || null,
  };
}

// Backward-compatibility alias
export const autoHealMissingChapters = autoHealAndUpgradeChapters;

function parseExtIdServer(rawId) {
  const s = String(rawId || '').trim().replace(/^ext_ch:|^ext:/i, '');
  if (!s) return { homeUrl: '', targetUrl: '' };
  const parts = s.split(':');
  const decodeTok = (tok) => {
    try {
      return Buffer.from(String(tok || ''), 'base64url').toString('utf8');
    } catch {
      return '';
    }
  };
  let homeUrl = parts.length >= 2 ? decodeTok(parts[0]) : '';
  let targetUrl = parts.length >= 2 ? decodeTok(parts.slice(1).join(':')) : decodeTok(parts[0]);
  if (targetUrl && !homeUrl) {
    try { homeUrl = new URL(targetUrl).origin; } catch {}
  }
  if (!/^https?:\/\//i.test(targetUrl)) targetUrl = '';
  if (!/^https?:\/\//i.test(homeUrl)) homeUrl = '';
  return { homeUrl, targetUrl };
}

function resolveExtUrlServer(rawUrl, baseUrl) {
  if (!rawUrl || typeof rawUrl !== 'string') return '';
  const trimmed = rawUrl.trim();
  if (!trimmed || trimmed.startsWith('javascript:') || trimmed.startsWith('#') || trimmed.startsWith('data:')) {
    return '';
  }
  try {
    return new URL(trimmed, baseUrl).toString();
  } catch {
    return '';
  }
}

// Shared isBlockedHtml imported from htmlUtils.js as isBlockedHtmlServer

async function getManga18fxDetailsServer(mangaId) {
  const slug = String(mangaId || '').replace(/^m18:|^manga18:|^manga18fx:/i, '').replace(/\/+$/, '').trim();
  if (!slug) return null;
  const targetUrl = `https://manga18fx.com/manga/${slug}`;
  if (!isValidProxyTarget(targetUrl)) return null;
  try {
    const res = await fetchWithTimeout(targetUrl, { headers: { ...HEADERS, Referer: 'https://manga18fx.com/' } }, 9000);
    if (!res.ok) {
      return {
        id: `m18:${slug}`,
        rawId: slug,
        title: cleanTitle(slug.replace(/-/g, ' ')),
        sourceName: 'Manga18fx',
        mangaUrl: targetUrl,
        homeUrl: 'https://manga18fx.com',
        contentWarning: 'CONTENT_WARNING_NSFW',
        isNsfw: true,
        chapters: [],
        totalChapters: 0,
        cloudflareBlocked: res.status === 403 || res.status === 503,
        error: res.status === 403 || res.status === 503
          ? 'Manga18fx requested Cloudflare browser verification. Open in WebView or Retry.'
          : `Manga18fx returned HTTP ${res.status}.`,
      };
    }
    const html = await res.text();
    if (isBlockedHtmlServer(html)) {
      return {
        id: `m18:${slug}`,
        rawId: slug,
        title: cleanTitle(slug.replace(/-/g, ' ')),
        sourceName: 'Manga18fx',
        mangaUrl: targetUrl,
        homeUrl: 'https://manga18fx.com',
        contentWarning: 'CONTENT_WARNING_NSFW',
        isNsfw: true,
        chapters: [],
        totalChapters: 0,
        cloudflareBlocked: true,
        error: 'Manga18fx requested Cloudflare verification. Open in WebView or Retry.',
      };
    }
    const titleMatch = html.match(/<h1[^>]*>([\s\S]*?)<\/h1>/i);
    const title = cleanTitle(decodeHtml(titleMatch ? titleMatch[1].replace(/<[^>]+>/g, '').trim() : slug.replace(/-/g, ' ')));
    const coverMatch = html.match(/<div class="manga-poster"[^>]*>[\s\S]*?<img [^>]*(?:data-src|data-lazy-src|src)="([^"]+)"/i)
      || html.match(/<div class="summary_image"[^>]*>[\s\S]*?<img [^>]*(?:data-src|data-lazy-src|src)="([^"]+)"/i)
      || html.match(/<img [^>]*(?:data-src|src)="([^"]*manga18fx\.com\/webtoon\/[^"]+)"/i);
    let rawCover = coverMatch ? coverMatch[1] : `https://manga18fx.com/webtoon/${slug}m.jpg`;
    if (rawCover.startsWith('//')) rawCover = `https:${rawCover}`;
    const descMatch = html.match(/<div class="summary__content"[^>]*>([\s\S]*?)<\/div>/i)
      || html.match(/<div class="panel-story-info-description"[^>]*>([\s\S]*?)<\/div>/i);
    const description = descMatch ? decodeHtml(descMatch[1].replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim()) : '18+ Adult Webtoon / Manhwa from Manga18fx.';

    const chapters = [];
    const seen = new Set();
    const escapedSlug = slug.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const chContainer = html.match(/<(?:ul|div)[^>]+class=["'][^"']*(?:row-content-chapter|listing-chapters_wrap|version-chap)[^"']*["'][^>]*>([\s\S]*?)<\/(?:ul|div)>/i);
    const chScanHtml = chContainer ? chContainer[1] : html;
    const chRegex = new RegExp(`<a[^>]+href="(?:https?:\\/\\/manga18fx\\.com)?\\/manga\\/${escapedSlug}\\/([^"#?/]+)\\/?"[^>]*>([\\s\\S]{0,300}?)<\\/a>`, 'gi');
    for (const m of chScanHtml.matchAll(chRegex)) {
      const chSlug = m[1];
      if (!/(?:chapter|ch|ep)/i.test(chSlug) || seen.has(chSlug)) continue;
      seen.add(chSlug);
      const rawText = decodeHtml(m[2].replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim());
      const numMatch = chSlug.match(/([0-9]+(?:\.[0-9]+)?)/) || rawText.match(/([0-9]+(?:\.[0-9]+)?)/);
      const num = numMatch ? numMatch[1] : String(chapters.length + 1);
      chapters.push({
        id: `m18_ch:${slug}:${chSlug}`,
        chapter: num,
        title: rawText && !rawText.toLowerCase().includes('read') ? rawText : `Chapter ${num}`,
      });
    }
    chapters.sort((a, b) => (parseFloat(b.chapter) || 0) - (parseFloat(a.chapter) || 0));

    return {
      id: `m18:${slug}`,
      rawId: slug,
      title,
      englishTitle: title,
      coverUrl: rawCover ? `/api/image-proxy?url=${encodeURIComponent(rawCover)}` : getFallbackCover(title),
      description,
      sourceName: 'Manga18fx',
      author: 'Adult Studio',
      status: 'ONGOING',
      tags: ['18+ Adult', 'Manhwa', 'Webtoon'],
      contentWarning: 'CONTENT_WARNING_NSFW',
      isNsfw: true,
      chapters,
      totalChapters: chapters.length,
      latestChapter: chapters[0]?.chapter || '1',
    };
  } catch (err) {
    console.warn('getManga18fxDetailsServer warning:', err.message);
    return null;
  }
}

async function getManga18fxChapterPagesServer(rawChapterId, rawMangaId = '', chNum = '1') {
  let m18Slug = '';
  let chSlug = '';
  if (rawChapterId && rawChapterId.startsWith('m18_ch:')) {
    const parts = rawChapterId.replace('m18_ch:', '').split(':');
    m18Slug = parts[0];
    chSlug = parts[1] || `chapter-${chNum || '1'}`;
  } else {
    m18Slug = String(rawMangaId || '').replace(/^m18:|^manga18:|^manga18fx:/i, '').replace(/\/+$/, '').trim();
    chSlug = String(rawChapterId || '').startsWith('chapter-') ? rawChapterId : `chapter-${chNum || '1'}`;
  }
  if (!m18Slug) return null;
  const targetUrl = `https://manga18fx.com/manga/${m18Slug}/${chSlug}`;
  if (!isValidProxyTarget(targetUrl)) return null;
  try {
    const res = await fetchWithTimeout(targetUrl, { headers: { ...HEADERS, Referer: 'https://manga18fx.com/' } }, 8000);
    if (!res.ok) return null;
    const html = await res.text();
    const containerMatch = html.match(/<div[^>]+class=["'][^"']*(?:reading-content|read-content|chapter-content|wp-manga-chapter)[^"']*["'][^>]*>([\s\S]{0,120000})/i);
    const scanHtml = containerMatch ? containerMatch[1] : html;
    const seen = new Set();
    const pages = [];
    for (const m of scanHtml.matchAll(/<img\b[^>]+(?:data-src|data-lazy-src|data-original|src)=["']([^"']+)["']/gi)) {
      let rawUrl = m[1].trim();
      if (!rawUrl || rawUrl.startsWith('data:')) continue;
      if (rawUrl.startsWith('//')) rawUrl = `https:${rawUrl}`;
      const lower = rawUrl.toLowerCase();
      if (lower.includes('logo') || lower.includes('favicon') || lower.includes('avatar') || lower.includes('banner') || lower.includes('spinner') || lower.includes('1x1')) continue;
      const looksLikePage = containerMatch || lower.includes('/online/') || lower.includes('/webtoon/') || lower.includes('/wp-manga/') || /\.(jpg|jpeg|png|webp|avif)/i.test(lower);
      if (!looksLikePage || seen.has(rawUrl)) continue;
      seen.add(rawUrl);
      pages.push({
        pageNumber: pages.length + 1,
        url: `/api/image-proxy?url=${encodeURIComponent(rawUrl)}`,
        originalUrl: rawUrl,
      });
    }
    if (pages.length > 0) {
      return { chapterId: rawChapterId, totalPages: pages.length, pages, sourceUrl: targetUrl };
    }
  } catch (err) {
    console.warn('getManga18fxChapterPagesServer warning:', err.message);
  }
  return null;
}

async function getGenericExtDetailsServer(mangaId) {
  const { homeUrl, targetUrl } = parseExtIdServer(mangaId);
  if (!targetUrl || !isValidProxyTarget(targetUrl)) return null;
  if (isAllowedToonilyUrl(targetUrl)) {
    const tDet = await getToonilyDetails(targetUrl, false);
    if (tDet) return { ...tDet, id: mangaId };
  }
  const isNsfw = /nhentai|manga18|manhwa18|doujin|hentai|toonily|hiperdex|manytoon|hentairead|asmhentai|hentaifox|imhentai|allporncomic|e-hentai|nsfw|adult/i.test(`${homeUrl} ${targetUrl}`);
  let sourceName = 'Extension Source';
  try { sourceName = new URL(homeUrl || targetUrl).hostname.replace(/^www\./, ''); } catch {}

  const nhMatch = targetUrl.match(/nhentai\.net\/g\/(\d+)/i);
  if (nhMatch) {
    const gId = nhMatch[1];
    try {
      const res = await fetchWithTimeout(`https://nhentai.net/api/gallery/${gId}`, { headers: { ...HEADERS, Accept: 'application/json', Referer: 'https://nhentai.net/' } }, 6000);
      if (res.ok) {
        const g = await res.json();
        const extMap = { j: 'jpg', p: 'png', g: 'gif', w: 'webp' };
        const coverExt = extMap[g.images?.cover?.t] || 'jpg';
        const title = cleanTitle(decodeHtml(g.title?.english || g.title?.pretty || g.title?.japanese || `Gallery #${gId}`));
        const rawCover = g.media_id ? `https://t.nhentai.net/galleries/${g.media_id}/cover.${coverExt}` : '';
        const pageCount = Array.isArray(g.images?.pages) ? g.images.pages.length : (g.num_pages || 1);
        return {
          id: mangaId,
          rawId: String(gId),
          title,
          englishTitle: title,
          coverUrl: rawCover ? `/api/image-proxy?url=${encodeURIComponent(rawCover)}` : getFallbackCover(title),
          description: `NHentai Gallery #${gId} (${pageCount} pages).`,
          author: (g.tags || []).filter(t => t.type === 'artist').map(t => t.name).join(', ') || 'Doujin Artist',
          status: 'Completed',
          tags: (g.tags || []).filter(t => t.type === 'tag' || t.type === 'parody').map(t => t.name).slice(0, 6),
          sourceName: 'NHentai',
          contentWarning: 'CONTENT_WARNING_NSFW',
          isNsfw: true,
          chapters: [{ id: `ext_ch:${encodeExtTokenServer('https://nhentai.net')}:${encodeExtTokenServer(targetUrl)}`, chapter: '1', title: `Full Gallery (${pageCount} pages)` }],
          totalChapters: 1,
          latestChapter: '1',
        };
      }
    } catch {}
  }

  try {
    const reqHeaders = { ...HEADERS, Referer: homeUrl || targetUrl };
    const res = await fetchWithTimeout(targetUrl, { headers: reqHeaders }, 9000);
    const slugFallbackTitle = cleanTitle(decodeHtml(targetUrl.replace(/\/+$/, '').split('/').pop()?.replace(/[-_]+/g, ' ') || sourceName));
    if (!res.ok) {
      const cf = res.status === 403 || res.status === 503;
      return {
        id: mangaId,
        title: slugFallbackTitle,
        englishTitle: slugFallbackTitle,
        sourceName,
        homeUrl: homeUrl || targetUrl,
        mangaUrl: targetUrl,
        contentWarning: isNsfw ? 'CONTENT_WARNING_NSFW' : 'CONTENT_WARNING_SAFE',
        isNsfw,
        chapters: [],
        totalChapters: 0,
        cloudflareBlocked: cf,
        error: cf
          ? `${sourceName} requested Cloudflare browser verification (HTTP ${res.status}). Open in WebView to unlock.`
          : `${sourceName} returned HTTP ${res.status}.`,
      };
    }
    let html = await res.text();
    if (isBlockedHtmlServer(html)) {
      return {
        id: mangaId,
        title: slugFallbackTitle,
        englishTitle: slugFallbackTitle,
        sourceName,
        homeUrl: homeUrl || targetUrl,
        mangaUrl: targetUrl,
        contentWarning: isNsfw ? 'CONTENT_WARNING_NSFW' : 'CONTENT_WARNING_SAFE',
        isNsfw,
        chapters: [],
        totalChapters: 0,
        cloudflareBlocked: true,
        error: `${sourceName} requested Cloudflare verification. Open in WebView to unlock.`,
      };
    }
    const h1Match = html.match(/<h1[^>]*>([\s\S]*?)<\/h1>/i);
    const ogTitle = html.match(/<meta[^>]+property=["']og:title["'][^>]+content=["']([^"']+)["']/i);
    const title = cleanTitle(decodeHtml((h1Match ? h1Match[1].replace(/<[^>]+>/g, ' ') : ogTitle?.[1] || targetUrl.split('/').pop() || 'Manga').trim()));
    const coverMatch = html.match(/<div class="summary_image"[\s\S]*?<img[^>]+(?:data-src|data-lazy-src|src)=["']([^"']+)["']/i)
      || html.match(/<div class="thumb"[\s\S]*?<img[^>]+(?:data-src|data-lazy-src|src)=["']([^"']+)["']/i)
      || html.match(/<meta[^>]+property=["']og:image["'][^>]+content=["']([^"']+)["']/i);
    const rawCover = coverMatch ? resolveExtUrlServer(coverMatch[1], targetUrl) : '';
    const descMatch = html.match(/<div class="summary__content"[^>]*>([\s\S]*?)<\/div>/i)
      || html.match(/<div class="entry-content"[^>]*>([\s\S]*?)<\/div>/i);
    const description = descMatch ? decodeHtml(descMatch[1].replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim()) : `Read ${title} from ${sourceName}.`;

    const extractChLinks = (sourceHtml, isFragment = false) => {
      const found = [];
      const seenUrls = new Set();
      let targetHost = '';
      try { targetHost = new URL(targetUrl).hostname.replace(/^www\./, ''); } catch {}
      const targetSeriesMatch = targetUrl.match(/\/(?:manga|series|comic|webtoon|manhwa|title)\/([^/?#]+)/i);
      const targetSeriesSlug = targetSeriesMatch ? targetSeriesMatch[1].toLowerCase() : '';

      let scanScope = sourceHtml;
      if (!isFragment) {
        const containerMatch = sourceHtml.match(/<ul[^>]+class=["'][^"']*row-content-chapter[^"']*["'][^>]*>([\s\S]*?)<\/ul>/i)
          || sourceHtml.match(/<div[^>]+class=["'][^"']*(?:listing-chapters_wrap|version-chap|eplister|chapter-list|chapters-list)[^"']*["'][^>]*>([\s\S]*?)<\/div>/i)
          || sourceHtml.match(/<div[^>]+id=["']chapterlist["'][^>]*>([\s\S]*?)<\/div>/i);
        if (containerMatch && /<a\b/i.test(containerMatch[1])) {
          scanScope = containerMatch[1];
        }
      }

      for (const m of scanScope.matchAll(/<a\b[^>]*href=["']([^"']+)["'][^>]*>([\s\S]{0,400}?)<\/a>/gi)) {
        const chUrl = resolveExtUrlServer(m[1], targetUrl);
        if (!chUrl || seenUrls.has(chUrl)) continue;
        try {
          const uHost = new URL(chUrl).hostname.replace(/^www\./, '');
          if (targetHost && !uHost.endsWith(targetHost)) continue;
        } catch { continue; }
        if (chUrl.replace(/\/+$/, '') === targetUrl.replace(/\/+$/, '')) continue;
        if (/\/(genre|tag|author|artist|login|register|wp-admin|wp-login|user|comment)/i.test(chUrl)) continue;
        if (targetSeriesSlug) {
          const chSeriesMatch = chUrl.match(/\/(?:manga|series|comic|webtoon|manhwa|title)\/([^/?#]+)\//i);
          if (chSeriesMatch && chSeriesMatch[1].toLowerCase() !== targetSeriesSlug) continue;
        }
        const text = decodeHtml(m[2].replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim());
        const looksLikeChapter = /(?:chapter|ch[-_/]|\/c[0-9]|ep[-_]|\/read\/|\/view\/|\/g\/\d+\/\d+)/i.test(chUrl)
          || /\b(?:chapter|ch\.?|ep\.?|episode)\s*[0-9]+/i.test(text);
        if (!looksLikeChapter) continue;
        seenUrls.add(chUrl);
        const numMatch = text.match(/(?:chapter|ch\.?|ep\.?|episode)\s*([0-9]+(?:\.[0-9]+)?)/i)
          || chUrl.match(/(?:chapter|ch|ep)[-_]?([0-9]+(?:\.[0-9]+)?)/i);
        const chNum = numMatch ? numMatch[1] : String(found.length + 1);
        found.push({
          id: `ext_ch:${encodeExtTokenServer(homeUrl || targetUrl)}:${encodeExtTokenServer(chUrl)}`,
          chapter: chNum,
          title: text,
        });
      }
      return found;
    };

    let rawChapters = extractChLinks(html, false);
    if (rawChapters.length === 0) {
      // Madara WordPress themes frequently load chapters via POST <mangaUrl>/ajax/chapters/
      const ajaxUrl = `${targetUrl.replace(/\/+$/, '')}/ajax/chapters/`;
      if (isValidProxyTarget(ajaxUrl)) {
        try {
          const ajaxRes = await fetchWithTimeout(ajaxUrl, {
            method: 'POST',
            headers: { ...reqHeaders, 'X-Requested-With': 'XMLHttpRequest' },
          }, 5000);
          if (ajaxRes.ok) {
            const ajaxHtml = await ajaxRes.text();
            rawChapters = extractChLinks(ajaxHtml, true);
          }
        } catch {}
      }
    }
    if (rawChapters.length === 0 && /(?:nhentai\.net\/g\/\d+|hentaifox\.com\/gallery\/\d+|imhentai\.xxx\/gallery\/\d+|asmhentai\.com\/g\/\d+)/i.test(targetUrl)) {
      rawChapters.push({
        id: `ext_ch:${encodeExtTokenServer(homeUrl || targetUrl)}:${encodeExtTokenServer(targetUrl)}`,
        chapter: '1',
        title: 'Full Gallery',
      });
    }

    const chapters = deduplicateChapters(rawChapters);
    return {
      id: mangaId,
      title,
      englishTitle: title,
      coverUrl: rawCover ? `/api/image-proxy?url=${encodeURIComponent(rawCover)}` : getFallbackCover(title),
      description,
      author: sourceName,
      status: 'Ongoing',
      tags: isNsfw ? ['18+ Adult', sourceName] : ['Manga', sourceName],
      sourceName,
      contentWarning: isNsfw ? 'CONTENT_WARNING_NSFW' : 'CONTENT_WARNING_SAFE',
      isNsfw,
      chapters,
      totalChapters: chapters.length,
      latestChapter: chapters[0]?.chapter || null,
    };
  } catch (err) {
    console.warn('getGenericExtDetailsServer warning:', err.message);
    return null;
  }
}

async function getGenericExtChapterPagesServer(chapterId) {
  const { homeUrl, targetUrl } = parseExtIdServer(chapterId);
  if (!targetUrl || !isValidProxyTarget(targetUrl)) return null;
  if (isAllowedToonilyUrl(targetUrl)) {
    return await getToonilyChapterPages(targetUrl, '', '1');
  }

  const nhMatch = targetUrl.match(/nhentai\.net\/g\/(\d+)/i);
  if (nhMatch) {
    try {
      const res = await fetchWithTimeout(`https://nhentai.net/api/gallery/${nhMatch[1]}`, { headers: { ...HEADERS, Accept: 'application/json', Referer: 'https://nhentai.net/' } }, 6000);
      if (res.ok) {
        const g = await res.json();
        const extMap = { j: 'jpg', p: 'png', g: 'gif', w: 'webp' };
        if (g?.media_id && Array.isArray(g.images?.pages) && g.images.pages.length > 0) {
          const pages = g.images.pages.map((p, idx) => {
            const directUrl = `https://i.nhentai.net/galleries/${g.media_id}/${idx + 1}.${extMap[p.t] || 'jpg'}`;
            return { pageNumber: idx + 1, url: `/api/image-proxy?url=${encodeURIComponent(directUrl)}`, originalUrl: directUrl };
          });
          return { chapterId, totalPages: pages.length, pages, sourceUrl: targetUrl };
        }
      }
    } catch {}
  }

  try {
    const res = await fetchWithTimeout(targetUrl, { headers: { ...HEADERS, Referer: homeUrl || targetUrl } }, 8000);
    if (!res.ok) return null;
    const html = await res.text();
    const rawImages = [];
    const seen = new Set();
    const pushImg = (src) => {
      const resolved = resolveExtUrlServer(src, targetUrl);
      if (!resolved) return;
      const lower = resolved.toLowerCase();
      if (lower.includes('logo') || lower.includes('favicon') || lower.includes('avatar') || lower.includes('banner') || lower.includes('spinner') || lower.includes('loading') || lower.includes('1x1') || lower.includes('/themes/')) return;
      if (!seen.has(resolved)) { seen.add(resolved); rawImages.push(resolved); }
    };

    const tsMatch = html.match(/ts_reader\.run\(\s*(\{[\s\S]*?\})\s*\)/i) || html.match(/"images"\s*:\s*(\[[^\]]+\])/i);
    if (tsMatch) {
      for (const um of tsMatch[1].matchAll(/["'](https?:[^"']+\.(?:jpg|jpeg|png|webp|avif|gif)[^"']*)["']/gi)) {
        pushImg(um[1].replace(/\\\//g, '/'));
      }
    }
    if (rawImages.length === 0) {
      const containerMatch = html.match(/<div[^>]+(?:class|id)=["'][^"']*(?:reading-content|readerarea|container-chapter-reader|chapter-content|chapter_content|read-content|page-break|image-container|gdt)[^"']*["'][^>]*>([\s\S]{0,120000})/i);
      const scanHtml = containerMatch ? containerMatch[1] : html;
      for (const m of scanHtml.matchAll(/<img\b[^>]*>/gi)) {
        const attrMatch = m[0].match(/\b(?:data-src|data-lazy-src|data-original|data-cfsrc|src)=["']([^"']+)["']/i);
        if (!attrMatch) continue;
        const src = attrMatch[1];
        if (containerMatch || /\.(?:jpg|jpeg|png|webp|avif)/i.test(src) || /\/(?:chapter|galleries|manga|comic|webtoon|uploads|media|cdn|images)\//i.test(src)) {
          pushImg(src);
        }
      }
    }
    if (rawImages.length > 0) {
      const pages = rawImages.map((imgUrl, idx) => ({
        pageNumber: idx + 1,
        url: `/api/image-proxy?url=${encodeURIComponent(imgUrl)}`,
        originalUrl: imgUrl,
      }));
      return { chapterId, totalPages: pages.length, pages, sourceUrl: targetUrl };
    }
  } catch (err) {
    console.warn('getGenericExtChapterPagesServer warning:', err.message);
  }
  return null;
}

/**
 * Get Manga Details & Complete Chapters List
 * Guarantees 100% authentic chapter continuity from the selected source.
 * Never scrapes or intermixes chapters from other mangas.
 */
export async function getMangaDetails(mangaId, bypassCache = false) {
  if (!mangaId) return null;

  if (String(mangaId).startsWith('toonily:')) {
    const tDet = await getToonilyDetails(mangaId, bypassCache);
    return tDet || {
      id: mangaId,
      title: cleanTitle(String(mangaId).replace(/^toonily:/i, '').replace(/[-_~]+/g, ' ')),
      sourceName: 'Toonily',
      homeUrl: 'https://toonily.com',
      contentWarning: 'CONTENT_WARNING_NSFW',
      isNsfw: true,
      chapters: [],
      totalChapters: 0,
      error: 'Could not reach Toonily. Open Toonily in WebView to unlock.',
    };
  }

  if (String(mangaId).startsWith('ext:')) {
    const extDet = await getGenericExtDetailsServer(mangaId);
    return extDet || {
      id: mangaId,
      title: 'Extension Manga',
      sourceName: 'Extension Source',
      chapters: [],
      totalChapters: 0,
      error: 'Could not reach this extension source. Open in WebView or Retry.',
    };
  }

  if (String(mangaId).startsWith('m18:') || String(mangaId).startsWith('manga18:')) {
    const m18Det = await getManga18fxDetailsServer(mangaId);
    return m18Det || {
      id: mangaId,
      title: cleanTitle(String(mangaId).replace(/^m18:|^manga18:|^manga18fx:/i, '').replace(/[-_]+/g, ' ')),
      sourceName: 'Manga18fx',
      contentWarning: 'CONTENT_WARNING_NSFW',
      isNsfw: true,
      chapters: [],
      totalChapters: 0,
      error: 'Could not reach Manga18fx. Open in WebView or Retry.',
    };
  }

  // Exact ID resolution for Stepmother Second Life webtoon
  if (
    mangaId === 'webtoon:stepmother-second-life' ||
    mangaId === 'webtoon:the-step-mothers-began-her-second-life'
  ) {
    const details = await getWebtoonDetails('webtoon:stepmother-second-life', bypassCache);
    if (details) {
      const uniqueChapters = deduplicateChapters(details.chapters || []);
      const sources = await resolveAvailableSources(details.englishTitle || details.title, mangaId, 'Webtoon', uniqueChapters.length);
      const latest = uniqueChapters[0]?.chapter || String(uniqueChapters.length) || '35';
      return {
        ...details,
        id: mangaId,
        aliasId: 'webtoon:stepmother-second-life',
        chapters: uniqueChapters,
        totalChapters: uniqueChapters.length,
        latestChapter: latest,
        availableSources: sources,
      };
    }
  }

  const lookupId = VERIFIED_COMPLETE_ALIASES[mangaId] || mangaId;

  let resolvedDetails = null;

  try {
    if (lookupId.startsWith('md:') || lookupId.startsWith('mangadex:')) {
      resolvedDetails = await getMangaDexDetails(lookupId, bypassCache);
      // If MangaDex returned 0 chapters, immediately fall back to known alias if available
      if ((!resolvedDetails?.chapters || resolvedDetails.chapters.length === 0) && VERIFIED_COMPLETE_ALIASES[mangaId]) {
        const altId = VERIFIED_COMPLETE_ALIASES[mangaId];
        if (altId.startsWith('thunder:')) {
          resolvedDetails = await getThunderDetails(altId);
        } else if (altId.startsWith('wc:')) {
          resolvedDetails = await getWeebCentralDetails(altId.replace('wc:', ''), '', bypassCache);
        } else if (altId.startsWith('asura:')) {
          resolvedDetails = await getAsuraDetails(altId);
        } else if (altId.startsWith('webtoon:')) {
          resolvedDetails = await getWebtoonDetails(altId, bypassCache);
        } else if (altId.startsWith('kat:')) {
          resolvedDetails = await getMangaKatanaDetails(altId, bypassCache);
        }
      }
    } else if (lookupId.startsWith('thunder:')) {
      resolvedDetails = await getThunderDetails(lookupId, bypassCache);
    } else if (lookupId.startsWith('flame:')) {
      resolvedDetails = await getFlameDetails(lookupId, bypassCache);
    } else if (lookupId.startsWith('asura:')) {
      resolvedDetails = await getAsuraDetails(lookupId, bypassCache);
    } else if (lookupId.startsWith('vortex:')) {
      resolvedDetails = await getVortexDetails(lookupId, bypassCache);
    } else if (lookupId.startsWith('webtoon:')) {
      resolvedDetails = await getWebtoonDetails(lookupId, bypassCache);
    } else if (lookupId.startsWith('wc:') || /^01[0-9A-HJKMNP-TV-Z]{24}$/i.test(lookupId) || lookupId.startsWith('wc_')) {
      const cleanWcId = lookupId.replace(/^wc:|^wc_/i, '').split('/')[0];
      resolvedDetails = await getWeebCentralDetails(cleanWcId, '', bypassCache);
      if (!resolvedDetails?.chapters || resolvedDetails.chapters.length === 0) {
        const titleKey = normalizeTitleKey(resolvedDetails?.englishTitle || resolvedDetails?.title || '');
        const alias = VERIFIED_COMPLETE_ALIASES[titleKey] || VERIFIED_COMPLETE_ALIASES[lookupId];
        if (alias) {
          if (alias.startsWith('kat:')) {
            resolvedDetails = await getMangaKatanaDetails(alias, bypassCache);
          } else if (alias.startsWith('webtoon:')) {
            resolvedDetails = await getWebtoonDetails(alias, bypassCache);
          }
        }
        if (!resolvedDetails?.chapters || resolvedDetails.chapters.length === 0) {
          const rawSlug = lookupId.replace('wc:', '').replace(/^[0-9a-z]{20,32}-?/i, '');
          const cleanName = (resolvedDetails?.title || rawSlug).replace(/[-_]+/g, ' ').trim();
          if (cleanName && cleanName.length >= 3) {
            const katMatches = await searchMangaKatana(cleanName).catch(() => []);
            if (katMatches.length > 0 && isAuthenticSeriesMatch(cleanName, katMatches[0].title)) {
              resolvedDetails = await getMangaKatanaDetails(katMatches[0].id, bypassCache);
            }
          }
        }
      }
    } else if (lookupId.startsWith('kat:')) {
      resolvedDetails = await getMangaKatanaDetails(lookupId, bypassCache);
    } else if (lookupId.startsWith('mk:')) {
      resolvedDetails = await getMangaKakalotDetails(lookupId, bypassCache);
    } else if (lookupId.startsWith('anilist:')) {
      const anilistId = parseInt(lookupId.replace(/^anilist:/, ''), 10);
      let aniTitle = null;
      let aniAlts = [];
      let isAdultAni = false;
      if (!isNaN(anilistId)) {
        try {
          const aniRes = await fetchWithTimeout('https://graphql.anilist.co', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              query: `query ($id: Int) { Media(id: $id, type: MANGA) { isAdult title { english romaji userPreferred } synonyms } }`,
              variables: { id: anilistId }
            })
          }, 8500);
          if (aniRes.ok) {
            const aniJson = await aniRes.json();
            const media = aniJson?.data?.Media;
            isAdultAni = Boolean(media?.isAdult);
            aniTitle = media?.title?.english || media?.title?.romaji || media?.title?.userPreferred;
            aniAlts = [media?.title?.english, media?.title?.romaji, media?.title?.userPreferred, ...(media?.synonyms || [])].filter(Boolean);
          }
        } catch (e) {
          console.warn('AniList title fetch error:', e.message);
        }
      }
      if (aniTitle) {
        const aniMetaObj = { title: cleanTitle(aniTitle), englishTitle: cleanTitle(aniTitle), altTitles: aniAlts };
        if (isAdultAni) {
          const m18Matches = await fetchNsfwSourceListingsServer('manga18fx', 'search', aniTitle).catch(() => []);
          const m18Exact = m18Matches.find(m => isAuthenticSeriesMatch(aniMetaObj, m));
          if (m18Exact && m18Exact.id) {
            if (m18Exact.id.startsWith('md:')) {
              resolvedDetails = await getMangaDexDetails(m18Exact.id, bypassCache);
            } else if (m18Exact.id.startsWith('ext:')) {
              resolvedDetails = await getGenericExtDetailsServer(m18Exact.id);
            } else {
              resolvedDetails = await getManga18fxDetailsServer(m18Exact.id);
            }
          }
          if (!resolvedDetails) {
            const mdNsfwMatches = await fetchMangaDexNsfwServer('search', aniTitle).catch(() => []);
            const mdExact = mdNsfwMatches.find(m => isAuthenticSeriesMatch(aniMetaObj, m));
            if (mdExact && mdExact.id) {
              resolvedDetails = await getMangaDexDetails(mdExact.id, bypassCache);
            }
          }
        }
        if (!resolvedDetails && !isAdultAni) {
          const cleanName = cleanTitle(aniTitle);
          const katMatches = await searchMangaKatana(cleanName).catch(() => []);
          const katExact = katMatches.find(m => isAuthenticSeriesMatch(aniMetaObj, m));
          if (katExact) {
            resolvedDetails = await getMangaKatanaDetails(katExact.id, bypassCache);
          } else {
            const wcMatches = await searchWeebCentral(cleanName).catch(() => []);
            const wcExact = wcMatches.find(m => isAuthenticSeriesMatch(aniMetaObj, m));
            if (wcExact) {
              resolvedDetails = await getWeebCentralDetails(wcExact.id.replace('wc:', ''), '', bypassCache);
            }
          }
        }
        if (!resolvedDetails && isAdultAni && aniTitle) {
          resolvedDetails = {
            id: lookupId,
            rawId: String(anilistId),
            title: cleanTitle(aniTitle),
            englishTitle: cleanTitle(aniTitle),
            coverUrl: getFallbackCover(cleanTitle(aniTitle)),
            description: 'Indexed from AniList 18+. Choose an enabled 18+ source (such as Manga18fx or MangaDex 18+) if no matching chapters were automatically paired.',
            sourceName: 'AniList (18+)',
            contentWarning: 'CONTENT_WARNING_NSFW',
            isNsfw: true,
            chapters: [],
            totalChapters: 0,
          };
        }
        if (resolvedDetails && isAdultAni) {
          resolvedDetails.isNsfw = true;
          resolvedDetails.contentWarning = 'CONTENT_WARNING_NSFW';
        }
      } else if (!isNaN(anilistId)) {
        // Do not fall through into MangaPill HTML endpoint on transient AniList lookup timeout
        return {
          id: mangaId,
          title: `AniList Entry #${anilistId}`,
          sourceName: 'AniList',
          chapters: [],
          totalChapters: 0,
          error: 'AniList metadata request timed out. Tap Retry to reload.',
        };
      }
    }
  } catch (providerErr) {
    console.warn(`Upstream error resolving ${lookupId}:`, providerErr.message);
  }

  if (resolvedDetails) {
    const resolvedGaps = detectChapterGaps(resolvedDetails.chapters);
    const knownTarget = getKnownChapterCount(resolvedDetails.englishTitle || resolvedDetails.title);
    const targetMin = knownTarget || 100;
    const isUnderChaptered = (resolvedDetails.chapters?.length || 0) < Math.min(targetMin, 80);
    const hasFewChapters = (resolvedDetails.chapters?.length || 0) < 60 && resolvedDetails.status !== 'Completed';

    if (!resolvedDetails.isNsfw && (!resolvedDetails.chapters || resolvedDetails.chapters.length < 60 || resolvedGaps.length > 0 || isUnderChaptered || hasFewChapters)) {
      resolvedDetails = await autoHealAndUpgradeChapters(resolvedDetails, bypassCache);
    }
    if (Array.isArray(resolvedDetails.chapters)) {
      resolvedDetails.chapters = deduplicateChapters(resolvedDetails.chapters);
      resolvedDetails.totalChapters = resolvedDetails.chapters.length;
    }
    if (resolvedDetails.isNsfw) {
      resolvedDetails.availableSources = [
        {
          id: resolvedDetails.id,
          sourceName: resolvedDetails.sourceName || '18+ Source',
          totalChapters: resolvedDetails.totalChapters || 0,
          isCurrent: true,
        }
      ];
    } else {
      try {
        resolvedDetails.availableSources = await Promise.race([
          resolveAvailableSources(
            resolvedDetails.englishTitle || resolvedDetails.title,
            resolvedDetails.id,
            resolvedDetails.sourceName,
            resolvedDetails.totalChapters
          ),
          new Promise(resolve => setTimeout(() => resolve([
            {
              id: resolvedDetails.id,
              sourceName: resolvedDetails.sourceName || 'Primary',
              totalChapters: resolvedDetails.totalChapters || 0,
              isCurrent: true,
            }
          ]), 1800))
        ]);
      } catch {
        resolvedDetails.availableSources = [
          {
            id: resolvedDetails.id,
            sourceName: resolvedDetails.sourceName || 'Primary',
            totalChapters: resolvedDetails.totalChapters || 0,
            isCurrent: true,
          }
        ];
      }
    }
    return {
      ...resolvedDetails,
      id: mangaId, // preserve requested ID for frontend consistency
      aliasId: resolvedDetails.aliasId || (lookupId !== mangaId ? lookupId : undefined),
    };
  }

  const cacheKey = `details_v4_${mangaId}`;
  if (!bypassCache) {
    const cached = getCached(cacheKey);
    if (cached) return cached;
  }

  try {
    const url = `${BASE_URL}/manga/${mangaId}`;
    const res = await fetchWithTimeout(url, { headers: HEADERS }, 4000);
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const html = await res.text();

    // Extract Title
    const titleMatch = html.match(/<h1[^>]*class="[^"]*font-bold[^"]*"[^>]*>([\s\S]*?)<\/h1>/i);
    let title = titleMatch ? titleMatch[1].trim() : mangaId.split('/')[1] || 'Manga';
    title = cleanTitle(title);

    // Extract English Title if provided
    const subMatch = html.match(/<h1[^>]*>[\s\S]*?<\/h1>\s*(?:<!--[\s\S]*?-->\s*)*<div class="text-sm text-secondary">([\s\S]*?)<\/div>/i);
    const englishTitle = subMatch ? cleanTitle(subMatch[1].trim()) : null;

    // Extract Cover with proxy to prevent 403 Forbidden
    const coverMatch = html.match(/<img[^>]+data-src="([^"]+)"/i) || html.match(/<img[^>]+src="([^"]+)"/i);
    const rawCover = coverMatch ? coverMatch[1] : '';
    const coverUrl = rawCover ? `/api/image-proxy?url=${encodeURIComponent(rawCover)}` : '';

    // Extract Synopsis (matches text-sm or text--secondary)
    const synMatch = html.match(/<p\s+class="[^"]*text-sm[^"]*"[^>]*>([\s\S]*?)<\/p>/i) || html.match(/<p\s+class="[^"]*text--secondary[^"]*"[^>]*>([\s\S]*?)<\/p>/i);
    const description = synMatch ? decodeHtml(synMatch[1].replace(/<br\s*\/?>/gi, '\n').replace(/<[^>]+>/g, '').trim()) : 'No synopsis available.';

    // Extract Status & Type
    const statusMatch = html.match(/Status[\s\S]*?<div[^>]*>([^<]+)<\/div>/i);
    const status = statusMatch ? statusMatch[1].trim() : 'Ongoing';

    const typeMatch = html.match(/Type[\s\S]*?<div[^>]*>([^<]+)<\/div>/i);
    const type = typeMatch ? typeMatch[1].trim() : 'Manga';

    const yearMatch = html.match(/Year[\s\S]*?<div[^>]*>([^<]+)<\/div>/i);
    const year = yearMatch ? yearMatch[1].trim() : null;

    // Extract Genres
    const genres = [...html.matchAll(/<a\s+href="\/search\?genre=[^"]*"[^>]*>([^<]+)<\/a>/gi)].map((g) => g[1].trim());

    // Extract Chapters List
    const chapRegex = /<a\s+class="[^"]*"\s+href="\/chapters\/([0-9]+-[0-9]+\/[^"]+)"[^>]*title="([^"]*)"[^>]*>([\s\S]*?)<\/a>/gi;
    let chM;
    const chapters = [];
    while ((chM = chapRegex.exec(html)) !== null) {
      const chapterId = chM[1];
      const titleAttr = chM[2].trim() || chM[3].trim();
      const numMatch = titleAttr.match(/(?:Chapter|Episode|Ch\.?|Ep\.?)\s*([0-9.]+)/i)
        || titleAttr.match(/([0-9.]+)/);
      const chapterNum = numMatch ? numMatch[1] : titleAttr.replace(/Chapter/i, '').trim();

      // Check for time tag inside inner content
      const timeMatch = chM[3].match(/datetime="([^"]+)"/i);
      const publishedAt = timeMatch ? timeMatch[1] : null;

      chapters.push({
        id: chapterId,
        chapter: chapterNum || 'Special',
        title: titleAttr,
        publishedAt,
      });
    }

    // Ensure chapters are unique and sorted descending
    const dedupedChapters = deduplicateChapters(chapters);

    const sources = await resolveAvailableSources(englishTitle || title, mangaId, 'MangaPill', dedupedChapters.length);

    let result = {
      id: mangaId,
      title,
      englishTitle,
      coverUrl,
      description,
      status,
      type,
      year,
      tags: genres.length > 0 ? genres : ['Manga', 'Action'],
      chapters: dedupedChapters,
      totalChapters: dedupedChapters.length,
      availableSources: sources,
    };

    const pillGaps = detectChapterGaps(result.chapters);
    const knownTarget = getKnownChapterCount(result.englishTitle || result.title);
    const targetMin = knownTarget || 100;
    const isUnderChaptered = (result.chapters?.length || 0) < targetMin;
    if (!result.chapters || result.chapters.length < 60 || pillGaps.length > 0 || isUnderChaptered) {
      result = await autoHealAndUpgradeChapters(result, bypassCache);
    }
    if (Array.isArray(result.chapters)) {
      result.chapters = deduplicateChapters(result.chapters);
      result.totalChapters = result.chapters.length;
    }
    result.availableSources = await resolveAvailableSources(result.englishTitle || result.title, mangaId, result.sourceName, result.totalChapters);

    if (result && Array.isArray(result.chapters) && result.chapters.length > 0) { setCache(cacheKey, result); }
    return result;
  } catch (error) {
    console.warn('getMangaDetails upstream warning:', error.message);
    
    // Proactively attempt fallback resolution via verified aliases and authentic match
    try {
      const cleanIdTitle = cleanTitle(mangaId.split('/')[1] || mangaId);
      const targetNorm = normalizeTitleKey(cleanIdTitle);
      const alias = VERIFIED_COMPLETE_ALIASES[mangaId] || VERIFIED_COMPLETE_ALIASES[targetNorm];
      if (alias) {
        if (alias.startsWith('kat:')) {
          const katDetails = await getMangaKatanaDetails(alias, true);
          if (katDetails && katDetails.chapters && katDetails.chapters.length > 0) {
            return {
              ...katDetails,
              id: mangaId,
              aliasId: alias,
              chapters: deduplicateChapters(katDetails.chapters),
              totalChapters: katDetails.chapters.length,
            };
          }
        } else if (alias.startsWith('webtoon:')) {
          const wtDetails = await getWebtoonDetails(alias, true);
          if (wtDetails && wtDetails.chapters && wtDetails.chapters.length > 0) {
            return {
              ...wtDetails,
              id: mangaId,
              aliasId: alias,
              chapters: deduplicateChapters(wtDetails.chapters),
              totalChapters: wtDetails.chapters.length,
            };
          }
        }
      }

      const katMatches = await searchMangaKatana(cleanIdTitle).catch(() => []);
      const exactMatch = katMatches.find(m => isAuthenticSeriesMatch(cleanIdTitle, m.title));
      if (exactMatch && exactMatch.id) {
        const katDetails = await getMangaKatanaDetails(exactMatch.id, true);
        if (katDetails && katDetails.chapters && katDetails.chapters.length > 0) {
          const deduped = deduplicateChapters(katDetails.chapters);
          return {
            ...katDetails,
            id: mangaId,
            aliasId: exactMatch.id,
            chapters: deduped,
            totalChapters: deduped.length,
          };
        }
      }
    } catch (fallbackErr) {
      console.warn('Fallback lookup failed:', fallbackErr.message);
    }

    // Return safe fallback object with sanitized title and never a machine ID
    let safeTitle = cleanTitle(mangaId.split('/')[1] || mangaId);
    if (isMachineId(safeTitle)) {
      const alias = VERIFIED_COMPLETE_ALIASES[mangaId] || VERIFIED_COMPLETE_ALIASES[mangaId.replace(/^wc:/i, '')];
      if (alias) {
        safeTitle = cleanTitle(alias.replace(/^(kat|wc|webtoon|asura|thunder):/i, ''));
      } else {
        safeTitle = 'Manga Series';
      }
    }
    return {
      id: mangaId,
      title: safeTitle,
      englishTitle: safeTitle,
      coverUrl: getFallbackCover(safeTitle),
      description: `${safeTitle} information and chapters are being refreshed. Check back shortly.`,
      status: 'Ongoing',
      author: 'Top Artist',
      tags: ['Manga', 'Ongoing'],
      chapters: [],
      totalChapters: 0,
    };
  }
}

/**
 * Get Complete Real Pages for a Chapter
 */
const MANGAPILL_PREFIX_MAP = {
  'death-note': { prefix: '938', slug: 'death-note' },
  'one-punch-man': { prefix: '3262', slug: 'one-punch-man' },
  'tokyo-ghoul': { prefix: '4524', slug: 'tokyo-ghoul' },
  'black-clover': { prefix: '524', slug: 'black-clover' },
  'blue-lock': { prefix: '580', slug: 'blue-lock' },
  'sakamoto-days': { prefix: '5281', slug: 'sakamoto-days' },
  'oshi-no-ko': { prefix: '5053', slug: 'oshi-no-ko' },
  'haikyuu': { prefix: '1515', slug: 'haikyuu' },
  'haikyu': { prefix: '1515', slug: 'haikyuu' },
  'dragon-ball-super': { prefix: '1069', slug: 'dragon-ball-super' },
  'one-piece': { prefix: '2', slug: 'one-piece' },
  'berserk': { prefix: '1', slug: 'berserk' },
  'chainsaw-man': { prefix: '723', slug: 'chainsaw-man' },
  'jujutsu-kaisen': { prefix: '2085', slug: 'jujutsu-kaisen' },
  'boruto': { prefix: '7486', slug: 'boruto-two-blue-vortex' },
  'boruto-two-blue-vortex': { prefix: '7486', slug: 'boruto-two-blue-vortex' },
  'kagurabachi': { prefix: '7529', slug: 'kagurabachi' },
  'demon-slayer': { prefix: '467', slug: 'demon-slayer-kimetsu-no-yaiba' },
  'attack-on-titan': { prefix: '50', slug: 'attack-on-titan' },
  'aot': { prefix: '50', slug: 'attack-on-titan' },
  'bleach': { prefix: '3', slug: 'bleach' },
  'naruto': { prefix: '5', slug: 'naruto' },
  'hunter-x-hunter': { prefix: '17', slug: 'hunter-x-hunter' },
  'spy-x-family': { prefix: '2873', slug: 'spy-x-family' },
  'frieren': { prefix: '4708', slug: 'sousou-no-frieren' },
  'dandadan': { prefix: '5588', slug: 'dandadan' },
  'vinland-saga': { prefix: '60', slug: 'vinland-saga' },
  'vagabond': { prefix: '4', slug: 'vagabond' },
  'kingdom': { prefix: '8', slug: 'kingdom' },
};

export async function getChapterPages(rawChapterId, rawMangaId = '', rawChapterNumber = '', rawTitle = '') {
  if (!rawChapterId && (!rawMangaId || !rawChapterNumber)) {
    return { chapterId: '', totalPages: 0, pages: [] };
  }
  let chapterId = String(rawChapterId || '');
  const mId = String(rawMangaId || '').toLowerCase();
  const title = String(rawTitle || '').toLowerCase();
  let chNum = String(rawChapterNumber || '').replace(/[^0-9.]/g, '');
  if (!chNum) {
    const m = chapterId.match(/(?:chapter-|:c|:ch|:ep|:)([0-9.]+)/i);
    if (m) {
      chNum = m[1];
    } else {
      const allNums = [...chapterId.matchAll(/([0-9.]+)/g)];
      chNum = allNums.length > 0 ? allNums[allNums.length - 1][1] : '1';
    }
  }

  if (chapterId.startsWith('toonily_ch:') || chapterId.startsWith('toonily:') || mId.startsWith('toonily:')) {
    return await getToonilyChapterPages(chapterId, rawMangaId, chNum);
  }

  // Direct Generic Extension & Manga18fx Handlers (never fall through to SFW redirect)
  if (chapterId.startsWith('ext_ch:') || chapterId.startsWith('ext:')) {
    const extPages = await getGenericExtChapterPagesServer(chapterId);
    if (extPages && Array.isArray(extPages.pages) && extPages.pages.length > 0) {
      return extPages;
    }
    return {
      chapterId,
      totalPages: 0,
      pages: [],
      warning: 'Could not extract pages from this external extension chapter. Try another mirror or source.'
    };
  }

  if (chapterId.startsWith('m18_ch:') || chapterId.startsWith('m18:') || mId.startsWith('m18:') || mId.startsWith('manga18:')) {
    const m18Pages = await getManga18fxChapterPagesServer(chapterId, rawMangaId, chNum);
    if (m18Pages && Array.isArray(m18Pages.pages) && m18Pages.pages.length > 0) {
      return m18Pages;
    }
    return {
      chapterId,
      totalPages: 0,
      pages: [],
      warning: 'Manga18fx chapter pages are temporarily unavailable. Please retry or check another adult source.'
    };
  }

  // Direct MangaPill Chapter Fetcher
  if (/^[0-9]+-[0-9]+\//.test(chapterId) || chapterId.startsWith('mp:') || /^[0-9]+\/[a-z0-9-]+/.test(rawMangaId)) {
    try {
      let mpPath = chapterId.replace(/^mp:/, '').trim();
      if (!mpPath.includes('/')) {
        const pMatch = rawMangaId.match(/^([0-9]+)/)?.[1];
        const slugMatch = rawMangaId.match(/\/([a-z0-9-]+)/)?.[1];
        if (pMatch && slugMatch) {
          const parsedN = parseFloat(chNum) || 1.0;
          const code = 10000000 + Math.floor(parsedN * 1000);
          mpPath = `${pMatch}-${code}/${slugMatch}-chapter-${chNum}`;
        }
      }
      if (mpPath.includes('/')) {
        const url = `${BASE_URL}/chapters/${mpPath}`;
        const res = await fetchWithTimeout(url, { headers: { ...HEADERS, Referer: 'https://mangapill.com/' } }, 10000);
        if (res.ok) {
          const html = await res.text();
          const imgRegex = /<img[^>]+(?:data-src|src)="([^"]+)"/gi;
          let m;
          const pages = [];
          while ((m = imgRegex.exec(html)) !== null) {
            const src = m[1];
            if (src.includes('mangapill.com') || src.includes('readdetectiveconan.com')) {
              pages.push({
                pageNumber: pages.length + 1,
                url: `/api/image-proxy?url=${encodeURIComponent(src)}`,
                originalUrl: src
              });
            }
          }
          if (pages.length > 0) {
            return { chapterId, totalPages: pages.length, pages };
          }
        }
      }
    } catch (mpErr) {
      console.warn('MangaPill direct chapter fetch warning:', mpErr.message);
    }
  }

  // Universal AniList Chapter Resolver (strictly guarded against wrong-series hijacks)
  if (chapterId.startsWith('anilist_ch:')) {
    const parts = chapterId.replace('anilist_ch:', '').split(':');
    const aniId = parts[0];
    const requestedCh = parts[1] || chNum;
    
    if (aniId === '151512' || mId.includes('damn-reincarnation') || mId.includes('my-blasted-reincarnated') || title.includes('damn reincarnation') || title.includes('my blasted reincarnated')) {
      const katDetails = await getMangaKatanaDetails('damn-reincarnation.26360').catch(() => null);
      const targetCh = katDetails?.chapters?.find(c => String(c.chapter) === String(requestedCh));
      if (targetCh) {
        return await getMangaKatanaChapterPages(targetCh.id);
      }
      chapterId = `asura_ch:damn-reincarnation-3ebcc5a9:${requestedCh}`;
    } else if (aniId === '164857' || mId.includes('surviving-the-game-as-a-barbarian') || title.includes('surviving the game as a barbarian')) {
      chapterId = `asura_ch:surviving-the-game-as-a-barbarian-ab39de10:${requestedCh}`;
    } else if (aniId === '140407' || mId.includes('greatest-estate') || title.includes('greatest estate developer')) {
      chapterId = `asura_ch:the-greatest-estate-developer-ab39de10:${requestedCh}`;
    } else if (aniId === '105398' || mId === 'webtoon:solo-leveling' || mId.includes('solo-leveling') || title === 'solo leveling' || title === 'only i level up') {
      chapterId = `webtoon:solo:${requestedCh}`;
    } else if (aniId === '170151' || mId.includes('fortune-telling-princess') || title.includes('fortune-telling princess') || title.includes('fortune telling princess')) {
      chapterId = `webtoon:ftp:${requestedCh}`;
    } else if (aniId === '213993' || mId.includes('despised-stepmother') || mId.includes('stepmother-second-life') || title.includes('despised stepmother')) {
      chapterId = `webtoon:stepmother:${requestedCh}`;
    } else if (aniId === '119257' || mId.includes('omniscient-reader') || title.includes('omniscient reader')) {
      chapterId = `webtoon:orv:${requestedCh}`;
    } else if (aniId === '86337' || mId.includes('lookism') || title === 'lookism') {
      const katDetails = await getMangaKatanaDetails('lookism.693').catch(() => null);
      const targetCh = katDetails?.chapters?.find(c => String(c.chapter) === String(requestedCh));
      if (targetCh) {
        return await getMangaKatanaChapterPages(targetCh.id);
      }
    } else if (aniId === '30013' || mId.includes('one-piece') || title === 'one piece') {
      const katDetails = await getMangaKatanaDetails('one-piece.49').catch(() => null);
      const targetCh = katDetails?.chapters?.find(c => String(c.chapter) === String(requestedCh));
      if (targetCh) {
        return await getMangaKatanaChapterPages(targetCh.id);
      }
      const code = 10000000 + Math.floor(parseFloat(requestedCh) * 1000);
      chapterId = `2-${code}/one-piece-chapter-${requestedCh}`;
    } else if (aniId === '30002' || mId.includes('berserk') || title === 'berserk') {
      const katDetails = await getMangaKatanaDetails('berserk.1087').catch(() => null);
      const targetCh = katDetails?.chapters?.find(c => String(c.chapter) === String(requestedCh));
      if (targetCh) {
        return await getMangaKatanaChapterPages(targetCh.id);
      }
      const code = 10000000 + Math.floor(parseFloat(requestedCh) * 1000);
      chapterId = `1-${code}/berserk-chapter-${requestedCh}`;
    } else if (aniId === '105778' || mId.includes('chainsaw-man') || title === 'chainsaw man') {
      const katDetails = await getMangaKatanaDetails('chainsaw-man.21890').catch(() => null);
      const targetCh = katDetails?.chapters?.find(c => String(c.chapter) === String(requestedCh));
      if (targetCh) {
        return await getMangaKatanaChapterPages(targetCh.id);
      }
      const code = 10000000 + Math.floor(parseFloat(requestedCh) * 1000);
      chapterId = `723-${code}/chainsaw-man-chapter-${requestedCh}`;
    } else if (aniId === '101517' || mId.includes('jujutsu-kaisen') || title === 'jujutsu kaisen') {
      const katDetails = await getMangaKatanaDetails('jujutsu-kaisen.20224').catch(() => null);
      const targetCh = katDetails?.chapters?.find(c => String(c.chapter) === String(requestedCh));
      if (targetCh) {
        return await getMangaKatanaChapterPages(targetCh.id);
      }
      const code = 10000000 + Math.floor(parseFloat(requestedCh) * 1000);
      chapterId = `2085-${code}/jujutsu-kaisen-chapter-${requestedCh}`;
    } else if (aniId === '30011' || mId.includes('naruto') || title === 'naruto') {
      const katDetails = await getMangaKatanaDetails('naruto.1205').catch(() => null);
      const targetCh = katDetails?.chapters?.find(c => String(c.chapter) === String(requestedCh));
      if (targetCh) {
        return await getMangaKatanaChapterPages(targetCh.id);
      }
      const code = 10000000 + Math.floor(parseFloat(requestedCh) * 1000);
      chapterId = `5-${code}/naruto-chapter-${requestedCh}`;
    } else if (aniId === '30012' || mId.includes('bleach') || title === 'bleach') {
      const katDetails = await getMangaKatanaDetails('bleach.47').catch(() => null);
      const targetCh = katDetails?.chapters?.find(c => String(c.chapter) === String(requestedCh));
      if (targetCh) {
        return await getMangaKatanaChapterPages(targetCh.id);
      }
      const code = 10000000 + Math.floor(parseFloat(requestedCh) * 1000);
      chapterId = `3-${code}/bleach-chapter-${requestedCh}`;
    } else if (aniId === '87216' || mId.includes('demon-slayer') || title === 'demon slayer' || title.includes('kimetsu no yaiba')) {
      const code = 10000000 + Math.floor(parseFloat(requestedCh) * 1000);
      chapterId = `467-${code}/demon-slayer-kimetsu-no-yaiba-chapter-${requestedCh}`;
    } else if (title || mId) {
      let isAdultAniCh = false;
      const numericAni = parseInt(aniId, 10);
      if (!isNaN(numericAni)) {
        try {
          const chkRes = await fetchWithTimeout('https://graphql.anilist.co', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ query: `query ($id: Int) { Media(id: $id, type: MANGA) { isAdult } }`, variables: { id: numericAni } })
          }, 5000);
          if (chkRes.ok) {
            const chkJson = await chkRes.json();
            isAdultAniCh = Boolean(chkJson?.data?.Media?.isAdult);
          }
        } catch {}
      }

      const searchTarget = title || mId.replace(/^anilist:/, '').replace(/[-_:]/g, ' ');
      const cleanedTarget = cleanTitle(searchTarget);
      if (cleanedTarget && !isMachineId(cleanedTarget)) {
        if (isAdultAniCh) {
          try {
            const m18Res = await fetchNsfwSourceListingsDetailedServer('manga18fx', 'search', cleanedTarget).catch(() => ({ items: [] }));
            const m18Exact = (m18Res.items || []).find(m => isAuthenticSeriesMatch(cleanedTarget, m));
            if (m18Exact && m18Exact.id) {
              const m18Det = await getManga18fxDetailsServer(m18Exact.id);
              const targetCh = m18Det?.chapters?.find(c => String(c.chapter) === String(requestedCh) || parseFloat(c.chapter) === parseFloat(requestedCh));
              if (targetCh) {
                const res = await getManga18fxChapterPagesServer(targetCh.id, m18Det.id, requestedCh);
                if (res && res.pages?.length > 0) return res;
              }
            }
          } catch {}
          return {
            chapterId,
            totalPages: 0,
            pages: [],
            warning: 'Could not find a verified 18+ source match for this adult chapter. Choose another 18+ source manually.',
          };
        }
        try {
          const katMatches = await searchMangaKatana(cleanedTarget);
          const katExact = katMatches?.find(m => isAuthenticSeriesMatch(cleanedTarget, m));
          if (katExact) {
            const katDetails = await getMangaKatanaDetails(katExact.id).catch(() => null);
            const targetCh = katDetails?.chapters?.find(c => String(c.chapter) === String(requestedCh));
            if (targetCh) {
              return await getMangaKatanaChapterPages(targetCh.id);
            }
          }
        } catch (err) {
          console.warn('Dynamic anilist_ch Katana resolution warning:', err.message);
        }
      }
    }
  }

  // Auto-correct any MangaPill IDs that used leading zeros (e.g. 2-00010000 -> 2-10001000)
  if (/^[0-9]+-0+[0-9]+\//.test(chapterId)) {
    const chMatch = chapterId.match(/^([0-9]+)-0+([0-9]+)\/([a-z0-9\-]+)-chapter-([0-9.]+)/i);
    if (chMatch) {
      const prefix = chMatch[1];
      const chNum = parseFloat(chMatch[4]);
      const slug = chMatch[3];
      if (!isNaN(chNum)) {
        const code = 10000000 + Math.floor(chNum * 1000);
        chapterId = `${prefix}-${code}/${slug}-chapter-${chMatch[4]}`;
      }
    }
  }

  // Handle mp:series:ch format
  if (chapterId.startsWith('mp:')) {
    const parts = chapterId.replace('mp:', '').split(':');
    const series = parts[0];
    const chNum = parts[1];
    const meta = MANGAPILL_PREFIX_MAP[series];
    if (meta && chNum) {
      const parsedNum = parseFloat(chNum);
      const code = 10000000 + Math.floor(parsedNum * 1000);
      chapterId = `${meta.prefix}-${code}/${meta.slug}-chapter-${chNum}`;
    }
  }

  let providerResult = null;
  try {
    if (chapterId.startsWith('webtoon:stepmother:')) {
      const num = chapterId.match(/([0-9.]+)/)?.[1] || '1';
      providerResult = await getWebtoonChapterPages(`webtoon:stepmother:${num}`);
    } else if (chapterId.startsWith('kat_ch:') || chapterId.startsWith('kat:')) {
      providerResult = await getMangaKatanaChapterPages(chapterId);
    } else if (chapterId.startsWith('md_ch:') || chapterId.startsWith('md:')) {
      providerResult = await getMangaDexChapterPages(chapterId);
    } else if (chapterId.startsWith('flame_ch:') || chapterId.startsWith('flame:')) {
      providerResult = await getFlameChapterPages(chapterId);
    } else if (chapterId.startsWith('asura_ch:') || chapterId.startsWith('asura:')) {
      providerResult = await getAsuraChapterPages(chapterId);
    } else if (chapterId.startsWith('vortex_ch:') || chapterId.startsWith('vortex:')) {
      providerResult = await getVortexChapterPages(chapterId);
    } else if (chapterId.startsWith('webtoon:')) {
      providerResult = await getWebtoonChapterPages(chapterId);
    } else if (chapterId.startsWith('wc_ch:') || chapterId.startsWith('wc:')) {
      const wcTarget = chapterId.replace(/^(wc_ch:|wc:)/, '').trim();
      if (/^[0-9A-Z]{26}$/i.test(wcTarget)) {
        providerResult = await getWeebCentralChapterPages(wcTarget);
      } else if (wcTarget.includes(':')) {
        const [seriesId, targetChNum] = wcTarget.split(':');
        if (/^[0-9A-Z]{26}$/i.test(seriesId)) {
          const sDet = await getWeebCentralDetails(seriesId).catch(() => null);
          const chClean = (targetChNum || chNum || '').replace(/[^0-9.]/g, '');
          const matched = sDet?.chapters?.find(c => {
            const num = (c.chapter || '').replace(/[^0-9.]/g, '');
            return num === chClean || parseFloat(num) === parseFloat(chClean);
          });
          if (matched) {
            providerResult = await getWeebCentralChapterPages(matched.id.replace(/^(wc_ch:|wc:)/, ''));
          }
        }
      }
    } else if (chapterId.startsWith('thunder_ch:') || chapterId.startsWith('thunder:')) {
      providerResult = await getThunderChapterPages(chapterId);
    } else if (chapterId.startsWith('mk_ch:')) {
      providerResult = await getMangaKakalotChapterPages(chapterId);
    }
  } catch (providerErr) {
    console.warn(`Provider error resolving chapter pages for ${chapterId}:`, providerErr.message);
  }

  if (providerResult && Array.isArray(providerResult.pages) && providerResult.pages.length > 0) {
    return providerResult;
  }

  const isExplicitNsfw = mId.startsWith('m18:') || mId.startsWith('manga18:') || mId.startsWith('ext:') ||
    chapterId.startsWith('m18_ch:') || chapterId.startsWith('ext_ch:');

  if (isExplicitNsfw) {
    return {
      chapterId,
      totalPages: 0,
      pages: [],
      warning: 'Chapter images are temporarily unavailable from this source. Please try another source.',
    };
  }

  // Universal Auto-Healing Chapter Fallback
  try {
    let katSlug = null;
    const normMid = normalizeTitleKey(rawMangaId.replace(/^(wc:|kat:|md:|webtoon:|asura:|thunder:|flame:|mk:)/, ''));
    const normTitle = normalizeTitleKey(rawTitle);

    const alias = VERIFIED_COMPLETE_ALIASES[rawMangaId] || 
                  (normMid && VERIFIED_COMPLETE_ALIASES[normMid]) || 
                  (normTitle && VERIFIED_COMPLETE_ALIASES[normTitle]);
    if (alias && alias.startsWith('kat:')) {
      katSlug = alias.replace('kat:', '');
    } else if (alias && alias.startsWith('wc:')) {
      const wcId = alias.replace('wc:', '');
      const wcDet = await getWeebCentralDetails(wcId).catch(() => null);
      if (wcDet && Array.isArray(wcDet.chapters)) {
        const matched = wcDet.chapters.find(c => {
          const num = c.chapter?.replace(/[^0-9.]/g, '');
          return num === chNum || parseFloat(num) === parseFloat(chNum);
        });
        if (matched) {
          const wcRes = await getWeebCentralChapterPages(matched.id.replace(/^(wc_ch:|wc:)/, ''));
          if (wcRes && Array.isArray(wcRes.pages) && wcRes.pages.length > 0) {
            return wcRes;
          }
        }
      }
    }

    if (!katSlug && chapterId.includes(':')) {
      const parts = chapterId.split(':');
      const pot = normalizeTitleKey(parts[1]);
      if (pot && VERIFIED_COMPLETE_ALIASES[pot]?.startsWith('kat:')) {
        katSlug = VERIFIED_COMPLETE_ALIASES[pot].replace('kat:', '');
      }
    }

    if (!katSlug) {
      const query = rawTitle || rawMangaId.replace(/^(wc:|kat:|md:|webtoon:|asura:|thunder:|flame:|mk:)/, '').replace(/[-_]+/g, ' ');
      if (query && query.length >= 2) {
        const matches = await searchMangaKatana(query).catch(() => []);
        if (matches && matches.length > 0 && isAuthenticSeriesMatch(query, matches[0].title)) {
          katSlug = matches[0].slug;
        }
      }
    }

    if (katSlug) {
      const det = await getMangaKatanaDetails(katSlug).catch(() => null);
      if (det && Array.isArray(det.chapters)) {
        const matched = det.chapters.find(c => {
          const num = c.chapter?.replace(/[^0-9.]/g, '');
          return num === chNum || parseFloat(num) === parseFloat(chNum);
        });
        if (matched) {
          const katRes = await getMangaKatanaChapterPages(matched.id);
          if (katRes && Array.isArray(katRes.pages) && katRes.pages.length > 0) {
            return katRes;
          }
        }
      }
    }

    if (alias && alias.startsWith('webtoon:')) {
      const wtDet = await getWebtoonDetails(alias).catch(() => null);
      if (wtDet && Array.isArray(wtDet.chapters)) {
        const matched = wtDet.chapters.find(c => {
          const num = c.chapter?.replace(/[^0-9.]/g, '');
          return num === chNum || parseFloat(num) === parseFloat(chNum);
        });
        if (matched) {
          const wtRes = await getWebtoonChapterPages(matched.id);
          if (wtRes && Array.isArray(wtRes.pages) && wtRes.pages.length > 0) {
            return wtRes;
          }
        }
      }
    }

    if ((normMid.includes('obsessed') || normTitle.includes('obsessed')) && !normTitle.includes('beloved') && !normMid.includes('beloved')) {
      const wcDet = await getWeebCentralDetails('01J76XYFAESZTJT5AQ1SPFKYXR').catch(() => null);
      const matched = wcDet?.chapters?.find(c => {
        const num = c.chapter?.replace(/[^0-9.]/g, '');
        return num === chNum || parseFloat(num) === parseFloat(chNum);
      });
      if (matched) {
        const wcRes = await getWeebCentralChapterPages(matched.id.replace('wc_ch:', ''));
        if (wcRes && Array.isArray(wcRes.pages) && wcRes.pages.length > 0) {
          return wcRes;
        }
      }
    }

    // Dynamic WeebCentral title search fallback
    const query = rawTitle || rawMangaId.replace(/^(wc:|kat:|md:|webtoon:|asura:|thunder:|flame:|mk:)/, '').replace(/[-_]+/g, ' ');
    if (query && query.length >= 2) {
      const wcMatches = await searchWeebCentral(query).catch(() => []);
      for (const sm of wcMatches.slice(0, 3)) {
        if (!isAuthenticSeriesMatch(query, sm.title)) continue;
        const sDet = await getWeebCentralDetails(sm.id.replace('wc:', '')).catch(() => null);
        const matched = sDet?.chapters?.find(c => {
          const num = c.chapter?.replace(/[^0-9.]/g, '');
          return num === chNum || parseFloat(num) === parseFloat(chNum);
        });
        if (matched) {
          const wcRes = await getWeebCentralChapterPages(matched.id.replace(/^(wc_ch:|wc:)/, ''));
          if (wcRes && Array.isArray(wcRes.pages) && wcRes.pages.length > 0) {
            return wcRes;
          }
        }
      }
    }
  } catch (fbErr) {
    console.warn('Universal chapter fallback error:', fbErr.message);
  }

  const cacheKey = `chapter_v3_${chapterId}`;
  const cached = getCached(cacheKey);
  if (cached) return cached;

  try {
    const url = `${BASE_URL}/chapters/${chapterId}`;
    const res = await fetchWithTimeout(url, { headers: HEADERS }, 12000);
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const html = await res.text();

    const imgRegex = /<img[^>]+data-src="([^"]+)"/gi;
    let m;
    const rawImages = [];
    while ((m = imgRegex.exec(html)) !== null) {
      rawImages.push(m[1]);
    }

    // Format into pages with proxy URLs
    const pages = rawImages.map((imgUrl, index) => ({
      pageNumber: index + 1,
      url: `/api/image-proxy?url=${encodeURIComponent(imgUrl)}`,
      originalUrl: imgUrl,
    }));

    if (pages.length > 0) {
      const result = {
        chapterId,
        totalPages: pages.length,
        pages,
      };
      setCache(cacheKey, result);
      return result;
    }
  } catch (error) {
    console.warn('getChapterPages MangaPill warning:', error.message);
  }

  return {
    chapterId,
    totalPages: 0,
    pages: [],
    warning: 'Chapter images are temporarily synchronizing. Please try another chapter.',
  };
}

const FALLBACK_PAGE_SVG = `<svg xmlns="http://www.w3.org/2000/svg" width="800" height="1200" viewBox="0 0 800 1200">
  <rect width="800" height="1200" fill="#080a0f"/>
  <rect x="40" y="40" width="720" height="1120" rx="24" fill="#0d1117" stroke="#ffffff" stroke-opacity="0.08" stroke-width="2"/>
  <circle cx="400" cy="540" r="48" fill="#f43f5e" fill-opacity="0.12"/>
  <path d="M400 516v32M400 564h.01" stroke="#f43f5e" stroke-width="4" stroke-linecap="round" stroke-linejoin="round"/>
  <text x="400" y="628" text-anchor="middle" fill="#ffffff" font-family="system-ui, -apple-system, sans-serif" font-size="20" font-weight="700">Chapter Page Reload Required</text>
  <text x="400" y="662" text-anchor="middle" fill="#94a3b8" font-family="system-ui, -apple-system, sans-serif" font-size="14">Tap or click to refresh this manga page</text>
</svg>`;

/**
 * Strict SSRF & Pentest-proof URL Validator
 * Blocks loopback, RFC1918 private subnets, cloud metadata (169.254.169.254),
 * local domains, non-HTTP/S protocols, non-standard ports, and credential embedding.
 */
export function isValidProxyTarget(rawUrl) {
  if (!rawUrl || typeof rawUrl !== 'string') return false;
  if (rawUrl.length > 2048) return false;
  // Reject null-bytes, newlines, or control characters safely
  for (let i = 0; i < rawUrl.length; i++) {
    const code = rawUrl.charCodeAt(i);
    if ((code >= 0 && code <= 31) || code === 127) return false;
  }

  let parsed;
  try {
    parsed = new URL(rawUrl);
  } catch {
    return false;
  }

  // Protocol must strictly be http: or https:
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    return false;
  }

  // Reject credentials in URL
  if (parsed.username || parsed.password) {
    return false;
  }

  // Reject non-standard ports (only 80, 443, or empty allowed)
  if (parsed.port && parsed.port !== '80' && parsed.port !== '443') {
    return false;
  }

  const hostname = parsed.hostname.toLowerCase().trim();

  // Reject empty or local hostnames without domain
  if (!hostname || !hostname.includes('.')) {
    return false;
  }

  // Block localhost, .local, .internal, .lan, .corp, etc.
  if (
    hostname === 'localhost' ||
    hostname.endsWith('.localhost') ||
    hostname.endsWith('.local') ||
    hostname.endsWith('.internal') ||
    hostname.endsWith('.lan') ||
    hostname.endsWith('.corp') ||
    hostname.endsWith('.home') ||
    hostname.endsWith('.onion')
  ) {
    return false;
  }

  // IPv6 & IPv4-mapped IPv6 checks
  if (hostname.startsWith('[') || hostname.includes(':')) {
    const cleanIpv6 = hostname.replace(/[[\]]/g, '').toLowerCase();
    if (
      cleanIpv6 === '::1' ||
      cleanIpv6 === '::' ||
      cleanIpv6.startsWith('fe80:') ||
      /^f[cd][0-9a-f]{2}:/i.test(cleanIpv6) ||
      cleanIpv6.startsWith('::ffff:') ||
      cleanIpv6.includes('::ffff:')
    ) {
      return false;
    }
  }

  // IPv4 & numeric checks (including octal, hex, decimal integer bypasses)
  if (/^\d+$/.test(hostname) || /^0x[0-9a-f]+$/i.test(hostname)) {
    return false;
  }

  const ipv4Regex = /^(\d+)\.(\d+)\.(\d+)\.(\d+)$/;
  const ipMatch = hostname.match(ipv4Regex);

  if (ipMatch) {
    const octets = [
      parseInt(ipMatch[1], 10),
      parseInt(ipMatch[2], 10),
      parseInt(ipMatch[3], 10),
      parseInt(ipMatch[4], 10),
    ];

    // 127.0.0.0/8 - Loopback
    if (octets[0] === 127) return false;
    // 0.0.0.0/8 - Current network
    if (octets[0] === 0) return false;
    // 10.0.0.0/8 - RFC 1918 Private
    if (octets[0] === 10) return false;
    // 172.16.0.0/12 - RFC 1918 Private (172.16.0.0 - 172.31.255.255)
    if (octets[0] === 172 && octets[1] >= 16 && octets[1] <= 31) return false;
    // 192.168.0.0/16 - RFC 1918 Private
    if (octets[0] === 192 && octets[1] === 168) return false;
    // 169.254.0.0/16 - Link-local & Cloud Metadata (169.254.169.254)
    if (octets[0] === 169 && octets[1] === 254) return false;
    // 100.64.0.0/10 - Shared Address Space (Carrier-grade NAT)
    if (octets[0] === 100 && octets[1] >= 64 && octets[1] <= 127) return false;
    // Documentation / TEST-NET
    if (octets[0] === 192 && octets[1] === 0 && (octets[2] === 0 || octets[2] === 2)) return false;
    if (octets[0] === 198 && (octets[1] === 18 || octets[1] === 19 || octets[1] === 51)) return false;
    if (octets[0] === 203 && octets[1] === 0 && octets[2] === 113) return false;
    // 224.0.0.0/4 - Multicast
    if (octets[0] >= 224 && octets[0] <= 239) return false;
    // 240.0.0.0/4 - Reserved
    if (octets[0] >= 240) return false;
  }

  return true;
}

const MAX_IMAGE_SIZE_BYTES = 15 * 1024 * 1024; // 15MB DoS memory exhaustion cap

/**
 * Proxy Image with proper Referer to bypass CDN hotlink protection
 * Hardened with SSRF prevention, size caps, and security response headers
 */
export async function proxyImage(imageUrl, res) {
  if (!imageUrl || !isValidProxyTarget(imageUrl)) {
    if (!res.headersSent) {
      res.setHeader('Content-Type', 'image/svg+xml');
      res.setHeader('Cache-Control', 'public, max-age=60');
      res.setHeader('X-Content-Type-Options', 'nosniff');
      res.setHeader('X-Frame-Options', 'DENY');
      res.setHeader('Content-Security-Policy', "default-src 'none'; img-src 'self' data:; style-src 'unsafe-inline'");
      res.end(FALLBACK_PAGE_SVG);
    }
    return;
  }

  try {
    let primaryReferer = `${BASE_URL}/`;
    let parsedOrigin = '';
    try {
      const parsed = new URL(imageUrl);
      parsedOrigin = parsed.origin + '/';
      const host = parsed.hostname.toLowerCase();

      if (
        host.includes('kakamanga') ||
        host.includes('2xstorage') ||
        host.includes('mangakakalot') ||
        host.includes('chapmanganato')
      ) {
        primaryReferer = 'https://www.kakamanga.com/';
      } else if (
        host.includes('weebcentral') || 
        host.includes('planeptune') || 
        host.includes('compsci88') || 
        host.includes('lastation')
      ) {
        primaryReferer = 'https://weebcentral.com/';
      } else if (host.includes('asurascans') || host.includes('asuracomic')) {
        primaryReferer = 'https://asurascans.com/';
      } else if (host.includes('thunderscans')) {
        primaryReferer = 'https://en-thunderscans.com/';
      } else if (host.includes('vortexscans')) {
        primaryReferer = 'https://vortexscans.org/';
      } else if (host.includes('lowee.us') || host.includes('weebcentral')) {
        primaryReferer = 'https://weebcentral.com/';
      } else if (
        host.includes('omniscientreadersviewpoint') ||
        host.includes('mangaclash')
      ) {
        primaryReferer = 'https://w1.omniscientreadersviewpoint.com/';
      } else if (host.includes('afortunetellingprincess')) {
        primaryReferer = 'https://afortunetellingprincess.com/';
      } else if (host.includes('readsololeveling')) {
        primaryReferer = 'https://readsololeveling.org/';
      } else if (host.includes('kingofshojo')) {
        primaryReferer = 'https://kingofshojo.com/';
      } else if (host.includes('manga18fx')) {
        primaryReferer = 'https://manga18fx.com/';
      } else if (host.includes('nhentai')) {
        primaryReferer = 'https://nhentai.net/';
      } else if (host.includes('toonily') || host.includes('tnlycdn')) {
        primaryReferer = 'https://toonily.com/';
      } else if (host.includes('hiperdex')) {
        primaryReferer = 'https://hiperdex.com/';
      } else if (host.includes('manhwa18')) {
        primaryReferer = host.includes('manhwa18.cc') ? 'https://manhwa18.cc/' : 'https://manhwa18.com/';
      } else if (host.includes('manytoon')) {
        primaryReferer = 'https://manytoon.com/';
      } else if (host.includes('hentairead')) {
        primaryReferer = 'https://hentairead.com/';
      } else if (host.includes('doujindesu')) {
        primaryReferer = 'https://doujindesu.tv/';
      } else if (host.includes('asmhentai')) {
        primaryReferer = 'https://asmhentai.com/';
      } else if (host.includes('hentaifox')) {
        primaryReferer = 'https://hentaifox.com/';
      } else if (host.includes('imhentai')) {
        primaryReferer = 'https://imhentai.xxx/';
      } else if (host.includes('allporncomic')) {
        primaryReferer = 'https://allporncomic.com/';
      } else if (host.includes('e-hentai') || host.includes('ehgt.org') || host.includes('hath.network')) {
        primaryReferer = 'https://e-hentai.org/';
      } else if (host.includes('mangadex') || host.includes('uploads.mangadex.org')) {
        primaryReferer = 'https://mangadex.org/';
      } else if (host.includes('mangapill') || host.includes('readdetectiveconan')) {
        primaryReferer = 'https://mangapill.com/';
      } else if (host.includes('mangakatana')) {
        primaryReferer = 'https://mangakatana.com/';
      } else {
        primaryReferer = parsedOrigin;
      }
    } catch {}

    const isMangaDex = parsedOrigin.includes('mangadex.org') || parsedOrigin.includes('mangadex.network') || primaryReferer.includes('mangadex.org');

    // Multi-candidate referer resolution (fast 2-candidate resolution)
    const candidates = [
      primaryReferer,
      ...(parsedOrigin && parsedOrigin !== primaryReferer ? [parsedOrigin] : []),
      '',
    ].filter((v, idx, arr) => arr.indexOf(v) === idx).slice(0, 2);

    let finalRes = null;
    for (const ref of candidates) {
      try {
        const fetchHeaders = {
          'Accept': 'image/avif,image/webp,image/apng,image/svg+xml,image/*,*/*;q=0.8',
          ...(ref ? { 'Referer': ref } : {}),
          ...(primaryReferer.includes('toonily.com') ? { 'Cookie': 'toonily-mature=1' } : {}),
        };
        // MangaDex Cloudflare strictly blocks desktop Chrome User-Agent strings with 403 Forbidden
        if (!isMangaDex) {
          fetchHeaders['User-Agent'] = USER_AGENT;
        }

        let currentTarget = imageUrl;
        let testRes = null;
        for (let hop = 0; hop < 3; hop++) {
          if (!isValidProxyTarget(currentTarget)) {
            testRes = null;
            break;
          }
          testRes = await fetchWithTimeout(currentTarget, {
            headers: fetchHeaders,
            redirect: 'manual',
          }, 4500);

          if (testRes.status >= 300 && testRes.status < 400) {
            const loc = testRes.headers.get('location');
            if (!loc) break;
            const resolvedLoc = new URL(loc, currentTarget).toString();
            if (!isValidProxyTarget(resolvedLoc)) {
              testRes = null;
              break;
            }
            currentTarget = resolvedLoc;
            continue;
          }
          break;
        }

        if (testRes && testRes.ok) {
          // Check content-length header to prevent memory exhaustion DoS
          const cl = parseInt(testRes.headers.get('content-length') || '0', 10);
          if (cl > MAX_IMAGE_SIZE_BYTES) {
            console.warn(`proxyImage rejected: size ${cl} exceeds ${MAX_IMAGE_SIZE_BYTES}`);
            break;
          }
          finalRes = testRes;
          break;
        }
      } catch {}
    }

    if (!finalRes || !finalRes.ok) {
      if (!res.headersSent) {
        res.statusCode = finalRes ? finalRes.status : 502;
        res.setHeader('Content-Type', 'text/plain');
        res.setHeader('Cache-Control', 'no-cache, no-store');
        res.end('Image proxy upstream fetch failed');
      }
      return;
    }

    const buffer = await finalRes.arrayBuffer();
    if (buffer.byteLength > MAX_IMAGE_SIZE_BYTES) {
      if (!res.headersSent) {
        res.statusCode = 502;
        res.setHeader('Content-Type', 'text/plain');
        res.end('Image size exceeds limit');
      }
      return;
    }

    const buf = Buffer.from(buffer);
    const rawContentType = (finalRes.headers.get('content-type') || '').split(';')[0].trim();
    const lowerCt = rawContentType.toLowerCase();
    const hasMagicImage =
      (buf.length >= 2 && buf[0] === 0xff && buf[1] === 0xd8) || // JPEG
      (buf.length >= 4 && buf[0] === 0x89 && buf[1] === 0x50 && buf[2] === 0x4e && buf[3] === 0x47) || // PNG
      (buf.length >= 12 && buf[0] === 0x52 && buf[1] === 0x49 && buf[2] === 0x46 && buf[3] === 0x46) || // WEBP
      (buf.length >= 3 && buf[0] === 0x47 && buf[1] === 0x49 && buf[2] === 0x46); // GIF

    const isAllowedImageCt = lowerCt.startsWith('image/') && !lowerCt.includes('svg');
    const isOctetImage = (lowerCt === 'application/octet-stream' || lowerCt === '') && hasMagicImage;

    if (!isAllowedImageCt && !isOctetImage) {
      if (!res.headersSent) {
        res.statusCode = 502;
        res.setHeader('Content-Type', 'text/plain');
        res.setHeader('Cache-Control', 'no-cache, no-store');
        res.end('Non-image response from upstream');
      }
      return;
    }

    let contentType = isAllowedImageCt ? rawContentType : 'image/jpeg';
    if (isOctetImage && buf.length >= 4) {
      if (buf[0] === 0x89 && buf[1] === 0x50) contentType = 'image/png';
      else if (buf[0] === 0x52 && buf[1] === 0x49) contentType = 'image/webp';
      else if (buf[0] === 0x47 && buf[1] === 0x49) contentType = 'image/gif';
    }
    res.setHeader('Content-Type', contentType);
    res.setHeader('Cache-Control', 'public, max-age=86400, immutable');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('X-Frame-Options', 'DENY');
    res.setHeader('Referrer-Policy', 'no-referrer');
    res.setHeader('Content-Security-Policy', "default-src 'none'; img-src 'self' data:; style-src 'unsafe-inline'");

    res.end(buf);
  } catch (err) {
    console.warn('proxyImage fetch warning:', err.message);
    if (!res.headersSent) {
      res.statusCode = 502;
      res.setHeader('Content-Type', 'text/plain');
      res.setHeader('Cache-Control', 'no-cache, no-store');
      res.end('Image proxy error');
    }
  }
}

/**
 * Get Recommendations & Suggestions based on manga genres and categories
 */
export async function getMangaRecommendations(currentId = '', genres = [], limit = 8) {
  try {
    const cleanId = String(currentId).toLowerCase();
    const dexRecs = await getMangaDexRecommendations(genres, limit + 2);
    
    // Also consider catalog webtoons if genre matches
    const catalogMatches = WEBTOON_CATALOG
      .filter(w => String(w.id).toLowerCase() !== cleanId)
      .map(w => ({
        id: w.id,
        title: w.title,
        englishTitle: w.englishTitle || null,
        coverUrl: w.coverUrl,
        genres: w.tags || ['Webtoon'],
        rating: '4.9',
        sourceName: 'Webtoon',
      }));

    const combined = [];
    const seen = new Set();
    if (cleanId) seen.add(cleanId);

    // Prioritize high-quality MangaDex recommendations
    dexRecs.forEach(item => {
      const lower = String(item.id).toLowerCase();
      if (!seen.has(lower)) {
        seen.add(lower);
        combined.push(item);
      }
    });

    // Add catalog recommendations
    catalogMatches.forEach(item => {
      const lower = String(item.id).toLowerCase();
      if (!seen.has(lower) && combined.length < limit) {
        seen.add(lower);
        combined.push(item);
      }
    });

    // Fallback to featured manga if still low
    if (combined.length < limit) {
      FEATURED_MANGA.forEach(item => {
        const lower = String(item.id).toLowerCase();
        if (!seen.has(lower) && combined.length < limit) {
          seen.add(lower);
          combined.push(item);
        }
      });
    }

    return combined.slice(0, limit);
  } catch (err) {
    console.warn('getMangaRecommendations error:', err.message);
    return FEATURED_MANGA.slice(0, limit);
  }
}

function encodeExtTokenServer(str) {
  return Buffer.from(String(str || ''), 'utf8').toString('base64url');
}

async function fetchMangaDexNsfwServer(type = 'popular', query = '', sourceLabel = 'MangaDex (18+)') {
  const q = String(query || '').trim();
  const orderParam = q
    ? 'order[relevance]=desc'
    : (type === 'latest' ? 'order[latestUploadedChapter]=desc' : 'order[followedCount]=desc');
  const titleParam = q ? `title=${encodeURIComponent(q)}&` : '';
  const url = `https://api.mangadex.org/manga?${titleParam}limit=24&${orderParam}&contentRating[]=erotica&contentRating[]=pornographic&includes[]=cover_art`;

  try {
    const res = await fetchWithTimeout(url, {
      headers: { 'User-Agent': 'KuroNekoManga/2.0', Accept: 'application/json' }
    }, 9500);
    if (!res.ok) return [];
    const data = await res.json();

    return (data?.data || []).map((item) => {
      const attrs = item.attributes || {};
      const rawTitle = attrs.title?.en || attrs.title?.['ja-ro'] || attrs.title?.['ko-ro'] || Object.values(attrs.title || {})[0] || 'Adult Manga';
      const title = cleanTitle(rawTitle);
      const coverRel = (item.relationships || []).find((r) => r.type === 'cover_art');
      const coverUrl = coverRel?.attributes?.fileName
        ? `https://uploads.mangadex.org/covers/${item.id}/${coverRel.attributes.fileName}.512.jpg`
        : getFallbackCover(title);
      const lastCh = attrs.lastChapter;
      const numCh = lastCh && !isNaN(parseFloat(lastCh)) ? Math.floor(parseFloat(lastCh)) : null;

      return {
        id: `md:${item.id}`,
        rawId: item.id,
        title,
        englishTitle: title,
        coverUrl,
        description: decodeHtml(attrs.description?.en || Object.values(attrs.description || {})[0] || ''),
        status: attrs.status ? attrs.status.toUpperCase() : 'ONGOING',
        tags: ['18+ Adult', ...(attrs.tags || []).map((t) => t.attributes?.name?.en).filter(Boolean).slice(0, 3)],
        sourceName: sourceLabel,
        totalChapters: numCh,
        latestChapter: lastCh || (numCh ? String(numCh) : '1'),
        contentWarning: 'CONTENT_WARNING_NSFW',
        isNsfw: true,
      };
    });
  } catch {
    return [];
  }
}

const KNOWN_NSFW_SOURCE_HOMES = {
  nhentai: 'https://nhentai.net',
  manga18fx: 'https://manga18fx.com',
  manga18: 'https://manga18fx.com',
  doujindesu: 'https://doujindesu.tv',
  hiperdex: 'https://hiperdex.com',
  toonily: 'https://toonily.com',
  manhwa18: 'https://manhwa18.com',
  manhwa18cc: 'https://manhwa18.cc',
  manytoon: 'https://manytoon.com',
  hentairead: 'https://hentairead.com',
  asmhentai: 'https://asmhentai.com',
  hentaifox: 'https://hentaifox.com',
  imhentai: 'https://imhentai.xxx',
  allporncomic: 'https://allporncomic.com',
  ehentai: 'https://e-hentai.org',
};

async function fetchGenericSiteListingsServer(baseHome, sourceLabel, type = 'popular', query = '', isNsfw = false) {
  if (!baseHome || !/^https?:\/\//i.test(baseHome)) {
    return { items: [], cloudflareBlocked: false, targetUrl: '', httpStatus: 0, error: 'Missing source URL' };
  }
  const cleanHome = baseHome.replace(/\/+$/, '');
  const q = String(query || '').trim();
  const candidateUrls = q
    ? [
        `${cleanHome}/?s=${encodeURIComponent(q)}&post_type=wp-manga`,
        `${cleanHome}/search?q=${encodeURIComponent(q)}`,
        `${cleanHome}/search/?q=${encodeURIComponent(q)}`,
        `${cleanHome}/?f_search=${encodeURIComponent(q)}`,
        `${cleanHome}/?s=${encodeURIComponent(q)}`,
      ]
    : type === 'latest'
      ? [
          `${cleanHome}/manga/?m_orderby=latest`,
          `${cleanHome}/latest-updates/`,
          `${cleanHome}/`,
        ]
      : [
          `${cleanHome}/manga/?m_orderby=views`,
          `${cleanHome}/popular/`,
          `${cleanHome}/`,
        ];

  let baseHost = '';
  try { baseHost = new URL(cleanHome).hostname.replace(/^www\./, '').toLowerCase(); } catch {
    return { items: [], cloudflareBlocked: false, targetUrl: cleanHome, httpStatus: 0, error: 'Invalid source URL' };
  }

  let cloudflareBlocked = false;
  let lastStatus = 0;
  let lastError = '';

  for (const targetUrl of candidateUrls) {
    if (!isValidProxyTarget(targetUrl)) continue;
    try {
      const res = await fetchWithTimeout(targetUrl, { headers: { ...HEADERS, Referer: `${cleanHome}/` } }, 9000);
      lastStatus = res.status;
      if (res.status === 403 || res.status === 503) {
        cloudflareBlocked = true;
        lastError = `${sourceLabel || baseHost} returned HTTP ${res.status} (Cloudflare/bot protection)`;
        continue;
      }
      if (!res.ok) {
        lastError = `${sourceLabel || baseHost} returned HTTP ${res.status}`;
        continue;
      }
      const html = await res.text();
      if (!html || html.length < 300) continue;
      if (isBlockedHtmlServer(html)) {
        cloudflareBlocked = true;
        lastError = `${sourceLabel || baseHost} requested Cloudflare verification`;
        continue;
      }

      const items = [];
      const seenUrls = new Set();
      const blocks = html.split(/<div[^>]+class=["'][^"']*(?:page-item-detail|c-tabs-item__content|bsx|utao|manga-item|book-item|itemupdate|gallery|thumb_attr|thumb|gl1t|series-card|entry|item\b)[^"']*["'][^>]*>|<article\b[^>]*>|<tr\b[^>]*>\s*<td[^>]+class=["'][^"']*gl1c/i).slice(1);
      for (const rawBlock of blocks) {
        if (items.length >= 24) break;
        const block = rawBlock.slice(0, 2600);
        const imgTag = block.match(/<img\b[^>]*>/i)?.[0] || '';
        if (!imgTag) continue;
        const imgSrcMatch = imgTag.match(/\b(?:data-src|data-lazy-src|data-original|data-cfsrc|src)=["']([^"']+)["']/i)
          || imgTag.match(/\bsrcset=["']([^"'\s,]+)/i);
        const rawCover = imgSrcMatch ? resolveExtUrlServer(imgSrcMatch[1], cleanHome) : '';
        if (!rawCover || /logo|favicon|avatar|spinner|loading|placeholder|1x1/i.test(rawCover)) continue;

        const links = [...block.matchAll(/<a\b[^>]*href=["']([^"']+)["']([^>]*)>([\s\S]{0,400}?)<\/a>/gi)];
        const pref = links.find(l => /\/(?:manga|series|comic|webtoon|manhwa|doujin|book|title|gallery|g)\//i.test(l[1]))
          || links.find(l => !/\/chapter/i.test(l[1]))
          || links[0];
        if (!pref) continue;
        const mangaUrl = resolveExtUrlServer(pref[1], cleanHome);
        if (!mangaUrl) continue;
        try {
          const u = new URL(mangaUrl);
          if (!u.hostname.replace(/^www\./, '').toLowerCase().endsWith(baseHost)) continue;
          if (!u.pathname || u.pathname === '/' || /\/(genre|tag|author|artist|login|register|wp-admin|wp-content|category|feed)\b/i.test(u.pathname)) continue;
        } catch { continue; }
        const canonical = mangaUrl.replace(/\/+$/, '');
        if (seenUrls.has(canonical)) continue;
        seenUrls.add(canonical);

        const headingMatch = block.match(/<h[1-5][^>]*>([\s\S]*?)<\/h[1-5]>/i);
        const titleAttrMatch = pref[2]?.match(/\btitle=["']([^"']+)["']/i);
        const altMatch = imgTag.match(/\balt=["']([^"']+)["']/i);
        const rawCandidate = headingMatch?.[1] || titleAttrMatch?.[1] || pref[3]?.replace(/<[^>]+>/g, ' ').trim() || altMatch?.[1] || canonical.split('/').pop()?.replace(/[-_]+/g, ' ');
        const title = cleanTitle(decodeHtml(String(rawCandidate || '').replace(/<[^>]+>/g, ' ').trim()));
        if (!title || title.length < 2) continue;

        items.push({
          id: `ext:${encodeExtTokenServer(cleanHome)}:${encodeExtTokenServer(mangaUrl)}`,
          title,
          englishTitle: title,
          coverUrl: `/api/image-proxy?url=${encodeURIComponent(rawCover)}`,
          rawCoverUrl: rawCover,
          sourceName: sourceLabel || baseHost,
          homeUrl: cleanHome,
          mangaUrl,
          status: 'Ongoing',
          tags: isNsfw ? ['18+ Adult', sourceLabel || baseHost] : ['Manga', sourceLabel || baseHost],
          ...(isNsfw ? { contentWarning: 'CONTENT_WARNING_NSFW', isNsfw: true } : {}),
        });
      }
      if (items.length > 0) {
        return { items, cloudflareBlocked: false, targetUrl, httpStatus: res.status, error: null };
      }
    } catch (e) {
      lastError = e?.message || 'Request failed';
    }
  }
  return {
    items: [],
    cloudflareBlocked,
    targetUrl: candidateUrls[0] || cleanHome,
    httpStatus: lastStatus,
    error: lastError || (cloudflareBlocked
      ? `${sourceLabel || baseHost} requires Cloudflare verification`
      : `No titles could be parsed from ${sourceLabel || baseHost}`),
  };
}

async function fetchNsfwSourceListingsDetailedServer(sourceId, type = 'popular', query = '', homeUrl = '') {
  const s = String(sourceId || '').toLowerCase().trim();
  const q = String(query || '').trim();
  const normKey = s.replace(/[^a-z0-9]/g, '');
  const resolvedHome = (homeUrl && /^https?:\/\//i.test(homeUrl))
    ? homeUrl
    : (KNOWN_NSFW_SOURCE_HOMES[normKey] || Object.entries(KNOWN_NSFW_SOURCE_HOMES).find(([k]) => normKey.includes(k))?.[1] || '');
  const sourceLabel = sourceId || (resolvedHome ? (() => { try { return new URL(resolvedHome).hostname.replace(/^www\./, ''); } catch { return '18+ Source'; } })() : '18+ Source');

  // Strict 18+ AniList Source (never substitute another source)
  if (s === 'anilist_nsfw' || s.includes('anilist')) {
    const aniNsfwCacheKey = `ani_nsfw_${type}_${q.toLowerCase()}`;
    const cachedAniNsfw = getCached(aniNsfwCacheKey);
    if (Array.isArray(cachedAniNsfw) && cachedAniNsfw.length > 0) {
      return { items: cachedAniNsfw, sourceId, sourceUrl: 'https://anilist.co', cloudflareBlocked: false, error: null, code: 'ok' };
    }
    try {
      const aniQuery = `
        query ($search: String, $sort: [MediaSort]) {
          Page(page: 1, perPage: 20) {
            media(type: MANGA, isAdult: true, search: $search, sort: $sort) {
              id
              title { english romaji native }
              coverImage { extraLarge large }
              averageScore
              chapters
              status
              genres
              description
            }
          }
        }
      `;
      const aniRes = await fetchWithTimeout('https://graphql.anilist.co', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
        body: JSON.stringify({
          query: aniQuery,
          variables: {
            search: q || undefined,
            sort: q ? ['SEARCH_MATCH'] : (type === 'latest' ? ['UPDATED_AT_DESC'] : ['POPULARITY_DESC']),
          },
        }),
      }, 9000);
      if (aniRes.ok) {
        const aniJson = await aniRes.json();
        const mapped = (aniJson?.data?.Page?.media || []).map((m) => {
          const title = cleanTitle(m.title?.english || m.title?.romaji || m.title?.native || '18+ Title');
          const rawCover = m.coverImage?.extraLarge || m.coverImage?.large || '';
          return {
            id: `anilist:${m.id}`,
            rawId: String(m.id),
            title,
            englishTitle: cleanTitle(m.title?.english || m.title?.romaji || title),
            coverUrl: rawCover ? `/api/image-proxy?url=${encodeURIComponent(rawCover)}` : getFallbackCover(title),
            rawCoverUrl: rawCover,
            description: decodeHtml(String(m.description || '').replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim()),
            status: m.status || 'ONGOING',
            score: m.averageScore ? (m.averageScore / 10).toFixed(1) : '8.0',
            totalChapters: m.chapters || null,
            tags: ['18+ Adult', ...(m.genres || []).slice(0, 3)],
            sourceName: 'AniList (18+)',
            contentWarning: 'CONTENT_WARNING_NSFW',
            isNsfw: true,
          };
        });
        if (mapped.length > 0) setCache(aniNsfwCacheKey, mapped);
        return { items: mapped, sourceId, sourceUrl: 'https://anilist.co', cloudflareBlocked: false, error: mapped.length === 0 ? 'No matching 18+ titles on AniList' : null, code: mapped.length > 0 ? 'ok' : 'empty' };
      }
      return { items: [], sourceId, sourceUrl: 'https://anilist.co', cloudflareBlocked: false, error: `AniList returned HTTP ${aniRes.status}`, code: 'http_error' };
    } catch (e) {
      return { items: [], sourceId, sourceUrl: 'https://anilist.co', cloudflareBlocked: false, error: e?.message || 'AniList request timed out', code: 'unreachable' };
    }
  }

  // Strict MangaDex (18+) Source (never substitute another source)
  if (s === 'mangadex_nsfw' || (s.includes('mangadex') && s.includes('18'))) {
    const mdNsfwCacheKey = `md_nsfw_${type}_${q.toLowerCase()}`;
    let mdNsfw = getCached(mdNsfwCacheKey);
    if (!Array.isArray(mdNsfw) || mdNsfw.length === 0) {
      mdNsfw = await fetchMangaDexNsfwServer(type, q, 'MangaDex (18+)').catch(() => []);
      if (mdNsfw.length > 0) setCache(mdNsfwCacheKey, mdNsfw);
    }
    return {
      items: mdNsfw,
      sourceId,
      sourceUrl: 'https://mangadex.org',
      cloudflareBlocked: false,
      error: mdNsfw.length === 0 ? (q ? `No 18+ MangaDex results for "${q}"` : 'MangaDex (18+) is temporarily unavailable') : null,
      code: mdNsfw.length > 0 ? 'ok' : (q ? 'empty' : 'unreachable'),
    };
  }

  // Strict NHentai Source (API -> HTML -> honest error, never MangaDex!)
  if (s.includes('nhentai') && !s.includes('asm') && !s.includes('imhentai')) {
    const nhHome = 'https://nhentai.net';
    const apiUrl = q
      ? `${nhHome}/api/galleries/search?query=${encodeURIComponent(q)}&sort=popular`
      : (type === 'latest'
          ? `${nhHome}/api/galleries/all`
          : `${nhHome}/api/galleries/search?query=english&sort=popular`);
    let cfBlocked = false;
    let errReason = '';
    try {
      const res = await fetchWithTimeout(apiUrl, { headers: { ...HEADERS, Accept: 'application/json', Referer: `${nhHome}/` } }, 9000);
      if (res.status === 403 || res.status === 503) {
        cfBlocked = true;
        errReason = `NHentai requested Cloudflare verification (HTTP ${res.status})`;
      } else if (res.ok) {
        const json = await res.json();
        const extMap = { j: 'jpg', p: 'png', g: 'gif', w: 'webp' };
        const items = (json?.result || []).slice(0, 24).map((g) => {
          const title = cleanTitle(decodeHtml(g.title?.english || g.title?.pretty || g.title?.japanese || `Gallery #${g.id}`));
          const coverExt = extMap[g.images?.cover?.t] || 'jpg';
          const rawCover = g.media_id ? `https://t.nhentai.net/galleries/${g.media_id}/cover.${coverExt}` : '';
          const galleryUrl = `${nhHome}/g/${g.id}/`;
          return {
            id: `ext:${encodeExtTokenServer(nhHome)}:${encodeExtTokenServer(galleryUrl)}`,
            rawId: String(g.id),
            title,
            englishTitle: title,
            coverUrl: rawCover ? `/api/image-proxy?url=${encodeURIComponent(rawCover)}` : getFallbackCover(title),
            rawCoverUrl: rawCover,
            status: 'Completed',
            tags: (g.tags || []).filter((t) => t.type === 'tag').map((t) => t.name).slice(0, 4),
            sourceName: 'NHentai',
            homeUrl: nhHome,
            mangaUrl: galleryUrl,
            totalChapters: 1,
            latestChapter: `${g.num_pages || 1} Pages`,
            contentWarning: 'CONTENT_WARNING_NSFW',
            isNsfw: true,
          };
        });
        if (items.length > 0) {
          return { items, sourceId, sourceUrl: nhHome, cloudflareBlocked: false, error: null, code: 'ok' };
        }
        if (q) {
          return { items: [], sourceId, sourceUrl: nhHome, cloudflareBlocked: false, error: `No galleries found on NHentai for "${q}"`, code: 'empty' };
        }
      } else {
        errReason = `NHentai returned HTTP ${res.status}`;
      }
    } catch (e) {
      errReason = e?.message || 'NHentai connection timed out';
    }
    // Try NHentai HTML page if JSON endpoint was blocked/failed
    const htmlTarget = q ? `${nhHome}/search/?q=${encodeURIComponent(q)}` : `${nhHome}/`;
    const htmlTry = await fetchGenericSiteListingsServer(nhHome, 'NHentai', type, q, true);
    if (htmlTry.items.length > 0) {
      return { items: htmlTry.items, sourceId, sourceUrl: htmlTry.targetUrl || htmlTarget, cloudflareBlocked: false, error: null, code: 'ok' };
    }
    return {
      items: [],
      sourceId,
      sourceUrl: htmlTarget,
      cloudflareBlocked: cfBlocked || htmlTry.cloudflareBlocked,
      error: errReason || htmlTry.error || 'NHentai is unreachable or blocked on this network. Open in WebView to verify.',
      code: (cfBlocked || htmlTry.cloudflareBlocked) ? 'cloudflare_blocked' : 'unreachable',
    };
  }

  // Strict Manga18fx Source (never substitute another source)
  if (s.includes('manga18fx') || s === 'manga18') {
    const targetUrl = q
      ? `https://manga18fx.com/search?q=${encodeURIComponent(q)}`
      : (type === 'latest' ? 'https://manga18fx.com/latest-releases' : 'https://manga18fx.com/popular-manga');
    try {
      const res = await fetchWithTimeout(targetUrl, { headers: { ...HEADERS, Referer: 'https://manga18fx.com/' } }, 9500);
      if (res.status === 403 || res.status === 503) {
        return {
          items: [],
          sourceId,
          sourceUrl: targetUrl,
          cloudflareBlocked: true,
          error: `Manga18fx requested Cloudflare verification (HTTP ${res.status}). Open in WebView to unlock.`,
          code: 'cloudflare_blocked',
        };
      }
      if (res.ok) {
        const html = await res.text();
        if (isBlockedHtmlServer(html)) {
          return {
            items: [],
            sourceId,
            sourceUrl: targetUrl,
            cloudflareBlocked: true,
            error: 'Manga18fx requested Cloudflare verification. Open in WebView to unlock.',
            code: 'cloudflare_blocked',
          };
        }
        const items = [];
        const seenSlugs = new Set();
        const regex = /<div class="(?:bsx-item|page-item-detail|bixbox)[\s\S]{0,1800}?<a[^>]+href="(?:https?:\/\/manga18fx\.com)?\/manga\/([^"#?/]+)\/?"[^>]*?(?:title="([^"]+)")?[\s\S]{0,800}?<img [^>]*(?:data-src|data-lazy-src|src)="([^"]+)"/gi;
        for (const m of html.matchAll(regex)) {
          const slug = m[1];
          if (!slug || seenSlugs.has(slug)) continue;
          seenSlugs.add(slug);
          const rawTitle = m[2] || slug.replace(/-/g, ' ');
          const title = cleanTitle(decodeHtml(rawTitle));
          let rawCover = m[3];
          if (rawCover && rawCover.startsWith('//')) rawCover = `https:${rawCover}`;
          items.push({
            id: `m18:${slug}`,
            rawId: slug,
            title,
            englishTitle: title,
            coverUrl: rawCover ? `/api/image-proxy?url=${encodeURIComponent(rawCover)}` : getFallbackCover(title),
            rawCoverUrl: rawCover,
            sourceName: 'Manga18fx',
            homeUrl: 'https://manga18fx.com',
            mangaUrl: `https://manga18fx.com/manga/${slug}`,
            status: 'Ongoing',
            tags: ['18+ Adult', 'Manhwa', 'Webtoon'],
            contentWarning: 'CONTENT_WARNING_NSFW',
            isNsfw: true,
          });
        }
        return {
          items,
          sourceId,
          sourceUrl: targetUrl,
          cloudflareBlocked: false,
          error: items.length === 0 ? (q ? `No titles found on Manga18fx for "${q}"` : 'No items returned by Manga18fx') : null,
          code: items.length > 0 ? 'ok' : 'empty',
        };
      }
      return {
        items: [],
        sourceId,
        sourceUrl: targetUrl,
        cloudflareBlocked: false,
        error: `Manga18fx returned HTTP ${res.status}`,
        code: 'http_error',
      };
    } catch (e) {
      return {
        items: [],
        sourceId,
        sourceUrl: targetUrl,
        cloudflareBlocked: false,
        error: e?.message || 'Manga18fx connection timed out',
        code: 'unreachable',
      };
    }
  }

  if (s === 'toonily' || s.includes('toonily') || resolvedHome.includes('toonily.com')) {
    return await getToonilyListingsDetailed(type, q, 1);
  }

  // Generic NSFW Source (HiperDEX, Toonily mirrors, Manhwa18, DoujinDesu, HentaiFox, IMHentai, E-Hentai, Keiyoushi 18+, etc.)
  if (resolvedHome) {
    const res = await fetchGenericSiteListingsServer(resolvedHome, sourceLabel, type, q, true);
    return {
      items: res.items,
      sourceId,
      sourceUrl: res.targetUrl || resolvedHome,
      cloudflareBlocked: res.cloudflareBlocked,
      error: res.items.length > 0 ? null : res.error,
      code: res.items.length > 0 ? 'ok' : (res.cloudflareBlocked ? 'cloudflare_blocked' : 'unreachable'),
    };
  }

  return {
    items: [],
    sourceId,
    sourceUrl: '',
    cloudflareBlocked: false,
    error: `No scraper endpoint or URL configured for "${sourceLabel}".`,
    code: 'unconfigured',
  };
}

/**
 * Mihon / Tachiyomi Extension Source Provider Endpoint (Detailed status + source-isolated items)
 */
export async function getSourceListingsDetailed(sourceId = '', type = 'popular', query = '', homeUrl = '') {
  const s = String(sourceId || '').toLowerCase().trim();
  const q = String(query || '').trim();

  try {
    if (/(?:nhentai|manga18|manhwa18|18fx|18\+|doujin|hentai|erocool|asmhentai|hentaifox|imhentai|hiperdex|toonily|manytoon|allporncomic|ehentai|e-hentai|nsfw|adult|erotica|porn)/i.test(s) ||
        /(?:nhentai|manga18|manhwa18|doujin|hentai|hiperdex|toonily|manytoon|allporncomic|e-hentai)/i.test(homeUrl)) {
      return await fetchNsfwSourceListingsDetailedServer(sourceId, type, q, homeUrl);
    }

    let items = [];
    if (s.includes('katana') || s === 'kat') {
      items = type === 'latest' ? await getLatestMangaKatana() : (type === 'search' && q ? await searchMangaKatana(q) : await getPopularMangaKatana());
      return { items, sourceId, sourceUrl: 'https://mangakatana.com', cloudflareBlocked: false, error: items.length ? null : 'No titles returned by MangaKatana', code: items.length ? 'ok' : 'empty' };
    }
    if (s.includes('weeb') || s === 'wc') {
      items = type === 'latest' ? await getLatestUpdatesWeebCentral() : (type === 'search' && q ? await searchWeebCentral(q) : await getPopularWeebCentral());
      return { items, sourceId, sourceUrl: 'https://weebcentral.com', cloudflareBlocked: false, error: items.length ? null : 'No titles returned by WeebCentral', code: items.length ? 'ok' : 'empty' };
    }
    if (s.includes('dex') || s === 'md') {
      items = q ? await searchMangaDex(q) : (type === 'latest' ? await getLatestMangaDex(24) : await getPopularMangaDex(24));
      return { items, sourceId, sourceUrl: 'https://mangadex.org', cloudflareBlocked: false, error: items.length ? null : 'No titles returned by MangaDex', code: items.length ? 'ok' : 'empty' };
    }
    if (s.includes('asura')) {
      items = type === 'search' && q ? await searchAsura(q) : await getPopularAsura();
      return { items, sourceId, sourceUrl: 'https://asuracomic.net', cloudflareBlocked: false, error: items.length ? null : 'No titles returned by Asura Scans', code: items.length ? 'ok' : 'empty' };
    }
    if (s.includes('flame')) {
      items = type === 'search' && q ? await searchFlame(q) : await getPopularFlame();
      return { items, sourceId, sourceUrl: 'https://flamecomics.me', cloudflareBlocked: false, error: items.length ? null : 'No titles returned by Flame Comics', code: items.length ? 'ok' : 'empty' };
    }
    if (s.includes('thunder')) {
      items = type === 'search' && q ? await searchThunder(q) : await getPopularThunder();
      return { items, sourceId, sourceUrl: 'https://en-thunderscans.com', cloudflareBlocked: false, error: items.length ? null : 'No titles returned by Thunder Scans', code: items.length ? 'ok' : 'empty' };
    }
    if (s.includes('kakalot') || s === 'mk') {
      items = type === 'latest' ? await getLatestMangaKakalot() : (type === 'search' && q ? await searchMangaKakalot(q) : await getPopularMangaKakalot());
      return { items, sourceId, sourceUrl: 'https://www.kakamanga.com', cloudflareBlocked: false, error: items.length ? null : 'No titles returned by MangaKakalot', code: items.length ? 'ok' : 'empty' };
    }
    if (s.includes('webtoon')) {
      items = await searchWebtoons(q || 'solo');
      return { items, sourceId, sourceUrl: 'https://webtoons.com', cloudflareBlocked: false, error: items.length ? null : 'No titles returned by Webtoons', code: items.length ? 'ok' : 'empty' };
    }
    if (s.includes('mangapill')) {
      items = q ? await searchManga(q) : await getPopularManga();
      return { items, sourceId, sourceUrl: 'https://mangapill.com', cloudflareBlocked: false, error: items.length ? null : 'No titles returned by MangaPill', code: items.length ? 'ok' : 'empty' };
    }
    if (homeUrl && /^https?:\/\//i.test(homeUrl)) {
      const generic = await fetchGenericSiteListingsServer(homeUrl, sourceId, type, q, false);
      return {
        items: generic.items,
        sourceId,
        sourceUrl: generic.targetUrl || homeUrl,
        cloudflareBlocked: generic.cloudflareBlocked,
        error: generic.items.length ? null : generic.error,
        code: generic.items.length ? 'ok' : (generic.cloudflareBlocked ? 'cloudflare_blocked' : 'unreachable'),
      };
    }

    if (!s && !homeUrl) {
      items = q ? await searchManga(q) : await getPopularManga();
      return { items, sourceId, sourceUrl: '', cloudflareBlocked: false, error: null, code: 'ok' };
    }

    return {
      items: [],
      sourceId,
      sourceUrl: homeUrl || '',
      cloudflareBlocked: false,
      error: `Source "${sourceId}" requires a repository homeUrl.`,
      code: 'unconfigured',
    };
  } catch (err) {
    console.warn(`getSourceListingsDetailed error for ${sourceId} (${type}):`, err.message);
    return {
      items: [],
      sourceId,
      sourceUrl: homeUrl || '',
      cloudflareBlocked: false,
      error: err?.message || `Failed to query ${sourceId}`,
      code: 'error',
    };
  }
}

export async function getSourceListings(sourceId = '', type = 'popular', query = '', homeUrl = '') {
  const res = await getSourceListingsDetailed(sourceId, type, query, homeUrl);
  return res.items || [];
}

export { getMangaNews };
