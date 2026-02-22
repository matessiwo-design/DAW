import { useState, useEffect, useRef, useCallback } from 'react';

// ============================================================
// CONSTANTS
// ============================================================
const STEPS_PER_BAR = 16;
const BEATS_PER_BAR = 4;
const PIXELS_PER_BAR = 240;
const PIXELS_PER_STEP = PIXELS_PER_BAR / STEPS_PER_BAR;
const TRACK_HEIGHT = 90;
const HEADER_WIDTH = 220;

// ============================================================
// STYLES (Dark Theme)
// ============================================================
const STYLES = {
  background: '#0d0d1a',
  panel: '#12121f',
  track: '#16162a',
  border: '#2a2a4a',
  text: '#e0e0ff',
  muted: '#555555',
  accent: '#00d4ff',
  red: '#e74c3c',
  green: '#2ecc71',
  yellow: '#f1c40f',
};

const TRACK_COLORS = [
  '#e74c3c', '#e67e22', '#f1c40f', '#2ecc71',
  '#3498db', '#9b59b6', '#1abc9c', '#e91e63',
];

// ============================================================
// FX DEFINITIONS
// ============================================================
const FX_DEFINITIONS = {
  reverb: {
    label: 'Reverb',
    params: {
      mix: { min: 0, max: 1, default: 0.3, label: 'Mix' },
      decay: { min: 0.1, max: 8, default: 2.0, label: 'Decay' },
    },
  },
  compressor: {
    label: 'Compressor',
    params: {
      threshold: { min: -60, max: 0, default: -24, label: 'Threshold' },
      ratio: { min: 1, max: 20, default: 4, label: 'Ratio' },
      makeup: { min: 0, max: 24, default: 0, label: 'Makeup' },
    },
  },
  eq: {
    label: 'EQ',
    params: {
      low: { min: -12, max: 12, default: 0, label: 'Low' },
      mid: { min: -12, max: 12, default: 0, label: 'Mid' },
      high: { min: -12, max: 12, default: 0, label: 'High' },
    },
  },
  limiter: {
    label: 'Limiter',
    params: {
      ceiling: { min: -20, max: 0, default: -1, label: 'Ceiling' },
      release: { min: 0.01, max: 0.5, default: 0.05, label: 'Release' },
    },
  },
  delay: {
    label: 'Delay',
    params: {
      time: { min: 0.05, max: 1, default: 0.3, label: 'Time' },
      feedback: { min: 0, max: 0.9, default: 0.4, label: 'Feedback' },
      mix: { min: 0, max: 1, default: 0.3, label: 'Mix' },
    },
  },
};

// ============================================================
// AUDIO CONTEXT SINGLETON
// ============================================================
let _audioContext = null;
const getAudioContext = () => {
  if (!_audioContext) _audioContext = new AudioContext();
  return _audioContext;
};

// ============================================================
// SYNTH SOUND GENERATORS
// ============================================================
function generateKickBuffer(audioContext) {
  const sampleRate = audioContext.sampleRate;
  const duration = 0.5;
  const length = Math.ceil(sampleRate * duration);
  const buffer = audioContext.createBuffer(1, length, sampleRate);
  const data = buffer.getChannelData(0);
  for (let i = 0; i < length; i++) {
    const t = i / sampleRate;
    const frequency = 150 * Math.pow(0.001, t / duration);
    data[i] = Math.sin(2 * Math.PI * frequency * t) * Math.exp(-t * 8);
  }
  return buffer;
}

function generateSnareBuffer(audioContext) {
  const sampleRate = audioContext.sampleRate;
  const duration = 0.3;
  const length = Math.ceil(sampleRate * duration);
  const buffer = audioContext.createBuffer(1, length, sampleRate);
  const data = buffer.getChannelData(0);
  for (let i = 0; i < length; i++) {
    const t = i / sampleRate;
    const noise = Math.random() * 2 - 1;
    const sine = Math.sin(2 * Math.PI * 200 * t);
    data[i] = (noise * 0.7 + sine * 0.3) * Math.exp(-t * 12);
  }
  return buffer;
}

function generateHihatBuffer(audioContext) {
  const sampleRate = audioContext.sampleRate;
  const duration = 0.1;
  const length = Math.ceil(sampleRate * duration);
  const buffer = audioContext.createBuffer(1, length, sampleRate);
  const data = buffer.getChannelData(0);
  for (let i = 0; i < length; i++) {
    const t = i / sampleRate;
    data[i] = (Math.random() * 2 - 1) * Math.exp(-t * 40);
  }
  return buffer;
}

function generateToneBuffer(audioContext) {
  const sampleRate = audioContext.sampleRate;
  const duration = 0.4;
  const length = Math.ceil(sampleRate * duration);
  const buffer = audioContext.createBuffer(1, length, sampleRate);
  const data = buffer.getChannelData(0);
  for (let i = 0; i < length; i++) {
    const t = i / sampleRate;
    data[i] = Math.sin(2 * Math.PI * 440 * t) * Math.exp(-t * 6);
  }
  return buffer;
}

function generateSynthBuffer(audioContext, name) {
  switch (name.toLowerCase()) {
    case 'kick': return generateKickBuffer(audioContext);
    case 'snare': return generateSnareBuffer(audioContext);
    case 'hihat':
    case 'hi-hat': return generateHihatBuffer(audioContext);
    case 'tone': return generateToneBuffer(audioContext);
    default: return generateToneBuffer(audioContext);
  }
}

// ============================================================
// BUILD FX AUDIO NODES
// ============================================================
function buildSingleFxNodes(audioContext, fx) {
  if (!fx || !fx.on) return null;
  if (!FX_DEFINITIONS[fx.type]) return null;

  switch (fx.type) {
    case 'reverb': {
      const impulseLength = Math.max(1, Math.ceil(audioContext.sampleRate * (fx.decay || 2.0)));
      const impulseBuffer = audioContext.createBuffer(2, impulseLength, audioContext.sampleRate);
      for (let channel = 0; channel < 2; channel++) {
        const impulseData = impulseBuffer.getChannelData(channel);
        for (let i = 0; i < impulseLength; i++) {
          impulseData[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / impulseLength, 2);
        }
      }
      const convolver = audioContext.createConvolver();
      convolver.buffer = impulseBuffer;
      const dryGain = audioContext.createGain();
      const wetGain = audioContext.createGain();
      const mixValue = fx.mix !== undefined ? fx.mix : 0.3;
      dryGain.gain.value = 1 - mixValue;
      wetGain.gain.value = mixValue;
      const inputNode = audioContext.createGain();
      const outputNode = audioContext.createGain();
      inputNode.connect(dryGain);
      inputNode.connect(convolver);
      convolver.connect(wetGain);
      dryGain.connect(outputNode);
      wetGain.connect(outputNode);
      return { input: inputNode, output: outputNode };
    }
    case 'compressor': {
      const compressor = audioContext.createDynamicsCompressor();
      compressor.threshold.value = fx.threshold !== undefined ? fx.threshold : -24;
      compressor.ratio.value = fx.ratio !== undefined ? fx.ratio : 4;
      compressor.attack.value = 0.003;
      compressor.release.value = 0.25;
      const makeupGain = audioContext.createGain();
      makeupGain.gain.value = Math.pow(10, (fx.makeup || 0) / 20);
      compressor.connect(makeupGain);
      return { input: compressor, output: makeupGain };
    }
    case 'eq': {
      const lowFilter = audioContext.createBiquadFilter();
      lowFilter.type = 'lowshelf';
      lowFilter.frequency.value = 200;
      lowFilter.gain.value = fx.low || 0;
      const midFilter = audioContext.createBiquadFilter();
      midFilter.type = 'peaking';
      midFilter.frequency.value = 1000;
      midFilter.gain.value = fx.mid || 0;
      const highFilter = audioContext.createBiquadFilter();
      highFilter.type = 'highshelf';
      highFilter.frequency.value = 4000;
      highFilter.gain.value = fx.high || 0;
      lowFilter.connect(midFilter);
      midFilter.connect(highFilter);
      return { input: lowFilter, output: highFilter };
    }
    case 'limiter': {
      const limiter = audioContext.createDynamicsCompressor();
      limiter.threshold.value = fx.ceiling !== undefined ? fx.ceiling : -1;
      limiter.knee.value = 0;
      limiter.ratio.value = 20;
      limiter.attack.value = 0.001;
      limiter.release.value = fx.release !== undefined ? fx.release : 0.05;
      return { input: limiter, output: limiter };
    }
    case 'delay': {
      const delayNode = audioContext.createDelay(2.0);
      const feedbackGain = audioContext.createGain();
      const wetGain = audioContext.createGain();
      const dryGain = audioContext.createGain();
      const inputNode = audioContext.createGain();
      const outputNode = audioContext.createGain();
      delayNode.delayTime.value = fx.time !== undefined ? fx.time : 0.3;
      feedbackGain.gain.value = fx.feedback !== undefined ? fx.feedback : 0.4;
      const mixVal = fx.mix !== undefined ? fx.mix : 0.3;
      wetGain.gain.value = mixVal;
      dryGain.gain.value = 1 - mixVal;
      inputNode.connect(dryGain);
      inputNode.connect(delayNode);
      delayNode.connect(feedbackGain);
      feedbackGain.connect(delayNode);
      delayNode.connect(wetGain);
      dryGain.connect(outputNode);
      wetGain.connect(outputNode);
      return { input: inputNode, output: outputNode };
    }
    default:
      return null;
  }
}

