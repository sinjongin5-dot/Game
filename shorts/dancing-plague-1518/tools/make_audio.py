#!/usr/bin/env python3
"""30초 쇼츠용 배경음악/효과음을 전부 합성해서 WAV로 저장한다 (외부 음원 없음).
사용법: python3 tools/make_audio.py out.wav
120 BPM(한 박 0.5초). 영상의 컷/자막 타이밍과 맞춰져 있다.
"""
import sys, wave
import numpy as np

SR = 44100
DUR = 30.0
N = int(SR * DUR)
rng = np.random.default_rng(1518)
dry = np.zeros((2, N))   # 리버브 없이 나가는 소리
wet = np.zeros((2, N))   # 리버브로 보내는 소리


def put(sig, t, gain=1.0, pan=0.0, send=0.2):
    i = int(t * SR)
    if i >= N:
        return
    sig = sig[: N - i] * gain
    l, r = np.cos((pan + 1) * np.pi / 4), np.sin((pan + 1) * np.pi / 4)
    dry[0, i:i + len(sig)] += sig * l
    dry[1, i:i + len(sig)] += sig * r
    wet[0, i:i + len(sig)] += sig * l * send
    wet[1, i:i + len(sig)] += sig * r * send


def tt(d):
    return np.arange(int(d * SR)) / SR


def midi(m):
    return 440.0 * 2 ** ((m - 69) / 12)


def band_noise(d, lo, hi):
    n = int(d * SR)
    spec = np.fft.rfft(rng.standard_normal(n))
    f = np.fft.rfftfreq(n, 1 / SR)
    spec[(f < lo) | (f > hi)] = 0
    x = np.fft.irfft(spec, n)
    return x / (np.max(np.abs(x)) + 1e-9)


def kick(d=0.4, f0=130, f1=42, punch=1.0):
    t = tt(d)
    f = f1 + (f0 - f1) * np.exp(-t * 28)
    x = np.sin(2 * np.pi * np.cumsum(f) / SR) * np.exp(-t * 9)
    return x + punch * 0.25 * band_noise(d, 800, 5000) * np.exp(-t * 90)


def frame_drum(d=0.5):
    t = tt(d)
    x = np.sin(2 * np.pi * (95 * t + 30 * (1 - np.exp(-t * 30)) / 30)) * np.exp(-t * 8)
    return x + 0.5 * np.sin(2 * np.pi * 190 * t) * np.exp(-t * 14) + 0.3 * band_noise(d, 300, 2500) * np.exp(-t * 50)


def tamb(d=0.12, bright=1.0):
    t = tt(d)
    return band_noise(d, 5500, 15000) * np.exp(-t * 38 / bright)


def clap(d=0.25):
    t = tt(d)
    env = sum(np.exp(-np.maximum(t - o, 0) * 55) * (t >= o) for o in (0, 0.011, 0.023)) / 2.2
    return band_noise(d, 900, 3800) * env


def wood(d=0.12, f=1150):
    t = tt(d)
    return (np.sin(2 * np.pi * f * t) + 0.5 * np.sin(2 * np.pi * f * 2.4 * t)) * np.exp(-t * 60)


def boom(d=2.4):
    t = tt(d)
    f = 34 + 50 * np.exp(-t * 6)
    x = np.sin(2 * np.pi * np.cumsum(f) / SR) * np.exp(-t * 2.2)
    return x + 0.6 * band_noise(d, 40, 500) * np.exp(-t * 7) + 0.25 * band_noise(d, 1500, 9000) * np.exp(-t * 16)


def pluck(freq, d=0.9, bright=0.5):
    """Karplus-Strong 류트/하프 느낌"""
    n = int(d * SR)
    p = max(2, int(round(SR / freq)))
    buf = rng.uniform(-1, 1, p)
    buf = np.convolve(buf, np.ones(3) / 3, mode='same') * (1 - bright) + buf * bright
    out = np.empty(n)
    prev = 0.0
    for i in range(n):
        j = i % p
        v = buf[j]
        out[i] = v
        buf[j] = 0.996 * 0.5 * (v + prev)
        prev = v
    return out * np.exp(-tt(d)[:n] * 1.5)


