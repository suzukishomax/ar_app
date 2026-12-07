// アニメーション付きスタンプ（3D）
//
//   bang  ❗ … 赤い立体のびっくりマークが跳ねながら 2 回バク転（上端が奥へ倒れる向き）し、着地でつぶれる
//   smile 😀 … 立体の絵文字が遠くから加速して近づき、カメラの横を通り過ぎてから、コメント欄にポンと収まる
//   cry   😭 … 顔が震えながら、両目から涙の粒が放物線を描いて飛び散る
//
// アニメーションが終わると静止画のスタンプになる。play() でいつでも再生し直せる（タップで再生）。
//
// 構造:
//   group … 置き場所（ボード側が位置・大きさを決める）。タップ判定用の透明な箱もここに付く
//   └ body … アニメーションで動く本体（大きさ 1 で作り、size 倍して使う）

import * as THREE from 'three'

export const STAMPS = [
  {id: 'bang', label: '❗️'},
  {id: 'smile', label: '😀'},
  {id: 'cry', label: '😭'},
]
export const isStamp = (id) => STAMPS.some((s) => s.id === id)

const DURATION = {bang: 1.5, smile: 2.3, cry: 2.8}
const EMOJI_FONT = '"Apple Color Emoji", "Segoe UI Emoji", "Noto Color Emoji", sans-serif'

const clamp01 = (x) => Math.min(1, Math.max(0, x))
const easeInOut = (t) => (t < 0.5 ? 4 * t * t * t : 1 - (-2 * t + 2) ** 3 / 2)
const easeOutBack = (t) => 1 + 2.7 * (t - 1) ** 3 + 1.7 * (t - 1) ** 2

/**
 * @param {'bang'|'smile'|'cry'} kind
 * @param {{size?: number}} [opts] size = 静止時の大きさ（m。group のスケールを除く）
 */