function connectThroughFxChain(audioContext, fxSlots, sourceNode, destinationNode) {
  let currentNode = sourceNode;
  const activeFx = fxSlots.filter(fx => fx && fx.on);
  for (const fx of activeFx) {
    const fxNodes = buildSingleFxNodes(audioContext, fx);
    if (fxNodes) {
      currentNode.connect(fxNodes.input);
      currentNode = fxNodes.output;
    }
  }
  currentNode.connect(destinationNode);
}

// ============================================================
// WAV ENCODER
// ============================================================
function bufferToWav(audioBuffer) {
  const numChannels = audioBuffer.numberOfChannels;
  const sampleRate = audioBuffer.sampleRate;
  const bitDepth = 16;
  const bytesPerSample = bitDepth / 8;
  const blockAlign = numChannels * bytesPerSample;
  const numFrames = audioBuffer.length;
  const dataSize = numFrames * blockAlign;
  const bufferLength = 44 + dataSize;
  const arrayBuffer = new ArrayBuffer(bufferLength);
  const view = new DataView(arrayBuffer);

  function writeString(offset, string) {
    for (let i = 0; i < string.length; i++) {
      view.setUint8(offset + i, string.charCodeAt(i));
    }
  }

  writeString(0, 'RIFF');
  view.setUint32(4, bufferLength - 8, true);
  writeString(8, 'WAVE');
  writeString(12, 'fmt ');
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, numChannels, true);
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * blockAlign, true);
  view.setUint16(32, blockAlign, true);
  view.setUint16(34, bitDepth, true);
  writeString(36, 'data');
  view.setUint32(40, dataSize, true);

  const channels = [];
  for (let ch = 0; ch < numChannels; ch++) {
    channels.push(audioBuffer.getChannelData(ch));
  }

  let offset = 44;
  for (let i = 0; i < numFrames; i++) {
    for (let ch = 0; ch < numChannels; ch++) {
      const sample = Math.max(-1, Math.min(1, channels[ch][i]));
      const intSample = sample < 0 ? sample * 0x8000 : sample * 0x7FFF;
      view.setInt16(offset, intSample, true);
      offset += 2;
    }
  }

  return new Blob([arrayBuffer], { type: 'audio/wav' });
}

// ============================================================
// UTILITY
// ============================================================
let _nextId = 100;
function nextId() { return String(++_nextId); }
function clamp(value, min, max) { return Math.max(min, Math.min(max, value)); }

// ============================================================
// DEFAULT TRACKS
// ============================================================
const defaultTracks = [
  {
    id: 1, kind: 'seq', name: 'Kick', color: '#e74c3c',
    volume: 0.8, pan: 0, mute: false, solo: false, bars: 1,
    steps: [true,false,false,false,true,false,false,false,true,false,false,false,true,false,false,false],
    audioBuffer: null, fxSlots: Array(5).fill(null),
  },
  {
    id: 2, kind: 'seq', name: 'Snare', color: '#f1c40f',
    volume: 0.8, pan: 0, mute: false, solo: false, bars: 1,
    steps: [false,false,false,false,true,false,false,false,false,false,false,false,true,false,false,false],
    audioBuffer: null, fxSlots: Array(5).fill(null),
  },
  {
    id: 3, kind: 'seq', name: 'Hi-Hat', color: '#2ecc71',
    volume: 0.8, pan: 0, mute: false, solo: false, bars: 1,
    steps: [true,false,true,false,true,false,true,false,true,false,true,false,true,false,true,false],
    audioBuffer: null, fxSlots: Array(5).fill(null),
  },
];

// ============================================================
// KNOB COMPONENT
// ============================================================
function Knob({ value, min, max, onChange, size = 34, label, color = STYLES.accent }) {
  const dragging = useRef(false);
  const startY = useRef(0);
  const startValue = useRef(0);

  const handleMouseDown = useCallback((e) => {
    e.preventDefault();
    e.stopPropagation();
    dragging.current = true;
    startY.current = e.clientY;
    startValue.current = value;

    const handleMouseMove = (moveEvent) => {
      if (!dragging.current) return;
      const delta = (startY.current - moveEvent.clientY) / 120;
      const newValue = clamp(startValue.current + delta * (max - min), min, max);
      onChange(newValue);
    };

    const handleMouseUp = () => {
      dragging.current = false;
      document.removeEventListener('mousemove', handleMouseMove);
      document.removeEventListener('mouseup', handleMouseUp);
    };

    document.addEventListener('mousemove', handleMouseMove);
    document.addEventListener('mouseup', handleMouseUp);
  }, [value, min, max, onChange]);

  const ratio = (value - min) / (max - min);
  const angle = -135 + ratio * 270;
  const r = size / 2 - 4;
  const cx = size / 2;
  const cy = size / 2;
  const rad = (angle * Math.PI) / 180;
  const lineX = cx + Math.cos(rad) * r * 0.8;
  const lineY = cy + Math.sin(rad) * r * 0.8;

  const startAngleRad = (-135 * Math.PI) / 180;
  const arcX1 = cx + Math.cos(startAngleRad) * r;
  const arcY1 = cy + Math.sin(startAngleRad) * r;
  const arcX2 = cx + Math.cos(rad) * r;
  const arcY2 = cy + Math.sin(rad) * r;
  const largeArc = ratio * 270 > 180 ? 1 : 0;

  return (
    <div style={{ display: 'inline-flex', flexDirection: 'column', alignItems: 'center', gap: 1, cursor: 'ns-resize' }}>
      <svg width={size} height={size} onMouseDown={handleMouseDown} style={{ cursor: 'ns-resize' }}>
        <circle cx={cx} cy={cy} r={r} fill="#1a1a2e" stroke={STYLES.border} strokeWidth={2} />
        {ratio > 0.001 && (
          <path
            d={`M ${arcX1} ${arcY1} A ${r} ${r} 0 ${largeArc} 1 ${arcX2} ${arcY2}`}
            fill="none"
            stroke={color}
            strokeWidth={2.5}
            strokeLinecap="round"
          />
        )}
        <line x1={cx} y1={cy} x2={lineX} y2={lineY} stroke={STYLES.text} strokeWidth={2} strokeLinecap="round" />
      </svg>
      {label && <span style={{ fontSize: 8, color: STYLES.muted, userSelect: 'none' }}>{label}</span>}
    </div>
  );
}

// ============================================================
// WAVEFORM COMPONENT
// ============================================================
function Waveform({ audioBuffer, width, height, color }) {
  const canvasRef = useRef(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas || !audioBuffer || width < 1) return;
    const ctx = canvas.getContext('2d');
    ctx.clearRect(0, 0, width, height);
    const data = audioBuffer.getChannelData(0);
    const step = Math.ceil(data.length / width);
    const mid = height / 2;
    ctx.fillStyle = color || STYLES.accent;
    ctx.globalAlpha = 0.7;
    for (let x = 0; x < width; x++) {
      let minVal = 1;
      let maxVal = -1;
      const startSample = x * step;
      const endSample = Math.min(startSample + step, data.length);
      for (let j = startSample; j < endSample; j++) {
        if (data[j] < minVal) minVal = data[j];
        if (data[j] > maxVal) maxVal = data[j];
      }
      const y1 = mid + minVal * mid * 0.9;
      const y2 = mid + maxVal * mid * 0.9;
      ctx.fillRect(x, y1, 1, Math.max(1, y2 - y1));
    }
    ctx.globalAlpha = 1;
  }, [audioBuffer, width, height, color]);

  return <canvas ref={canvasRef} width={width} height={height} style={{ display: 'block' }} />;
}

// ============================================================
// VU METER COMPONENT
// ============================================================
function VUMeter({ level = 0, height = 60, width = 6, vertical = true }) {
  const segments = 10;
  const activeSegments = Math.round(level * segments);

  if (!vertical) {
    return (
      <div style={{ display: 'flex', gap: 1, alignItems: 'center' }}>
        {Array.from({ length: segments }, (_, i) => {
          let segColor = STYLES.green;
          if (i >= 7) segColor = STYLES.red;
          else if (i >= 5) segColor = STYLES.yellow;
          return (
            <div key={i} style={{
              width: 3, height: 6, borderRadius: 1,
              background: i < activeSegments ? segColor : '#1a1a2e',
            }} />
          );
        })}
      </div>
    );
  }

  return (
    <div style={{ display: 'flex', flexDirection: 'column-reverse', gap: 1, height }}>
      {Array.from({ length: segments }, (_, i) => {
        let segColor = STYLES.green;
        if (i >= 7) segColor = STYLES.red;
        else if (i >= 5) segColor = STYLES.yellow;
        return (
          <div key={i} style={{
            width, flex: 1, borderRadius: 1,
            background: i < activeSegments ? segColor : '#1a1a2e',
          }} />
        );
      })}
    </div>
  );
}

