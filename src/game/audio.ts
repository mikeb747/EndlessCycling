import {
  computeAmbientSoundscapeProfile,
  computeGustEnvelope,
  pickSpatialBirdAnchor,
  pickWeightedBirdSpecies,
  selectSpatialWindCanopies,
  type AmbientSoundscapeProfile,
  type AmbientTreeAnchor,
  type BirdSpecies,
  type SpatialListenerPose,
} from './ambientAudioModel';
import type { RouteId, WeatherMode } from './types';

export interface AudioUpdateParams {
  rpm: number;
  cadenceRpm?: number;
  speedMs: number;
  throttle: number;
  gearRatio?: number;
  virtualGear?: number;
  rainIntensity: number;
  onRoad: boolean;
  timeOfDay: number;
  weather: WeatherMode;
  windStrength: number;
  daylightFactor: number;
  dt: number;
  elapsed: number;
  listener: SpatialListenerPose;
  routeId?: RouteId;
}

export interface AmbientAudioDiagnostics {
  profile: AmbientSoundscapeProfile;
  activeBirdVoices: number;
  windEmitterCount: number;
}

export interface GameAudioEngine {
  prewarm: () => void;
  unlock: () => void;
  setMuted: (muted: boolean) => void;
  setPaused: (paused: boolean) => void;
  setTreeAnchors: (anchors: readonly AmbientTreeAnchor[]) => void;
  update: (params: AudioUpdateParams) => void;
  playGearShift: (direction: 'up' | 'down', isChainringShift?: boolean) => void;
  playCheckpointChime: (isLapComplete: boolean) => void;
  playWallThud: () => void;
  playThunder: () => void;
  getAmbientState: () => AmbientAudioDiagnostics;
  dispose: () => void;
}

interface SpatialCanopyEmitter {
  source: AudioBufferSourceNode;
  highpass: BiquadFilterNode;
  bandpass: BiquadFilterNode;
  gain: GainNode;
  panner: PannerNode;
  phaseOffset: number;
  freqScale: number;
}

const MAX_ACTIVE_BIRD_VOICES = 4;
const MAX_ACTIVE_INSECT_VOICES = 3;

function isFiniteVec3(x: number, y: number, z: number): boolean {
  return Number.isFinite(x) && Number.isFinite(y) && Number.isFinite(z);
}

function createCrossfadedNoiseBuffer(
  ctx: AudioContext,
  durationSec: number,
  mode: 'pink' | 'foliage'
): AudioBuffer {
  const sampleRate = ctx.sampleRate;
  const length = Math.max(1024, Math.floor(sampleRate * durationSec));
  const buffer = ctx.createBuffer(1, length, sampleRate);
  const data = buffer.getChannelData(0);

  // Generate raw pink-weighted or crisp foliage-flutter noise
  let b0 = 0;
  let b1 = 0;
  let b2 = 0;
  let b3 = 0;
  let prev = 0;
  for (let i = 0; i < length; i++) {
    const white = Math.random() * 2 - 1;
    b0 = 0.997 * b0 + white * 0.029;
    b1 = 0.985 * b1 + white * 0.032;
    b2 = 0.95 * b2 + white * 0.048;
    b3 = 0.86 * b3 + white * 0.085;

    if (mode === 'pink') {
      data[i] = (b0 + b1 + b2 + white * 0.14) * 0.45;
    } else {
      // Slightly airier, papery leaf-rustle texture with subtle micro-flutter modulation
      const highDetail = white - prev * 0.45;
      prev = white;
      const flutter = 0.82 + 0.18 * Math.sin((i / sampleRate) * 7.5 + b1 * 4.0);
      data[i] = (b1 * 0.5 + b2 * 0.65 + b3 * 0.55 + highDetail * 0.24) * 0.42 * flutter;
    }
  }

  // Crossfade last 6% into first 6% for click-free seamless looping
  const fadeSamples = Math.min(Math.floor(length * 0.06), Math.floor(sampleRate * 0.2));
  for (let i = 0; i < fadeSamples; i++) {
    const t = i / fadeSamples;
    const endIdx = length - fadeSamples + i;
    data[i] = data[i] * t + data[endIdx] * (1 - t);
  }

  return buffer;
}

/**
 * Synthesizes a subtle, click-free looping woodland birdsong ambience bed (soft distant
 * countryside chirps & gentle melodic motifs layered over hushed meadow air).
 */
function createLoopingBirdAmbienceBuffer(ctx: AudioContext, durationSec: number): AudioBuffer {
  const sampleRate = ctx.sampleRate;
  const length = Math.max(4096, Math.floor(sampleRate * durationSec));
  const buffer = ctx.createBuffer(1, length, sampleRate);
  const data = buffer.getChannelData(0);

  // Deterministic motif schedule spaced naturally across the loop
  const motifs = [
    { start: 0.45, dur: 0.22, f0: 2950, f1: 3580, amp: 0.14, vibrato: 14 },
    { start: 0.72, dur: 0.19, f0: 3420, f1: 2860, amp: 0.11, vibrato: 10 },
    { start: 1.95, dur: 0.28, f0: 2180, f1: 2620, amp: 0.12, vibrato: 7 },
    { start: 2.34, dur: 0.24, f0: 2540, f1: 2120, amp: 0.10, vibrato: 6 },
    { start: 3.65, dur: 0.14, f0: 3920, f1: 4480, amp: 0.09, vibrato: 22 },
    { start: 3.84, dur: 0.15, f0: 4240, f1: 3720, amp: 0.08, vibrato: 18 },
    { start: 5.15, dur: 0.26, f0: 2740, f1: 3290, amp: 0.13, vibrato: 12 },
    { start: 5.52, dur: 0.22, f0: 3180, f1: 2690, amp: 0.10, vibrato: 9 },
    { start: 6.75, dur: 0.18, f0: 3550, f1: 4050, amp: 0.10, vibrato: 16 },
  ];

  for (let m = 0; m < motifs.length; m++) {
    const motif = motifs[m];
    const startIdx = Math.floor(motif.start * sampleRate);
    const durSamples = Math.floor(motif.dur * sampleRate);
    let phase = 0;
    for (let s = 0; s < durSamples; s++) {
      const idx = (startIdx + s) % length;
      const u = s / durSamples;
      const env = Math.sin(u * Math.PI) * Math.sin(u * Math.PI);
      const freq = motif.f0 + (motif.f1 - motif.f0) * u + Math.sin(u * Math.PI * 2 * motif.vibrato * motif.dur) * 55;
      phase += (Math.PI * 2 * freq) / sampleRate;
      data[idx] += (Math.sin(phase) * 0.8 + Math.sin(phase * 2) * 0.15) * env * motif.amp;
    }
  }

  // Crossfade seam for completely click-free looping
  const fadeSamples = Math.min(Math.floor(length * 0.05), Math.floor(sampleRate * 0.25));
  for (let i = 0; i < fadeSamples; i++) {
    const t = i / fadeSamples;
    const endIdx = length - fadeSamples + i;
    data[i] = data[i] * t + data[endIdx] * (1 - t);
  }

  return buffer;
}

/**
 * Synthesizes a 1-second seamless 36-tooth high-engagement road bike freehub ratchet buffer.
 * Each tooth produces a crisp, ultra-short metallic steel pawl click (2.8-5.6 kHz) with zero
 * low-frequency motor drone. Playing this loop at playbackRate = wheelRps produces realistic
 * ticking at low speed and a precision carbon-wheel freehub buzz when coasting fast.
 */
