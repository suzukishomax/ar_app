// チャット文字のフォント（すべて日本語対応の Google Fonts）。
// メッセージごとにフォント ID を DB に保存するので、相手の端末でも同じフォントで表示される。
// フォントを増やすときは index.html の Google Fonts の URL にも追加すること。

export const FONTS = [
  {id: 'gothic', label: 'ゴシック', family: '"Noto Sans JP"', weight: 900},
  {id: 'dela', label: '極太', family: '"Dela Gothic One"', weight: 400},
  {id: 'maru', label: '丸', family: '"Zen Maru Gothic"', weight: 700},
  {id: 'mincho', label: '明朝', family: '"Shippori Mincho B1"', weight: 800},
  {id: 'fude', label: '筆', family: '"Yuji Syuku"', weight: 400},
  {id: 'dot', label: 'ドット', family: '"DotGothic16"', weight: 400},
  {id: 'pop', label: 'ポップ', family: '"Reggae One"', weight: 400},
]

const FALLBACK = '"Hiragino Sans", sans-serif'

export function getFont(id) {
  return FONTS.find((f) => f.id === id) || FONTS[0]
}

export function cssFamily(id) {
  return `${getFont(id).family}, ${FALLBACK}`
}

/** Canvas 2D 用の font 文字列 */
export function fontString(id, px) {
  const f = getFont(id)
  return `${f.weight} ${px}px ${f.family}, ${FALLBACK}`
}

/**
 * Canvas に描く前にフォントを読み込む。
 * 日本語フォントは文字範囲ごとに分割配信されるので、使う文字を渡して必要な分だけ取得する。
 */
export async function ensureFont(id, text) {
  if (!document.fonts?.load) return
  const timeout = new Promise((r) => setTimeout(r, 4000)) // 回線が遅くてもチャットは止めない
  try {
    await Promise.race([document.fonts.load(fontString(id, 48), text || 'あA'), timeout])
  } catch {
    // 読めなければフォールバックフォントで描く
  }
}