// ============================================================
// FX PANEL COMPONENT
// ============================================================
function FXPanel({ fxSlots, onUpdateFx, onRemoveFx, onAddFx }) {
  const [expandedSlot, setExpandedSlot] = useState(null);
  const [dropdownSlot, setDropdownSlot] = useState(null);

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 3 }}>
      {fxSlots.map((fx, index) => {
        if (!fx) {
          return (
            <div key={index} style={{ position: 'relative' }}>
              <button
                onClick={() => setDropdownSlot(dropdownSlot === index ? null : index)}
                style={{
                  background: '#1a1a2e', border: `1px solid ${STYLES.border}`, color: STYLES.muted,
                  padding: '2px 6px', fontSize: 9, cursor: 'pointer', width: '100%',
                  textAlign: 'left', borderRadius: 2,
                }}
              >
                + Insert {index + 1}
              </button>
              {dropdownSlot === index && (
                <div style={{
                  position: 'absolute', top: '100%', left: 0, zIndex: 1000,
                  background: STYLES.panel, border: `1px solid ${STYLES.border}`,
                  borderRadius: 4, padding: 2, minWidth: 110,
                }}>
                  {Object.entries(FX_DEFINITIONS).map(([key, def]) => (
                    <button
                      key={key}
                      onClick={() => {
                        const params = {};
                        Object.entries(def.params).forEach(([pKey, pDef]) => { params[pKey] = pDef.default; });
                        onAddFx(index, { id: nextId(), type: key, on: true, ...params });
                        setDropdownSlot(null);
                      }}
                      style={{
                        display: 'block', width: '100%', background: 'transparent', border: 'none',
                        color: STYLES.text, padding: '3px 8px', fontSize: 10, cursor: 'pointer',
                        textAlign: 'left', borderRadius: 2,
                      }}
                      onMouseEnter={(e) => { e.target.style.background = STYLES.border; }}
                      onMouseLeave={(e) => { e.target.style.background = 'transparent'; }}
                    >
                      {def.label}
                    </button>
                  ))}
                </div>
              )}
            </div>
          );
        }

        const def = FX_DEFINITIONS[fx.type];
        return (
          <div key={fx.id} style={{
            background: '#1a1a2e', border: `1px solid ${STYLES.border}`, borderRadius: 3, padding: 3,
          }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 3 }}>
              <div style={{
                width: 6, height: 6, borderRadius: '50%',
                background: fx.on ? STYLES.green : STYLES.muted,
              }} />
              <span
                style={{ fontSize: 9, color: STYLES.text, cursor: 'pointer', flex: 1 }}
                onClick={() => setExpandedSlot(expandedSlot === index ? null : index)}
              >
                {def?.label || fx.type}
              </span>
              <button
                onClick={() => onUpdateFx(index, { ...fx, on: !fx.on })}
                style={{
                  background: fx.on ? STYLES.green : STYLES.muted, border: 'none',
                  color: '#fff', fontSize: 7, padding: '1px 3px', borderRadius: 2, cursor: 'pointer',
                }}
              >
                {fx.on ? 'ON' : 'OFF'}
              </button>
              <button
                onClick={() => onRemoveFx(index)}
                style={{
                  background: 'transparent', border: 'none', color: STYLES.red,
                  fontSize: 10, cursor: 'pointer', padding: '0 2px',
                }}
              >
                ✕
              </button>
            </div>
            {expandedSlot === index && def && (
              <div style={{ display: 'flex', gap: 4, marginTop: 4, flexWrap: 'wrap', justifyContent: 'center' }}>
                {Object.entries(def.params).map(([paramKey, paramDef]) => (
                  <Knob
                    key={paramKey}
                    value={fx[paramKey] !== undefined ? fx[paramKey] : paramDef.default}
                    min={paramDef.min}
                    max={paramDef.max}
                    onChange={(newVal) => onUpdateFx(index, { ...fx, [paramKey]: newVal })}
                    size={26}
                    label={paramDef.label}
                  />
                ))}
              </div>
            )}
          </div>
        );
      })}
    </div>
  );
}

// ============================================================
// TRACK HEADER COMPONENT
// ============================================================
function TrackHeader({
  track, onUpdateTrack, onDeleteTrack, onStartRecording, onStopRecording,
  onLoadFile, onGenerateSound, recordingState, vuLevel,
}) {
  const [editingName, setEditingName] = useState(false);
  const [nameValue, setNameValue] = useState(track.name);
  const [showFx, setShowFx] = useState(false);
  const fileInputRef = useRef(null);
  const isRecording = recordingState.active && recordingState.trackId === track.id;

  const handleFxChange = (slotIndex, fx) => {
    const newSlots = [...track.fxSlots];
    newSlots[slotIndex] = fx;
    onUpdateTrack(track.id, { fxSlots: newSlots });
  };

  return (
    <div style={{
      height: TRACK_HEIGHT, background: STYLES.panel,
      borderBottom: `1px solid ${STYLES.border}`,
      display: 'flex', position: 'relative', overflow: 'visible',
    }}>
      <div style={{ width: 4, background: track.color, flexShrink: 0 }} />

      <div style={{ flex: 1, padding: '3px 6px', display: 'flex', flexDirection: 'column', gap: 1, minWidth: 0 }}>
        {/* Row 1: Name + VU + Delete */}
        <div style={{ display: 'flex', alignItems: 'center', gap: 4 }}>
          {editingName ? (
            <input
              value={nameValue}
              onChange={(e) => setNameValue(e.target.value)}
              onBlur={() => { onUpdateTrack(track.id, { name: nameValue }); setEditingName(false); }}
              onKeyDown={(e) => { if (e.key === 'Enter') { onUpdateTrack(track.id, { name: nameValue }); setEditingName(false); } }}
              autoFocus
              style={{
                background: '#1a1a2e', border: `1px solid ${STYLES.accent}`, color: STYLES.text,
                fontSize: 10, width: 70, padding: '0 2px', borderRadius: 2, outline: 'none',
              }}
            />
          ) : (
            <span
              onDoubleClick={() => { setNameValue(track.name); setEditingName(true); }}
              style={{
                fontSize: 11, fontWeight: 'bold', color: STYLES.text, cursor: 'pointer',
                overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap',
              }}
            >
              {track.name}
            </span>
          )}
          {track.kind === 'wave' && <span style={{ fontSize: 10 }}>🌊</span>}
          <VUMeter level={vuLevel || 0} height={12} width={3} vertical={false} />
          <button
            onClick={() => onDeleteTrack(track.id)}
            style={{
              marginLeft: 'auto', background: 'transparent', border: 'none',
              color: STYLES.red, fontSize: 12, cursor: 'pointer', padding: 0, lineHeight: 1,
            }}
          >
            ✕
          </button>
        </div>

        {/* Row 2: Knobs + Buttons */}
        <div style={{ display: 'flex', alignItems: 'center', gap: 3 }}>
          <Knob value={track.volume} min={0} max={1} onChange={(v) => onUpdateTrack(track.id, { volume: v })} size={24} label="VOL" color={track.color} />
          <Knob value={track.pan} min={-1} max={1} onChange={(v) => onUpdateTrack(track.id, { pan: v })} size={24} label="PAN" />

          <div style={{ display: 'flex', gap: 2, flexWrap: 'wrap' }}>
            {[
              { label: 'M', active: track.mute, activeColor: STYLES.yellow, field: 'mute' },
              { label: 'S', active: track.solo, activeColor: '#3498db', field: 'solo' },
            ].map(({ label, active, activeColor, field }) => (
              <button
                key={label}
                onClick={() => onUpdateTrack(track.id, { [field]: !track[field] })}
                style={{
                  background: active ? activeColor : '#1a1a2e', border: `1px solid ${STYLES.border}`,
                  color: active ? (field === 'mute' ? '#000' : '#fff') : STYLES.text,
                  fontSize: 9, fontWeight: 'bold', padding: '1px 4px', cursor: 'pointer', borderRadius: 2,
                }}
              >
                {label}
              </button>
            ))}
            <button
              onClick={() => isRecording ? onStopRecording() : onStartRecording(track.id)}
              style={{
                background: isRecording ? STYLES.red : '#1a1a2e',
                border: `1px solid ${STYLES.border}`,
                color: isRecording ? '#fff' : STYLES.red,
                fontSize: 9, padding: '1px 4px', cursor: 'pointer', borderRadius: 2,
              }}
            >
              {isRecording ? '■' : '⏺'}
            </button>
            <button
              onClick={() => fileInputRef.current?.click()}
              style={{
                background: '#1a1a2e', border: `1px solid ${STYLES.border}`, color: STYLES.text,
                fontSize: 9, padding: '1px 4px', cursor: 'pointer', borderRadius: 2,
              }}
            >
              📂
            </button>
            <button
              onClick={() => setShowFx(!showFx)}
              style={{
                background: showFx ? STYLES.accent : '#1a1a2e', border: `1px solid ${STYLES.border}`,
                color: showFx ? '#000' : STYLES.text,
                fontSize: 9, fontWeight: 'bold', padding: '1px 4px', cursor: 'pointer', borderRadius: 2,
              }}
            >
              FX
            </button>
          </div>
          <input
            ref={fileInputRef} type="file" accept="audio/*" style={{ display: 'none' }}
            onChange={(e) => { if (e.target.files[0]) onLoadFile(track.id, e.target.files[0]); e.target.value = ''; }}
          />
        </div>

        {/* Row 3: SEQ controls */}
        {track.kind === 'seq' && (
          <div style={{ display: 'flex', alignItems: 'center', gap: 2 }}>
            {['kick', 'snare', 'hihat', 'tone'].map((sound) => (
              <button
                key={sound}
                onClick={() => onGenerateSound(track.id, sound)}
                style={{
                  background: '#1a1a2e', border: `1px solid ${STYLES.border}`, color: STYLES.accent,
                  fontSize: 7, padding: '1px 3px', cursor: 'pointer', borderRadius: 2,
                }}
              >
                {sound}
              </button>
            ))}
            <span style={{ fontSize: 8, color: STYLES.muted, marginLeft: 2 }}>B:{track.bars}</span>
            <button
              onClick={() => {
                if (track.bars > 1) {
                  const newBars = track.bars - 1;
                  onUpdateTrack(track.id, { bars: newBars, steps: track.steps.slice(0, newBars * STEPS_PER_BAR) });
                }
              }}
              style={{ background: '#1a1a2e', border: `1px solid ${STYLES.border}`, color: STYLES.text, fontSize: 9, padding: '0 3px', cursor: 'pointer', borderRadius: 2, lineHeight: '14px' }}
            >
              −
            </button>
            <button
              onClick={() => {
                if (track.bars < 16) {
                  const newBars = track.bars + 1;
                  onUpdateTrack(track.id, { bars: newBars, steps: [...track.steps, ...Array(STEPS_PER_BAR).fill(false)] });
                }
              }}
              style={{ background: '#1a1a2e', border: `1px solid ${STYLES.border}`, color: STYLES.text, fontSize: 9, padding: '0 3px', cursor: 'pointer', borderRadius: 2, lineHeight: '14px' }}
            >
              +
            </button>
          </div>
        )}
      </div>

      {/* FX Panel popup */}
      {showFx && (
        <div style={{
          position: 'absolute', left: HEADER_WIDTH - 4, top: 0, width: 180,
          background: STYLES.panel, border: `1px solid ${STYLES.border}`, borderRadius: 4,
          padding: 6, zIndex: 500, boxShadow: '4px 4px 12px rgba(0,0,0,0.5)',
        }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 4 }}>
            <span style={{ fontSize: 10, fontWeight: 'bold', color: STYLES.text }}>FX - {track.name}</span>
            <button onClick={() => setShowFx(false)} style={{ background: 'transparent', border: 'none', color: STYLES.muted, cursor: 'pointer', fontSize: 10, padding: 0 }}>✕</button>
          </div>
          <FXPanel
            fxSlots={track.fxSlots}
            onUpdateFx={handleFxChange}
            onRemoveFx={(i) => { const s = [...track.fxSlots]; s[i] = null; onUpdateTrack(track.id, { fxSlots: s }); }}
            onAddFx={handleFxChange}
          />
        </div>
      )}
    </div>
  );
}

