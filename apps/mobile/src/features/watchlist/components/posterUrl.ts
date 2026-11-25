// TMDB poster URL'sinin boyutunu liste kucuk resmine uygun genislige indirir.
export function posterUrlForWidth(url: string, width: 154 | 185 | 342): string {
  return url.replace(/(image\.tmdb\.org\/t\/p\/)(?:w\d+|original)\//, `$1w${width}/`);
}