export function createStamp(kind, {size = 0.12} = {}) {
  const group = new THREE.Group()
  const body = new THREE.Group()
  group.add(body)
  const disposables = []
  const materials = []
  const track = (m) => (materials.push(m), disposables.push(m), m)

  if (kind === 'bang') buildBang(body, track, disposables)
  else buildEmoji(body, kind === 'cry' ? '😭' : '😀', track, disposables)

  // 涙の粒（泣き顔のみ）
  const tears = kind === 'cry' ? createTears(body, track, disposables) : null

  // タップ判定用の透明な箱（アニメーション中も置き場所で反応するよう group 側に付ける）
  const hitGeo = new THREE.BoxGeometry(1.1, 1.1, 0.6)
  const hitMat = new THREE.MeshBasicMaterial({visible: false})
  disposables.push(hitGeo, hitMat)
  const hit = new THREE.Mesh(hitGeo, hitMat)
  hit.scale.setScalar(size)
  group.add(hit)

  let playing = false
  let t = 0
  const D = DURATION[kind]

  const rest = () => {
    body.position.set(0, 0, 0)
    body.quaternion.identity()
    body.scale.setScalar(size)
    tears?.clear()
  }
  rest()

  // smile の飛行用
  const camPos = new THREE.Vector3()
  const fwd = new THREE.Vector3()
  const right = new THREE.Vector3()
  const up = new THREE.Vector3()
  const p0 = new THREE.Vector3()
  const p1 = new THREE.Vector3()
  const wp = new THREE.Vector3()
  const gq = new THREE.Quaternion()
  const ws = new THREE.Vector3()

  function update(dt, camera) {
    if (!playing) return
    t += Math.min(dt, 0.1)
    const p = clamp01(t / D)

    if (kind === 'bang') {
      const pop = easeOutBack(clamp01(p / 0.15))
      const s = clamp01((p - 0.1) / 0.72) // 回転区間
      const big = 1 + 0.7 * Math.sin(Math.PI * clamp01(p / 0.85)) // 回っている間は大きく
      body.rotation.set(-easeInOut(s) * Math.PI * 4, 0, 0) // マイナス = 上端が奥へ（バク転）
      body.position.y = Math.sin(Math.PI * s) * 1.1 * size
      const land = p > 0.82 ? Math.sin(Math.PI * clamp01((p - 0.82) / 0.18)) * 0.28 : 0 // 着地でつぶれる
      body.scale.set(size * pop * big * (1 + land), size * pop * big * (1 - land), size * pop * big)
    } else if (kind === 'smile') {
      const FLY = 0.68 // 全体のうち飛行している割合
      if (p < FLY && camera) {
        const u = p / FLY
        camera.getWorldPosition(camPos)
        camera.getWorldDirection(fwd)
        right.set(1, 0, 0).applyQuaternion(camera.quaternion)
        up.set(0, 1, 0).applyQuaternion(camera.quaternion)
        // 遠く（正面 4m・少し上）→ カメラの少し右下を抜けて後ろへ
        p0.copy(camPos).addScaledVector(fwd, 4).addScaledVector(up, 0.35).addScaledVector(right, -0.2)
        p1.copy(camPos).addScaledVector(fwd, -0.5).addScaledVector(right, 0.14).addScaledVector(up, -0.06)
        wp.lerpVectors(p0, p1, u * u) // だんだん加速
        group.updateWorldMatrix(true, false)
        body.position.copy(group.worldToLocal(wp))
        // 常にカメラの方を向く（くるっと少し回りながら）
        group.getWorldQuaternion(gq).invert()
        body.quaternion.copy(gq).multiply(camera.quaternion)
        body.rotateZ(Math.sin(u * Math.PI * 2) * 0.3)
        group.getWorldScale(ws)
        body.scale.setScalar(0.28 / Math.max(ws.x, 1e-6))
      } else {
        const v = clamp01((p - FLY) / (1 - FLY)) // コメント欄に収まる
        body.position.set(0, 0, 0)
        body.quaternion.identity()
        body.rotation.y = (1 - clamp01(v * 1.4)) * Math.PI * 2
        body.scale.setScalar(size * Math.max(0.001, easeOutBack(v)))
      }
    } else if (kind === 'cry') {
      const fade = 1 - clamp01((p - 0.75) / 0.25)
      body.rotation.set(0, 0, Math.sin(t * 28) * 0.07 * fade)
      body.position.y = Math.abs(Math.sin(t * 9)) * 0.06 * size * fade
      body.scale.setScalar(size * (1 + 0.25 * Math.sin(Math.PI * clamp01(p / 0.2)) * fade + 0.15 * fade))
      tears.update(dt, p < 0.8, body)
    }

    if (t >= D && !(tears && tears.alive())) {
      playing = false
      rest()
    }
  }

  return {
    kind,
    group,
    body,
    hit,
    materials,
    get playing() {
      return playing
    },
    /** 飛行中など、ボードのフェードを無視して必ず見せたいとき true */
    get forceVisible() {
      return playing && kind === 'smile' && t / D < 0.68
    },
    play() {
      playing = true
      t = 0
      tears?.clear()
    },
    update,
    dispose() {
      group.removeFromParent()
      disposables.forEach((d) => d.dispose())
    },
  }
}

// ---------- ❗ 立体のびっくりマーク ----------
function buildBang(body, track, disposables) {
  const inner = new THREE.Group()
  inner.position.y = -0.17 * 0.8 // 全体の中心を原点に
  inner.scale.setScalar(0.8) // 絵文字スタンプと見た目の大きさを揃える
  body.add(inner)

  const shape = new THREE.Shape()
  shape.moveTo(-0.08, 0.02)
  shape.lineTo(0.08, 0.02)
  shape.lineTo(0.15, 0.66)
  shape.quadraticCurveTo(0, 0.74, -0.15, 0.66)
  shape.closePath()
  const barGeo = new THREE.ExtrudeGeometry(shape, {
    depth: 0.16, bevelEnabled: true, bevelThickness: 0.035, bevelSize: 0.03, bevelSegments: 3, curveSegments: 10,
  })
  barGeo.translate(0, 0, -0.08)
  const dotGeo = new THREE.SphereGeometry(0.11, 24, 16)
  disposables.push(barGeo, dotGeo)

  const mat = track(new THREE.MeshStandardMaterial({
    color: '#ff2a3d', emissive: '#5a0010', roughness: 0.32, metalness: 0.15, transparent: true,
  }))
  const bar = new THREE.Mesh(barGeo, mat)
  const dot = new THREE.Mesh(dotGeo, mat)
  dot.position.y = -0.17
  inner.add(bar, dot)
}

