// チャットボードのデザイン（2 種類）
//
// board: ボード全体の置き方・大きさ・スクロール
//   width        ボードの横幅（m）。相手は左端、自分は右端に寄せる
//   windowH      スクロール上限の計算に使う「見えている高さ」（m）
//   distance     置くときのカメラからの距離（m）
//   baseY        ボード下端の高さ（カメラの高さ基準, m）
//   tilt         ボードの傾き（rad）。x: 奥へ倒す / y: 左右に振る
//   offset       傾ける前の位置ずらし
//   scrollPerPx  画面ドラッグ 1px あたりのスクロール量（m）
//   scrollToNearest  true なら一番古いメッセージを一番手前まで引き寄せられる
// fade(y0, y1)  ボード上の y 範囲 [y0, y1] にあるメッセージの不透明度
// animate(view) 登場アニメーション。不透明度の倍率を返す
// msg           メッセージの見た目（message-view.js 参照）
// createDecor   背景の装飾（任意）

import * as THREE from 'three'

const clamp01 = (x) => Math.min(1, Math.max(0, x))
const smooth = (a, b, x) => {
  const t = clamp01((x - a) / (b - a))
  return t * t * (3 - 2 * t)
}

// ============================================================
// シンプル: LINE と同じく上から下へ流れる、正面向きの縦の板
// ============================================================
const simple = {
  id: 'simple',
  label: 'シンプル',
  board: {
    width: 0.42,
    windowH: 0.62,
    distance: 0.9,
    baseY: -0.3,
    tilt: {x: 0, y: 0},
    offset: {x: 0, y: 0, z: 0},
    gap: 0.014,
    margin: 0.016,
    scrollPerPx: 0.0011,
  },
  fade(y0, y1) {
    const f = 0.05
    return clamp01((this.board.windowH - y1) / f + 1) * clamp01(y0 / f + 1)
  },
  animate(view) {
    const t = clamp01(view.t / 0.35)
    const back = 1 + 2.2 * (t - 1) ** 3 + 1.2 * (t - 1) ** 2 // easeOutBack
    view.inner.scale.setScalar(Math.max(0.001, back))
    return clamp01(t * 2.5)
  },
  msg: {
    style: 'bubble',
    lineH: 0.022,
    maxTextW: 0.26,
    padX: 0.016,
    padY: 0.011,
    radius: 0.02,
    frameT: 0.0018,
    frameDepth: 0.004,
    textDepth: 0.007,
    layers: 7,
    glow: 0,
    labelH: 0.014,
    labelGap: 0.004,
    stampSize: 0.12,
    colors: {
      mine: {front: '#ffffff', sideNear: '#0b9a48', sideFar: '#022814', frame: '#06c755', frameSide: '#03803a'},
      other: {front: '#ffffff', sideNear: '#6b7078', sideFar: '#15171b', frame: '#ffffff', frameSide: '#8a8f98'},
    },
  },
  createDecor: null,
}

// ============================================================
// 近未来: 一点透視で右奥へ流れていくクロール + グリッド + 浮遊粒子
// ============================================================
const FUTURE_LEN = 3.2 // ボード上で文字が見える最大の距離（m）

const future = {
  id: 'future',
  label: '近未来',
  board: {
    width: 0.62,
    windowH: 1.7,
    distance: 1.0,
    baseY: -0.3,
    tilt: {x: -1.05, y: -0.45}, // 約 60° 奥へ倒し、右奥へ振る
    offset: {x: -0.14, y: 0, z: 0},
    gap: 0.03,
    margin: 0.02,
    scrollPerPx: 0.0035,
    scrollToNearest: true, // 過去のメッセージを手前まで引き寄せて読めるように
  },
  fade(y0, y1) {
    const yc = (y0 + y1) / 2
    const far = 1 - smooth(FUTURE_LEN * 0.35, FUTURE_LEN, yc) // 遠いほど闇に溶ける
    const nearCut = clamp01(y0 / 0.12 + 1) // 手前の端を越えたら消える
    return far * nearCut
  },
  animate(view) {
    const t = view.t
    const k = clamp01(t / 0.45)
    const e = 1 - (1 - k) ** 3
    view.inner.scale.set(Math.max(0.001, e), 1, 1)
    view.inner.position.z = (1 - e) * 0.08
    if (t < 0.55) return Math.random() < 0.65 ? 0.4 + k * 0.6 : 0.08 // グリッチ明滅
    return 1
  },
  msg: {
    style: 'hud',
    lineH: 0.044,
    maxTextW: 0.44,
    padX: 0.024,
    padY: 0.016,
    frameT: 0.0028,
    cornerLen: 0.03,
    frameDepth: 0.006,
    textDepth: 0.016,
    layers: 9,
    glow: 0.4,
    labelH: 0.018,
    labelGap: 0.008,
    stampSize: 0.17,
    colors: {
      mine: {front: '#b4fbff', sideNear: '#0b78b8', sideFar: '#010a1c', frame: '#3ff0ff', frameSide: '#0a4a6a', glow: '#22d8ff'},
      other: {front: '#ffe81f', sideNear: '#c27000', sideFar: '#1a0700', frame: '#ffc21f', frameSide: '#6a4200', glow: '#ff9d00'},
    },
  },
  createDecor({board}) {
    return createFutureDecor(board.width)
  },
}