function createFreehubRatchetBuffer(ctx: AudioContext): AudioBuffer {
  const sampleRate = ctx.sampleRate;
  const durationSec = 1.0;
  const length = Math.max(4096, Math.floor(sampleRate * durationSec));
  const buffer = ctx.createBuffer(1, length, sampleRate);
  const data = buffer.getChannelData(0);

  const teethPerRev = 36;
  const stepSamples = length / teethPerRev;
  const clickSamples = Math.min(Math.floor(stepSamples * 0.45), Math.floor(sampleRate * 0.0055));

  for (let t = 0; t < teethPerRev; t++) {
    const startIdx = Math.floor(t * stepSamples);
    // Subtle tooth-to-tooth manufacturing timbre variation keeps the ratchet organic
    const ringFreqA = 3280 + ((t * 173) % 420);
    const ringFreqB = 5120 + ((t * 241) % 680);
    const toothAmp = 0.78 + ((t * 53) % 100) * 0.0024;
    for (let s = 0; s < clickSamples; s++) {
      const idx = (startIdx + s) % length;
      const sec = s / sampleRate;
      const env = Math.exp(-sec * 820) * (1 - Math.exp(-sec * 6500));
      const metallicPing =
        Math.sin(Math.PI * 2 * ringFreqA * sec) * 0.52 +
        Math.sin(Math.PI * 2 * ringFreqB * sec) * 0.34;
      const transientSnap = (Math.random() * 2 - 1) * Math.exp(-sec * 1650) * 0.55;
      data[idx] += (metallicPing + transientSnap) * env * toothAmp * 0.7;
    }
  }

  return buffer;
}

/**
 * Synthesizes a seamless high-frequency brushed steel chain & jockey-wheel micro-texture buffer
 * (high-pass weighted, zero low-frequency hum) so pedaling sounds like a waxed road drivetrain.
 */
function createChainTextureBuffer(ctx: AudioContext, durationSec: number): AudioBuffer {
  const sampleRate = ctx.sampleRate;
  const length = Math.max(2048, Math.floor(sampleRate * durationSec));
  const buffer = ctx.createBuffer(1, length, sampleRate);
  const data = buffer.getChannelData(0);

  let prev1 = 0;
  let prev2 = 0;
  for (let i = 0; i < length; i++) {
    const white = Math.random() * 2 - 1;
    // Second-order differentiator strips out all sub-bass/mid-bass motor hum
    const crisp = white - 1.35 * prev1 + 0.45 * prev2;
    prev2 = prev1;
    prev1 = white;
    // Tiny rhythmic micro-ripple evoking individual chain rollers passing jockey-wheel teeth
    const sec = i / sampleRate;
    const rollerRipple = 0.78 + 0.22 * Math.sin(sec * Math.PI * 2 * 44);
    data[i] = crisp * 0.24 * rollerRipple;
  }

  const fadeSamples = Math.min(Math.floor(length * 0.06), Math.floor(sampleRate * 0.12));
  for (let i = 0; i < fadeSamples; i++) {
    const t = i / fadeSamples;
    const endIdx = length - fadeSamples + i;
    data[i] = data[i] * t + data[endIdx] * (1 - t);
  }

  return buffer;
}

function createSpatialPanner(
  ctx: AudioContext,
  refDistance: number,
  maxDistance: number,
  rolloffFactor: number
): PannerNode {
  const panner = ctx.createPanner();
  try {
    panner.panningModel = 'HRTF';
  } catch {
    panner.panningModel = 'equalpower';
  }
  panner.distanceModel = 'inverse';
  panner.refDistance = refDistance;
  panner.maxDistance = maxDistance;
  panner.rolloffFactor = rolloffFactor;
  panner.coneInnerAngle = 360;
  panner.coneOuterAngle = 360;
  panner.coneOuterGain = 1;
  return panner;
}

function setPannerPosition(
  panner: PannerNode,
  x: number,
  y: number,
  z: number,
  now: number,
  timeConstant: number
) {
  if (!isFiniteVec3(x, y, z)) return;
  if (panner.positionX && panner.positionY && panner.positionZ) {
    if (timeConstant <= 0) {
      panner.positionX.setValueAtTime(x, now);
      panner.positionY.setValueAtTime(y, now);
      panner.positionZ.setValueAtTime(z, now);
    } else {
      panner.positionX.setTargetAtTime(x, now, timeConstant);
      panner.positionY.setTargetAtTime(y, now, timeConstant);
      panner.positionZ.setTargetAtTime(z, now, timeConstant);
    }
  } else if (typeof panner.setPosition === 'function') {
    panner.setPosition(x, y, z);
  }
}

function setAudioListenerPose(
  listener: AudioListener,
  pose: SpatialListenerPose,
  now: number
) {
  if (
    !isFiniteVec3(pose.x, pose.y, pose.z) ||
    !isFiniteVec3(pose.forwardX, pose.forwardY, pose.forwardZ) ||
    !isFiniteVec3(pose.upX, pose.upY, pose.upZ)
  ) {
    return;
  }

  if (listener.positionX && listener.positionY && listener.positionZ) {
    listener.positionX.setTargetAtTime(pose.x, now, 0.03);
    listener.positionY.setTargetAtTime(pose.y, now, 0.03);
    listener.positionZ.setTargetAtTime(pose.z, now, 0.03);
  } else if (typeof listener.setPosition === 'function') {
    listener.setPosition(pose.x, pose.y, pose.z);
  }

  if (
    listener.forwardX &&
    listener.forwardY &&
    listener.forwardZ &&
    listener.upX &&
    listener.upY &&
    listener.upZ
  ) {
    listener.forwardX.setTargetAtTime(pose.forwardX, now, 0.03);
    listener.forwardY.setTargetAtTime(pose.forwardY, now, 0.03);
    listener.forwardZ.setTargetAtTime(pose.forwardZ, now, 0.03);
    listener.upX.setTargetAtTime(pose.upX, now, 0.03);
    listener.upY.setTargetAtTime(pose.upY, now, 0.03);
    listener.upZ.setTargetAtTime(pose.upZ, now, 0.03);
  } else if (typeof listener.setOrientation === 'function') {
    listener.setOrientation(
      pose.forwardX,
      pose.forwardY,
      pose.forwardZ,
      pose.upX,
      pose.upY,
      pose.upZ
    );
  }
}

/**
 * Procedural Web Audio synthesizer tuned for road cycling & spatial countryside ambience:
 * - Subtle rhythmic chain/drivetrain whirr while pedaling & rear freehub ratchet when coasting
 * - Cycling headwind & tire tarmac/grass roll
 * - 3D HRTF spatial wind rustling anchored to nearby oak & woodland canopies
 * - Open-valley wind swell modulated by weather & diurnal thermals
 * - 3D HRTF spatial countryside bird chorus (robin, blackbird, skylark, wren, nocturnal owl)
 * - Rain patter, thunder, stone wall thump, and checkpoint chimes
 */