def pipe(freq, d, vib=5.5, nasal=1.0):
    """숌/백파이프 느낌의 리드 악기"""
    t = tt(d)
    ph = 2 * np.pi * freq * t + 0.12 * np.sin(2 * np.pi * vib * t) * np.minimum(t * 4, 1)
    x = sum(np.sin(k * ph) * a for k, a in ((1, 1), (2, .55 * nasal), (3, .7), (4, .3 * nasal), (5, .42), (6, .16), (7, .22), (9, .1)))
    env = np.minimum(t / 0.025, 1) * np.minimum((d - t) / 0.04, 1)
    return x / 3.0 * np.clip(env, 0, 1)


def drone(freq, d, det=0.35):
    t = tt(d)
    x = np.zeros_like(t)
    for f in (freq, freq * 1.5, freq * 2):
        for dt in (-det, 0, det):
            ph = 2 * np.pi * (f + dt) * t
            x += sum(np.sin(k * ph) / k for k in range(1, 9))
    return x / 14


def bell(freq, d=5.0):
    t = tt(d)
    parts = ((0.5, 1.0, 0.5), (1.0, 0.9, 0.8), (1.19, 0.55, 1.0), (1.5, 0.35, 1.3), (2.0, 0.5, 1.5), (2.51, 0.28, 2.2), (3.01, 0.2, 3.0), (4.1, 0.12, 4.0))
    x = sum(a * np.sin(2 * np.pi * freq * r * t) * np.exp(-t * dec) for r, a, dec in parts)
    return x * np.minimum(t / 0.004, 1) / 2.5


def riser(d):
    t = tt(d)
    u = t / d
    f = 180 * (2 ** (u * 3.3))
    x = np.sin(2 * np.pi * np.cumsum(f) / SR) * 0.5 + band_noise(d, 2000, 12000) * 0.7 * u
    return x * u ** 2


def heart(d=0.5):
    t = tt(d)
    def thump(t0, f):
        tx = np.maximum(t - t0, 0)
        return np.sin(2 * np.pi * f * tx) * np.exp(-tx * 22) * (t >= t0)
    return thump(0, 58) + 0.7 * thump(0.16, 48)


# ---------------------------------------------------------------- 멜로디 (D 도리안)
D4, E4, F4, G4, A4, B4, C5, D5, E5, F5 = 62, 64, 65, 67, 69, 71, 72, 74, 76, 77
PH_A = [D4, None, F4, A4, G4, F4, E4, D4, F4, None, A4, C5, D5, C5, A4, None]
PH_B = [D5, None, C5, A4, B4, A4, G4, F4, E4, G4, F4, E4, D4, None, D4, None]
PH_C = [D5, F5, E5, D5, C5, D5, A4, None, D5, F5, E5, D5, C5, A4, D5, None]


def play_phrase(notes, t0, inst, gain, step=0.25, octave=0, pan=0.0, send=0.25, **kw):
    i = 0
    while i < len(notes):
        m = notes[i]
        if m is None:
            i += 1
            continue
        hold = 1
        while i + hold < len(notes) and notes[i + hold] is None:
            hold += 1
        f = midi(m + 12 * octave)
        if inst == 'pluck':
            put(pluck(f, 0.9), t0 + i * step, gain, pan, send)
        else:
            put(pipe(f, step * hold * 0.94, **kw), t0 + i * step, gain, pan, send)
        i += hold


# ---------------------------------------------------------------- 편곡
# 0-3  HOOK: 자막 슬램에 맞춘 타격음
put(boom(), 0.0, 1.0, 0, 0.35)
put(kick(), 0.0, 1.0)
put(bell(midi(50), 3.0), 0.0, 0.35, 0, 0.5)
for t0, gk in ((0.5, .95), (1.0, 1.1)):
    put(kick(), t0, gk); put(clap(), t0, .7, 0, .3)
put(boom(1.6), 1.0, .6, 0, .3)
put(frame_drum(), 1.5, .6)
put(clap(), 2.0, .95, 0, .35); put(kick(), 2.0, 1.0); put(wood(.15, 900), 2.0, .5)
for k in range(8):                                   # 탬버린 롤
    put(tamb(.07), 2.5 + k * 0.0625, .12 + .05 * k, (k % 2) * .6 - .3)

