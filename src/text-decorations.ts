export const letterStyles = [
  ['plain', '原文'], ['bold', '甜系粗体'], ['italic', '轻盈斜体'], ['boldItalic', '粗斜体'],
  ['sans', '极简无衬线'], ['sansBold', '摩登粗体'], ['sansItalic', '清爽斜体'], ['sansBoldItalic', '潮流粗斜'],
  ['script', '优雅花体'], ['boldScript', '甜美花体'], ['fraktur', '哥特体'], ['boldFraktur', '粗哥特体'],
  ['double', '双线空心'], ['mono', '等宽复古'], ['wide', '全角字'], ['small', '迷你大写'],
  ['circle', '圆圈字'], ['darkCircle', '黑圆圈'], ['square', '方框字'], ['darkSquare', '黑方框'],
  ['super', '上标小字'], ['sub', '下标混排'], ['spaced', '空灵字距'], ['heart', '心动夹心'],
  ['star', '闪耀星光'], ['bow', '蝴蝶结'], ['cloud', '云朵软糖'], ['moon', '月光'],
  ['music', '音乐派对'], ['cat', '猫咪可爱'],
] as const
export type LetterStyle = typeof letterStyles[number][0]

export const symbolGroups = [
  { name: '爱心', symbols: ['♡', '♥', '❤', '❥', '❣', 'ღ', '💗', '💖', '💕', '💘'] },
  { name: '星星', symbols: ['☆', '★', '✦', '✧', '⋆', '✩', '✮', '✯', '✰', '✨'] },
  { name: '音乐', symbols: ['♪', '♫', '♬', '♩', '♭', '♮', '♯', '🎧'] },
  { name: '花朵', symbols: ['✿', '❀', '❁', '✾', '❃', '❋', '🌸', '🌷'] },
  { name: '装饰', symbols: ['୨୧', 'ʚɞ', '꒰꒱', '「」', '『』', 'ꕤ', '☾', '☁'] },
  { name: '箭头', symbols: ['←', '→', '↗', '↘', '➜', '➳'] },
] as const

const ranges: Partial<Record<LetterStyle, [number, number, number?]>> = {
  bold: [0x1d400, 0x1d41a, 0x1d7ce], italic: [0x1d434, 0x1d44e], boldItalic: [0x1d468, 0x1d482, 0x1d7ce],
  sans: [0x1d5a0, 0x1d5ba, 0x1d7e2], sansBold: [0x1d5d4, 0x1d5ee, 0x1d7ec],
  sansItalic: [0x1d608, 0x1d622], sansBoldItalic: [0x1d63c, 0x1d656, 0x1d7ec],
  script: [0x1d49c, 0x1d4b6], boldScript: [0x1d4d0, 0x1d4ea], fraktur: [0x1d504, 0x1d51e],
  boldFraktur: [0x1d56c, 0x1d586], double: [0x1d538, 0x1d552, 0x1d7d8], mono: [0x1d670, 0x1d68a, 0x1d7f6],
}
const exceptions: Partial<Record<LetterStyle, Record<string, string>>> = {
  italic: { h: 'ℎ' },
  script: { B: 'ℬ', E: 'ℰ', F: 'ℱ', H: 'ℋ', I: 'ℐ', L: 'ℒ', M: 'ℳ', R: 'ℛ', e: 'ℯ', g: 'ℊ', o: 'ℴ' },
  fraktur: { C: 'ℭ', H: 'ℌ', I: 'ℑ', R: 'ℜ', Z: 'ℨ' },
  double: { C: 'ℂ', H: 'ℍ', N: 'ℕ', P: 'ℙ', Q: 'ℚ', R: 'ℝ', Z: 'ℤ' },
}
const small = Array.from('ᴀʙᴄᴅᴇꜰɢʜɪᴊᴋʟᴍɴᴏᴘǫʀꜱᴛᴜᴠᴡxʏᴢ')
const supers = Array.from('ᵃᵇᶜᵈᵉᶠᵍʰⁱʲᵏˡᵐⁿᵒᵖqʳˢᵗᵘᵛʷˣʸᶻ')
const subs: Record<string, string> = { a: 'ₐ', e: 'ₑ', h: 'ₕ', i: 'ᵢ', j: 'ⱼ', k: 'ₖ', l: 'ₗ', m: 'ₘ', n: 'ₙ', o: 'ₒ', p: 'ₚ', r: 'ᵣ', s: 'ₛ', t: 'ₜ', u: 'ᵤ', v: 'ᵥ', x: 'ₓ' }
const wrappers: Partial<Record<LetterStyle, [string, string]>> = {
  heart: ['♡ ', ' ♡'], star: ['✧ ', ' ✧'], bow: ['୨୧ ', ' ୨୧'], cloud: ['☁ ', ' ☁'],
  moon: ['☾ ', ' ☽'], music: ['♪ ', ' ♫'], cat: ['ฅ ', ' ฅ'],
}

export function artLetters(text: string, style: LetterStyle): string {
  if (!text) return ''
  const wrapper = wrappers[style]
  if (wrapper) return wrapper[0] + text + wrapper[1]
  if (style === 'spaced') return Array.from(text).join('\u2009')
  return Array.from(text).map(char => {
    const cp = char.codePointAt(0)!, upper = cp >= 65 && cp <= 90, lower = cp >= 97 && cp <= 122, digit = cp >= 48 && cp <= 57
    if (!upper && !lower && !digit) return char
    const index = char.toLowerCase().charCodeAt(0) - 97
    if (style === 'small') return digit ? char : small[index]
    if (style === 'super') return digit ? Array.from('⁰¹²³⁴⁵⁶⁷⁸⁹')[cp - 48] : supers[index]
    if (style === 'sub') return digit ? String.fromCodePoint(0x2080 + cp - 48) : subs[char.toLowerCase()] || char
    if (style === 'wide') return String.fromCodePoint(cp + 0xfee0)
    if (style === 'circle') return digit ? cp === 48 ? '⓪' : String.fromCodePoint(0x2460 + cp - 49) : String.fromCodePoint((upper ? 0x24b6 : 0x24d0) + index)
    if (style === 'darkCircle' || style === 'square' || style === 'darkSquare') {
      if (digit) return char
      return String.fromCodePoint(({ darkCircle: 0x1f150, square: 0x1f130, darkSquare: 0x1f170 })[style] + index) + '\ufe0e'
    }
    const exception = exceptions[style]?.[char]
    if (exception) return exception
    const range = ranges[style]
    if (!range) return char
    return digit ? range[2] ? String.fromCodePoint(range[2] + cp - 48) : char : String.fromCodePoint((upper ? range[0] : range[1]) + index)
  }).join('')
}

export function insertDecoration(value: string, start: number, end: number, symbol: string, maxLength = 100) {
  // Selection offsets come from native inputs and are UTF-16 positions.
  start = Math.max(0, Math.min(value.length, start)); end = Math.max(start, Math.min(value.length, end))
  const paired: Record<string, [string, string]> = { '「」': ['「', '」'], '『』': ['『', '』'], '꒰꒱': ['꒰', '꒱'] }
  const pair = paired[symbol]
  const insertion = pair ? pair[0] + value.slice(start, end) + pair[1] : symbol
  const next = value.slice(0, start) + insertion + value.slice(end)
  if (next.length > maxLength) return undefined
  return { value: next, cursor: pair && start === end ? start + pair[0].length : start + insertion.length }
}