export function createGameAudioEngine(): GameAudioEngine {
  let ctx: AudioContext | null = null;
  let masterGain: GainNode | null = null;
  let compressor: DynamicsCompressorNode | null = null;
  let ambientBusGain: GainNode | null = null;
  let birdBusGain: GainNode | null = null;
  let insectBusGain: GainNode | null = null;

  let chainSrc: AudioBufferSourceNode | null = null;
  let chainFilter: BiquadFilterNode | null = null;
  let chainGain: GainNode | null = null;
  let freehubSrc: AudioBufferSourceNode | null = null;
  let freehubFilter: BiquadFilterNode | null = null;
  let freehubGain: GainNode | null = null;
  let tireFilter: BiquadFilterNode | null = null;
  let tireGain: GainNode | null = null;
  let rainGain: GainNode | null = null;
  let bikeWindFilter: BiquadFilterNode | null = null;
  let bikeWindGain: GainNode | null = null;
  let pedalStrokePhase = 0;

  let cicadaGain: GainNode | null = null;
  let cicadaBandpass: BiquadFilterNode | null = null;

  let canopyEmitters: SpatialCanopyEmitter[] = [];
  let valleyWindFilter: BiquadFilterNode | null = null;
  let valleyWindGain: GainNode | null = null;
  let birdLoopGain: GainNode | null = null;
  let treeRustleLoopFilter: BiquadFilterNode | null = null;
  let treeRustleLoopGain: GainNode | null = null;

  let treeAnchors: readonly AmbientTreeAnchor[] = [];
  let muted = false;
  let paused = false;
  let activeBirdVoices = 0;
  let activeInsectVoices = 0;
  let nextBirdDelaySec = 0.85;
  let nextInsectDelaySec = 1.4;
  let lastProfile: AmbientSoundscapeProfile = computeAmbientSoundscapeProfile({
    timeOfDay: 12.4,
    weather: 'clear',
    windStrength: 0.24,
    rainIntensity: 0,
    daylightFactor: 1,
    foliageDensity: 0.5,
    speedMs: 0,
  });

  function ensureInitialized() {
    if (ctx) return;
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return;

    try {
      ctx = new AudioCtx();

      // Gentle master limiter/compressor keeps rich layered ambience warm and clip-free
      compressor = ctx.createDynamicsCompressor();
      compressor.threshold.value = -14;
      compressor.knee.value = 18;
      compressor.ratio.value = 3.2;
      compressor.attack.value = 0.01;
      compressor.release.value = 0.18;

      masterGain = ctx.createGain();
      masterGain.gain.value = muted || paused ? 0 : 0.38;
      compressor.connect(masterGain);
      masterGain.connect(ctx.destination);

      ambientBusGain = ctx.createGain();
      ambientBusGain.gain.value = 1.0;
      ambientBusGain.connect(compressor);

      birdBusGain = ctx.createGain();
      birdBusGain.gain.value = 0.92;
      birdBusGain.connect(ambientBusGain);

      insectBusGain = ctx.createGain();
      insectBusGain.gain.value = 0.85;
      insectBusGain.connect(ambientBusGain);

      // Seamless crossfaded noise & cycling drivetrain buffers
      const pinkNoiseBuf = createCrossfadedNoiseBuffer(ctx, 2.2, 'pink');
      const foliageNoiseBuf = createCrossfadedNoiseBuffer(ctx, 2.6, 'foliage');
      const chainTextureBuf = createChainTextureBuffer(ctx, 1.8);
      const freehubRatchetBuf = createFreehubRatchetBuffer(ctx);

      // 1. Waxed road chain & jockey-wheel satin whirr (pure high-frequency texture, ZERO car-engine hum)
      const chainHp = ctx.createBiquadFilter();
      chainHp.type = 'highpass';
      chainHp.frequency.value = 1550;
      chainHp.Q.value = 0.7;

      chainFilter = ctx.createBiquadFilter();
      chainFilter.type = 'bandpass';
      chainFilter.frequency.value = 2850;
      chainFilter.Q.value = 1.45;

      chainGain = ctx.createGain();
      chainGain.gain.value = 0.0;

      chainSrc = ctx.createBufferSource();
      chainSrc.buffer = chainTextureBuf;
      chainSrc.loop = true;
      chainSrc.connect(chainHp);
      chainHp.connect(chainFilter);
      chainFilter.connect(chainGain);
      chainGain.connect(compressor);
      chainSrc.start();

      // 2. High-engagement 36T road bike rear freehub pawl ratchet (audible ONLY when coasting)
      freehubFilter = ctx.createBiquadFilter();
      freehubFilter.type = 'bandpass';
      freehubFilter.frequency.value = 3450;
      freehubFilter.Q.value = 1.6;

      freehubGain = ctx.createGain();
      freehubGain.gain.value = 0.0;

      freehubSrc = ctx.createBufferSource();
      freehubSrc.buffer = freehubRatchetBuf;
      freehubSrc.loop = true;
      freehubSrc.playbackRate.value = 1.0;
      freehubSrc.connect(freehubFilter);
      freehubFilter.connect(freehubGain);
      freehubGain.connect(compressor);
      freehubSrc.start();

      // 3. Slim 700x28c road tire tarmac sizzle (crisp high-mid hiss, switches to gritty crunch off-road)
      const tireSrc = ctx.createBufferSource();
      tireSrc.buffer = foliageNoiseBuf;
      tireSrc.loop = true;
      tireSrc.playbackRate.value = 1.2;
      const tireHp = ctx.createBiquadFilter();
      tireHp.type = 'highpass';
      tireHp.frequency.value = 460;
      tireFilter = ctx.createBiquadFilter();
      tireFilter.type = 'bandpass';
      tireFilter.frequency.value = 1750;
      tireFilter.Q.value = 0.85;
      tireGain = ctx.createGain();
      tireGain.gain.value = 0.0;
      tireSrc.connect(tireHp);
      tireHp.connect(tireFilter);
      tireFilter.connect(tireGain);
      tireGain.connect(compressor);
      tireSrc.start(0, 0.4);

      // Rain channel
      const rainSrc = ctx.createBufferSource();
      rainSrc.buffer = pinkNoiseBuf;
      rainSrc.loop = true;
      const rainFilter = ctx.createBiquadFilter();
      rainFilter.type = 'bandpass';
      rainFilter.frequency.value = 1850;
      rainFilter.Q.value = 0.65;
      rainGain = ctx.createGain();
      rainGain.gain.value = 0;
      rainSrc.connect(rainFilter);
      rainFilter.connect(rainGain);
      rainGain.connect(compressor);
      rainSrc.start();

      // 4. Cycling aerodynamic helmet/ear wind rush (high-passed above 210 Hz so ZERO car-cabin sub-bass!)
      const bikeWindSrc = ctx.createBufferSource();
      bikeWindSrc.buffer = pinkNoiseBuf;
      bikeWindSrc.loop = true;
      const bikeWindHp = ctx.createBiquadFilter();
      bikeWindHp.type = 'highpass';
      bikeWindHp.frequency.value = 210;
      bikeWindHp.Q.value = 0.65;
      bikeWindFilter = ctx.createBiquadFilter();
      bikeWindFilter.type = 'bandpass';
      bikeWindFilter.frequency.value = 640;
      bikeWindFilter.Q.value = 0.72;
      bikeWindGain = ctx.createGain();
      bikeWindGain.gain.value = 0;
      bikeWindSrc.connect(bikeWindHp);
      bikeWindHp.connect(bikeWindFilter);
      bikeWindFilter.connect(bikeWindGain);
      bikeWindGain.connect(compressor);
      bikeWindSrc.start(0, 0.9);

      // Warm summer daytime cicada & meadow-insect continuous shimmer bed (modulated ~16Hz chorus)
      const cicadaSrc = ctx.createBufferSource();
      cicadaSrc.buffer = foliageNoiseBuf;
      cicadaSrc.loop = true;
      cicadaSrc.playbackRate.value = 1.45;
      cicadaBandpass = ctx.createBiquadFilter();
      cicadaBandpass.type = 'bandpass';
      cicadaBandpass.frequency.value = 4750;
      cicadaBandpass.Q.value = 4.2;
      const cicadaAmpMod = ctx.createGain();
      cicadaAmpMod.gain.value = 0.65;
      const cicadaLfo = ctx.createOscillator();
      cicadaLfo.type = 'sine';
      cicadaLfo.frequency.value = 16.5;
      const cicadaLfoDepth = ctx.createGain();
      cicadaLfoDepth.gain.value = 0.34;
      cicadaLfo.connect(cicadaLfoDepth);
      cicadaLfoDepth.connect(cicadaAmpMod.gain);
      cicadaLfo.start();
      cicadaGain = ctx.createGain();
      cicadaGain.gain.value = 0;
      cicadaSrc.connect(cicadaBandpass);
      cicadaBandpass.connect(cicadaAmpMod);
      cicadaAmpMod.connect(cicadaGain);
      cicadaGain.connect(insectBusGain);
      cicadaSrc.start(0, 0.35);

      // 3 Spatial 3D Canopy Wind-Rustling Emitters (Left, Right, Ahead/Ambient)
      const emitterConfigs = [
        { offsetSec: 0.0, rate: 0.94, phaseOffset: 0.0, freqScale: 0.92 },
        { offsetSec: 1.21, rate: 1.01, phaseOffset: 1.85, freqScale: 1.04 },
        { offsetSec: 2.43, rate: 1.07, phaseOffset: 3.7, freqScale: 1.12 },
      ];
      canopyEmitters = emitterConfigs.map((cfg) => {
        const source = ctx!.createBufferSource();
        source.buffer = foliageNoiseBuf;
        source.loop = true;
        source.playbackRate.value = cfg.rate;

        const highpass = ctx!.createBiquadFilter();
        highpass.type = 'highpass';
        highpass.frequency.value = 340;
        highpass.Q.value = 0.6;

        const bandpass = ctx!.createBiquadFilter();
        bandpass.type = 'bandpass';
        bandpass.frequency.value = 1050 * cfg.freqScale;
        bandpass.Q.value = 1.25;

        const gain = ctx!.createGain();
        gain.gain.value = 0;

        const panner = createSpatialPanner(ctx!, 11, 95, 1.2);

        source.connect(highpass);
        highpass.connect(bandpass);
        bandpass.connect(gain);
        gain.connect(panner);
        panner.connect(ambientBusGain!);
        source.start(0, cfg.offsetSec % foliageNoiseBuf.duration);

        return {
          source,
          highpass,
          bandpass,
          gain,
          panner,
          phaseOffset: cfg.phaseOffset,
          freqScale: cfg.freqScale,
        };
      });

      // Open-valley low-mid wind swell bed (sweeps softly across hills & storms)
      const valleySrc = ctx.createBufferSource();
      valleySrc.buffer = pinkNoiseBuf;
      valleySrc.loop = true;
      valleySrc.playbackRate.value = 0.86;
      valleyWindFilter = ctx.createBiquadFilter();
      valleyWindFilter.type = 'lowpass';
      valleyWindFilter.frequency.value = 310;
      valleyWindFilter.Q.value = 1.35;
      valleyWindGain = ctx.createGain();
      valleyWindGain.gain.value = 0;
      valleySrc.connect(valleyWindFilter);
      valleyWindFilter.connect(valleyWindGain);
      valleyWindGain.connect(ambientBusGain);
      valleySrc.start(0, 0.7);

      // Subtle continuous looping woodland birdsong bed (dynamically scales with player speed)
      const birdLoopBuf = createLoopingBirdAmbienceBuffer(ctx, 6.0);
      const birdLoopSrc = ctx.createBufferSource();
      birdLoopSrc.buffer = birdLoopBuf;
      birdLoopSrc.loop = true;
      const birdLoopFilter = ctx.createBiquadFilter();
      birdLoopFilter.type = 'lowpass';
      birdLoopFilter.frequency.value = 4400;
      birdLoopGain = ctx.createGain();
      birdLoopGain.gain.value = 0;
      birdLoopSrc.connect(birdLoopFilter);
      birdLoopFilter.connect(birdLoopGain);
      birdLoopGain.connect(birdBusGain);
      birdLoopSrc.start();

      // Subtle continuous looping wind-rustling-through-trees bed (dynamically swells with player speed)
      const treeRustleLoopSrc = ctx.createBufferSource();
      treeRustleLoopSrc.buffer = foliageNoiseBuf;
      treeRustleLoopSrc.loop = true;
      treeRustleLoopSrc.playbackRate.value = 0.97;
      const treeRustleHp = ctx.createBiquadFilter();
      treeRustleHp.type = 'highpass';
      treeRustleHp.frequency.value = 380;
      treeRustleLoopFilter = ctx.createBiquadFilter();
      treeRustleLoopFilter.type = 'bandpass';
      treeRustleLoopFilter.frequency.value = 1150;
      treeRustleLoopFilter.Q.value = 0.95;
      treeRustleLoopGain = ctx.createGain();
      treeRustleLoopGain.gain.value = 0;
      treeRustleLoopSrc.connect(treeRustleHp);
      treeRustleHp.connect(treeRustleLoopFilter);
      treeRustleLoopFilter.connect(treeRustleLoopGain);
      treeRustleLoopGain.connect(ambientBusGain);
      treeRustleLoopSrc.start(0, 1.55);
    } catch {
      ctx = null;
    }
  }

  function applyMasterGain() {
    if (!ctx || !masterGain) return;
    const target = muted || paused ? 0 : 0.38;
    masterGain.gain.setTargetAtTime(target, ctx.currentTime, 0.06);
  }

  function prewarm() {
    // Initialize AudioContext, HRTF panner tables, and procedural buffers early (while paused/silent on Title)
    // so clicking "Start Riding" has zero audio-graph initialization hitch.
    ensureInitialized();
    if (ctx && masterGain) {
      masterGain.gain.value = muted || paused ? 0 : 0.38;
    }
  }

  function unlock() {
    ensureInitialized();
    if (ctx && ctx.state === 'suspended') {
      ctx.resume().catch(() => {});
    }
    applyMasterGain();
  }

  function setMuted(nextMuted: boolean) {
    muted = nextMuted;
    applyMasterGain();
  }

  function setPaused(nextPaused: boolean) {
    paused = nextPaused;
    applyMasterGain();
  }

  function setTreeAnchors(anchors: readonly AmbientTreeAnchor[]) {
    treeAnchors = anchors;
  }

  /**
   * Synthesizes a single lifelike 3D spatialized bird call phrase positioned at a real tree canopy.
   */
  function triggerSpatialBirdPhrase(
    species: BirdSpecies,
    anchor: AmbientTreeAnchor,
    profile: AmbientSoundscapeProfile,
    listener: SpatialListenerPose
  ) {
    if (!ctx || !birdBusGain || muted || paused) return;
    if (ctx.state !== 'running') return;
    if (activeBirdVoices >= MAX_ACTIVE_BIRD_VOICES) return;

    const now = ctx.currentTime;
    const dist = Math.hypot(
      anchor.x - listener.x,
      anchor.y - listener.y,
      anchor.z - listener.z
    );

    const panner = createSpatialPanner(ctx, 10, 88, 1.15);
    setPannerPosition(panner, anchor.x, anchor.y, anchor.z, now, 0);

    // Distance air-absorption filter softens distant songbirds naturally
    const airFilter = ctx.createBiquadFilter();
    airFilter.type = 'lowpass';
    const distNorm = Math.min(1, Math.max(0, (dist - 10) / 65));
    airFilter.frequency.value = species === 'owl' ? 880 : 5800 - distNorm * 3100;
    airFilter.Q.value = 0.7;

    const voiceGain = ctx.createGain();
    const baseLevel = (species === 'owl' ? 0.16 : 0.19) * profile.birdGain * (0.85 + Math.random() * 0.3);
    voiceGain.gain.value = baseLevel;

    voiceGain.connect(airFilter);
    airFilter.connect(panner);
    panner.connect(birdBusGain);

    const pitchJitter = 0.93 + Math.random() * 0.14;
    const nodesToCleanup: AudioNode[] = [voiceGain, airFilter, panner];
    let latestEndTime = now + 0.3;

    function scheduleToneSyllable(opts: {
      startOffset: number;
      duration: number;
      freqStart: number;
      freqMid?: number;
      freqEnd: number;
      peakGain: number;
      wave?: OscillatorType;
      vibratoHz?: number;
      vibratoDepth?: number;
      harmonicMix?: number;
    }) {
      if (!ctx) return;
      const t0 = now + opts.startOffset;
      const tEnd = t0 + opts.duration;
      latestEndTime = Math.max(latestEndTime, tEnd + 0.05);

      const osc = ctx.createOscillator();
      osc.type = opts.wave ?? 'sine';
      osc.frequency.setValueAtTime(opts.freqStart * pitchJitter, t0);
      if (opts.freqMid !== undefined) {
        osc.frequency.exponentialRampToValueAtTime(
          Math.max(120, opts.freqMid * pitchJitter),
          t0 + opts.duration * 0.45
        );
      }
      osc.frequency.exponentialRampToValueAtTime(
        Math.max(120, opts.freqEnd * pitchJitter),
        tEnd
      );

      // Subtle FM vibrato gives birdsong lifelike vocal trill & shimmer
      if (opts.vibratoHz && opts.vibratoDepth) {
        const lfo = ctx.createOscillator();
        const lfoGain = ctx.createGain();
        lfo.type = 'sine';
        lfo.frequency.value = opts.vibratoHz;
        lfoGain.gain.value = opts.vibratoDepth;
        lfo.connect(lfoGain);
        lfoGain.connect(osc.frequency);
        lfo.start(t0);
        lfo.stop(tEnd + 0.02);
        nodesToCleanup.push(lfo, lfoGain);
      }

      const env = ctx.createGain();
      const attack = Math.min(0.022, opts.duration * 0.25);
      const releaseStart = Math.max(t0 + attack, tEnd - Math.min(0.04, opts.duration * 0.35));
      env.gain.setValueAtTime(0.0001, t0);
      env.gain.exponentialRampToValueAtTime(Math.max(0.001, opts.peakGain), t0 + attack);
      env.gain.setValueAtTime(Math.max(0.001, opts.peakGain), releaseStart);
      env.gain.exponentialRampToValueAtTime(0.0001, tEnd);

      osc.connect(env);
      env.connect(voiceGain);
      osc.start(t0);
      osc.stop(tEnd + 0.02);
      nodesToCleanup.push(osc, env);

      // Optional soft second harmonic for flute-like warmth (e.g. blackbird)
      if (opts.harmonicMix && opts.harmonicMix > 0) {
        const harm = ctx.createOscillator();
        const harmGain = ctx.createGain();
        harm.type = 'sine';
        harm.frequency.setValueAtTime(opts.freqStart * 2 * pitchJitter, t0);
        harm.frequency.exponentialRampToValueAtTime(
          Math.max(240, opts.freqEnd * 2 * pitchJitter),
          tEnd
        );
        harmGain.gain.value = opts.harmonicMix;
        harm.connect(harmGain);
        harmGain.connect(env);
        harm.start(t0);
        harm.stop(tEnd + 0.02);
        nodesToCleanup.push(harm, harmGain);
      }
    }

    if (species === 'robin') {
      // Sweet lilting English robin phrase: bright rise + tender descending warble
      const noteCount = 3 + (Math.random() < 0.45 ? 1 : 0);
      let cursor = 0;
      const patterns = [
        [3250, 4150, 3550],
        [4250, 3700, 3050],
        [3500, 4450, 3900],
        [3950, 3400, 2900],
      ];
      for (let i = 0; i < noteCount; i++) {
        const pat = patterns[i % patterns.length];
        const dur = 0.095 + Math.random() * 0.06;
        scheduleToneSyllable({
          startOffset: cursor,
          duration: dur,
          freqStart: pat[0],
          freqMid: pat[1],
          freqEnd: pat[2],
          peakGain: 0.72,
          wave: 'sine',
          vibratoHz: 20 + Math.random() * 8,
          vibratoDepth: 48,
        });
        cursor += dur + 0.045 + Math.random() * 0.04;
      }
    } else if (species === 'blackbird') {
      // Mellow golden-hour blackbird flute melody: rich lower tones & expressive slides
      const notes = [
        { s: 2050, m: 2420, e: 2280, d: 0.16 },
        { s: 2550, m: 2920, e: 2620, d: 0.15 },
        { s: 2350, m: 1980, e: 2150, d: 0.21 },
        { s: 2780, m: 2450, e: 1920, d: 0.18 },
      ];
      const count = 3 + (Math.random() < 0.5 ? 1 : 0);
      let cursor = 0;
      for (let i = 0; i < count; i++) {
        const n = notes[i % notes.length];
        scheduleToneSyllable({
          startOffset: cursor,
          duration: n.d,
          freqStart: n.s,
          freqMid: n.m,
          freqEnd: n.e,
          peakGain: 0.76,
          wave: 'sine',
          vibratoHz: 11 + Math.random() * 4,
          vibratoDepth: 26,
          harmonicMix: 0.14,
        });
        cursor += n.d + 0.055 + Math.random() * 0.05;
      }
    } else if (species === 'skylark') {
      // Bright airy meadow skylark ascending trill
      const syllables = 5 + Math.floor(Math.random() * 3);
      let cursor = 0;
      for (let i = 0; i < syllables; i++) {
        const climb = i * 165;
        const dur = 0.068 + Math.random() * 0.025;
        scheduleToneSyllable({
          startOffset: cursor,
          duration: dur,
          freqStart: 3500 + climb,
          freqMid: 4350 + climb * 0.85,
          freqEnd: 3750 + climb * 0.6,
          peakGain: 0.62,
          wave: 'sine',
          vibratoHz: 32 + Math.random() * 10,
          vibratoDepth: 95,
        });
        cursor += dur + 0.024;
      }
    } else if (species === 'wren') {
      // Crisp staccato hedgerow wren chatter burst
      const chirps = 4 + Math.floor(Math.random() * 3);
      let cursor = 0;
      for (let i = 0; i < chirps; i++) {
        const dur = 0.048 + Math.random() * 0.018;
        scheduleToneSyllable({
          startOffset: cursor,
          duration: dur,
          freqStart: 5150 - i * 110,
          freqEnd: 3850 - i * 80,
          peakGain: 0.58,
          wave: 'triangle',
          vibratoHz: 26,
          vibratoDepth: 65,
        });
        cursor += dur + 0.028;
      }
    } else {
      // Nocturnal tawny owl: soft, distant hollow two-note hoot
      scheduleToneSyllable({
        startOffset: 0,
        duration: 0.42,
        freqStart: 495,
        freqMid: 470,
        freqEnd: 435,
        peakGain: 0.85,
        wave: 'sine',
        vibratoHz: 5.5,
        vibratoDepth: 8,
        harmonicMix: 0.08,
      });
      scheduleToneSyllable({
        startOffset: 0.68,
        duration: 0.16,
        freqStart: 455,
        freqEnd: 480,
        peakGain: 0.58,
        wave: 'sine',
      });
      scheduleToneSyllable({
        startOffset: 0.88,
        duration: 0.52,
        freqStart: 480,
        freqMid: 450,
        freqEnd: 412,
        peakGain: 0.82,
        wave: 'sine',
        vibratoHz: 5.2,
        vibratoDepth: 9,
        harmonicMix: 0.06,
      });
    }

    activeBirdVoices++;
    const cleanupDelayMs = Math.max(150, Math.ceil((latestEndTime - now + 0.08) * 1000));
    window.setTimeout(() => {
      activeBirdVoices = Math.max(0, activeBirdVoices - 1);
      for (let i = 0; i < nodesToCleanup.length; i++) {
        try {
          nodesToCleanup[i].disconnect();
        } catch {
          // Already disconnected
        }
      }
    }, cleanupDelayMs);
  }

  /**
   * Synthesizes a 3D spatialized roadside insect burst:
   * - Evening/night: rhythmic hedgerow cricket trill (4.1–4.7 kHz pulsed pulses)
   * - Hot sunny/clear daytime: gentle passing meadow bee / grasshopper buzz along roadside flowers
   */
  function triggerSpatialInsectBurst(
    kind: 'cricket' | 'bee',
    profile: AmbientSoundscapeProfile,
    listener: SpatialListenerPose
  ) {
    if (!ctx || !insectBusGain || muted || paused) return;
    if (ctx.state !== 'running') return;
    if (activeInsectVoices >= MAX_ACTIVE_INSECT_VOICES) return;

    const now = ctx.currentTime;
    const fxLen = Math.hypot(listener.forwardX, listener.forwardZ) || 1;
    const fwdX = listener.forwardX / fxLen;
    const fwdZ = listener.forwardZ / fxLen;
    const rightX = -fwdZ;
    const rightZ = fwdX;

    const side = Math.random() < 0.5 ? -1 : 1;
    const latDist = 4.5 + Math.random() * 11.0;
    const fwdDist = -3.0 + Math.random() * 16.0;
    const ix = listener.x + rightX * side * latDist + fwdX * fwdDist;
    const iy = Math.max(0.4, listener.y - 0.6 + Math.random() * 1.4);
    const iz = listener.z + rightZ * side * latDist + fwdZ * fwdDist;

    const panner = createSpatialPanner(ctx, 5, 42, 1.35);
    setPannerPosition(panner, ix, iy, iz, now, 0);

    const voiceGain = ctx.createGain();
    const nodesToCleanup: AudioNode[] = [voiceGain, panner];
    let latestEndTime = now + 0.5;

    if (kind === 'cricket') {
      const band = ctx.createBiquadFilter();
      band.type = 'bandpass';
      const carrierHz = 4150 + Math.random() * 520;
      band.frequency.value = carrierHz;
      band.Q.value = 8.0;
      voiceGain.gain.value = 0.055 * profile.insectGain * (0.75 + Math.random() * 0.45);
      voiceGain.connect(band);
      band.connect(panner);
      panner.connect(insectBusGain);
      nodesToCleanup.push(band);

      const pulses = 3 + Math.floor(Math.random() * 3);
      for (let i = 0; i < pulses; i++) {
        const t0 = now + i * 0.068;
        const tEnd = t0 + 0.044;
        latestEndTime = Math.max(latestEndTime, tEnd + 0.05);
        const osc = ctx.createOscillator();
        osc.type = 'sine';
        osc.frequency.setValueAtTime(carrierHz, t0);
        const env = ctx.createGain();
        env.gain.setValueAtTime(0.0001, t0);
        env.gain.exponentialRampToValueAtTime(0.85, t0 + 0.008);
        env.gain.exponentialRampToValueAtTime(0.0001, tEnd);
        osc.connect(env);
        env.connect(voiceGain);
        osc.start(t0);
        osc.stop(tEnd + 0.015);
        nodesToCleanup.push(osc, env);
      }
    } else {
      // Warm daytime meadow bee / pollinator hum passing briefly by the verge
      const filter = ctx.createBiquadFilter();
      filter.type = 'bandpass';
      filter.frequency.value = 540;
      filter.Q.value = 1.6;
      voiceGain.gain.value = 0.048 * profile.insectGain * (0.7 + Math.random() * 0.5);
      voiceGain.connect(filter);
      filter.connect(panner);
      panner.connect(insectBusGain);
      nodesToCleanup.push(filter);

      const dur = 0.55 + Math.random() * 0.5;
      const tEnd = now + dur;
      latestEndTime = tEnd + 0.06;

      const osc = ctx.createOscillator();
      osc.type = 'sawtooth';
      const baseFreq = 195 + Math.random() * 48;
      osc.frequency.setValueAtTime(baseFreq * 1.05, now);
      osc.frequency.linearRampToValueAtTime(baseFreq * 0.94, tEnd);

      const env = ctx.createGain();
      env.gain.setValueAtTime(0.0001, now);
      env.gain.exponentialRampToValueAtTime(0.7, now + dur * 0.38);
      env.gain.exponentialRampToValueAtTime(0.0001, tEnd);

      osc.connect(env);
      env.connect(voiceGain);
      osc.start(now);
      osc.stop(tEnd + 0.02);
      nodesToCleanup.push(osc, env);
    }

    activeInsectVoices++;
    const cleanupDelayMs = Math.max(160, Math.ceil((latestEndTime - now + 0.08) * 1000));
    window.setTimeout(() => {
      activeInsectVoices = Math.max(0, activeInsectVoices - 1);
      for (let i = 0; i < nodesToCleanup.length; i++) {
        try {
          nodesToCleanup[i].disconnect();
        } catch {
          // Already disconnected
        }
      }
    }, cleanupDelayMs);
  }

  function update(params: AudioUpdateParams) {
    // Always compute spatial canopy selection & ambient soundscape profile so diagnostics stay fresh
    const canopySelection = selectSpatialWindCanopies(params.listener, treeAnchors);
    const profile = computeAmbientSoundscapeProfile({
      timeOfDay: params.timeOfDay,
      weather: params.weather,
      windStrength: params.windStrength,
      rainIntensity: params.rainIntensity,
      daylightFactor: params.daylightFactor,
      foliageDensity: canopySelection.foliageDensity,
      speedMs: params.speedMs,
      routeId: params.routeId,
    });
    lastProfile = profile;

    if (
      !ctx ||
      !chainSrc ||
      !chainFilter ||
      !chainGain ||
      !freehubSrc ||
      !freehubFilter ||
      !freehubGain ||
      !tireFilter ||
      !tireGain ||
      !rainGain ||
      !bikeWindFilter ||
      !bikeWindGain ||
      !valleyWindFilter ||
      !valleyWindGain ||
      !birdBusGain ||
      !insectBusGain ||
      !cicadaGain ||
      !cicadaBandpass
    ) {
      return;
    }

    const now = ctx.currentTime;

    // 1. Sync 3D Web Audio listener to the live Three.js camera
    setAudioListenerPose(ctx.listener, params.listener, now);

    // 2. Authentic Road Cycling Acoustics: chain whirr, 36T freehub pawl ratchet, 700x28c tire sizzle, helmet wind
    const absSpeed = Math.max(0, Math.abs(params.speedMs));
    const speedRatio = Math.min(1, absSpeed / 20.5);
    const wheelRps = absSpeed / 2.105; // 700x28c revolutions per second
    const liveCadenceRpm =
      params.cadenceRpm !== undefined ? Math.max(0, params.cadenceRpm) : params.rpm * 110;
    const isPedaling = params.throttle > 0 && absSpeed > 0.25 && liveCadenceRpm > 5;
    const isCoasting = !isPedaling && absSpeed > 1.2;

    // Advance rhythmic dual-leg pedal stroke phase (2 torque peaks per crank rev)
    if (isPedaling && params.dt > 0) {
      pedalStrokePhase = (pedalStrokePhase + (liveCadenceRpm / 60) * params.dt * Math.PI * 2) % (Math.PI * 2);
    }
    const cadenceNorm = Math.min(1, liveCadenceRpm / 115);
    const strokePulse = 0.72 + 0.28 * Math.sin(pedalStrokePhase * 2);
    const gearRatio = params.gearRatio ?? 2.4;

    // Soft brushed chain & jockey-wheel whirr (higher speed/cadence raises texture rate slightly)
    const chainRate = Math.max(0.55, Math.min(2.2, 0.65 + cadenceNorm * 0.95 + Math.min(0.4, gearRatio * 0.08)));
    chainSrc.playbackRate.setTargetAtTime(chainRate, now, 0.07);
    chainFilter.frequency.setTargetAtTime(2200 + cadenceNorm * 1650 + speedRatio * 450, now, 0.07);
    const targetChainGain = isPedaling
      ? (0.014 + cadenceNorm * 0.022) * strokePulse
      : 0.0;
    chainGain.gain.setTargetAtTime(targetChainGain, now, 0.05);

    // Precision 36-tooth rear freehub pawl clicks when coasting, silent immediately on pedaling
    const hubRate = Math.max(0.24, Math.min(4.6, wheelRps * 0.88));
    freehubSrc.playbackRate.setTargetAtTime(hubRate, now, 0.04);
    freehubFilter.frequency.setTargetAtTime(3050 + speedRatio * 1450, now, 0.06);
    const targetFreehubGain = isCoasting
      ? Math.min(0.14, 0.038 + Math.pow(speedRatio, 0.75) * 0.085)
      : 0.0;
    freehubGain.gain.setTargetAtTime(targetFreehubGain, now, 0.035);

    // 700x28c road tire sizzle on tarmac (or gravel/grass crunch off-road + wet spray hiss in rain)
    const wetBoost = 1 + params.rainIntensity * 0.85;
    if (params.onRoad) {
      tireFilter.frequency.setTargetAtTime(1450 + speedRatio * 1450 + params.rainIntensity * 650, now, 0.08);
      tireFilter.Q.setTargetAtTime(0.85, now, 0.1);
      tireGain.gain.setTargetAtTime(
        absSpeed > 0.4 ? Math.min(0.11, (0.009 + Math.pow(speedRatio, 1.25) * 0.052) * wetBoost) : 0,
        now,
        0.07
      );
    } else {
      tireFilter.frequency.setTargetAtTime(520 + speedRatio * 480, now, 0.08);
      tireFilter.Q.setTargetAtTime(0.65, now, 0.1);
      tireGain.gain.setTargetAtTime(
        absSpeed > 0.4 ? Math.min(0.16, 0.028 + Math.pow(speedRatio, 1.0) * 0.088) : 0,
        now,
        0.07
      );
    }

    // Silky aerodynamic helmet/ear wind rush (zero low-frequency cabin boom)
    const aeroWindGain = Math.pow(speedRatio, 1.65) * 0.115 + profile.speedWindGain * 0.25;
    bikeWindFilter.frequency.setTargetAtTime(
      Math.max(420, Math.min(1850, 460 + speedRatio * 980 + params.windStrength * 260)),
      now,
      0.09
    );
    bikeWindGain.gain.setTargetAtTime(absSpeed > 1.8 ? aeroWindGain : 0, now, 0.09);
    rainGain.gain.setTargetAtTime(params.rainIntensity * 0.24, now, 0.12);

    // Naturally duck delicate ambient birds & insects as rider speed wind rises
    birdBusGain.gain.setTargetAtTime(0.92 * profile.speedAmbientDuck, now, 0.14);
    insectBusGain.gain.setTargetAtTime(0.88 * profile.speedAmbientDuck, now, 0.14);

    // Warm daytime summer cicada / meadow shimmer chorus
    const cicadaSwell = 0.8 + 0.2 * Math.sin(params.elapsed * 0.55);
    cicadaBandpass.frequency.setTargetAtTime(4650 + Math.sin(params.elapsed * 0.32) * 260, now, 0.25);
    cicadaGain.gain.setTargetAtTime(
      profile.dayInsectMix * profile.insectGain * 0.058 * cicadaSwell,
      now,
      0.24
    );

    // 3. Spatial 3D Wind Rustling through the 3 nearest distributed tree canopies
    for (let i = 0; i < canopyEmitters.length; i++) {
      const emitter = canopyEmitters[i];
      const canopy = canopySelection.canopies[i];
      setPannerPosition(emitter.panner, canopy.x, canopy.y, canopy.z, now, 0.18);

      const gust = computeGustEnvelope(
        params.elapsed,
        profile.windGustRateHz,
        profile.windGustDepth,
        emitter.phaseOffset
      );
      const canopyScaleBoost = 0.85 + Math.min(0.45, canopy.scale * 0.25);
      const speedCanopyBoost = 1.0 + speedRatio * 0.42;
      const targetGain = profile.windRustleGain * gust * canopyScaleBoost * speedCanopyBoost;
      const targetFreq = Math.min(
        4200,
        Math.max(420, profile.windRustleFilterHz * emitter.freqScale * (0.86 + gust * 0.16) * (1 + speedRatio * 0.12))
      );

      emitter.bandpass.frequency.setTargetAtTime(targetFreq, now, 0.16);
      emitter.bandpass.Q.setTargetAtTime(profile.windRustleQ, now, 0.18);
      emitter.gain.gain.setTargetAtTime(targetGain, now, 0.14);
    }

    // Subtle looping woodland birdsong & wind-rustling-through-trees beds (speed-modulated)
    if (birdLoopGain) {
      birdLoopGain.gain.setTargetAtTime(profile.ambientLoopBirdGain, now, 0.18);
    }
    if (treeRustleLoopGain && treeRustleLoopFilter) {
      const loopGust = computeGustEnvelope(
        params.elapsed,
        profile.windGustRateHz * 0.85,
        profile.windGustDepth * 0.65,
        1.1
      );
      treeRustleLoopFilter.frequency.setTargetAtTime(
        Math.min(2800, profile.windRustleFilterHz * (0.92 + speedRatio * 0.28)),
        now,
        0.18
      );
      treeRustleLoopGain.gain.setTargetAtTime(
        profile.ambientLoopTreeWindGain * loopGust,
        now,
        0.16
      );
    }

    // Open-valley low-mid wind swell (gently reinforced by bike movement)
    const valleyGust = computeGustEnvelope(
      params.elapsed,
      profile.windGustRateHz * 0.72,
      profile.windGustDepth * 0.85,
      2.6
    );
    valleyWindFilter.frequency.setTargetAtTime(
      240 + (profile.windRustleIntensity * 260 + speedRatio * 140) * valleyGust,
      now,
      0.22
    );
    valleyWindGain.gain.setTargetAtTime(
      profile.windValleySwellGain * (1 + speedRatio * 0.25) * valleyGust,
      now,
      0.2
    );

    // 4. Spatial Bird & Insect Chorus Schedulers (respond immediately to time-of-day, weather & speed)
    if (!muted && !paused && params.dt > 0 && ctx.state === 'running') {
      if (profile.birdChirpRateHz > 0.001) {
        const meanInterval = 1 / profile.birdChirpRateHz;
        // Clamp countdown if time/weather just shifted to a much livelier period (e.g. Night -> Dawn)
        if (nextBirdDelaySec > meanInterval * 1.45) {
          nextBirdDelaySec = meanInterval * (0.3 + Math.random() * 0.55);
        }
        nextBirdDelaySec -= params.dt;
        if (nextBirdDelaySec <= 0) {
          const anchor = pickSpatialBirdAnchor(
            params.listener,
            treeAnchors,
            Math.random(),
            Math.random()
          );
          const species = pickWeightedBirdSpecies(profile.birdSpeciesWeights, Math.random());
          triggerSpatialBirdPhrase(species, anchor, profile, params.listener);

          // Exponential-like natural spacing between calls so the chorus feels organic
          const jitter = 0.45 + Math.random() * 1.15;
          nextBirdDelaySec = Math.max(0.55, meanInterval * jitter);
        }
      } else {
        nextBirdDelaySec = 1.2;
      }

      if (profile.insectChirpRateHz > 0.001) {
        const meanInsectInterval = 1 / profile.insectChirpRateHz;
        if (nextInsectDelaySec > meanInsectInterval * 1.45) {
          nextInsectDelaySec = meanInsectInterval * (0.25 + Math.random() * 0.5);
        }
        nextInsectDelaySec -= params.dt;
        if (nextInsectDelaySec <= 0) {
          const kind: 'cricket' | 'bee' =
            profile.nightInsectMix >= profile.dayInsectMix ? 'cricket' : 'bee';
          triggerSpatialInsectBurst(kind, profile, params.listener);
          const jitter = 0.5 + Math.random() * 1.1;
          nextInsectDelaySec = Math.max(0.5, meanInsectInterval * jitter);
        }
      } else {
        nextInsectDelaySec = 1.4;
      }
    }
  }

  /**
   * Synthesizes a tactile mechanical bicycle derailleur gear change:
   * 1) Sharp brifter lever pawl click (t = 0ms)
   * 2) Metallic chain engagement onto the rear cassette cog (t = 32ms)
   * 3) Heavier front derailleur cage thunk + chain slap when crossing 36T <-> 52T chainrings
   */
  function playGearShift(direction: 'up' | 'down', isChainringShift = false) {
    if (!ctx || !compressor || muted || paused) return;
    if (ctx.state !== 'running') return;
    const now = ctx.currentTime;

    // 1. Crisp shifter paddle micro-click
    const clickOsc = ctx.createOscillator();
    const clickGain = ctx.createGain();
    clickOsc.type = 'triangle';
    const clickFreq = direction === 'up' ? 3950 : 3350;
    clickOsc.frequency.setValueAtTime(clickFreq, now);
    clickOsc.frequency.exponentialRampToValueAtTime(1650, now + 0.014);
    clickGain.gain.setValueAtTime(0.0001, now);
    clickGain.gain.exponentialRampToValueAtTime(0.14, now + 0.002);
    clickGain.gain.exponentialRampToValueAtTime(0.0001, now + 0.018);
    clickOsc.connect(clickGain);
    clickGain.connect(compressor);
    clickOsc.start(now);
    clickOsc.stop(now + 0.022);

    // 2. Rear derailleur chain-drop metallic clack onto cassette cog
    const clackStart = now + 0.032;
    const clackOsc = ctx.createOscillator();
    const clackFilter = ctx.createBiquadFilter();
    const clackGain = ctx.createGain();
    clackOsc.type = 'square';
    clackOsc.frequency.setValueAtTime(direction === 'up' ? 1850 : 1480, clackStart);
    clackOsc.frequency.exponentialRampToValueAtTime(direction === 'up' ? 920 : 680, clackStart + 0.038);
    clackFilter.type = 'bandpass';
    clackFilter.frequency.value = direction === 'up' ? 2350 : 1750;
    clackFilter.Q.value = 2.4;
    clackGain.gain.setValueAtTime(0.0001, clackStart);
    clackGain.gain.exponentialRampToValueAtTime(0.16, clackStart + 0.004);
    clackGain.gain.exponentialRampToValueAtTime(0.0001, clackStart + 0.045);
    clackOsc.connect(clackFilter);
    clackFilter.connect(clackGain);
    clackGain.connect(compressor);
    clackOsc.start(clackStart);
    clackOsc.stop(clackStart + 0.05);

    // 3. Front derailleur 36T <-> 52T chainring shift thunk & secondary chain settle
    if (isChainringShift) {
      const thunkStart = now + 0.058;
      const thunkOsc = ctx.createOscillator();
      const thunkGain = ctx.createGain();
      thunkOsc.type = 'sine';
      thunkOsc.frequency.setValueAtTime(direction === 'up' ? 420 : 320, thunkStart);
      thunkOsc.frequency.exponentialRampToValueAtTime(145, thunkStart + 0.055);
      thunkGain.gain.setValueAtTime(0.0001, thunkStart);
      thunkGain.gain.exponentialRampToValueAtTime(0.22, thunkStart + 0.006);
      thunkGain.gain.exponentialRampToValueAtTime(0.0001, thunkStart + 0.068);
      thunkOsc.connect(thunkGain);
      thunkGain.connect(compressor);
      thunkOsc.start(thunkStart);
      thunkOsc.stop(thunkStart + 0.075);
    }
  }

  function playCheckpointChime(isLapComplete: boolean) {
    if (!ctx || !compressor || muted || paused) return;
    const now = ctx.currentTime;
    const notes = isLapComplete ? [523.25, 659.25, 783.99, 1046.5] : [587.33, 880.0];
    notes.forEach((freq, idx) => {
      if (!ctx || !compressor) return;
      const osc = ctx.createOscillator();
      const g = ctx.createGain();
      osc.type = 'triangle';
      osc.frequency.value = freq;
      const start = now + idx * 0.085;
      g.gain.setValueAtTime(0.001, start);
      g.gain.exponentialRampToValueAtTime(0.22, start + 0.02);
      g.gain.exponentialRampToValueAtTime(0.001, start + 0.42);
      osc.connect(g);
      g.connect(compressor);
      osc.start(start);
      osc.stop(start + 0.45);
    });
  }

  function playWallThud() {
    if (!ctx || !compressor || muted || paused) return;
    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    const g = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(115, now);
    osc.frequency.exponentialRampToValueAtTime(38, now + 0.16);
    g.gain.setValueAtTime(0.26, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.18);
    osc.connect(g);
    g.connect(compressor);
    osc.start(now);
    osc.stop(now + 0.2);
  }

  function playThunder() {
    if (!ctx || !compressor || muted || paused) return;
    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    const g = ctx.createGain();
    osc.type = 'sawtooth';
    osc.frequency.setValueAtTime(52, now);
    osc.frequency.exponentialRampToValueAtTime(24, now + 1.1);
    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.value = 110;
    g.gain.setValueAtTime(0.001, now);
    g.gain.linearRampToValueAtTime(0.26, now + 0.08);
    g.gain.exponentialRampToValueAtTime(0.001, now + 1.25);
    osc.connect(filter);
    filter.connect(g);
    g.connect(compressor);
    osc.start(now);
    osc.stop(now + 1.3);
  }

  function getAmbientState(): AmbientAudioDiagnostics {
    return {
      profile: lastProfile,
      activeBirdVoices,
      windEmitterCount: canopyEmitters.length,
    };
  }

  function dispose() {
    canopyEmitters = [];
    if (ctx) {
      ctx.close().catch(() => {});
      ctx = null;
    }
  }

  return {
    prewarm,
    unlock,
    setMuted,
    setPaused,
    setTreeAnchors,
    update,
    playGearShift,
    playCheckpointChime,
    playWallThud,
    playThunder,
    getAmbientState,
    dispose,
  };
}