function createFutureDecor(width) {
  const group = new THREE.Group() // ボード平面の座標系
  const disposables = []
  const color = new THREE.Color('#2ad8ff')
  const fadeAt = (y) => (1 - smooth(FUTURE_LEN * 0.3, FUTURE_LEN, y)) * smooth(-0.12, 0.05, y)

  const lineMat = new THREE.LineBasicMaterial({
    vertexColors: true, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
  })
  disposables.push(lineMat)

  // 縦のレール（奥へ伸びる線）
  const rails = []
  const xs = [-width / 2 - 0.05, -width / 4, 0, width / 4, width / 2 + 0.05]
  const STEPS = 24
  xs.forEach((x, i) => {
    const bright = i === 0 || i === xs.length - 1 ? 0.9 : 0.22
    for (let s = 0; s < STEPS; s++) {
      const ya = -0.12 + (FUTURE_LEN + 0.12) * (s / STEPS)
      const yb = -0.12 + (FUTURE_LEN + 0.12) * ((s + 1) / STEPS)
      rails.push([x, ya, x, yb, bright * fadeAt(ya), bright * fadeAt(yb)])
    }
  })
  group.add(makeLines(rails, color, lineMat, disposables))

  // 横線（スクロールに合わせて流れる）
  const SPACING = 0.2
  const ticks = []
  for (let y = -SPACING; y < FUTURE_LEN; y += SPACING) {
    ticks.push({y, a: 0.35})
  }
  const tickGeo = new THREE.BufferGeometry()
  const tickPos = new Float32Array(ticks.length * 6)
  const tickCol = new Float32Array(ticks.length * 6)
  tickGeo.setAttribute('position', new THREE.BufferAttribute(tickPos, 3))
  tickGeo.setAttribute('color', new THREE.BufferAttribute(tickCol, 3))
  disposables.push(tickGeo)
  const tickLines = new THREE.LineSegments(tickGeo, lineMat)
  tickLines.renderOrder = 0
  tickLines.frustumCulled = false
  group.add(tickLines)

  const updateTicks = (scroll) => {
    const off = ((-scroll % SPACING) + SPACING) % SPACING
    ticks.forEach((tk, i) => {
      const y = tk.y + off
      const a = tk.a * fadeAt(y)
      tickPos.set([-width / 2 - 0.05, y, 0, width / 2 + 0.05, y, 0], i * 6)
      tickCol.set([color.r * a, color.g * a, color.b * a, color.r * a, color.g * a, color.b * a], i * 6)
    })
    tickGeo.attributes.position.needsUpdate = true
    tickGeo.attributes.color.needsUpdate = true
  }
  updateTicks(0)

  // 浮遊する光の粒（ボードの手前〜奥の空間）
  const N = 260
  const pts = new Float32Array(N * 3)
  const rand = (a, b) => a + Math.random() * (b - a)
  for (let i = 0; i < N; i++) pts.set([rand(-0.8, 1.2), rand(-0.3, FUTURE_LEN), rand(-0.05, 0.9)], i * 3)
  const pGeo = new THREE.BufferGeometry()
  pGeo.setAttribute('position', new THREE.BufferAttribute(pts, 3))
  const dot = document.createElement('canvas')
  dot.width = dot.height = 32
  const dctx = dot.getContext('2d')
  const grad = dctx.createRadialGradient(16, 16, 0, 16, 16, 16)
  grad.addColorStop(0, 'rgba(255,255,255,1)')
  grad.addColorStop(1, 'rgba(255,255,255,0)')
  dctx.fillStyle = grad
  dctx.fillRect(0, 0, 32, 32)
  const dotTex = new THREE.CanvasTexture(dot)
  const pMat = new THREE.PointsMaterial({
    map: dotTex, size: 0.012, color: '#7feaff', transparent: true, opacity: 0.8,
    depthWrite: false, blending: THREE.AdditiveBlending,
  })
  disposables.push(pGeo, pMat, dotTex)
  const points = new THREE.Points(pGeo, pMat)
  points.frustumCulled = false
  group.add(points)

  let time = 0
  return {
    object: group,
    update(dt, scroll) {
      time += dt
      updateTicks(scroll)
      // 粒子は手前へゆっくり流れてくる（ボード上の -y 方向）
      for (let i = 0; i < N; i++) {
        let y = pts[i * 3 + 1] - dt * 0.12
        if (y < -0.3) y += FUTURE_LEN + 0.3
        pts[i * 3 + 1] = y
      }
      pGeo.attributes.position.needsUpdate = true
      pMat.opacity = 0.65 + 0.15 * Math.sin(time * 2.3)
    },
    dispose() {
      group.removeFromParent()
      disposables.forEach((d) => d.dispose())
    },
  }
}

function makeLines(segs, color, mat, disposables) {
  const pos = new Float32Array(segs.length * 6)
  const col = new Float32Array(segs.length * 6)
  segs.forEach(([x1, y1, x2, y2, a1, a2], i) => {
    pos.set([x1, y1, 0, x2, y2, 0], i * 6)
    col.set([color.r * a1, color.g * a1, color.b * a1, color.r * a2, color.g * a2, color.b * a2], i * 6)
  })
  const geo = new THREE.BufferGeometry()
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3))
  geo.setAttribute('color', new THREE.BufferAttribute(col, 3))
  disposables.push(geo)
  const lines = new THREE.LineSegments(geo, mat)
  lines.renderOrder = 0
  return lines
}

export const THEMES = {simple, future}
