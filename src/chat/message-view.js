// 1 件のメッセージ → 3D オブジェクト
//
// - 文字: 同じテクスチャの板を奥行き方向に何枚も重ねて「押し出した立体文字」にする。
//   TextGeometry と違い日本語フォントの巨大な変換データが要らず、どの Web フォントでも使える。
// - 吹き出し: 中は透過、枠線だけを ExtrudeGeometry で立体にする。
//
// ローカル座標: 原点 = 吹き出しの下端の「外側の角」（相手 = 左下 / 自分 = 右下）。y が上。

import * as THREE from 'three'
import {ensureFont, fontString} from './fonts.js'
import {PX_PER_M, renderTextCanvas, canvasTexture} from './text-canvas.js'
import {createStamp} from './stamps.js'

const LABEL_FONT = '-apple-system, BlinkMacSystemFont, "Hiragino Sans", sans-serif'
const MONO_FONT = 'ui-monospace, "SF Mono", Menlo, "Hiragino Sans", monospace'

export async function createMessageView(msg, {mine, theme}) {
  await ensureFont(msg.font, msg.text)

  const t = theme.msg
  const c = mine ? t.colors.mine : t.colors.other
  const dir = mine ? -1 : 1 // 吹き出しが原点からどちらへ伸びるか
  const disposables = []
  const materials = [] // {mat, base}
  const track = (mat, base = 1) => (materials.push({mat, base}), disposables.push(mat), mat)

  const group = new THREE.Group()
  const inner = new THREE.Group() // 登場アニメーション用
  group.add(inner)

  let bw = 0
  let bh = 0
  let stamp = null
  if (msg.stamp) {
    // ---- スタンプ（吹き出しなし。LINE と同じ） ----
    const size = t.stampSize
    stamp = createStamp(msg.stamp, {size})
    bw = bh = size * 1.1
    stamp.group.position.set((dir * bw) / 2, bh / 2, size * 0.35)
    // 奥へ倒れたボード（近未来）でも、スタンプは起き上がってこちらを向く
    const tiltX = theme.board.tilt?.x ?? 0
    if (tiltX) {
      stamp.group.rotation.x = -tiltX
      stamp.group.position.z = size * 0.6
    }
    inner.add(stamp.group)
    stamp.materials.forEach((mat) => materials.push({mat, base: 1}))
  } else {
    buildTextBody()
  }

  function buildTextBody() {
    // ---- 本文（立体文字） ----
    const linePx = Math.round(t.lineH * PX_PER_M)
    const font = fontString(msg.font, Math.round(linePx * 0.8))
    const body = renderTextCanvas(msg.text, {font, linePx, maxWidthPx: t.maxTextW * PX_PER_M})
    bw = body.textW / PX_PER_M + t.padX * 2
    bh = body.textH / PX_PER_M + t.padY * 2
    const cx = (dir * bw) / 2
    const cy = bh / 2

    const tex = canvasTexture(body.canvas)
    const plane = new THREE.PlaneGeometry(body.canvas.width / PX_PER_M, body.canvas.height / PX_PER_M)
    disposables.push(tex, plane)

    if (t.glow) {
      const g = renderTextCanvas(msg.text, {
        font, linePx, maxWidthPx: t.maxTextW * PX_PER_M, glow: linePx * t.glow, color: '#fff',
      })
      const gtex = canvasTexture(g.canvas)
      const gplane = new THREE.PlaneGeometry(g.canvas.width / PX_PER_M, g.canvas.height / PX_PER_M)
      disposables.push(gtex, gplane)
      const gm = track(new THREE.MeshBasicMaterial({
        map: gtex, color: c.glow, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
      }), 0.9)
      const glowMesh = new THREE.Mesh(gplane, gm)
      glowMesh.position.set(cx, cy, t.textDepth * 0.5)
      glowMesh.renderOrder = 5
      inner.add(glowMesh)
    }

    const near = new THREE.Color(c.sideNear)
    const far = new THREE.Color(c.sideFar)
    for (let i = 0; i < t.layers; i++) {
      const k = i / (t.layers - 1) // 0 = 奥, 1 = 手前の面
      const isFront = i === t.layers - 1
      const mat = track(new THREE.MeshBasicMaterial({
        map: tex,
        color: isFront ? new THREE.Color(c.front) : far.clone().lerp(near, k),
        transparent: true,
        depthWrite: false,
      }))
      const m = new THREE.Mesh(plane, mat)
      m.position.set(cx, cy, t.textDepth * k)
      m.renderOrder = 10 + i // 奥から順に描く
      inner.add(m)
    }

    // ---- 枠線 ----
    const shapes = t.style === 'hud' ? hudShapes(bw, bh, dir, t) : bubbleShapes(bw, bh, dir, t)
    const frameGeo = new THREE.ExtrudeGeometry(shapes, {depth: t.frameDepth, bevelEnabled: false, curveSegments: 8})
    disposables.push(frameGeo)
    const frame = new THREE.Mesh(frameGeo, [
      track(new THREE.MeshBasicMaterial({color: c.frame, transparent: true, depthWrite: false})),
      track(new THREE.MeshBasicMaterial({color: c.frameSide, transparent: true, depthWrite: false})),
    ])
    frame.renderOrder = 2
    inner.add(frame)
  }

  // ---- 名前・時刻 ----
  let h = bh
  const time = formatTime(msg.ts)
  const addLabel = (text, {lineH, color, fontFamily, weight = 600, anchorRight, x, y, shadow}) => {
    const lp = Math.round(lineH * PX_PER_M)
    const r = renderTextCanvas(text, {
      font: `${weight} ${Math.round(lp * 0.8)}px ${fontFamily}`, linePx: lp, color,
      align: anchorRight ? 'right' : 'left', shadow,
    })
    const w = r.canvas.width / PX_PER_M
    const hh = r.canvas.height / PX_PER_M
    const p = r.pad / PX_PER_M
    const geo = new THREE.PlaneGeometry(w, hh)
    // 原点 = 文字の下端の左（右寄せなら右）
    geo.translate(anchorRight ? -w / 2 + p : w / 2 - p, hh / 2 - p, 0)
    const ltex = canvasTexture(r.canvas)
    disposables.push(geo, ltex)
    const mesh = new THREE.Mesh(geo, track(new THREE.MeshBasicMaterial({map: ltex, transparent: true, depthWrite: false})))
    mesh.position.set(x, y, 0.001)
    mesh.renderOrder = 30
    inner.add(mesh)
    return r.textH / PX_PER_M
  }

  if (t.style === 'hud') {
    const head = `▸ ${mine ? 'YOU' : (msg.name || 'UNKNOWN').toUpperCase()}${time ? ` // ${time}` : ''}`
    const lh = addLabel(head, {
      lineH: t.labelH, color: c.frame, fontFamily: MONO_FONT, weight: 700,
      anchorRight: mine, x: 0, y: bh + t.labelGap,
    })
    h += lh + t.labelGap
  } else {
    const shadow = {color: 'rgba(0,0,0,0.7)', blur: 8}
    if (!mine) {
      const lh = addLabel(msg.name || 'ゲスト', {
        lineH: t.labelH, color: '#fff', fontFamily: LABEL_FONT, x: 0.004, y: bh + t.labelGap, shadow,
      })
      h += lh + t.labelGap
    }
    if (time) {
      addLabel(time, {
        lineH: t.labelH * 0.8, color: 'rgba(255,255,255,0.85)', fontFamily: LABEL_FONT, weight: 500,
        anchorRight: mine, x: dir * (bw + 0.006), y: 0.002, shadow,
      })
    }
  }

  let lastOpacity = -1
  return {
    id: msg.id,
    mine,
    group,
    inner,
    width: bw,
    height: h,
    y: null, // 現在の表示位置（board が管理）
    targetY: 0,
    t: 0, // 登場からの経過秒
    setOpacity(a) {
      if (Math.abs(a - lastOpacity) < 0.002) return
      lastOpacity = a
      group.visible = a > 0.01
      for (const {mat, base} of materials) mat.opacity = a * base
    },
    stamp,
    dispose() {
      group.removeFromParent()
      stamp?.dispose()
      disposables.forEach((d) => d.dispose())
    },
  }
}