// ---------- 😀 😭 立体の絵文字（同じ絵を何枚も重ねて厚みを出す） ----------
function buildEmoji(body, emoji, track, disposables) {
  const c = document.createElement('canvas')
  c.width = c.height = 256
  const ctx = c.getContext('2d')
  ctx.font = `200px ${EMOJI_FONT}`
  ctx.textAlign = 'center'
  ctx.textBaseline = 'middle'
  ctx.fillText(emoji, 128, 140)
  const tex = new THREE.CanvasTexture(c)
  tex.colorSpace = THREE.SRGBColorSpace
  tex.anisotropy = 4
  const geo = new THREE.PlaneGeometry(1, 1)
  disposables.push(tex, geo)

  const LAYERS = 7
  const DEPTH = 0.14
  const far = new THREE.Color('#3a2400')
  const near = new THREE.Color('#a8790f')
  for (let i = 0; i < LAYERS; i++) {
    const k = i / (LAYERS - 1)
    const front = i === LAYERS - 1
    const mat = track(new THREE.MeshBasicMaterial({
      map: tex, color: front ? 0xffffff : far.clone().lerp(near, k), transparent: true, depthWrite: false,
      side: THREE.DoubleSide,
    }))
    const m = new THREE.Mesh(geo, mat)
    m.position.z = (k - 0.5) * DEPTH
    m.renderOrder = 40 + i
    body.add(m)
  }
}

// ---------- 涙の粒 ----------
function createTears(body, track, disposables) {
  const N = 90
  const pos = new Float32Array(N * 3).fill(9999)
  const vel = new Float32Array(N * 3)
  const life = new Float32Array(N)
  const geo = new THREE.BufferGeometry()
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3))

  const c = document.createElement('canvas')
  c.width = c.height = 64
  const ctx = c.getContext('2d')
  const g = ctx.createRadialGradient(32, 38, 2, 32, 38, 22)
  g.addColorStop(0, 'rgba(235,250,255,1)')
  g.addColorStop(0.5, 'rgba(110,190,255,0.95)')
  g.addColorStop(1, 'rgba(60,140,255,0)')
  ctx.fillStyle = g
  ctx.beginPath() // しずく型
  ctx.moveTo(32, 4)
  ctx.bezierCurveTo(46, 26, 56, 36, 56, 44)
  ctx.arc(32, 44, 24, 0, Math.PI, false)
  ctx.bezierCurveTo(8, 36, 18, 26, 32, 4)
  ctx.fill()
  const tex = new THREE.CanvasTexture(c)
  const mat = track(new THREE.PointsMaterial({
    map: tex, size: 0.02, transparent: true, depthWrite: false, sizeAttenuation: true,
  }))
  disposables.push(geo, tex)
  const points = new THREE.Points(geo, mat)
  points.frustumCulled = false
  points.renderOrder = 60
  body.add(points)

  const EYES = [[-0.19, 0.05], [0.19, 0.05]]
  let next = 0
  let acc = 0
  const ws = new THREE.Vector3()

  return {
    update(dt, emitting, bodyObj) {
      dt = Math.min(dt, 0.05)
      if (emitting) {
        acc += dt * 70 // 1 秒あたりの粒の数
        while (acc >= 1) {
          acc--
          const i = next
          next = (next + 1) % N
          const side = i % 2 ? 1 : -1
          const [ex, ey] = EYES[i % 2]
          pos.set([ex, ey, 0.09], i * 3)
          vel.set([side * (0.7 + Math.random() * 1.0), 0.9 + Math.random() * 1.1, 0.2 + Math.random() * 0.6], i * 3)
          life[i] = 0.7 + Math.random() * 0.5
        }
      }
      for (let i = 0; i < N; i++) {
        if (life[i] <= 0) continue
        life[i] -= dt
        vel[i * 3 + 1] -= 5.5 * dt // 重力
        pos[i * 3] += vel[i * 3] * dt
        pos[i * 3 + 1] += vel[i * 3 + 1] * dt
        pos[i * 3 + 2] += vel[i * 3 + 2] * dt
        if (life[i] <= 0) pos[i * 3 + 1] = 9999
      }
      geo.attributes.position.needsUpdate = true
      bodyObj.getWorldScale(ws)
      mat.size = 0.13 * ws.x // 粒の大きさはスタンプの大きさに合わせる
    },
    alive: () => life.some((l) => l > 0),
    clear() {
      life.fill(0)
      pos.fill(9999)
      geo.attributes.position.needsUpdate = true
      acc = 0
    },
  }
}
