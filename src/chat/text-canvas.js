// 文字を Canvas に描いて three.js のテクスチャにする（日本語・絵文字もそのまま描ける）

import * as THREE from 'three'

export const PX_PER_M = 2400 // テクスチャ解像度（1m あたりのピクセル数）

/** 日本語は 1 文字単位、英単語はなるべくスペースで折り返す */
export function wrapText(ctx, text, maxW) {
  const out = []
  for (const para of String(text).split('\n')) {
    let line = ''
    for (const ch of Array.from(para)) {
      const next = line + ch
      if (line && ctx.measureText(next).width > maxW) {
        const sp = line.lastIndexOf(' ')
        if (/[A-Za-z0-9]/.test(ch) && sp > 0) {
          out.push(line.slice(0, sp))
          line = line.slice(sp + 1) + ch
        } else {
          out.push(line)
          line = ch
        }
      } else {
        line = next
      }
    }
    out.push(line)
  }
  return out
}

/**
 * 文字を描いた Canvas を作る。
 * @returns {{canvas, textW, textH, pad}} 単位はピクセル。pad はグリフのはみ出し用の余白
 */
export function renderTextCanvas(text, {
  font, linePx, maxWidthPx = Infinity, color = '#fff', align = 'left',
  glow = 0, glowColor = color, shadow = null,
}) {
  const canvas = document.createElement('canvas')
  const ctx = canvas.getContext('2d')
  ctx.font = font
  const lines = wrapText(ctx, text, maxWidthPx)
  const textW = Math.max(1, ...lines.map((l) => ctx.measureText(l).width))
  const textH = linePx * lines.length
  const pad = Math.round(linePx * 0.35 + glow)

  canvas.width = Math.ceil(textW + pad * 2)
  canvas.height = Math.ceil(textH + pad * 2)

  // サイズ変更で状態がリセットされるので再設定
  ctx.font = font
  ctx.fillStyle = color
  ctx.textBaseline = 'middle'
  ctx.textAlign = align
  const x = align === 'right' ? pad + textW : pad
  const draw = () => lines.forEach((l, i) => ctx.fillText(l, x, pad + linePx * (i + 0.5)))

  if (glow) {
    ctx.shadowColor = glowColor
    ctx.shadowBlur = glow
    draw()
    draw() // 重ねて発光を強くする
  } else if (shadow) {
    ctx.shadowColor = shadow.color
    ctx.shadowBlur = shadow.blur
    draw()
  } else {
    draw()
  }
  return {canvas, textW, textH, pad}
}

export function canvasTexture(canvas) {
  const tex = new THREE.CanvasTexture(canvas)
  tex.colorSpace = THREE.SRGBColorSpace
  tex.anisotropy = 4
  return tex
}
