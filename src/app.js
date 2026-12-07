// ===== 体験: AR チャットルーム =====
// 1 つのルームで複数人がリアルタイムにコメントし合う。
// チャット群は AR 空間に固定された 1 枚の板で、相手は左・自分は右。ドラッグで上下にスクロール。
//
// createApp(ctx) は AR の準備ができたら一度だけ呼ばれる。
//   ctx = {scene, camera, renderer, canvas, recenter}
// 戻り値の update(dt) は毎フレーム呼ばれる。

import {createBoard} from './chat/board.js'
import {createArtBoard} from './chat/art-board.js'
import {THEMES} from './chat/themes.js'
import {FONTS, cssFamily} from './chat/fonts.js'
import {getIdentity, saveName, getRoomName} from './chat/identity.js'
import {connectRoom} from './chat/store.js'
import {STAMPS, isStamp} from './chat/stamps.js'

const $ = (id) => document.getElementById(id)
const DESIGNS = ['simple', 'future', 'art']

export function createApp({scene, camera, canvas}) {
  const me = getIdentity()
  const room = getRoomName()
  const params = new URLSearchParams(location.search)
  // デザイン: ?design=simple|future|art > 前回の選択 > シンプル
  let design = [params.get('design'), localStorage.getItem('archat:design')].find((d) => DESIGNS.includes(d)) || 'simple'
  let font = FONTS.some((f) => f.id === localStorage.getItem('archat:font')) ? localStorage.getItem('archat:font') : FONTS[0].id

  // デザインごとにボードを作り直し、受信済みメッセージを流し込む
  const received = []
  let board = null
  const mountBoard = () => {
    board?.dispose()
    board = design === 'art'
      ? createArtBoard({scene, camera, uid: me.uid})
      : createBoard({scene, camera, uid: me.uid})
    board.setTheme(THEMES[design])
    board.place()
    received.forEach((m) => board.add(m)) // 作り直しのときはスタンプを再生しない
  }
  mountBoard()
  document.body.dataset.design = design

  // ---- 上部バー ----
  $('room-btn').textContent = `# ${room}`
  $('room-btn').addEventListener('click', () => {
    const next = prompt('ルーム名（英数字・-・_）', room)
    if (next && next !== room) {
      const url = new URL(location.href)
      url.searchParams.set('room', next)
      location.href = url.toString()
    }
  })

  const designBtns = document.querySelectorAll('#design-seg button')
  const syncDesign = () => designBtns.forEach((b) => b.classList.toggle('active', b.dataset.design === design))
  designBtns.forEach((b) => b.addEventListener('click', () => {
    if (b.dataset.design === design) return
    design = b.dataset.design
    localStorage.setItem('archat:design', design)
    document.body.dataset.design = design
    syncDesign()
    mountBoard()
  }))
  syncDesign()

  $('btn-recenter').addEventListener('click', () => board.place())

  // ---- フォント選択 ----
  const fontBar = $('font-bar')
  FONTS.forEach((f) => {
    const b = document.createElement('button')
    b.type = 'button'
    b.textContent = f.label
    b.style.fontFamily = cssFamily(f.id)
    b.style.fontWeight = f.weight
    b.addEventListener('click', () => {
      font = f.id
      localStorage.setItem('archat:font', font)
      syncFont()
    })
    b.dataset.font = f.id
    fontBar.appendChild(b)
  })
  const input = $('chat-text')
  const syncFont = () => {
    fontBar.querySelectorAll('button').forEach((b) => b.classList.toggle('active', b.dataset.font === font))
    input.style.fontFamily = cssFamily(font)
  }
  syncFont()

  // ---- 名前 ----
  const nameBtn = $('name-btn')
  nameBtn.textContent = me.name
  nameBtn.addEventListener('click', () => {
    const next = prompt('表示名（20文字まで）', me.name)
    if (next) nameBtn.textContent = saveName(me, next).name
  })

  // ---- 接続 & 送信 ----
  const status = $('status')
  const STATUS_LABEL = {connecting: '接続中…', online: 'オンライン', offline: 'オフライン', local: 'ローカル（DB未設定）'}
  let conn = null
  connectRoom(room, {
    onMessage: (m) => {
      if (received.some((r) => r.id === m.id)) return
      received.push(m)
      if (received.length > 100) received.shift()
      // 届いたばかりのスタンプはアニメーションする（過去ログ読み込みでは静止画）
      const fresh = typeof m.ts === 'number' && Math.abs(Date.now() - m.ts) < 15000
      board.add(m, {animate: fresh && isStamp(m.stamp)})
      $('hint').style.opacity = '0'
    },
    onStatus: (s) => {
      status.dataset.state = s
      status.title = STATUS_LABEL[s]
    },
  }).then((c) => (conn = c))

  // ?demo … 見た目確認用のサンプル会話を表示する（DB には保存しない）
  if (params.has('demo')) {
    const now = Date.now()
    const demo = [
      ['a', 'ミナト', 'ねえ、ここに文字浮いてるの見える？', 'maru'],
      [me.uid, me.name, '見える見える！', 'gothic'],
      ['b', 'Rei', 'Hello from the other side 👋', 'dela'],
      ['a', 'ミナト', '筆文字もいける', 'fude'],
      [me.uid, me.name, '我が右手に宿りし漆黒の炎よ…', 'mincho'],
      ['b', 'Rei', 'ドット絵フォントで\n改行もできる', 'dot'],
      ['a', 'ミナト', ':cry', 'gothic'],
      [me.uid, me.name, 'フォントいろいろ選べるのいいね', 'pop'],
      ['b', 'Rei', ':smile', 'gothic'],
      [me.uid, me.name, ':bang', 'gothic'],
    ]
    demo.forEach(([uid, name, text, f], i) => {
      const stamp = text.startsWith(':') ? text.slice(1) : undefined
      const m = {id: `demo-${i}`, uid, name, font: f, ts: now - (demo.length - i) * 60000}
      if (stamp) m.stamp = stamp
      else m.text = text
      received.push(m)
      board.add(m)
    })
  }

  // ---- スタンプ ----
  const stampBar = $('stamp-bar')
  STAMPS.forEach((st) => {
    const b = document.createElement('button')
    b.type = 'button'
    b.textContent = st.label
    b.title = st.id
    b.addEventListener('click', async () => {
      stampBar.hidden = true
      if (!conn) return
      try {
        await conn.send({uid: me.uid, name: me.name, font, stamp: st.id})
      } catch (err) {
        console.error(err)
        alert('スタンプを送信できませんでした（Firebase のルールが古い可能性があります）')
      }
    })
    stampBar.appendChild(b)
  })
  $('btn-stamp').addEventListener('click', () => {
    stampBar.hidden = !stampBar.hidden
  })

  $('chat-form').addEventListener('submit', async (e) => {
    e.preventDefault()
    const text = input.value.trim().slice(0, 200)
    if (!text || !conn) return
    input.value = ''
    try {
      await conn.send({uid: me.uid, name: me.name, text, font})
    } catch (err) {
      console.error(err)
      input.value = text
      alert('送信できませんでした')
    }
  })

  // ---- ドラッグでスクロール ----
  let active = null // {id, y, lastT, vy}
  canvas.addEventListener('pointerdown', (e) => {
    if (active) return
    input.blur()
    active = {id: e.pointerId, y: e.clientY, lastT: e.timeStamp, vy: 0, x0: e.clientX, y0: e.clientY, t0: e.timeStamp}
    board.dragStart()
  })
  window.addEventListener('pointermove', (e) => {
    if (!active || e.pointerId !== active.id) return
    const dy = e.clientY - active.y
    const dt = Math.max(1, e.timeStamp - active.lastT) / 1000
    active.vy = active.vy * 0.6 + (dy / dt) * 0.4
    active.y = e.clientY
    active.lastT = e.timeStamp
    board.dragMove(dy)
  })
  const end = (e) => {
    if (!active || e.pointerId !== active.id) return
    const idle = e.timeStamp - active.lastT > 80 // 止めてから離したら慣性なし
    board.dragEnd(idle ? 0 : active.vy)
    // ほとんど動かさずに離した = タップ → スタンプに当たれば再生
    const moved = Math.hypot(e.clientX - active.x0, e.clientY - active.y0)
    if (moved < 10 && e.timeStamp - active.t0 < 400) {
      const r = canvas.getBoundingClientRect()
      board.tap({x: ((e.clientX - r.left) / r.width) * 2 - 1, y: -((e.clientY - r.top) / r.height) * 2 + 1})
    }
    active = null
  }
  window.addEventListener('pointerup', end)
  window.addEventListener('pointercancel', end)

  // iOS でキーボードが出たとき入力欄が隠れないようにする
  const vv = window.visualViewport
  if (vv) {
    const ui = $('ui')
    const onResize = () => {
      const covered = Math.max(0, window.innerHeight - vv.height - vv.offsetTop)
      ui.style.transform = covered ? `translateY(${-covered}px)` : ''
    }
    vv.addEventListener('resize', onResize)
    vv.addEventListener('scroll', onResize)
  }

  return {
    update(dt) {
      board.update(dt)
    },
  }
}
