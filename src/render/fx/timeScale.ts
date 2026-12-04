/**
 * 전역 연출 시간 배율.
 * 최종 배율 = 설정의 연출 속도(1x / 2x / 즉시) × 슬로우모션 배율.
 * 슬로우모션/히트스톱은 실제 시간(setTimeout) 기준으로 풀리므로 GSAP이 느려져도 반드시 복구된다.
 */
import gsap from 'gsap';
import { settings } from '../../core/settings';

let slow = 1;
let token = 0;
/** 씬 전환(resetTimeScale) 세대. 바뀌면 이전 씬의 대기 중인 슬로우모션은 영원히 풀리지 않는다(연출 코루틴 정지). */
let epoch = 0;

export function baseSpeed(): number {
  const s = settings.animSpeed;
  return s === 0 ? 40 : s;
}

export function applyTimeScale(): void {
  gsap.globalTimeline.timeScale(baseSpeed() * slow);
}

/** Pixi 티커 기반 효과(파티클, 셰이더 시간)에 곱할 배율 */
export function fxTimeScale(): number {
  return slow;
}

/**
 * 슬로우모션: factor 배율로 holdMs(실제 시간) 동안 유지한 뒤 recoverMs 동안 1로 복귀.
 * '즉시' 연출 모드에서는 아무것도 하지 않는다.
 */
export function slowMo(factor: number, holdMs: number, recoverMs = 0): Promise<void> {
  if (settings.animSpeed === 0) return Promise.resolve();
  const my = ++token;
  const myEpoch = epoch;
  slow = factor;
  applyTimeScale();
  return new Promise((resolve) => {
    window.setTimeout(() => {
      if (myEpoch !== epoch) return;
      if (my !== token) return resolve();
      if (recoverMs <= 0) {
        slow = 1;
        applyTimeScale();
        return resolve();
      }
      const start = performance.now();
      const from = slow;
      const step = () => {
        if (myEpoch !== epoch) return;
        if (my !== token) return resolve();
        const k = Math.min(1, (performance.now() - start) / recoverMs);
        slow = from + (1 - from) * (k * k * (3 - 2 * k));
        applyTimeScale();
        if (k < 1) requestAnimationFrame(step);
        else resolve();
      };
      requestAnimationFrame(step);
    }, holdMs / (settings.animSpeed === 2 ? 2 : 1));
  });
}

/** 히트스톱: 충돌 순간 아주 짧게 거의 정지 */
export function hitStop(ms = 100): Promise<void> {
  return slowMo(0.03, ms, 0);
}

/** 진행 중인 슬로우모션을 즉시 해제 (씬 전환 등) */
export function resetTimeScale(): void {
  token++;
  epoch++;
  slow = 1;
  applyTimeScale();
}
