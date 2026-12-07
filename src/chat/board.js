// AR 空間に固定するチャットボード
//
//   root    … ワールドに固定される基準（place() でカメラの前に置く）
//   └ tilt  … テーマごとの傾き（シンプル = 正面の縦板 / 近未来 = 右奥へ倒した板）
//      ├ decor    … 背景の装飾
//      └ content  … メッセージ群。position.y = -scroll でスクロールする
//
// ボード座標: y = 0 が最新メッセージの下端。古いものほど上（y が大きい）へ積む。
// scroll > 0 で古いメッセージ側を見ている状態（LINE で上にさかのぼった状態）。

import * as THREE from 'three'
import {createMessageView} from './message-view.js'

const KEEP = 80 // 3D 化して保持する最大件数（古いものから破棄）

export function createBoard({scene, camera, uid}) {
  const root = new THREE.Group()
  const tilt = new THREE.Group()
  tilt.rotation.order = 'YXZ'
  const content = new THREE.Group()
  root.add(tilt)
  tilt.add(content)
  scene.add(root)

  let theme = null
  let decor = null
  const messages = [] // 受信したメッセージ（古い → 新しい）
  let views = [] // 3D 化済み（messages と同じ順）
  let gen = 0 // テーマ切替で古いビルドを捨てるための世代番号
  let chain = Promise.resolve()

  let scroll = 0
  let velocity = 0
  let dragging = false
  let maxScroll = 0
  let snapTo = null
  const toPlay = new Set() // 3D 化できたら再生するスタンプのメッセージ ID
  const raycaster = new THREE.Raycaster()

  function setTheme(next) {
    theme = next
    gen++
    chain = Promise.resolve()
    views.forEach((v) => v.dispose())
    views = []
    decor?.dispose()
    decor = theme.createDecor?.({board: theme.board}) ?? null
    if (decor) tilt.add(decor.object)

    const {tilt: tl, offset} = theme.board
    tilt.rotation.set(tl.x, tl.y, 0)
    tilt.position.set(offset.x, offset.y, offset.z)
    scroll = velocity = 0
    snapTo = null
    maxScroll = 0
    messages.forEach(queueBuild)
  }

  /** カメラの正面（水平方向）にボードを置き直す */
  function place() {
    const dir = new THREE.Vector3()
    camera.getWorldDirection(dir)
    dir.y = 0
    if (dir.lengthSq() < 1e-4) dir.set(0, 0, -1)
    dir.normalize()
    root.position.copy(camera.position).addScaledVector(dir, theme.board.distance)
    root.position.y = camera.position.y + theme.board.baseY
    root.rotation.set(0, Math.atan2(-dir.x, -dir.z), 0) // +z（表面）をカメラへ向ける
  }

  /** @param {{animate?: boolean}} [opts] animate = スタンプならアニメーションを再生する */
  function add(msg, {animate = false} = {}) {
    if (!msg?.id || messages.some((m) => m.id === msg.id)) return
    if (animate && msg.stamp) toPlay.add(msg.id)
    messages.push(msg)
    if (messages.length > KEEP) messages.splice(0, messages.length - KEEP)
    queueBuild(msg)
  }

  // フォント読み込みが非同期なので、順番が崩れないよう 1 件ずつ直列に作る
  function queueBuild(msg) {
    const g = gen
    chain = chain
      .then(async () => {
        if (g !== gen) return
        const view = await createMessageView(msg, {mine: msg.uid === uid, theme})
        if (g !== gen) return view.dispose()
        insertView(view)
      })
      .catch((e) => console.error('[chat] build failed', e))
  }

  function insertView(view) {
    const wasAtBottom = scroll < 0.02 && !dragging
    views.push(view)
    content.add(view.group)
    while (views.length > KEEP) views.shift().dispose()
    layout()
    view.y = view.targetY
    view.setOpacity(0)
    if (view.stamp && toPlay.delete(view.id)) view.stamp.play()

    if (view.mine) {
      snapTo = 0 // 自分の発言は必ず最新位置へ
    } else if (!wasAtBottom) {
      scroll += view.height + theme.board.gap // 過去ログを読んでいる間は表示位置を保つ
    }
  }

  function layout() {
    const {width, margin, gap, windowH, scrollToNearest} = theme.board
    let y = 0
    for (let i = views.length - 1; i >= 0; i--) {
      const v = views[i]
      v.targetY = y
      if (v.y === null) v.y = y
      v.group.position.x = v.mine ? width / 2 - margin : -width / 2 + margin
      y += v.height + gap
    }
    maxScroll = scrollToNearest
      ? views[0]?.targetY ?? 0 // 一番古いメッセージが一番手前（y = 0）に来るまで
      : Math.max(0, y - gap - windowH)
  }

  // ---- ドラッグでスクロール（指の動きにボードが追従） ----
  function dragStart() {
    dragging = true
    velocity = 0
    snapTo = null
  }
  function dragMove(dyPx) {
    let d = dyPx * theme.board.scrollPerPx
    if (scroll < 0 || scroll > maxScroll) d *= 0.35 // 端ではゴムのように重くする
    scroll += d
  }
  function dragEnd(vyPxPerSec) {
    dragging = false
    velocity = THREE.MathUtils.clamp(vyPxPerSec * theme.board.scrollPerPx, -4, 4)
  }

  function update(dt) {
    if (!theme) return
    dt = Math.min(dt, 0.1)

    if (!dragging) {
      if (snapTo !== null) {
        scroll += (snapTo - scroll) * (1 - Math.exp(-10 * dt))
        velocity = 0
        if (Math.abs(snapTo - scroll) < 0.001) {
          scroll = snapTo
          snapTo = null
        }
      } else {
        scroll += velocity * dt
        velocity *= Math.exp(-4 * dt) // 慣性
        const k = 1 - Math.exp(-12 * dt) // 端を越えたらバネで戻す
        if (scroll < 0) {
          scroll += -scroll * k
          velocity *= 0.5
        } else if (scroll > maxScroll) {
          scroll += (maxScroll - scroll) * k
          velocity *= 0.5
        }
      }
    }
    content.position.y = -scroll

    const ky = 1 - Math.exp(-12 * dt)
    for (const v of views) {
      v.t += dt
      v.y += (v.targetY - v.y) * ky
      v.group.position.y = v.y
      const appear = theme.animate(v)
      const y0 = v.y - scroll
      v.stamp?.update(dt, camera)
      // 飛んでいくスタンプはボードの表示範囲外でも見せる
      v.setOpacity(v.stamp?.forceVisible ? 1 : theme.fade(y0, y0 + v.height) * appear)
    }
    decor?.update(dt, scroll)
  }

  /** 画面タップ（ndc = -1〜1 の座標）。スタンプに当たったら再生して true */
  function tap(ndc) {
    const targets = views.filter((v) => v.stamp && v.group.visible).map((v) => v.stamp.hit)
    if (!targets.length) return false
    raycaster.setFromCamera(ndc, camera)
    const hit = raycaster.intersectObjects(targets, false)[0]
    if (!hit) return false
    views.find((v) => v.stamp?.hit === hit.object).stamp.play()
    return true
  }

  function dispose() {
    gen++
    views.forEach((v) => v.dispose())
    views = []
    decor?.dispose()
    decor = null
    root.removeFromParent()
  }

  return {setTheme, place, add, update, dragStart, dragMove, dragEnd, tap, dispose}
}