# 3-7  한 여인: 류트 솔로
put(boom(1.8), 3.0, .5, 0, .3)
play_phrase(PH_A, 3.0, 'pluck', .85, pan=-.15, send=.35)
play_phrase(PH_B, 5.0, 'pluck', .85, pan=-.15, send=.35)
for k in range(8):
    put(tamb(.1), 3.25 + k * 0.5, .16, .4)   # 약박 탬버린
put(drone(midi(38), 4.2) * np.minimum(tt(4.2) / 3.0, 1), 3.0, .10, 0, .3)

# 7-11 멈추지 않는다: 북 + 날짜 넘어가는 소리
put(boom(1.8), 7.0, .6, 0, .3)
play_phrase(PH_A, 7.0, 'pluck', .7, pan=-.15, send=.3)
play_phrase(PH_B, 9.0, 'pluck', .7, pan=-.15, send=.3)
put(drone(midi(38), 4.0), 7.0, .16, 0, .3)
for k in range(8):
    put(frame_drum(), 7.0 + k * 0.5, .55 + .03 * k)
    put(tamb(.1), 7.25 + k * 0.5, .14, .4)
for k in range(6):                                   # 1일째 ... 6일째
    put(wood(.14, 1000 + k * 110), 7.5 + k * 0.5, .5 + k * .05, .2, .3)
    put(clap(.2), 7.5 + k * 0.5, .25 + k * .06, -.2, .3)

# 11-15 전염: 풀 밴드
put(boom(1.8), 11.0, .7, 0, .3)
put(drone(midi(38), 4.0), 11.0, .2, 0, .3)
play_phrase(PH_A, 11.0, 'pluck', .42, pan=-.3)
play_phrase(PH_C, 13.0, 'pluck', .42, pan=-.3)
play_phrase(PH_A, 11.0, 'pipe', .26, pan=.25, send=.3)
play_phrase(PH_C, 13.0, 'pipe', .30, pan=.25, send=.3)
for k in range(8):
    put(kick(), 11.0 + k * 0.5, .8)
    if k % 2 == 1:
        put(clap(), 11.0 + k * 0.5, .5, 0, .3)
for k in range(16):
    put(tamb(.09), 11.0 + k * 0.25, .16 if k % 2 else .1, .45)
put(riser(1.0), 13.0, .35, 0, .3)                     # 34 -> 400
put(boom(2.0), 14.0, 1.0, 0, .35); put(clap(), 14.0, .9, 0, .35)

# 15-17 의사: 음악이 빠지고 엉뚱한 분위기
put(drone(midi(38), 2.0, .2), 15.0, .12, 0, .3)
for k, m in enumerate((D4, F4, D4, G4)):
    put(pluck(midi(m - 12), .6), 15.0 + k * 0.25, .5, -.2, .3)
put(wood(.12, 700), 15.5, .4); put(wood(.12, 930), 15.75, .4)
put(boom(1.6), 16.0, 1.0, 0, .35); put(clap(), 16.0, 1.0, 0, .35); put(kick(), 16.0, 1.0)   # 처방 도장
for k in range(8):
    put(tamb(.07), 16.5 + k * 0.0625, .1 + .05 * k, (k % 2) * .6 - .3)

# 17-19 무대와 악사: 가장 신나는 구간
put(drone(midi(38), 2.0), 17.0, .22, 0, .3)
play_phrase(PH_C, 17.0, 'pipe', .38, pan=.2, send=.3)
play_phrase(PH_C, 17.0, 'pluck', .42, pan=-.3, octave=0)
for k in range(4):
    put(kick(), 17.0 + k * 0.5, .9)
    put(clap(), 17.0 + k * 0.5 + 0.25, .35, 0, .3)
    put(clap(), 17.0 + k * 0.5, .3 if k % 2 == 0 else .6, 0, .3)
for k in range(16):
    put(tamb(.07), 17.0 + k * 0.125, .17 if k % 2 == 0 else .09, .45)
