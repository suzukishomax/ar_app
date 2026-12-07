// アートモード: 空間に文字が散らばり、スクロールで選んだ「主」のメッセージだけが組み上がって読める
//
//   主（フォーカス）のメッセージ … 大きく組み上がる。1 文字ずつ大きさ・角度が少しだけ揺らぐ
//   前後のメッセージ           … 少し崩れて小さく、奥に下がる
//   遠いメッセージ             … 文字がばらけ、ボードの周りを渦を巻くように漂う
//
// 文字ごとの「崩れ方」はメッセージ ID から作る固定の乱数で決まる（毎回同じ法則で崩れる）。
// 負荷対策として 1 メッセージ = 1 メッシュ。全文字を 1 枚のテクスチャ（アトラス）に描き、
// 文字ごとの四角形の頂点だけを毎フレーム CPU で動かす。
//
// board.js と同じインターフェース: {setTheme, place, add, update, dragStart, dragMove, dragEnd, dispose}

import * as THREE from 'three'
import {ensureFont, fontString} from './fonts.js'
import {renderTextCanvas, canvasTexture, PX_PER_M} from './text-canvas.js'

const KEEP = 60 // 3D 化して保持する最大件数
const CELL = 96 // アトラスの 1 文字のピクセル数
const LAYERS = 4 // 立体文字の厚みの層数
const DEPTH = 0.16 // 文字サイズに対する厚み
const DISTANCE = 1.0 // カメラからボード中心までの距離（m）
const BASE_Y = -0.05 // ボード中心の高さ（カメラ基準）
const MSG_PER_PX = 1 / 200 // ドラッグ 1px で進むメッセージ数
const GOLDEN = Math.PI * (3 - Math.sqrt(5)) // メッセージごとの散らばる方角を黄金角でずらす

const clamp01 = (x) => Math.min(1, Math.max(0, x))
const lerp = (a, b, t) => a + (b - a) * t
const easeInOut = (t) => t * t * (3 - 2 * t)

export function createArtBoard({scene, camera, uid}) {
  const root = new THREE.Group()
  scene.add(root)

  const messages = []
  let items = [] // 3D 化済み（messages と同じ順）
  let chain = Promise.resolve()
  let disposed = false

  let focus = 0 // 主のメッセージの番号（小数 = 移動中）
  let velocity = 0
  let dragging = false
  let snapTo = null
  let time = 0

  function place() {
    const dir = new THREE.Vector3()
    camera.getWorldDirection(dir)
    dir.y = 0
    if (dir.lengthSq() < 1e-4) dir.set(0, 0, -1)
    dir.normalize()
    root.position.copy(camera.position).addScaledVector(dir, DISTANCE)
    root.position.y = camera.position.y + BASE_Y
    root.rotation.set(0, Math.atan2(-dir.x, -dir.z), 0)
  }

  function add(msg) {
    if (!msg?.id || messages.some((m) => m.id === msg.id)) return
    messages.push(msg)
    chain = chain
      .then(async () => {
        const item = await buildItem(msg, msg.uid === uid)
        if (disposed) return item.dispose()
        const target = snapTo ?? focus // 移動中なら行き先で判定
        const atLatest = items.length === 0 || target > items.length - 1.5
        items.push(item)
        root.add(item.group)
        if (items.length > KEEP) {
          items.shift().dispose()
          focus = Math.max(0, focus - 1)
          if (snapTo !== null) snapTo = Math.max(0, snapTo - 1)
        }
        if (items.length === 1) focus = 0
        // 最新を見ていた or 自分の発言なら、新しいメッセージを主にする（文字が飛んできて組み上がる）
        if (atLatest || item.mine) snapTo = items.length - 1
      })
      .catch((e) => console.error('[chat] build failed', e))
  }

  // ---- ドラッグ: 下へ引くと過去、上へ押すと新しいメッセージへ ----
  function dragStart() {
    dragging = true
    velocity = 0
    snapTo = null
  }
  function dragMove(dyPx) {
    const max = Math.max(0, items.length - 1)
    let d = -dyPx * MSG_PER_PX
    if (focus < 0 || focus > max) d *= 0.35
    focus += d
  }
  function dragEnd(vyPxPerSec) {
    dragging = false
    velocity = THREE.MathUtils.clamp(-vyPxPerSec * MSG_PER_PX, -8, 8)
  }

  function update(dt) {
    dt = Math.min(dt, 0.1)
    time += dt
    const max = Math.max(0, items.length - 1)

    if (!dragging) {
      if (snapTo === null) {
        focus += velocity * dt
        velocity *= Math.exp(-5 * dt)
        // 勢いが落ちたら一番近いメッセージにピタッと止める
        if (Math.abs(velocity) < 0.6 || focus < 0 || focus > max) {
          snapTo = THREE.MathUtils.clamp(Math.round(focus), 0, max)
          velocity = 0
        }
      }
      if (snapTo !== null) {
        focus += (snapTo - focus) * (1 - Math.exp(-7 * dt))
        if (Math.abs(snapTo - focus) < 0.001) focus = snapTo
      }
    }

    // 主のメッセージの高さに合わせて前後の間隔を空ける
    const fi = THREE.MathUtils.clamp(Math.round(focus), 0, max)
    const focusH = items[fi] ? items[fi].blockH * items[fi].baseSize : 0.2
    const spacing = Math.max(0.24, focusH / 2 + 0.14)

    items.forEach((item, i) => item.update(i - focus, spacing, focus, time))
  }

  function dispose() {
    disposed = true
    items.forEach((it) => it.dispose())
    items = []
    root.removeFromParent()
  }

  return {setTheme() {}, place, add, update, dragStart, dragMove, dragEnd, dispose}
}