// ============================================================
// SEQ STEPS COMPONENT
// ============================================================
function SeqSteps({ track, onToggleStep, currentStep, playing, totalWidth }) {
  const totalSteps = track.bars * STEPS_PER_BAR;

  return (
    <div style={{
      height: TRACK_HEIGHT, width: totalWidth, display: 'flex', alignItems: 'center',
      padding: '0 2px', position: 'relative',
      borderBottom: `1px solid ${STYLES.border}`, background: STYLES.track,
    }}>
      {Array.from({ length: totalSteps }, (_, i) => {
        const isActive = track.steps[i];
        const isCurrent = playing && (currentStep % totalSteps) === i;
        const isBarStart = i > 0 && i % STEPS_PER_BAR === 0;
        const isBeatStart = i > 0 && i % 4 === 0 && !isBarStart;
        return (
          <div key={i} style={{ display: 'flex' }}>
            {isBarStart && <div style={{ width: 2, background: STYLES.muted, height: 50, alignSelf: 'center' }} />}
            {isBeatStart && <div style={{ width: 1, background: STYLES.border, height: 30, alignSelf: 'center' }} />}
            <div
              onClick={() => onToggleStep(track.id, i)}
              style={{
                width: PIXELS_PER_STEP - 2, height: 40, margin: '0 1px', borderRadius: 2, cursor: 'pointer',
                background: isActive
                  ? (isCurrent ? track.color : track.color + '88')
                  : (isCurrent ? STYLES.border : '#1a1a2e'),
                boxShadow: isCurrent && isActive ? `0 0 10px ${track.color}` : 'none',
                transition: 'background 0.05s',
              }}
            />
          </div>
        );
      })}
    </div>
  );
}

// ============================================================
// AUDIO CLIP COMPONENT
// ============================================================
function AudioClipComponent({ clip, trackColor, barDuration, onDragClip, onTrimClip, onSelectClip, isSelected }) {
  const clipLeft = (clip.startTime / barDuration) * PIXELS_PER_BAR;
  const clipWidth = Math.max(20, (clip.duration / barDuration) * PIXELS_PER_BAR);
  const dragging = useRef(false);
  const trimming = useRef(false);
  const startX = useRef(0);
  const startVal = useRef(0);

  const handleDragStart = (e) => {
    e.stopPropagation();
    onSelectClip();
    dragging.current = true;
    startX.current = e.clientX;
    startVal.current = clip.startTime;

    const handleMove = (moveEvent) => {
      if (!dragging.current) return;
      const deltaPixels = moveEvent.clientX - startX.current;
      const deltaTime = (deltaPixels / PIXELS_PER_BAR) * barDuration;
      const rawStart = Math.max(0, startVal.current + deltaTime);
      const snappedStart = Math.round(rawStart / barDuration) * barDuration;
      onDragClip(clip.id, snappedStart);
    };
    const handleUp = () => {
      dragging.current = false;
      document.removeEventListener('mousemove', handleMove);
      document.removeEventListener('mouseup', handleUp);
    };
    document.addEventListener('mousemove', handleMove);
    document.addEventListener('mouseup', handleUp);
  };

  const handleTrimStart = (e) => {
    e.stopPropagation();
    trimming.current = true;
    startX.current = e.clientX;
    startVal.current = clip.duration;

    const handleMove = (moveEvent) => {
      if (!trimming.current) return;
      const deltaPixels = moveEvent.clientX - startX.current;
      const deltaTime = (deltaPixels / PIXELS_PER_BAR) * barDuration;
      const maxDuration = clip.audioBuffer ? clip.audioBuffer.duration : clip.duration;
      const newDuration = clamp(startVal.current + deltaTime, 0.1, maxDuration);
      onTrimClip(clip.id, newDuration);
    };
    const handleUp = () => {
      trimming.current = false;
      document.removeEventListener('mousemove', handleMove);
      document.removeEventListener('mouseup', handleUp);
    };
    document.addEventListener('mousemove', handleMove);
    document.addEventListener('mouseup', handleUp);
  };

  return (
    <div
      style={{
        position: 'absolute', left: clipLeft, top: 8, width: clipWidth, height: TRACK_HEIGHT - 20,
        background: isSelected ? trackColor + 'aa' : trackColor + '55',
        border: `1px solid ${isSelected ? STYLES.accent : trackColor}`,
        borderRadius: 3, cursor: 'grab', overflow: 'hidden',
      }}
      onMouseDown={handleDragStart}
    >
      <div style={{
        fontSize: 8, color: '#fff', padding: '1px 4px', background: 'rgba(0,0,0,0.4)',
        overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap',
      }}>
        {clip.name}
      </div>
      <Waveform
        audioBuffer={clip.audioBuffer}
        width={Math.max(20, Math.floor(clipWidth) - 2)}
        height={TRACK_HEIGHT - 34}
        color={trackColor}
      />
      <div
        onMouseDown={handleTrimStart}
        style={{
          position: 'absolute', right: 0, top: 0, width: 6, height: '100%',
          cursor: 'ew-resize', background: isSelected ? STYLES.accent + '80' : 'transparent',
        }}
      />
    </div>
  );
}

// ============================================================
// WAVE LANE COMPONENT
// ============================================================
function WaveLane({ track, barDuration, totalWidth, onDragClip, onTrimClip, selectedClip, onSelectClip }) {
  return (
    <div style={{
      height: TRACK_HEIGHT, width: totalWidth, position: 'relative',
      borderBottom: `1px solid ${STYLES.border}`, background: STYLES.track,
    }}>
      {track.clips.map((clip) => (
        <AudioClipComponent
          key={clip.id}
          clip={clip}
          trackColor={track.color}
          barDuration={barDuration}
          onDragClip={(clipId, newStart) => onDragClip(track.id, clipId, newStart)}
          onTrimClip={(clipId, newDuration) => onTrimClip(track.id, clipId, newDuration)}
          onSelectClip={() => onSelectClip(track.id, clip.id)}
          isSelected={selectedClip?.trackId === track.id && selectedClip?.clipId === clip.id}
        />
      ))}
    </div>
  );
}

// ============================================================
// RULER COMPONENT
// ============================================================
function Ruler({ projectBars, totalWidth, onClickRuler }) {
  const handleClick = (e) => {
    const rect = e.currentTarget.getBoundingClientRect();
    const clickX = e.clientX - rect.left;
    onClickRuler(clickX);
  };

  return (
    <div
      onClick={handleClick}
      style={{
        height: 28, width: totalWidth, background: STYLES.panel,
        borderBottom: `1px solid ${STYLES.border}`,
        position: 'sticky', top: 0, zIndex: 100, cursor: 'pointer', display: 'flex',
      }}
    >
      {Array.from({ length: projectBars }, (_, barIndex) => (
        <div
          key={barIndex}
          style={{
            width: PIXELS_PER_BAR, borderRight: `1px solid ${STYLES.border}`,
            position: 'relative', flexShrink: 0,
          }}
        >
          <span style={{ fontSize: 10, color: STYLES.muted, position: 'absolute', top: 2, left: 4 }}>
            Bar {barIndex + 1}
          </span>
          {Array.from({ length: BEATS_PER_BAR }, (_, beatIndex) =>
            beatIndex > 0 ? (
              <div key={beatIndex} style={{
                position: 'absolute', left: beatIndex * (PIXELS_PER_BAR / BEATS_PER_BAR),
                bottom: 0, width: 1, height: 8, background: STYLES.border,
              }} />
            ) : null
          )}
        </div>
      ))}
    </div>
  );
}

