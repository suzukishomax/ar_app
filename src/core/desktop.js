// PC ブラウザ用のプレビュー（?desktop を付けて開く）
// カメラ・SLAM なしで、同じ createApp を普通の three.js シーンで動かす。
// 立体感が分かるよう、カメラはゆっくり左右に揺れる。矢印キーで見回せる。

import * as THREE from 'three'

export function startDesktop({canvas, createApp}) {
  const renderer = new THREE.WebGLRenderer({canvas, antialias: true})
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2))
  const scene = new THREE.Scene()
  scene.background = new THREE.Color('#1b2029')
  scene.add(new THREE.GridHelper(10, 40, '#3a4250', '#2a303a'))
  // AR 側（ar.js）と同じライト（立体スタンプの陰影用）
  scene.add(new THREE.AmbientLight(0xffffff, 1.2))
  const sun = new THREE.DirectionalLight(0xffffff, 1.5)
  sun.position.set(1, 4, 2)
  scene.add(sun)

  const camera = new THREE.PerspectiveCamera(60, 1, 0.01, 100)
  camera.position.set(0, 1.5, 0)
  camera.rotation.order = 'YXZ'

  const resize = () => {
    renderer.setSize(window.innerWidth, window.innerHeight, false)
    camera.aspect = window.innerWidth / window.innerHeight
    camera.updateProjectionMatrix()
  }
  window.addEventListener('resize', resize)
  resize()

  let yaw = 0
  let pitch = 0
  window.addEventListener('keydown', (e) => {
    if (document.activeElement?.tagName === 'INPUT') return
    if (e.key === 'ArrowLeft') yaw += 0.05
    if (e.key === 'ArrowRight') yaw -= 0.05
    if (e.key === 'ArrowUp') pitch += 0.05
    if (e.key === 'ArrowDown') pitch -= 0.05
  })

  const app = createApp({scene, camera, renderer, canvas, recenter: () => {}})
  let last = performance.now()
  let time = 0
  renderer.setAnimationLoop((now) => {
    const dt = (now - last) / 1000
    last = now
    time += dt
    // 左右に動きながら正面（約 0.9m 先）を見続ける
    camera.position.x = Math.sin(time * 0.4) * 0.2
    camera.rotation.set(pitch, yaw + Math.atan2(camera.position.x, 0.9), 0)
    app?.update?.(dt)
    renderer.render(scene, camera)
  })
}