// ============================================================
// 1 メッセージ分
// ============================================================

async function buildItem(msg, mine) {
  await ensureFont(msg.font, msg.text)
  const rand = seeded(msg.id)

  // ---- 文字の並び（サイズ 1 = 1 文字の高さ、の単位で組む） ----
  const chars = Array.from(String(msg.text)).slice(0, 200)
  const glyphs = chars.filter((c) => c !== '\n' && c.trim() !== '')
  const n = Math.max(1, glyphs.length)
  const cols = Math.ceil(Math.sqrt(n))
  const rows = Math.ceil(n / cols)

  const atlas = document.createElement('canvas')
  atlas.width = cols * CELL
  atlas.height = rows * CELL
  const ctx = atlas.getContext('2d')
  const fontPx = Math.round(CELL * 0.78)
  ctx.font = fontString(msg.font, fontPx)
  ctx.fillStyle = '#fff'
  ctx.textAlign = 'center'
  ctx.textBaseline = 'middle'

  // 1 行の文字数: 全体が四角っぽくまとまる長さ。ただし自分で改行した行は 12 文字までそのまま
  const longest = Math.max(...String(msg.text).split('\n').map((l) => Array.from(l).length))
  const hasBreak = String(msg.text).includes('\n')
  const perLine = THREE.MathUtils.clamp(
    hasBreak ? Math.max(longest, 3) : Math.ceil(Math.sqrt(n * 1.6)), 3, 12)
  const LINE = 1.25
  const out = [] // 1 文字ごとのデータ
  let x = 0
  let line = 0
  let g = 0
  for (const ch of chars) {
    if (ch === '\n') {
      x = 0
      line++
      continue
    }
    const adv = Math.max(0.35, ctx.measureText(ch).width / fontPx)
    if (x > 0 && x + adv > perLine) {
      x = 0
      line++
    }
    if (ch.trim() !== '') {
      const col = g % cols
      const row = Math.floor(g / cols)
      ctx.fillText(ch, (col + 0.5) * CELL, (row + 0.53) * CELL)
      g++
      out.push({
        u0: col / cols, u1: (col + 1) / cols,
        vTop: 1 - row / rows, vBot: 1 - (row + 1) / rows,
        lx: x + adv / 2, ly: line,
        // 組み上がったときの揺らぎ（読める範囲で少しだけ）
        jx: (rand() - 0.5) * 0.08, jy: (rand() - 0.5) * 0.12,
        jrx: (rand() - 0.5) * 0.25, jry: (rand() - 0.5) * 0.35, jrz: (rand() - 0.5) * 0.28,
        js: 1 + (rand() - 0.5) * 0.36,
        // ばらけたときの位置（ボード周りの渦。メッセージごとに方角を変える）
        sAng: (rand() - 0.5) * 1.6, sRad: 0.5 + rand() * 0.75, sZ: -0.1 - rand() * 1.1, sY: (rand() - 0.5) * 0.25,
        srx: (rand() - 0.5) * Math.PI * 2, sry: (rand() - 0.5) * Math.PI * 2, srz: (rand() - 0.5) * Math.PI * 2,
        ss: 0.35 + rand() * 0.75,
        delay: rand(), // ばらけ始めるタイミングのずれ
      })
    }
    x += adv
  }
  const lines = line + 1
  const blockW = Math.min(perLine, Math.max(...out.map((c) => c.lx + 0.5), 1))
  const blockH = lines * LINE
  for (const c of out) {
    c.lx -= blockW / 2
    c.ly = blockH / 2 - (c.ly + 0.5) * LINE
  }
  // 主になったときの文字サイズ: 横 0.6m・縦 0.55m に収まる範囲で大きく
  const baseSize = Math.min(0.09, 0.6 / blockW, 0.55 / blockH)
  const msgAngle = hash(msg.id) * GOLDEN * 7

  // ---- ジオメトリ（文字 × 層 × 4 頂点） ----
  const count = out.length * LAYERS
  const pos = new Float32Array(count * 4 * 3)
  const uv = new Float32Array(count * 4 * 2)
  const col = new Float32Array(count * 4 * 4)
  const idx = new Uint32Array(count * 6)
  const front = mine ? [1, 0.86, 0.55] : [1, 1, 1]
  const back = mine ? [0.32, 0.17, 0.02] : [0.12, 0.13, 0.16]
  let q = 0
  for (let L = 0; L < LAYERS; L++) {
    const k = L / (LAYERS - 1) // 0 = 奥, 1 = 手前
    const c = L === LAYERS - 1 ? front : back.map((b, i) => lerp(b, front[i] * 0.55, k))
    for (const ch of out) {
      uv.set([ch.u0, ch.vBot, ch.u1, ch.vBot, ch.u1, ch.vTop, ch.u0, ch.vTop], q * 8)
      for (let v = 0; v < 4; v++) col.set([c[0], c[1], c[2], 1], (q * 4 + v) * 4)
      const b = q * 4
      idx.set([b, b + 1, b + 2, b, b + 2, b + 3], q * 6)
      q++
    }
  }
  const geo = new THREE.BufferGeometry()
  const posAttr = new THREE.BufferAttribute(pos, 3).setUsage(THREE.DynamicDrawUsage)
  geo.setAttribute('position', posAttr)
  geo.setAttribute('uv', new THREE.BufferAttribute(uv, 2))
  geo.setAttribute('color', new THREE.BufferAttribute(col, 4))
  geo.setIndex(new THREE.BufferAttribute(idx, 1))

  const tex = canvasTexture(atlas)
  const mat = new THREE.MeshBasicMaterial({
    map: tex, vertexColors: true, transparent: true, depthWrite: false, side: THREE.DoubleSide,
  })
  const mesh = new THREE.Mesh(geo, mat)
  mesh.frustumCulled = false // 頂点を毎フレーム動かすので
  mesh.renderOrder = 10

  const group = new THREE.Group()
  group.add(mesh)

  // ---- 名前・時刻（主のときだけ見える） ----
  const time = typeof msg.ts === 'number'
    ? `${new Date(msg.ts).getHours()}:${String(new Date(msg.ts).getMinutes()).padStart(2, '0')}` : ''
  const labelText = `${mine ? 'あなた' : msg.name || 'ゲスト'}${time ? ` · ${time}` : ''}`
  const lp = Math.round(0.016 * PX_PER_M)
  const lr = renderTextCanvas(labelText, {
    font: `600 ${Math.round(lp * 0.8)}px -apple-system, "Hiragino Sans", sans-serif`, linePx: lp,
    color: mine ? '#ffe1a0' : '#ffffff', shadow: {color: 'rgba(0,0,0,0.75)', blur: 8},
  })
  const lw = lr.canvas.width / PX_PER_M
  const lh = lr.canvas.height / PX_PER_M
  const lgeo = new THREE.PlaneGeometry(lw, lh)
  lgeo.translate(mine ? -lw / 2 + lr.pad / PX_PER_M : lw / 2 - lr.pad / PX_PER_M, 0, 0)
  const ltex = canvasTexture(lr.canvas)
  const lmat = new THREE.MeshBasicMaterial({map: ltex, transparent: true, depthWrite: false})
  const label = new THREE.Mesh(lgeo, lmat)
  label.renderOrder = 20
  group.add(label)

  // ---- 毎フレームの配置 ----
  const m4 = new THREE.Matrix4()
  const eul = new THREE.Euler()
  const e = m4.elements
  const alignX = mine ? 0.05 : -0.05

  function update(rel, spacing, focus, t) {
    const dist = Math.abs(rel)
    // 崩れ具合: 主 = 0 / 前後 ≈ 0.2（少し崩れる）/ 2 つ先 ≈ 0.5 / 3 つ先以降 ≈ 1（ばらばら）
    const disorder = Math.pow(clamp01((dist - 0.15) / 3), 1.3)
    // 主の位置からのずれ（前後は上下に並び、小さく・奥へ）
    const cx = alignX * clamp01(1 - dist)
    const cy = -rel * spacing
    const cz = -Math.min(dist, 2) * 0.15
    const scale = baseSize * lerp(1, 0.42, Math.min(1, dist))
    const swirl = msgAngle + focus * 0.35 + t * 0.03 // スクロールと時間で渦がゆっくり回る

    const N = out.length
    for (let ci = 0; ci < N; ci++) {
      const c = out[ci]
      // 文字ごとにばらけるタイミングをずらす
      const k = easeInOut(clamp01(disorder * 1.6 - c.delay * 0.6))
      const ang = swirl + c.sAng
      const sx = Math.cos(ang) * c.sRad
      const sy = Math.sin(ang) * c.sRad * 0.7 + c.sY
      const sz = c.sZ + Math.sin(t * 0.6 + c.delay * 6.28) * 0.02 // ばらけた文字はふわふわ漂う

      const px = lerp(cx + (c.lx + c.jx) * scale, sx, k)
      const py = lerp(cy + (c.ly + c.jy) * scale, sy, k)
      const pz = lerp(cz, sz, k)
      const size = lerp(scale * c.js, 0.05 * c.ss, k)
      eul.set(lerp(c.jrx * 0.3, c.srx, k), lerp(c.jry * 0.3, c.sry, k), lerp(c.jrz * 0.4, c.srz, k))
      m4.makeRotationFromEuler(eul)

      const h = size / 2
      for (let L = 0; L < LAYERS; L++) {
        const z = (L / (LAYERS - 1) - 1) * DEPTH * size // 奥の層ほど後ろ
        const o = (L * N + ci) * 12
        corner(pos, o, -h, -h, z, px, py, pz)
        corner(pos, o + 3, h, -h, z, px, py, pz)
        corner(pos, o + 6, h, h, z, px, py, pz)
        corner(pos, o + 9, -h, h, z, px, py, pz)
      }
    }
    posAttr.needsUpdate = true
    mat.opacity = lerp(1, 0.7, disorder)

    // 名前ラベル: 組み上がったブロックの上の角
    const focusAmt = clamp01(1 - dist * 1.8)
    label.visible = focusAmt > 0.01
    lmat.opacity = focusAmt
    label.position.set(cx + (mine ? blockW / 2 : -blockW / 2) * scale, cy + blockH / 2 * scale + 0.025, cz + 0.01)
  }

  function corner(arr, o, lx, ly, lz, px, py, pz) {
    arr[o] = e[0] * lx + e[4] * ly + e[8] * lz + px
    arr[o + 1] = e[1] * lx + e[5] * ly + e[9] * lz + py
    arr[o + 2] = e[2] * lx + e[6] * ly + e[10] * lz + pz
  }

  return {
    mine,
    group,
    blockH,
    baseSize,
    update,
    dispose() {
      group.removeFromParent()
      ;[geo, mat, tex, lgeo, lmat, ltex].forEach((d) => d.dispose())
    },
  }
}

// ---------- 固定乱数 ----------
function hash(str) {
  let h = 2166136261
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i)
    h = Math.imul(h, 16777619)
  }
  return (h >>> 0) / 4294967296
}

function seeded(str) {
  let a = Math.floor(hash(str) * 4294967296) || 1
  return () => {
    a |= 0
    a = (a + 0x6d2b79f5) | 0
    let t = Math.imul(a ^ (a >>> 15), 1 | a)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}