// ============================================================
// ARRANGE VIEW
// ============================================================
function ArrangeView({
  tracks, projectBars, bpm, playing, currentStep, playheadPixels, selectedClip,
  vuLevels, recordingState, onUpdateTrack, onDeleteTrack, onToggleStep,
  onDragClip, onTrimClip, onSelectClip, onStartRecording, onStopRecording,
  onLoadFile, onGenerateSound, onClickRuler,
}) {
  const barDuration = (60 / bpm) * BEATS_PER_BAR;
  const totalWidth = projectBars * PIXELS_PER_BAR;
  const headersRef = useRef(null);
  const timelineRef = useRef(null);

  const handleTimelineScroll = useCallback(() => {
    if (timelineRef.current && headersRef.current) {
      headersRef.current.scrollTop = timelineRef.current.scrollTop;
    }
  }, []);

  return (
    <div style={{ display: 'flex', flex: 1, overflow: 'hidden' }}>
      {/* Left: Track Headers */}
      <div
        ref={headersRef}
        style={{
          width: HEADER_WIDTH, flexShrink: 0, overflowY: 'hidden', overflowX: 'hidden',
          background: STYLES.panel, borderRight: `1px solid ${STYLES.border}`,
        }}
      >
        <div style={{ height: 28, borderBottom: `1px solid ${STYLES.border}`, background: STYLES.panel }} />
        {tracks.map((track) => (
          <TrackHeader
            key={track.id}
            track={track}
            onUpdateTrack={onUpdateTrack}
            onDeleteTrack={onDeleteTrack}
            onStartRecording={onStartRecording}
            onStopRecording={onStopRecording}
            onLoadFile={onLoadFile}
            onGenerateSound={onGenerateSound}
            recordingState={recordingState}
            vuLevel={vuLevels[track.id] || 0}
          />
        ))}
      </div>

      {/* Right: Timeline */}
      <div
        ref={timelineRef}
        onScroll={handleTimelineScroll}
        style={{ flex: 1, overflow: 'auto', position: 'relative' }}
      >
        <div style={{ minWidth: totalWidth, position: 'relative' }}>
          <Ruler projectBars={projectBars} totalWidth={totalWidth} onClickRuler={onClickRuler} />
          {tracks.map((track) => {
            if (track.kind === 'seq') {
              return (
                <SeqSteps
                  key={track.id}
                  track={track}
                  onToggleStep={onToggleStep}
                  currentStep={currentStep}
                  playing={playing}
                  totalWidth={totalWidth}
                />
              );
            }
            return (
              <WaveLane
                key={track.id}
                track={track}
                barDuration={barDuration}
                totalWidth={totalWidth}
                onDragClip={onDragClip}
                onTrimClip={onTrimClip}
                selectedClip={selectedClip}
                onSelectClip={onSelectClip}
              />
            );
          })}
          {/* Playhead */}
          <div style={{
            position: 'absolute', left: playheadPixels, top: 0, width: 2, height: '100%',
            background: STYLES.accent, pointerEvents: 'none', zIndex: 200,
            boxShadow: `0 0 6px ${STYLES.accent}`,
          }} />
        </div>
      </div>
    </div>
  );
}

// ============================================================
// MIXER CHANNEL COMPONENT
// ============================================================
function MixerChannel({
  track, isMaster, onUpdateTrack, vuLevel,
  masterVolume, onMasterVolumeChange, masterFxSlots, onMasterFxUpdate,
}) {
  const [showFx, setShowFx] = useState(false);
  const volume = isMaster ? masterVolume : track?.volume || 0;
  const fxSlots = isMaster ? masterFxSlots : track?.fxSlots || Array(5).fill(null);

  const handleFxChange = (slotIndex, fx) => {
    const newSlots = [...fxSlots];
    newSlots[slotIndex] = fx;
    if (isMaster) onMasterFxUpdate(newSlots);
    else onUpdateTrack(track.id, { fxSlots: newSlots });
  };

  const handleFxRemove = (slotIndex) => {
    const newSlots = [...fxSlots];
    newSlots[slotIndex] = null;
    if (isMaster) onMasterFxUpdate(newSlots);
    else onUpdateTrack(track.id, { fxSlots: newSlots });
  };

  return (
    <div style={{
      width: 130, background: STYLES.panel, border: `1px solid ${STYLES.border}`,
      borderRadius: 4, padding: 8, display: 'flex', flexDirection: 'column',
      alignItems: 'center', gap: 6, flexShrink: 0,
    }}>
      {/* Header */}
      <div style={{ textAlign: 'center' }}>
        <div style={{ fontSize: 9, color: STYLES.muted }}>
          {isMaster ? 'MASTER' : track?.kind?.toUpperCase()}
        </div>
        <div style={{
          fontSize: 11, fontWeight: 'bold',
          color: isMaster ? STYLES.accent : STYLES.text,
          overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', maxWidth: 110,
        }}>
          {isMaster ? 'Master' : track?.name}
        </div>
      </div>

      {/* FX compact */}
      <div style={{ width: '100%' }}>
        <button
          onClick={() => setShowFx(!showFx)}
          style={{
            width: '100%', background: '#1a1a2e', border: `1px solid ${STYLES.border}`,
            color: STYLES.muted, fontSize: 9, padding: '2px 4px', cursor: 'pointer',
            borderRadius: 2, textAlign: 'center',
          }}
        >
          FX {showFx ? '▲' : '▼'}
        </button>
        <div style={{ display: 'flex', gap: 2, marginTop: 3, justifyContent: 'center' }}>
          {fxSlots.map((fx, i) => (
            <div key={i} style={{
              width: 18, height: 10, borderRadius: 2,
              background: fx ? (fx.on ? STYLES.green : STYLES.muted) : '#1a1a2e',
              border: `1px solid ${STYLES.border}`, fontSize: 6, color: '#fff',
              display: 'flex', alignItems: 'center', justifyContent: 'center',
            }}>
              {fx ? fx.type[0].toUpperCase() : ''}
            </div>
          ))}
        </div>
        {showFx && (
          <div style={{ marginTop: 4 }}>
            <FXPanel
              fxSlots={fxSlots}
              onUpdateFx={handleFxChange}
              onRemoveFx={handleFxRemove}
              onAddFx={handleFxChange}
            />
          </div>
        )}
      </div>

      {/* Pan knob */}
      {!isMaster && track && (
        <Knob
          value={track.pan} min={-1} max={1}
          onChange={(v) => onUpdateTrack(track.id, { pan: v })}
          size={30} label="PAN"
        />
      )}

      {/* VU Meter */}
      <VUMeter level={vuLevel || 0} height={80} width={10} vertical />

      {/* Fader */}
      <div style={{ height: 100, display: 'flex', alignItems: 'center' }}>
        <input
          type="range" min={0} max={100} value={Math.round(volume * 100)}
          onChange={(e) => {
            const newVol = parseInt(e.target.value) / 100;
            if (isMaster) onMasterVolumeChange(newVol);
            else onUpdateTrack(track.id, { volume: newVol });
          }}
          style={{
            writingMode: 'vertical-lr', direction: 'rtl', height: 100,
            accentColor: isMaster ? STYLES.accent : (track?.color || STYLES.accent),
          }}
        />
      </div>

      {/* Volume % */}
      <span style={{ fontSize: 10, color: STYLES.text }}>{Math.round(volume * 100)}%</span>

      {/* M/S buttons */}
      {!isMaster && track && (
        <div style={{ display: 'flex', gap: 4 }}>
          <button
            onClick={() => onUpdateTrack(track.id, { mute: !track.mute })}
            style={{
              background: track.mute ? STYLES.yellow : '#1a1a2e',
              border: `1px solid ${STYLES.border}`,
              color: track.mute ? '#000' : STYLES.text,
              fontSize: 10, fontWeight: 'bold', padding: '2px 8px', cursor: 'pointer', borderRadius: 2,
            }}
          >
            M
          </button>
          <button
            onClick={() => onUpdateTrack(track.id, { solo: !track.solo })}
            style={{
              background: track.solo ? '#3498db' : '#1a1a2e',
              border: `1px solid ${STYLES.border}`,
              color: track.solo ? '#fff' : STYLES.text,
              fontSize: 10, fontWeight: 'bold', padding: '2px 8px', cursor: 'pointer', borderRadius: 2,
            }}
          >
            S
          </button>
        </div>
      )}
    </div>
  );
}

// ============================================================
// MIXER VIEW
// ============================================================
function MixerView({
  tracks, onUpdateTrack, vuLevels, masterVolume, onMasterVolumeChange,
  masterFxSlots, onMasterFxUpdate,
}) {
  return (
    <div style={{
      flex: 1, display: 'flex', gap: 8, padding: 16, overflowX: 'auto',
      alignItems: 'flex-start', background: STYLES.background,
    }}>
      {tracks.map((track) => (
        <MixerChannel
          key={track.id} track={track} isMaster={false}
          onUpdateTrack={onUpdateTrack} vuLevel={vuLevels[track.id] || 0}
        />
      ))}
      <div style={{ width: 2, background: STYLES.border, alignSelf: 'stretch', margin: '0 8px', flexShrink: 0 }} />
      <MixerChannel
        isMaster onUpdateTrack={onUpdateTrack} vuLevel={vuLevels.master || 0}
        masterVolume={masterVolume} onMasterVolumeChange={onMasterVolumeChange}
        masterFxSlots={masterFxSlots} onMasterFxUpdate={onMasterFxUpdate}
      />
    </div>
  );
}