# 19 최악의 처방: 올스톱
put(boom(2.2), 19.0, 1.1, 0, .4); put(clap(), 19.0, 1.0, 0, .4); put(kick(), 19.0, 1.1)
put(bell(midi(38), 2.5), 19.0, .4, 0, .5)
for k in range(8):
    put(frame_drum(.3), 19.5 + k * 0.0625, .2 + .08 * k)

# 20-25 죽음: 어둡고 조여오는 구간
put(boom(2.4), 20.0, 1.0, 0, .35)
dr = drone(midi(26), 4.6, .6) + 0.6 * drone(midi(32), 4.6, .8)     # D + 증4도
put(dr * np.linspace(.6, 1.2, len(dr)), 20.0, .2, 0, .3)
play_phrase(PH_A, 20.0, 'pipe', .22, step=0.25, octave=-1, pan=.1, send=.4, vib=7.5, nasal=1.6)
play_phrase(PH_B, 22.0, 'pipe', .24, step=0.25, octave=-1, pan=.1, send=.4, vib=8.5, nasal=1.6)
for k in range(9):
    put(heart(), 20.0 + k * 0.5, .9 + k * .04)
    put(kick(.3, 100, 38, .4), 20.0 + k * 0.5, .5)
for k in range(18):
    put(tamb(.06), 20.0 + k * 0.25, .05 + k * .008, .45)
put(boom(2.2), 22.0, 1.1, 0, .4); put(clap(), 22.0, .9, 0, .4)     # 15명
put(riser(2.5), 22.0, .5, 0, .3)
bt = tt(0.5)                                                        # 심전도 멈춤
put(np.sin(2 * np.pi * 988 * bt) * np.minimum(bt / .01, 1) * np.minimum((.5 - bt) / .03, 1), 24.5, .22, 0, .15)

# 25-30 정적: 종소리와 바람
wind = band_noise(5.0, 150, 900) * (0.6 + 0.4 * np.sin(2 * np.pi * 0.3 * tt(5.0)))
put(wind * np.minimum(tt(5.0) / .8, 1) * np.minimum((5.0 - tt(5.0)) / 1.0, 1), 25.0, .07, 0, .3)
put(drone(midi(26), 5.0, .3) * np.minimum(tt(5.0) / 1.5, 1) * np.minimum((5.0 - tt(5.0)) / 1.2, 1), 25.0, .13, 0, .3)
put(bell(midi(50), 4.5), 25.25, .85, 0, .6)
put(bell(midi(45), 3.0), 26.75, .5, .2, .6)
for k, (t0, m) in enumerate(((27.0, A4), (27.4, C5), (27.8, E5))):   # 가설 스탬프 3개
    put(pluck(midi(m), .8), t0, .8, (k - 1) * .4, .5); put(wood(.1, 800 + k * 150), t0, .3, 0, .3)
put(boom(2.4), 28.5, 1.1, 0, .4); put(kick(), 28.5, 1.0); put(clap(), 28.5, .7, 0, .4)
put(bell(midi(50), 3.0), 28.5, .5, 0, .6); put(bell(midi(57), 3.0), 28.5, .3, -.3, .6); put(bell(midi(53), 3.0), 28.5, .3, .3, .6)

# ---------------------------------------------------------------- 리버브 + 마스터
ir_n = int(1.9 * SR)
it = np.arange(ir_n) / SR
out = np.zeros((2, N))
for ch in range(2):
    ir = rng.standard_normal(ir_n) * np.exp(-it * 3.4)
    ir[: int(0.012 * SR)] = 0
    L = N + ir_n
    rev = np.fft.irfft(np.fft.rfft(wet[ch], L) * np.fft.rfft(ir, L), L)[:N]
    out[ch] = dry[ch] + rev * 0.045
out /= np.max(np.abs(out)) / 1.9
out = np.tanh(out)                       # 소프트 클립으로 음압 확보
fade = int(0.6 * SR)
out[:, -fade:] *= np.linspace(1, 0, fade) ** 1.5
out = out / np.max(np.abs(out)) * 0.93

pcm = (out.T * 32767).astype('<i2')
with wave.open(sys.argv[1] if len(sys.argv) > 1 else 'audio.wav', 'wb') as w:
    w.setnchannels(2); w.setsampwidth(2); w.setframerate(SR); w.writeframes(pcm.tobytes())
print('audio ok', pcm.shape)