// ---------- 枠の形 ----------

/** LINE 風の角丸吹き出し（中は抜き）+ しっぽ */
function bubbleShapes(bw, bh, dir, t) {
  const x0 = dir > 0 ? 0 : -bw
  const r = Math.min(t.radius, bh / 2)
  const ring = roundRect(new THREE.Shape(), x0, 0, bw, bh, r)
  const ft = t.frameT
  ring.holes.push(roundRect(new THREE.Path(), x0 + ft, ft, bw - ft * 2, bh - ft * 2, Math.max(0.001, r - ft)))

  // しっぽ（上寄りの外側）
  const edge = 0 // 吹き出しの外側の辺（= 原点の x）
  const ty = bh - Math.min(0.016, bh * 0.35)
  const tail = new THREE.Shape()
  tail.moveTo(edge + dir * ft * 1.5, ty + 0.007)
  tail.lineTo(edge - dir * 0.009, ty + 0.010)
  tail.lineTo(edge + dir * ft * 1.5, ty - 0.004)
  tail.closePath()
  return [ring, tail]
}

/** 近未来: 四隅のブラケット + 外側の縦バー */
function hudShapes(bw, bh, dir, t) {
  const x0 = dir > 0 ? 0 : -bw
  const x1 = x0 + bw
  const ft = t.frameT
  const len = Math.min(t.cornerLen, bw / 3, bh / 2)
  const corner = (x, y, sx, sy) => {
    const p = [[0, 0], [len, 0], [len, ft], [ft, ft], [ft, len], [0, len]]
    const s = new THREE.Shape()
    p.forEach(([dx, dy], i) => (i ? s.lineTo : s.moveTo).call(s, x + sx * dx, y + sy * dy))
    s.closePath()
    return s
  }
  const bar = new THREE.Shape()
  const bx = dir > 0 ? x0 - 0.008 : x1 + 0.008 - ft * 1.8
  bar.moveTo(bx, bh * 0.15)
  bar.lineTo(bx + ft * 1.8, bh * 0.15)
  bar.lineTo(bx + ft * 1.8, bh * 0.85)
  bar.lineTo(bx, bh * 0.85)
  bar.closePath()
  return [corner(x0, 0, 1, 1), corner(x1, 0, -1, 1), corner(x0, bh, 1, -1), corner(x1, bh, -1, -1), bar]
}

function roundRect(p, x, y, w, h, r) {
  p.moveTo(x + r, y)
  p.lineTo(x + w - r, y)
  p.quadraticCurveTo(x + w, y, x + w, y + r)
  p.lineTo(x + w, y + h - r)
  p.quadraticCurveTo(x + w, y + h, x + w - r, y + h)
  p.lineTo(x + r, y + h)
  p.quadraticCurveTo(x, y + h, x, y + h - r)
  p.lineTo(x, y + r)
  p.quadraticCurveTo(x, y, x + r, y)
  return p
}

function formatTime(ts) {
  if (typeof ts !== 'number') return ''
  const d = new Date(ts)
  return `${d.getHours()}:${String(d.getMinutes()).padStart(2, '0')}`
}
