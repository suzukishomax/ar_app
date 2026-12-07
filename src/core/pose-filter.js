// カメラ姿勢の手ブレ（SLAM 推定ノイズ）を抑えるフィルタ
//
// SLAM が出すカメラ位置・向きには mm / 0.1° 単位の細かいノイズが乗るため、
// そのまま描くと端末を止めていても 3D オブジェクトが小刻みに震える。
// One Euro Filter（Casiez et al. 2012）で
//   - ゆっくり／静止しているとき … 強く平滑化して震えを消す
//   - 速く動かしているとき       … 平滑化を弱めて遅れ（ズレ）を出さない
// を自動で切り替える。

import * as THREE from 'three'

const TAU = Math.PI * 2
const alpha = (cutoff, dt) => {
  const tau = 1 / (TAU * cutoff)
  return 1 / (1 + tau / dt)
}

/**
 * @param {object} [o]
 * @param {number} [o.posMinCutoff=0.4]  静止時の位置のカットオフ周波数（Hz）。小さいほど滑らか
 * @param {number} [o.posBeta=12]        移動速度（m/s）に応じてカットオフを上げる係数
 * @param {number} [o.rotMinCutoff=0.4]  静止時の回転のカットオフ周波数（Hz）
 * @param {number} [o.rotBeta=4]         角速度（rad/s）に応じてカットオフを上げる係数
 * @param {number} [o.dCutoff=1.0]       速度推定のカットオフ周波数（Hz）
 */
export function createPoseFilter(o = {}) {
  const {posMinCutoff = 0.4, posBeta = 12, rotMinCutoff = 0.4, rotBeta = 4, dCutoff = 1.0} = o

  const pos = new THREE.Vector3()
  const rot = new THREE.Quaternion()
  const prevRawPos = new THREE.Vector3()
  const prevRawRot = new THREE.Quaternion()
  let posSpeed = 0
  let rotSpeed = 0
  let ready = false

  return {
    /**
     * 生の姿勢を入れて、平滑化した姿勢を out に書き込む
     * @param {{x,y,z}} rawPos
     * @param {{x,y,z,w}} rawRot
     * @param {number} dt 秒
     */
    apply(rawPos, rawRot, dt, outPos, outRot) {
      if (!ready || dt <= 0 || dt > 0.5) {
        // 初回・長い中断のあとはそのまま採用
        pos.set(rawPos.x, rawPos.y, rawPos.z)
        rot.set(rawRot.x, rawRot.y, rawRot.z, rawRot.w)
        prevRawPos.copy(pos)
        prevRawRot.copy(rot)
        ready = true
      } else {
        const rp = _v.set(rawPos.x, rawPos.y, rawPos.z)
        const rq = _q.set(rawRot.x, rawRot.y, rawRot.z, rawRot.w)

        // 速度（ノイズに反応しすぎないよう、速度自体も平滑化）
        const ad = alpha(dCutoff, dt)
        posSpeed += ad * (rp.distanceTo(prevRawPos) / dt - posSpeed)
        rotSpeed += ad * (rq.angleTo(prevRawRot) / dt - rotSpeed)
        prevRawPos.copy(rp)
        prevRawRot.copy(rq)

        pos.lerp(rp, alpha(posMinCutoff + posBeta * posSpeed, dt))
        rot.slerp(rq, alpha(rotMinCutoff + rotBeta * rotSpeed, dt))
      }
      outPos.copy(pos)
      outRot.copy(rot)
    },
    reset() {
      ready = false
    },
  }
}

const _v = new THREE.Vector3()
const _q = new THREE.Quaternion()