// ============================================================
// MAIN DAW COMPONENT
// ============================================================
export default function DAW() {
  const [tracks, setTracks] = useState(defaultTracks);
  const [bpm, setBpm] = useState(120);
  const [projectBars, setProjectBars] = useState(4);
  const [playing, setPlaying] = useState(false);
  const [masterVolume, setMasterVolume] = useState(0.9);
  const [masterFxSlots, setMasterFxSlots] = useState(Array(5).fill(null));
  const [currentView, setCurrentView] = useState('arrange');
  const [vuLevels, setVuLevels] = useState({});
  const [exportStatus, setExportStatus] = useState('');
  const [recordingState, setRecordingState] = useState({ active: false, trackId: null, seconds: 0 });
  const [selectedClip, setSelectedClip] = useState(null);
  const [playheadPixels, setPlayheadPixels] = useState(0);
  const [currentStep, setCurrentStep] = useState(0);

  const currentStepRef = useRef(0);
  const playStartTimeRef = useRef(0);
  const playStartPositionRef = useRef(0);
  const intervalRef = useRef(null);
  const animationFrameRef = useRef(null);
  const activeSourcesRef = useRef([]);
  const masterGainRef = useRef(null);
  const mediaRecorderRef = useRef(null);
  const chunksRef = useRef([]);
  const recordingTimerRef = useRef(null);
  const tracksRef = useRef(tracks);
  const bpmRef = useRef(bpm);
  const playingRef = useRef(false);
  const vuRef = useRef({});
  const frameCountRef = useRef(0);

  useEffect(() => { tracksRef.current = tracks; }, [tracks]);
  useEffect(() => { bpmRef.current = bpm; }, [bpm]);

  const barDuration = (60 / bpm) * BEATS_PER_BAR;

  // Initialize audio context and generate default sounds
  useEffect(() => {
    const ctx = getAudioContext();
    setTracks(prev => prev.map(track => {
      if (track.kind === 'seq' && !track.audioBuffer) {
        return { ...track, audioBuffer: generateSynthBuffer(ctx, track.name) };
      }
      return track;
    }));
  }, []);

  // Ensure master gain node exists
  const ensureAudioNodes = useCallback(() => {
    const ctx = getAudioContext();
    if (!masterGainRef.current) {
      masterGainRef.current = ctx.createGain();
      masterGainRef.current.connect(ctx.destination);
    }
    masterGainRef.current.gain.value = masterVolume;
  }, [masterVolume]);

  useEffect(() => {
    if (masterGainRef.current) {
      masterGainRef.current.gain.value = masterVolume;
    }
  }, [masterVolume]);

  // Play a single sound on a track
  const playTrackSound = useCallback((track) => {
    if (!track.audioBuffer) return;
    const ctx = getAudioContext();
    ensureAudioNodes();

    const source = ctx.createBufferSource();
    source.buffer = track.audioBuffer;

    const gainNode = ctx.createGain();
    gainNode.gain.value = track.volume;

    const panNode = ctx.createStereoPanner();
    panNode.pan.value = track.pan;

    source.connect(gainNode);
    connectThroughFxChain(ctx, track.fxSlots, gainNode, panNode);
    panNode.connect(masterGainRef.current);

    source.start();
    activeSourcesRef.current.push(source);
    source.onended = () => {
      activeSourcesRef.current = activeSourcesRef.current.filter(s => s !== source);
    };

    // Update VU
    vuRef.current[track.id] = Math.min(1, track.volume + 0.2);
  }, [ensureAudioNodes]);

  // Start playback
  const startPlayback = useCallback(() => {
    const ctx = getAudioContext();
    if (ctx.state === 'suspended') ctx.resume();
    ensureAudioNodes();

    const currentTracks = tracksRef.current;
    const currentBpm = bpmRef.current;
    const stepIntervalMs = (60 / currentBpm / 4) * 1000;
    const currentBarDuration = (60 / currentBpm) * BEATS_PER_BAR;

    // Start sequencer interval
    intervalRef.current = setInterval(() => {
      const liveTracks = tracksRef.current;
      const step = currentStepRef.current;
      const anySolo = liveTracks.some(t => t.solo);

      liveTracks.forEach(track => {
        if (track.kind !== 'seq') return;
        if (track.mute) return;
        if (anySolo && !track.solo) return;

        const trackSteps = track.bars * STEPS_PER_BAR;
        const wrappedStep = step % trackSteps;
        if (track.steps[wrappedStep]) {
          playTrackSound(track);
        }
      });

      currentStepRef.current++;
      setCurrentStep(currentStepRef.current);
    }, stepIntervalMs);

    // Schedule wave clips
    const hasSolo = currentTracks.some(t => t.solo);
    const playOffset = playStartPositionRef.current;

    currentTracks.forEach(track => {
      if (track.kind !== 'wave') return;
      if (track.mute) return;
      if (hasSolo && !track.solo) return;

      track.clips.forEach(clip => {
        if (!clip.audioBuffer) return;
        const clipEnd = clip.startTime + clip.duration;
        if (clipEnd <= playOffset) return;

        const source = ctx.createBufferSource();
        source.buffer = clip.audioBuffer;

        const gainNode = ctx.createGain();
        gainNode.gain.value = track.volume;
        const panNode = ctx.createStereoPanner();
        panNode.pan.value = track.pan;

        source.connect(gainNode);
        gainNode.connect(panNode);
        panNode.connect(masterGainRef.current);

        const offset = Math.max(0, playOffset - clip.startTime);
        const when = Math.max(0, clip.startTime - playOffset);
        const duration = clip.duration - offset;

        source.start(ctx.currentTime + when, offset, duration);
        activeSourcesRef.current.push(source);
        source.onended = () => {
          activeSourcesRef.current = activeSourcesRef.current.filter(s => s !== source);
        };
      });
    });

    // Start playhead animation
    playStartTimeRef.current = ctx.currentTime;
    const animate = () => {
      const elapsed = ctx.currentTime - playStartTimeRef.current + playStartPositionRef.current;
      const pixels = (elapsed / currentBarDuration) * PIXELS_PER_BAR;
      setPlayheadPixels(pixels);

      // Decay VU levels
      Object.keys(vuRef.current).forEach(id => {
        vuRef.current[id] *= 0.93;
        if (vuRef.current[id] < 0.01) vuRef.current[id] = 0;
      });

      // Wave tracks VU
      tracksRef.current.forEach(t => {
        if (t.kind === 'wave' && !t.mute) {
          t.clips.forEach(clip => {
            if (elapsed >= clip.startTime && elapsed < clip.startTime + clip.duration) {
              vuRef.current[t.id] = Math.min(1, t.volume * 0.7 + 0.1);
            }
          });
        }
      });

      // Master VU
      const trackVuValues = tracksRef.current.map(t => vuRef.current[t.id] || 0);
      const maxTrackVu = Math.max(0, ...trackVuValues);
      vuRef.current.master = maxTrackVu * masterVolume;

      // Throttle state updates
      frameCountRef.current++;
      if (frameCountRef.current % 3 === 0) {
        setVuLevels({ ...vuRef.current });
      }

      animationFrameRef.current = requestAnimationFrame(animate);
    };
    animationFrameRef.current = requestAnimationFrame(animate);

    playingRef.current = true;
    setPlaying(true);
  }, [ensureAudioNodes, playTrackSound, masterVolume]);

  // Stop playback
  const stopPlayback = useCallback((resetPosition = true) => {
    if (intervalRef.current) {
      clearInterval(intervalRef.current);
      intervalRef.current = null;
    }
    if (animationFrameRef.current) {
      cancelAnimationFrame(animationFrameRef.current);
      animationFrameRef.current = null;
    }
    activeSourcesRef.current.forEach(source => {
      try { source.stop(); } catch (e) { /* already stopped */ }
    });
    activeSourcesRef.current = [];

    if (resetPosition) {
      currentStepRef.current = 0;
      playStartPositionRef.current = 0;
      setPlayheadPixels(0);
      setCurrentStep(0);
    } else {
      const ctx = getAudioContext();
      const elapsed = ctx.currentTime - playStartTimeRef.current + playStartPositionRef.current;
      playStartPositionRef.current = elapsed;
    }

    playingRef.current = false;
    setPlaying(false);
    vuRef.current = {};
    setVuLevels({});
  }, []);

  // Transport handlers
  const handlePlay = useCallback(() => {
    if (playingRef.current) {
      stopPlayback(false);
    } else {
      startPlayback();
    }
  }, [startPlayback, stopPlayback]);

  const handleStop = useCallback(() => {
    stopPlayback(true);
  }, [stopPlayback]);

  const handleRewind = useCallback(() => {
    const wasPlaying = playingRef.current;
    stopPlayback(true);
    if (wasPlaying) {
      setTimeout(() => startPlayback(), 10);
    }
  }, [stopPlayback, startPlayback]);

  // Restart on BPM change
  const handleBpmChange = useCallback((newBpm) => {
    const clamped = clamp(Math.round(newBpm), 40, 300);
    setBpm(clamped);
    bpmRef.current = clamped;
    if (playingRef.current) {
      stopPlayback(false);
      setTimeout(() => startPlayback(), 10);
    }
  }, [stopPlayback, startPlayback]);

  // Click on ruler
  const handleClickRuler = useCallback((clickX) => {
    const currentBarDuration = (60 / bpmRef.current) * BEATS_PER_BAR;
    const position = (clickX / PIXELS_PER_BAR) * currentBarDuration;
    const wasPlaying = playingRef.current;

    if (wasPlaying) stopPlayback(false);

    playStartPositionRef.current = position;
    currentStepRef.current = Math.floor(position / (60 / bpmRef.current / 4));
    setPlayheadPixels(clickX);
    setCurrentStep(currentStepRef.current);

    if (wasPlaying) {
      setTimeout(() => startPlayback(), 10);
    }
  }, [stopPlayback, startPlayback]);

  // Track operations
  const handleUpdateTrack = useCallback((trackId, updates) => {
    setTracks(prev => prev.map(t => t.id === trackId ? { ...t, ...updates } : t));
  }, []);

  const handleDeleteTrack = useCallback((trackId) => {
    setTracks(prev => prev.filter(t => t.id !== trackId));
  }, []);

  const handleToggleStep = useCallback((trackId, stepIndex) => {
    setTracks(prev => prev.map(t => {
      if (t.id !== trackId) return t;
      const newSteps = [...t.steps];
      newSteps[stepIndex] = !newSteps[stepIndex];
      return { ...t, steps: newSteps };
    }));
  }, []);

  // Add tracks
  const handleAddSeqTrack = useCallback(() => {
    const id = Date.now();
    setTracks(prev => {
      const colorIndex = prev.length % TRACK_COLORS.length;
      return [...prev, {
        id, kind: 'seq', name: `Seq ${prev.length + 1}`, color: TRACK_COLORS[colorIndex],
        volume: 0.8, pan: 0, mute: false, solo: false, bars: projectBars,
        steps: Array(projectBars * STEPS_PER_BAR).fill(false),
        audioBuffer: null, fxSlots: Array(5).fill(null),
      }];
    });
  }, [projectBars]);

  const handleAddWaveTrack = useCallback(() => {
    const id = Date.now();
    setTracks(prev => {
      const colorIndex = prev.length % TRACK_COLORS.length;
      return [...prev, {
        id, kind: 'wave', name: `Wave ${prev.length + 1}`, color: TRACK_COLORS[colorIndex],
        volume: 0.8, pan: 0, mute: false, solo: false, clips: [], fxSlots: Array(5).fill(null),
      }];
    });
  }, []);

  // Generate sound
  const handleGenerateSound = useCallback((trackId, soundName) => {
    const ctx = getAudioContext();
    const buffer = generateSynthBuffer(ctx, soundName);
    setTracks(prev => prev.map(t => t.id === trackId ? { ...t, audioBuffer: buffer } : t));
  }, []);

  // Load file
  const handleLoadFile = useCallback(async (trackId, file) => {
    try {
      const ctx = getAudioContext();
      const arrayBuffer = await file.arrayBuffer();
      const audioBuffer = await ctx.decodeAudioData(arrayBuffer);
      setTracks(prev => prev.map(t => {
        if (t.id !== trackId) return t;
        if (t.kind === 'seq') return { ...t, audioBuffer };
        const newClip = {
          id: nextId(), name: file.name, audioBuffer, startTime: 0, duration: audioBuffer.duration,
        };
        return { ...t, clips: [...t.clips, newClip] };
      }));
    } catch (err) {
      console.error('Failed to load audio file:', err);
    }
  }, []);

  // Clip operations
  const handleDragClip = useCallback((trackId, clipId, newStartTime) => {
    setTracks(prev => prev.map(t => {
      if (t.id !== trackId) return t;
      return { ...t, clips: t.clips.map(c => c.id === clipId ? { ...c, startTime: newStartTime } : c) };
    }));
  }, []);

  const handleTrimClip = useCallback((trackId, clipId, newDuration) => {
    setTracks(prev => prev.map(t => {
      if (t.id !== trackId) return t;
      return { ...t, clips: t.clips.map(c => c.id === clipId ? { ...c, duration: newDuration } : c) };
    }));
  }, []);

  const handleSelectClip = useCallback((trackId, clipId) => {
    setSelectedClip({ trackId, clipId });
  }, []);

  const handleSplitClip = useCallback(() => {
    if (!selectedClip) return;
    setTracks(prev => prev.map(t => {
      if (t.id !== selectedClip.trackId) return t;
      const clipIndex = t.clips.findIndex(c => c.id === selectedClip.clipId);
      if (clipIndex === -1) return t;
      const clip = t.clips[clipIndex];
      const halfDuration = clip.duration / 2;
      if (halfDuration < 0.1) return t;
      const clip1 = { ...clip, duration: halfDuration };
      const clip2 = { ...clip, id: nextId(), startTime: clip.startTime + halfDuration, duration: halfDuration };
      const newClips = [...t.clips];
      newClips.splice(clipIndex, 1, clip1, clip2);
      return { ...t, clips: newClips };
    }));
    setSelectedClip(null);
  }, [selectedClip]);

  const handleDeleteClip = useCallback(() => {
    if (!selectedClip) return;
    setTracks(prev => prev.map(t => {
      if (t.id !== selectedClip.trackId) return t;
      return { ...t, clips: t.clips.filter(c => c.id !== selectedClip.clipId) };
    }));
    setSelectedClip(null);
  }, [selectedClip]);

  // Recording
  const handleStartRecording = useCallback(async (trackId) => {
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const mediaRecorder = new MediaRecorder(stream);
      chunksRef.current = [];

      mediaRecorder.ondataavailable = (event) => {
        if (event.data.size > 0) chunksRef.current.push(event.data);
      };

      mediaRecorder.onstop = async () => {
        const blob = new Blob(chunksRef.current, { type: 'audio/webm' });
        const arrayBuf = await blob.arrayBuffer();
        const ctx = getAudioContext();
        const audioBuffer = await ctx.decodeAudioData(arrayBuf);

        setTracks(prev => prev.map(t => {
          if (t.id !== trackId) return t;
          if (t.kind === 'seq') return { ...t, audioBuffer };
          const newClip = { id: nextId(), name: 'Recording', audioBuffer, startTime: 0, duration: audioBuffer.duration };
          return { ...t, clips: [...t.clips, newClip] };
        }));

        stream.getTracks().forEach(tr => tr.stop());
        setRecordingState({ active: false, trackId: null, seconds: 0 });
      };

      mediaRecorder.start();
      mediaRecorderRef.current = mediaRecorder;
      setRecordingState({ active: true, trackId, seconds: 0 });

      recordingTimerRef.current = setInterval(() => {
        setRecordingState(prev => ({ ...prev, seconds: prev.seconds + 1 }));
      }, 1000);
    } catch (err) {
      console.error('Recording failed:', err);
    }
  }, []);

  const handleStopRecording = useCallback(() => {
    if (mediaRecorderRef.current && mediaRecorderRef.current.state !== 'inactive') {
      mediaRecorderRef.current.stop();
    }
    if (recordingTimerRef.current) {
      clearInterval(recordingTimerRef.current);
      recordingTimerRef.current = null;
    }
  }, []);

  // Export WAV
  const handleExport = useCallback(async () => {
    setExportStatus('Renderowanie...');
    try {
      const currentBarDuration = (60 / bpm) * BEATS_PER_BAR;
      const totalDuration = projectBars * currentBarDuration + 1;
      const sampleRate = 44100;
      const offlineContext = new OfflineAudioContext(2, Math.ceil(sampleRate * totalDuration), sampleRate);

      const offlineMasterGain = offlineContext.createGain();
      offlineMasterGain.gain.value = masterVolume;

      // Master routing: masterInput → [master FX] → offlineMasterGain → destination
      const masterInput = offlineContext.createGain();
      masterInput.gain.value = 1;

      const activeMasterFx = masterFxSlots.filter(fx => fx && fx.on);
      if (activeMasterFx.length > 0) {
        let currentNode = masterInput;
        for (const fx of activeMasterFx) {
          const fxNodes = buildSingleFxNodes(offlineContext, fx);
          if (fxNodes) {
            currentNode.connect(fxNodes.input);
            currentNode = fxNodes.output;
          }
        }
        currentNode.connect(offlineMasterGain);
      } else {
        masterInput.connect(offlineMasterGain);
      }
      offlineMasterGain.connect(offlineContext.destination);

      // Schedule SEQ tracks
      const totalSeqSteps = projectBars * STEPS_PER_BAR;
      const hasSolo = tracks.some(t => t.solo);

      for (let step = 0; step < totalSeqSteps; step++) {
        const stepTime = step * (60 / bpm / 4);
        tracks.forEach(track => {
          if (track.kind !== 'seq') return;
          if (track.mute) return;
          if (hasSolo && !track.solo) return;
          if (!track.audioBuffer) return;

          const trackSteps = track.bars * STEPS_PER_BAR;
          const wrappedStep = step % trackSteps;
          if (!track.steps[wrappedStep]) return;

          const source = offlineContext.createBufferSource();
          source.buffer = track.audioBuffer;
          const gainNode = offlineContext.createGain();
          gainNode.gain.value = track.volume;
          const panNode = offlineContext.createStereoPanner();
          panNode.pan.value = track.pan;

          source.connect(gainNode);
          connectThroughFxChain(offlineContext, track.fxSlots, gainNode, panNode);
          panNode.connect(masterInput);
          source.start(stepTime);
        });
      }

      // Schedule wave clips
      tracks.forEach(track => {
        if (track.kind !== 'wave') return;
        if (track.mute) return;
        if (hasSolo && !track.solo) return;

        track.clips.forEach(clip => {
          if (!clip.audioBuffer) return;
          const source = offlineContext.createBufferSource();
          source.buffer = clip.audioBuffer;
          const gainNode = offlineContext.createGain();
          gainNode.gain.value = track.volume;
          const panNode = offlineContext.createStereoPanner();
          panNode.pan.value = track.pan;

          source.connect(gainNode);
          connectThroughFxChain(offlineContext, track.fxSlots, gainNode, panNode);
          panNode.connect(masterInput);
          source.start(clip.startTime, 0, clip.duration);
        });
      });

      const renderedBuffer = await offlineContext.startRendering();
      const wavBlob = bufferToWav(renderedBuffer);
      const url = URL.createObjectURL(wavBlob);
      const anchor = document.createElement('a');
      anchor.href = url;
      anchor.download = 'VirtualDAW_Export.wav';
      anchor.click();
      URL.revokeObjectURL(url);

      setExportStatus('✓ Gotowe!');
      setTimeout(() => setExportStatus(''), 3000);
    } catch (err) {
      console.error('Export failed:', err);
      setExportStatus('✗ Błąd eksportu');
      setTimeout(() => setExportStatus(''), 3000);
    }
  }, [projectBars, bpm, masterVolume, masterFxSlots, tracks]);

  // Project bars
  const handleProjectBarsChange = useCallback((delta) => {
    setProjectBars(prev => clamp(prev + delta, 1, 32));
  }, []);

  // Computed
  const totalProjectSteps = projectBars * STEPS_PER_BAR;
  const displayStep = playing ? (currentStep % totalProjectSteps) + 1 : 0;

  // ============================================================
  // RENDER
  // ============================================================
  return (
    <div style={{
      width: '100vw', height: '100vh', display: 'flex', flexDirection: 'column',
      background: STYLES.background, color: STYLES.text,
    }}>
      {/* ========== TOOLBAR ========== */}
      <div style={{
        background: STYLES.panel, borderBottom: `1px solid ${STYLES.border}`,
        padding: '6px 12px', display: 'flex', alignItems: 'center', gap: 8,
        flexWrap: 'wrap', flexShrink: 0, minHeight: 44,
      }}>
        {/* Logo */}
        <span style={{ fontSize: 14, fontWeight: 'bold', color: STYLES.accent, marginRight: 4, whiteSpace: 'nowrap' }}>
          ⚡ VirtualDAW
        </span>

        {/* View tabs */}
        {[
          { id: 'arrange', label: '⊞ Arrange' },
          { id: 'mixer', label: '🎚 Mixer' },
        ].map(({ id, label }) => (
          <button
            key={id}
            onClick={() => setCurrentView(id)}
            style={{
              background: currentView === id ? STYLES.accent : '#1a1a2e',
              border: `1px solid ${STYLES.border}`,
              color: currentView === id ? '#000' : STYLES.text,
              fontSize: 11, padding: '3px 8px', cursor: 'pointer', borderRadius: 3, fontWeight: currentView === id ? 'bold' : 'normal',
            }}
          >
            {label}
          </button>
        ))}

        {/* Separator */}
        <div style={{ width: 1, height: 24, background: STYLES.border }} />

        {/* Transport */}
        <button onClick={handleRewind} style={transportBtnStyle} title="Rewind">⏮</button>
        <button onClick={handlePlay} style={{ ...transportBtnStyle, background: playing ? STYLES.accent : '#1a1a2e', color: playing ? '#000' : STYLES.text }} title={playing ? 'Pause' : 'Play'}>
          {playing ? '⏸' : '▶'}
        </button>
        <button onClick={handleStop} style={transportBtnStyle} title="Stop">⏹</button>

        <div style={{ width: 1, height: 24, background: STYLES.border }} />

        {/* BPM */}
        <div style={{ display: 'flex', alignItems: 'center', gap: 3 }}>
          <span style={{ fontSize: 9, color: STYLES.muted }}>BPM</span>
          <input
            type="number" min={40} max={300} value={bpm}
            onChange={(e) => handleBpmChange(parseInt(e.target.value) || 120)}
            style={{
              width: 50, background: '#1a1a2e', border: `1px solid ${STYLES.border}`,
              color: STYLES.text, fontSize: 12, textAlign: 'center', borderRadius: 3, padding: '2px 4px', outline: 'none',
            }}
          />
        </div>

        {/* Time signature */}
        <span style={{ fontSize: 10, color: STYLES.muted }}>4/4</span>

        <div style={{ width: 1, height: 24, background: STYLES.border }} />

        {/* Project Bars */}
        <div style={{ display: 'flex', alignItems: 'center', gap: 3 }}>
          <span style={{ fontSize: 10, color: STYLES.text }}>Bars: {projectBars}</span>
          <button onClick={() => handleProjectBarsChange(-1)} style={smallBtnStyle}>−</button>
          <button onClick={() => handleProjectBarsChange(1)} style={smallBtnStyle}>+</button>
        </div>

        <div style={{ width: 1, height: 24, background: STYLES.border }} />

        {/* Master Volume Knob */}
        <Knob
          value={masterVolume} min={0} max={1}
          onChange={setMasterVolume} size={28} label="MASTER" color={STYLES.accent}
        />

        <div style={{ width: 1, height: 24, background: STYLES.border }} />

        {/* Add tracks */}
        <button onClick={handleAddSeqTrack} style={toolbarBtnStyle}>+ Seq Track</button>
        <button onClick={handleAddWaveTrack} style={toolbarBtnStyle}>+ Wave Track</button>

        <div style={{ width: 1, height: 24, background: STYLES.border }} />

        {/* Export */}
        <button onClick={handleExport} style={{ ...toolbarBtnStyle, background: STYLES.green, color: '#000' }}>
          ⬇ Export WAV
        </button>
        {exportStatus && (
          <span style={{ fontSize: 10, color: exportStatus.startsWith('✓') ? STYLES.green : STYLES.red }}>
            {exportStatus}
          </span>
        )}

        {/* Recording indicator */}
        {recordingState.active && (
          <div style={{ display: 'flex', alignItems: 'center', gap: 4, marginLeft: 4 }}>
            <div style={{
              width: 8, height: 8, borderRadius: '50%', background: STYLES.red,
              animation: 'pulse 1s infinite',
            }} />
            <span style={{ fontSize: 10, color: STYLES.red }}>{recordingState.seconds}s</span>
            <button
              onClick={handleStopRecording}
              style={{ ...smallBtnStyle, background: STYLES.red, color: '#fff', border: 'none' }}
            >
              ■ Stop REC
            </button>
          </div>
        )}

        {/* Selected clip actions */}
        {selectedClip && (
          <div style={{ display: 'flex', alignItems: 'center', gap: 3, marginLeft: 4 }}>
            <button onClick={handleSplitClip} style={toolbarBtnStyle}>✂ Split</button>
            <button onClick={handleDeleteClip} style={{ ...toolbarBtnStyle, color: STYLES.red }}>🗑 Delete</button>
          </div>
        )}

        {/* Spacer */}
        <div style={{ flex: 1 }} />

        {/* Current step */}
        <span style={{ fontSize: 10, color: STYLES.muted, whiteSpace: 'nowrap' }}>
          Step {displayStep} / {totalProjectSteps}
        </span>
      </div>

      {/* ========== MAIN CONTENT ========== */}
      {currentView === 'arrange' ? (
        <ArrangeView
          tracks={tracks}
          projectBars={projectBars}
          bpm={bpm}
          playing={playing}
          currentStep={currentStep}
          playheadPixels={playheadPixels}
          selectedClip={selectedClip}
          vuLevels={vuLevels}
          recordingState={recordingState}
          onUpdateTrack={handleUpdateTrack}
          onDeleteTrack={handleDeleteTrack}
          onToggleStep={handleToggleStep}
          onDragClip={handleDragClip}
          onTrimClip={handleTrimClip}
          onSelectClip={handleSelectClip}
          onStartRecording={handleStartRecording}
          onStopRecording={handleStopRecording}
          onLoadFile={handleLoadFile}
          onGenerateSound={handleGenerateSound}
          onClickRuler={handleClickRuler}
        />
      ) : (
        <MixerView
          tracks={tracks}
          onUpdateTrack={handleUpdateTrack}
          vuLevels={vuLevels}
          masterVolume={masterVolume}
          onMasterVolumeChange={setMasterVolume}
          masterFxSlots={masterFxSlots}
          onMasterFxUpdate={setMasterFxSlots}
        />
      )}
    </div>
  );
}

// ============================================================
// SHARED INLINE STYLES
// ============================================================
const transportBtnStyle = {
  background: '#1a1a2e',
  border: `1px solid ${STYLES.border}`,
  color: STYLES.text,
  fontSize: 14,
  padding: '2px 8px',
  cursor: 'pointer',
  borderRadius: 3,
  lineHeight: '20px',
};

const toolbarBtnStyle = {
  background: '#1a1a2e',
  border: `1px solid ${STYLES.border}`,
  color: STYLES.text,
  fontSize: 10,
  padding: '3px 8px',
  cursor: 'pointer',
  borderRadius: 3,
};

const smallBtnStyle = {
  background: '#1a1a2e',
  border: `1px solid ${STYLES.border}`,
  color: STYLES.text,
  fontSize: 11,
  padding: '0 5px',
  cursor: 'pointer',
  borderRadius: 2,
  lineHeight: '18px',
};
