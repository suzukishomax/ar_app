// エントリーポイント
import './core/three-global.js' // ← 必ず最初（以降のモジュールが THREE を使う）
import {startAR} from './core/ar.js'
import {startDesktop} from './core/desktop.js'
import {createApp} from './app.js'

const canvas = document.getElementById('camerafeed')

// ?desktop を付けると PC 上でカメラなしのプレビュー（複数タブでチャットの動作確認ができる）
if (new URLSearchParams(location.search).has('desktop')) {
  startDesktop({canvas, createApp})
} else {
  startAR({canvas, createApp})
}
