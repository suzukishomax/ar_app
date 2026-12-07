// ログインなしの簡易ID。端末（ブラウザ）ごとにランダムな uid を localStorage に保存する。
// 自分の発言かどうか（左右どちらに出すか）はこの uid で判定する。

const KEY = 'archat:identity'

export function getIdentity() {
  try {
    const saved = JSON.parse(localStorage.getItem(KEY))
    if (saved?.uid && saved?.name) return saved
  } catch {
    // 壊れていたら作り直す
  }
  const me = {
    uid: crypto.randomUUID?.() ?? `u${Date.now()}${Math.random().toString(36).slice(2)}`,
    name: `ゲスト${Math.floor(Math.random() * 900 + 100)}`,
  }
  localStorage.setItem(KEY, JSON.stringify(me))
  return me
}

export function saveName(me, name) {
  me.name = name.trim().slice(0, 20) || me.name
  localStorage.setItem(KEY, JSON.stringify(me))
  return me
}

/** URL の ?room=xxx（Firebase のキーに使える文字だけ） */
export function getRoomName() {
  const raw = new URLSearchParams(location.search).get('room') || 'lobby'
  return raw.replace(/[^A-Za-z0-9_-]/g, '').slice(0, 32) || 'lobby'
}
