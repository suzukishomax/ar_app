// カメラ姿勢の手ブレ（SLAM 推定ノイズ）を抑えるフィルタ
//
// SLAM が出すカメラ位置には、端末を止めていても 1 フレームで 1cm 前後跳ぶようなノイズが乗る
// （模様の繰り返す壁紙など、特徴点が少ない・紛らわしい場所ほど大きい）。
// そのまま描くと、1m 先のオブジェクトが画面上で数十 px 震える。
//
// One Euro Filter（Casiez et al. 2012）をベースに、
//   - 静止しているとき … 強く平滑化して震えを消す
//   - 本当に動いているとき … 平滑化を弱めて遅れ（ズレ）を出さない
// を自動で切り替える。
//
// 「動いているか」の判定がポイント。ノイズは毎フレームあちこちへ跳ぶが平均すると 0 なので、
// 速度を「ベクトルのまま」平均してから大きさを取る（＝一方向に続く動きだけが残る）。
// さらに小さい速度は不感帯で 0 とみなす。

import * as THREE from 'three'

const TAU = Math.PI * 2
const alpha = (cutoff, dt) => 1 / (1 + 1 / (TAU * cutoff * dt))

/** 強さのプリセット（?smooth=1|2|3、既定 2） */
export const SMOOTH_PRESETS = {
  // 位置: ノイズが大きいので強めに平滑化 / 回転: IMU と融合済みで安定しているので軽めにして首振りの遅れを防ぐ
  1: {posMinCutoff: 0.3, posBeta: 10, posDeadzone: 0.06, posDCutoff: 0.6, rotMinCutoff: 4, rotBeta: 25, rotDeadzone: 0.05, rotDCutoff: 2},
  2: {posMinCutoff: 0.1, posBeta: 8, posDeadzone: 0.12, posDCutoff: 0.4, rotMinCutoff: 2, rotBeta: 20, rotDeadzone: 0.08, rotDCutoff: 2},
  3: {posMinCutoff: 0.08, posBeta: 6, posDeadzone: 0.15, posDCutoff: 0.3, rotMinCutoff: 1.2, rotBeta: 15, rotDeadzone: 0.1, rotDCutoff: 1.5},
}

/**
 * @param {object} [o]
 * @param {number} [o.posMinCutoff]  静止時の位置のカットオフ周波数（Hz）。小さいほど滑らか
 * @param {number} [o.posBeta]       移動速度（m/s）に応じてカットオフを上げる係数
 * @param {number} [o.posDeadzone]   この速度（m/s）以下は静止とみなす
 * @param {number} [o.rotMinCutoff]  静止時の回転のカットオフ周波数（Hz）
 * @param {number} [o.rotBeta]       角速度（rad/s）に応じてカットオフを上げる係数
 * @param {number} [o.rotDeadzone]   この角速度（rad/s）以下は静止とみなす
 * @param {number} [o.posDCutoff=0.4] 速度推定のカットオフ周波数（Hz）。低いほどノイズを「動き」と誤認しにくい
 * @param {number} [o.rotDCutoff=1.0] 角速度推定のカットオフ周波数（Hz）
 */
export function createPoseFilter(o = SMOOTH_PRESETS[2]) {
  const {
    posMinCutoff, posBeta, posDeadzone,
    rotMinCutoff, rotBeta, rotDeadzone,
    posDCutoff = 0.4, rotDCutoff = 1.0,
  } = {...SMOOTH_PRESETS[2], ...o}

  const pos = new THREE.Vector3()
  const rot = new THREE.Quaternion()
  const prevRawPos = new THREE.Vector3()
  const prevRawRot = new THREE.Quaternion()
  const vel = new THREE.Vector3() // 平均した速度ベクトル（m/s）
  const angVel = new THREE.Vector3() // 平均した角速度ベクトル（rad/s）
  const rp = new THREE.Vector3()
  const rq = new THREE.Quaternion()
  const dq = new THREE.Quaternion()
  const tmp = new THREE.Vector3()
  let ready = false

  return {
    /**
     * 生の姿勢を入れて、平滑化した姿勢を outPos / outRot に書き込む
     * @param {{x,y,z}} rawPos
     * @param {{x,y,z,w}} rawRot
     * @param {number} dt 秒
     */
    apply(rawPos, rawRot, dt, outPos, outRot) {
      rp.set(rawPos.x, rawPos.y, rawPos.z)
      rq.set(rawRot.x, rawRot.y, rawRot.z, rawRot.w)

      if (!ready || dt <= 0 || dt > 0.5) {
        // 初回・長い中断のあとはそのまま採用
        pos.copy(rp)
        rot.copy(rq)
        vel.set(0, 0, 0)
        angVel.set(0, 0, 0)
        ready = true
      } else {
        // 速度ベクトル
        tmp.subVectors(rp, prevRawPos).divideScalar(dt)
        vel.lerp(tmp, alpha(posDCutoff, dt))

        // 角速度ベクトル（前フレームからの回転を 軸 × 角度 にする）
        dq.copy(prevRawRot).invert().premultiply(rq)
        if (dq.w < 0) dq.set(-dq.x, -dq.y, -dq.z, -dq.w)
        const angle = 2 * Math.acos(Math.min(1, dq.w))
        const s = Math.sqrt(Math.max(0, 1 - dq.w * dq.w))
        tmp.set(dq.x, dq.y, dq.z)
        if (s > 1e-6) tmp.multiplyScalar(angle / s / dt)
        else tmp.set(0, 0, 0)
        angVel.lerp(tmp, alpha(rotDCutoff, dt))

        const posSpeed = Math.max(0, vel.length() - posDeadzone)
        const rotSpeed = Math.max(0, angVel.length() - rotDeadzone)
        pos.lerp(rp, alpha(posMinCutoff + posBeta * posSpeed, dt))
        rot.slerp(rq, alpha(rotMinCutoff + rotBeta * rotSpeed, dt))
      }
      prevRawPos.copy(rp)
      prevRawRot.copy(rq)
      outPos.copy(pos)
      outRot.copy(rot)
    },
    reset() {
      ready = false
    },
  }
}
