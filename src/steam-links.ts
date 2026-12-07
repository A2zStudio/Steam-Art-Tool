export type SteamLink = { kind: string; url: string }
export type SteamResult = { name: string; appid: number; rewardId: number; tiled: boolean; assets: SteamLink[] }
const hosts = ['shared.steamstatic.com', 'shared.fastly.steamstatic.com', 'shared.akamai.steamstatic.com']
function priority(link: SteamLink) {
  try { const index = hosts.indexOf(new URL(link.url).hostname); return index < 0 ? hosts.length : index } catch { return hosts.length + 1 }
}
// Choose from actual API URLs, never invent a new mirror URL for display.
// Keep the full candidate list on SteamResult for download logic.
export function displaySteamLinks(assets: SteamLink[]): SteamLink[] {
  return ['image', 'mp4', 'webm'].flatMap(kind => {
    const candidates = assets.filter(asset => asset.kind === kind).sort((a, b) => priority(a) - priority(b))
    const identities = new Set<string>()
    const unique = candidates.filter(asset => {
      try {
        const url = new URL(asset.url)
        const identity = `${url.pathname}${url.search}`
        if (identities.has(identity)) return false
        identities.add(identity)
        return true
      } catch { return false }
    })
    return unique.slice(0, 1)
  })
}
export function downloadError(error: unknown) {
  const text = (error instanceof Error ? error.message : String(error)).replace(/https?:\/\/[^\s<>"，；。]+/gi, '')
  const lines = text.split(/\r?\n/).map(line => line.trim()).filter(line => line && !/^(目标链接|尝试详情)[:：]?$/.test(line))
  return Array.from(new Set(lines)).join('；') || '下载失败，请打开原始素材链接后手动下载。'
}
