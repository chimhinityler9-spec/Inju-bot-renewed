'use strict';

// Random GIF banner shown under embeds. Add or remove links here.
// Discord CDN links expire (see the ex= value); expired ones are skipped automatically.
// For links that never expire, host the GIF in your GitHub repo and use its raw.githubusercontent.com link.
const GIFS = [
  'https://cdn.discordapp.com/attachments/1321694873346113592/1460836900490444810/IMG_4789.gif?ex=6b123262&is=6b10e0e2&hm=cdf233bbaf4a40cd09257c96f324e3f17160901351f31437db7758aafad33cbd&',
  'https://cdn.discordapp.com/attachments/1522233424591585361/1534671101022441542/adfabc9815dd794c57ab6512f3308062.gif?ex=6b128497&is=6b113317&hm=8d5ad1138e1810c9a94cb69f4e611121e3e6c05858b42f91c86d0403dccb2bb0&',
  'https://klipy.com/gifs/bleach-banner-ichigo',
  'https://klipy.com/gifs/anime-manga-4',
  'https://klipy.com/gifs/vagabond-vagabond-manga',
  'https://klipy.com/gifs/rose-anime-2',
];

function isExpired(url) {
  const m = /[?&]ex=([0-9a-f]+)/i.exec(url);
  if (!m) return false;
  return parseInt(m[1], 16) * 1000 < Date.now();
}

let last = null;

/** A random, still-valid GIF link (never the same one twice in a row when possible). */
function randomGif() {
  const live = GIFS.filter(u => !isExpired(u));
  if (!live.length) return null;
  const pool = live.length > 1 ? live.filter(u => u !== last) : live;
  last = pool[Math.floor(Math.random() * pool.length)];
  return last;
}

module.exports = { GIFS, randomGif };
