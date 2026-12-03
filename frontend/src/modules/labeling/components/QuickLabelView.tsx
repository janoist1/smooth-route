import React, { useEffect, useState } from 'react'
import {
  ArrowLeft,
  BookOpen,
  ExternalLink,
  Eye,
  EyeOff,
  Loader2,
  RotateCcw,
  SkipForward,
  X,
  ZoomIn,
} from 'lucide-react'
import { useQuickLabel } from '../hooks'
import PairView from './PairView'
import {
  agreement,
  areaLabel,
  consistencyText,
  imageSrc,
  isOldCapture,
  isSprintStrategy,
  keyToAction,
  pairKeyToAction,
  reasonLabel,
  levelOf,
  RATING_KEY_RANGE,
  RATING_LEVELS,
  STRATEGIES,
} from '../logic'
import { RQI_RUBRIC_NOTE_HU } from 'modules/ui'
import type { RqiLevel } from 'modules/ui'
import type { LabelExample, QueueItem } from '../types'

interface QuickLabelViewProps {
  onBack: () => void
  segmentId?: string | null
  onNextSegment?: (id: string) => void
  onSegmentList?: () => void
  /** Reached via "next segment": a segment with nothing to rate moves on by itself. */
  autoSkipEmpty?: boolean
}

// Rating buttons left to right in ascending number order (1 … 5), so the row
// reads like the number keys; RATING_LEVELS itself stays best-first.
const BUTTON_LEVELS = [...RATING_LEVELS].sort((a, b) => a.value - b.value)

const css = `
.ql-root { height: 100dvh; display: flex; flex-direction: column; background: #0b0d12; color: #e5e7eb;
  user-select: none; -webkit-user-select: none; -webkit-tap-highlight-color: transparent; }
.ql-btn { touch-action: manipulation; font-family: inherit; }
.ql-btn:active:not(:disabled) { transform: scale(0.97); }
.ql-btn:disabled { opacity: 0.35; cursor: default; }
.ql-kbd { display: none; }
@media (hover: hover) and (pointer: fine) { .ql-kbd { display: inline-block; } }
.ql-spin { animation: qlspin 1s linear infinite; }
@keyframes qlspin { 100% { transform: rotate(360deg); } }
.ql-scroll::-webkit-scrollbar { display: none; }
`

const pill = (active: boolean): React.CSSProperties => ({
  padding: '6px 10px',
  borderRadius: 999,
  border: active ? '1px solid rgba(96,165,250,0.7)' : '1px solid rgba(255,255,255,0.12)',
  background: active ? 'rgba(37,99,235,0.85)' : 'rgba(255,255,255,0.06)',
  color: active ? '#fff' : '#cbd5e1',
  fontSize: 13,
  fontWeight: 500,
  whiteSpace: 'nowrap',
  display: 'inline-flex',
  alignItems: 'center',
  gap: 6,
})

// Control rows stay thumb-sized on a desktop monitor too.
const rowWidth: React.CSSProperties = {
  width: '100%',
  maxWidth: 760,
  marginInline: 'auto',
  boxSizing: 'border-box',
}

const chip: React.CSSProperties = {
  padding: '3px 8px',
  borderRadius: 6,
  background: 'rgba(0,0,0,0.6)',
  color: '#e5e7eb',
  fontSize: 12,
  backdropFilter: 'blur(6px)',
}

const Kbd: React.FC<{ children: React.ReactNode }> = ({ children }) => (
  <span
    className="ql-kbd"
    style={{
      fontSize: 10,
      padding: '0 4px',
      border: '1px solid rgba(255,255,255,0.3)',
      borderRadius: 3,
      marginLeft: 4,
      opacity: 0.7,
    }}>
    {children}
  </span>
)

const modelLine = (item: QueueItem): string => {
  if (item.modelRqi == null || item.modelScore == null) return 'Modell: nincs becslés'
  const level = levelOf(item.modelRqi)
  const pBad = item.modelPBad == null ? '' : ` · P(rossz) ${Math.round(item.modelPBad * 100)}%`
  return `Modell: ${level?.label_hu ?? item.modelRqi} (${item.modelScore.toFixed(2)})${pBad}`
}

const Frame: React.FC<{
  item: QueueItem
  zoom: boolean
  reveal: boolean
  onToggleZoom: () => void
}> = ({ item, zoom, reveal, onToggleZoom }) => (
  <>
    <img
      key={item.id}
      src={imageSrc(item.imageUrl)}
      alt={`Street View kép #${item.id}`}
      onClick={onToggleZoom}
      draggable={false}
      style={{
        width: '100%',
        height: '100%',
        objectFit: 'contain',
        // Zoom on the lower part of the frame, where the road surface is.
        transform: zoom ? 'scale(2)' : 'none',
        transformOrigin: '50% 80%',
        transition: 'transform 0.15s ease-out',
        cursor: zoom ? 'zoom-out' : 'zoom-in',
      }}
    />
    <div
      style={{
        position: 'absolute',
        top: 8,
        left: 8,
        display: 'flex',
        gap: 6,
        flexWrap: 'wrap',
        right: 48,
      }}>
      <span style={chip}>{reasonLabel(item)}</span>
      {item.reason === 'uncertain' && <span style={chip}>{areaLabel(item.area)}</span>}
      {item.captureDate && (
        <span style={{ ...chip, color: isOldCapture(item.captureDate) ? '#fbbf24' : '#e5e7eb' }}>
          {isOldCapture(item.captureDate) ? `Régi kép · ${item.captureDate}` : item.captureDate}
        </span>
      )}
    </div>
    <a
      href={item.streetViewUrl}
      target="_blank"
      rel="noreferrer"
      title="Megnyitás a Google Street View-ban"
      style={{ ...chip, position: 'absolute', top: 8, right: 8, display: 'flex', padding: 6 }}>
      <ExternalLink size={16} />
    </a>
    {reveal && (
      <div
        style={{
          ...chip,
          position: 'absolute',
          bottom: 8,
          left: 8,
          fontSize: 13,
          color: '#93c5fd',
        }}>
        {modelLine(item)}
      </div>
    )}
    {zoom && (
      <div style={{ ...chip, position: 'absolute', bottom: 8, right: 8 }}>
        <ZoomIn size={12} style={{ verticalAlign: -2 }} /> 2×
      </div>
    )}
  </>
)

const LastResultLine: React.FC<{ last: { item: QueueItem; rqi: number } | null }> = ({ last }) => {
  if (!last) {
    return <span style={{ color: '#64748b' }}>Értékelés után itt látod a modell tippjét.</span>
  }
  const human = levelOf(last.rqi)
  const verdict = agreement(last.rqi, last.item.modelRqi)
  const color =
    verdict === 'same'
      ? '#4ade80'
      : verdict === 'near'
        ? '#fbbf24'
        : verdict === 'far'
          ? '#f87171'
          : '#94a3b8'
  return (
    <span>
      Előző: <b style={{ color: human?.color }}>{human?.label_hu ?? last.rqi}</b>
      <span style={{ color }}> · {modelLine(last.item)}</span>
    </span>
  )
}

// A level without a trustworthy example (too few labels the model agrees
// with, see backend pick_examples) shows text instead of a misleading picture.
const noExample = (height: number | string): React.CSSProperties => ({
  height,
  borderRadius: 8,
  background: 'rgba(255,255,255,0.06)',
  color: '#94a3b8',
  fontSize: 11,
  display: 'flex',
  alignItems: 'center',
  justifyContent: 'center',
  textAlign: 'center',
  lineHeight: 1.1,
})

// Name first (that is what the rater decides on), the stored number secondary.
const RateButton: React.FC<{
  level: RqiLevel
  example?: LabelExample
  disabled: boolean
  onRate: (rqi: number) => void
}> = ({ level, example, disabled, onRate }) => (
  <button
    className="ql-btn"
    disabled={disabled}
    onClick={() => onRate(level.value)}
    aria-label={level.label_hu}
    title={`${level.label_hu} (${level.value})`}
    style={{
      position: 'relative',
      display: 'flex',
      flexDirection: 'column',
      alignItems: 'stretch',
      gap: 4,
      padding: 3,
      minHeight: 84,
      borderRadius: 12,
      border: `2px solid ${level.color}`,
      background: `${level.color}26`,
      color: '#fff',
      overflow: 'hidden',
    }}>
    {example ? (
      <img
        src={imageSrc(example.imageUrl)}
        alt=""
        draggable={false}
        style={{
          width: '100%',
          height: 'clamp(34px, 7.5dvh, 84px)',
          objectFit: 'cover',
          objectPosition: '50% 85%',
          borderRadius: 8,
        }}
      />
    ) : (
      <div style={noExample('clamp(34px, 7.5dvh, 84px)')}>még nincs példa</div>
    )}
    <span
      style={{
        flex: 1,
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        fontSize: 'clamp(12px, 3.6vw, 16px)',
        fontWeight: 700,
        lineHeight: 1.1,
        textAlign: 'center',
        overflowWrap: 'anywhere',
      }}>
      {level.label_hu}
    </span>
    <span
      aria-hidden="true"
      style={{
        position: 'absolute',
        top: 5,
        left: 6,
        fontSize: 11,
        fontWeight: 600,
        color: '#fff',
        opacity: 0.85,
        textShadow: '0 0 3px #000',
      }}>
      {level.value}
    </span>
  </button>
)

const Rubric: React.FC<{ examples: LabelExample[]; onClose: () => void }> = ({
  examples,
  onClose,
}) => (
  <div
    role="dialog"
    aria-label="Értékelési skála"
    onClick={onClose}
    style={{
      position: 'fixed',
      inset: 0,
      background: 'rgba(0,0,0,0.6)',
      zIndex: 20,
      display: 'flex',
      alignItems: 'flex-end',
      justifyContent: 'center',
    }}>
    <div
      onClick={e => e.stopPropagation()}
      style={{
        width: '100%',
        maxWidth: 560,
        maxHeight: '85dvh',
        overflowY: 'auto',
        background: '#111827',
        borderRadius: '16px 16px 0 0',
        padding: '12px 12px calc(12px + env(safe-area-inset-bottom))',
      }}>
      <div style={{ display: 'flex', alignItems: 'center', marginBottom: 8 }}>
        <b style={{ fontSize: 15 }}>Skála – a legjobbtól a legrosszabbig</b>
        <button
          className="ql-btn"
          onClick={onClose}
          aria-label="Bezárás"
          style={{ marginLeft: 'auto', background: 'none', color: '#cbd5e1', padding: 6 }}>
          <X size={20} />
        </button>
      </div>
      {RATING_LEVELS.map(level => {
        const ex = examples.find(e => e.rqi === level.value)
        return (
          <div
            key={level.value}
            style={{
              display: 'flex',
              gap: 10,
              alignItems: 'center',
              padding: '6px 0',
              borderTop: '1px solid rgba(255,255,255,0.06)',
            }}>
            {ex ? (
              <img
                src={imageSrc(ex.imageUrl)}
                alt={`Példa: ${level.label_hu}`}
                style={{
                  width: 132,
                  height: 88,
                  objectFit: 'cover',
                  borderRadius: 8,
                  flexShrink: 0,
                }}
              />
            ) : (
              <div style={{ ...noExample(88), width: 132, flexShrink: 0 }}>még nincs példa</div>
            )}
            <div>
              <div style={{ fontWeight: 700, color: level.color }}>
                {level.label_hu}{' '}
                <span style={{ color: '#94a3b8', fontWeight: 400, fontSize: 12 }}>
                  ({level.value})
                </span>
              </div>
              <div style={{ fontSize: 13, color: '#cbd5e1' }}>{level.rubric_hu}</div>
            </div>
          </div>
        )
      })}
      <div style={{ fontSize: 12, color: '#94a3b8', marginTop: 8 }}>
        {RQI_RUBRIC_NOTE_HU} A kép alsó részét nézd. Nem út, takarja egy autó, vagy nem eldönthető?
        → Kihagyás. Billentyűk: a gomb sarkában lévő szám ({RATING_KEY_RANGE}) értékel, → kihagy, ←
        visszavon, M modell, szóköz nagyít.
      </div>
    </div>
  </div>
)

export const QuickLabelView: React.FC<QuickLabelViewProps> = ({ onBack, segmentId, onNextSegment, onSegmentList, autoSkipEmpty }) => {
  const q = useQuickLabel()
  const { enter } = q
  // Mounted only after RequireAdmin has resolved the viewer.
  useEffect(() => {
    enter(segmentId || undefined)
  }, [enter, segmentId])
  const [zoomFor, setZoomFor] = useState<number | null>(null)
  const [rubricOpen, setRubricOpen] = useState(false)
  const current = q.current
  const zoom = current !== null && zoomFor === current.id
  const toggleZoom = () => setZoomFor(zoom || !current ? null : current.id)

  // Desktop keyboard shortcuts.
  const { rate, skip, undo, toggleReveal, canUndo, mode, judge, undoPair } = q
  // Enter on the "segment done" screen = the "Következő szakasz" button.
  const nextSegmentId =
    segmentId && q.exhausted && q.pendingWrites === 0 && !q.error && q.nextSegment
      ? q.nextSegment.id
      : null
  useEffect(() => {
    if (autoSkipEmpty && q.segmentEmpty && nextSegmentId && onNextSegment) onNextSegment(nextSegmentId)
  }, [autoSkipEmpty, q.segmentEmpty, nextSegmentId, onNextSegment])
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      // A held key must not rate a run of frames, and nothing is rated behind the rubric.
      if (e.repeat || rubricOpen) return
      if (e.key === 'Enter' && nextSegmentId && onNextSegment) {
        e.preventDefault()
        onNextSegment(nextSegmentId)
        return
      }
      const el = e.target as HTMLElement | null
      if (
        el &&
        (el.tagName === 'INPUT' ||
          el.tagName === 'SELECT' ||
          el.tagName === 'TEXTAREA' ||
          el.isContentEditable)
      )
        return
      if (mode === 'pair') {
        const pa = pairKeyToAction(e.key, e)
        if (!pa) return
        e.preventDefault()
        if (pa.type === 'judge') judge(pa.result)
        else undoPair()
        return
      }
      const action = keyToAction(e.key, e)
      if (!action) return
      e.preventDefault()
      if (action.type === 'rate') rate(action.rqi)
      else if (action.type === 'skip') skip()
      else if (action.type === 'undo') {
        if (canUndo) undo()
      } else if (action.type === 'reveal') toggleReveal()
      else if (action.type === 'zoom')
        setZoomFor(prev => (current && prev !== current.id ? current.id : null))
    }
    window.addEventListener('keydown', onKey)
    const onKeyUp = (e: KeyboardEvent) => {
      if (mode === 'rate' && !rubricOpen && keyToAction(e.key, e)?.type === 'zoom') {
        // Firefox activates a focused button on Space keyup too.
        const el = e.target as HTMLElement | null
        if (!el?.matches('input, select, textarea, [contenteditable="true"]')) e.preventDefault()
      }
    }
    window.addEventListener('keyup', onKeyUp)
    return () => {
      window.removeEventListener('keydown', onKey)
      window.removeEventListener('keyup', onKeyUp)
    }
  }, [rate, skip, undo, toggleReveal, canUndo, current, mode, judge, undoPair, rubricOpen, nextSegmentId, onNextSegment])

  const stats = q.stats
  return (
    <div className="ql-root" onClick={e => {
      const button = (e.target as HTMLElement).closest('button')
      button?.blur()
    }}>
      <style>{css}</style>

      <header style={{ display: 'flex', alignItems: 'center', gap: 8, padding: '8px 12px 4px' }}>
        <button
          className="ql-btn"
          onClick={onBack}
          aria-label={segmentId ? 'Vissza a térképre' : 'Vissza'}
          style={{ background: 'none', color: '#cbd5e1', padding: 4, display: 'flex' }}>
          <ArrowLeft size={22} />
        </button>
        <b style={{ fontSize: 16, whiteSpace: 'nowrap' }}>Gyors címkézés</b>
        <button
          className="ql-btn"
          onClick={() => setRubricOpen(true)}
          aria-label="Skála és példák"
          title="Skála és példák"
          style={{ background: 'none', color: '#93c5fd', padding: 4, display: 'flex' }}>
          <BookOpen size={20} />
        </button>
        <div
          style={{
            marginLeft: 'auto',
            fontSize: 12,
            color: '#94a3b8',
            textAlign: 'right',
            lineHeight: 1.25,
          }}
          aria-live="polite">
          <div>
            <b style={{ color: '#fff', fontSize: 15 }}>{q.sessionRated}</b> most
            {stats && <> · {stats.labelledToday} ma</>}
          </div>
          {q.pendingWrites > 0 ? (
            <div style={{ color: '#fbbf24' }}>mentés… ({q.pendingWrites})</div>
          ) : (
            stats && <div>{stats.totalLabelled} összesen</div>
          )}
        </div>
      </header>

      {segmentId && (
        <div style={{ padding: '4px 12px', fontSize: 14 }} aria-live="polite">
          {q.segment
            ? `${q.segment.roadName?.trim() || 'Névtelen út'} · ${q.segment.sampledFrames} / ${q.segment.totalFrames} kép${q.segment.spacingM > 0 ? ` (${q.segment.spacingM} m-enként)` : ''}`
            : 'Útszakasz képeinek betöltése…'}
        </div>
      )}

      <div
        className="ql-scroll"
        style={{
          display: 'flex',
          gap: 6,
          padding: '4px 12px 8px',
          overflowX: 'auto',
          scrollbarWidth: 'none',
        }}>
        {!segmentId && <button
          className="ql-btn"
          onClick={() => q.setMode(q.mode === 'pair' ? 'rate' : 'pair')}
          aria-pressed={q.mode === 'pair'}
          title="Két kép: melyiken rosszabb az út?"
          style={pill(q.mode === 'pair')}>
          Páros
        </button>}
        {!segmentId && q.mode === 'rate' &&
          STRATEGIES.map(s => (
            <button
              key={s.value}
              className="ql-btn"
              title={s.hint}
              aria-pressed={q.strategy === s.value}
              onClick={() => q.setStrategy(s.value)}
              style={pill(q.strategy === s.value)}>
              {s.label}
            </button>
          ))}
        <span style={{ width: 1, background: 'rgba(255,255,255,0.12)', margin: '2px 2px' }} />
        {q.mode === 'rate' && (
          <button
            className="ql-btn"
            onClick={q.toggleReveal}
            title="A modell tippje értékelés előtt (torzíthat)"
            aria-pressed={q.reveal}
            style={pill(q.reveal)}>
            {q.reveal ? <Eye size={14} /> : <EyeOff size={14} />} Modell
            <Kbd>M</Kbd>
          </button>
        )}
      </div>

      {!segmentId && q.retrainMilestone !== null && (
        <div
          role="status"
          style={{
            margin: '0 12px 6px',
            padding: '8px 10px',
            borderRadius: 8,
            background: 'rgba(37,99,235,0.2)',
            border: '1px solid rgba(96,165,250,0.5)',
            fontSize: 13,
            display: 'flex',
            gap: 8,
            alignItems: 'center',
          }}>
          <span style={{ flex: 1 }}>
            {q.retrainMilestone} új címke a sprintben. Érdemes újratanítani:{' '}
            <code>make retrain</code> (csak kísérlet, nem élesít automatikusan).
          </span>
          <button
            className="ql-btn"
            onClick={() => q.ackRetrain(q.retrainMilestone!)}
            style={pill(false)}>
            Rendben
          </button>
        </div>
      )}

      {!segmentId && q.mode === 'rate' && q.strategy === 'WEAK_SPOTS' && !q.weakSpotsHintSeen && (
        <div role="status" style={{ padding: '0 12px 6px', fontSize: 12, color: '#94a3b8' }}>
          Itt azok a képek jönnek, ahol a modell a legtöbbet téved (sztrádák, belvárosi felfestések).{' '}
          <button className="ql-btn" onClick={q.dismissWeakSpotsHint} style={pill(false)}>Rendben</button>
        </div>
      )}

      {!segmentId && q.mode === 'rate' && isSprintStrategy(q.strategy) && stats?.sprintTarget ? (
        <div style={{ padding: '0 12px 6px', fontSize: 12, color: '#94a3b8' }}>
          <div style={{ display: 'flex', justifyContent: 'space-between' }}>
            <span>{q.strategy === 'WEAK_SPOTS' ? 'Sprint: gyenge pontok' : 'Sprint: új utcák'}</span>
            <span>
              {stats.sprintLabelled ?? 0} / {stats.sprintTarget} címke
            </span>
          </div>
          <div
            style={{
              height: 6,
              borderRadius: 3,
              background: 'rgba(255,255,255,0.12)',
              overflow: 'hidden',
              marginTop: 3,
            }}>
            <div
              role="progressbar"
              aria-valuemin={0}
              aria-valuemax={stats.sprintTarget}
              aria-valuenow={stats.sprintLabelled ?? 0}
              style={{
                width: `${Math.min(100, ((stats.sprintLabelled ?? 0) / stats.sprintTarget) * 100)}%`,
                height: '100%',
                background: '#3b82f6',
              }}
            />
          </div>
        </div>
      ) : null}

      {!segmentId && q.mode === 'rate' && q.strategy === 'RECHECK' && (
        <div style={{ padding: '0 12px 6px', fontSize: 12, color: '#94a3b8' }}>
          Önkonzisztencia a véletlen kontrollmintán (régi vs. új):{' '}
          {consistencyText(stats) ?? 'a gyanús képek után indul'}
        </div>
      )}

      {q.mode === 'pair' ? (
        <PairView
          pair={q.currentPair}
          loading={q.pairsLoading}
          exhausted={q.pairsExhausted}
          judged={q.pairsJudged}
          canUndo={q.canUndoPair}
          onJudge={q.judge}
          onUndo={q.undoPair}
        />
      ) : (
        <>
          <main
            style={{
              flex: 1,
              minHeight: 0,
              position: 'relative',
              background: '#000',
              overflow: 'hidden',
            }}>
            {current ? (
              <Frame item={current} zoom={zoom} reveal={q.reveal} onToggleZoom={toggleZoom} />
            ) : (
              <div
                style={{
                  height: '100%',
                  display: 'flex',
                  flexDirection: 'column',
                  alignItems: 'center',
                  justifyContent: 'center',
                  gap: 12,
                  padding: 24,
                  textAlign: 'center',
                  color: '#94a3b8',
                }}>
                {q.loading ? (
                  <>
                    <Loader2 className="ql-spin" size={32} />
                    <span>Képek keresése…</span>
                  </>
                ) : q.exhausted ? (
                  <>
                    <span>{segmentId
                      ? 'Ezen az útszakaszon most nincs több címkézhető kép.'
                      : 'Ebben a módban most nincs több címkézetlen kép. Válts módot fent.'}</span>
                    {segmentId && <>
                      {q.pendingWrites > 0 ? <span role="status">Címkék mentése…</span>
                        : q.error ? <span>A mentési hibát javítsd a folytatáshoz.</span>
                        : q.suspectsError ? <>
                          <span role="alert">{q.suspectsError}</span>
                          <button className="ql-btn" onClick={() => q.retrySuspects()} style={pill(true)}>Újrapróbálás</button>
                        </>
                        : q.suspectsLoading || !q.suspectsLoaded ? <span role="status">Következő szakasz keresése…</span>
                        : q.nextSegment ? <button className="ql-btn"
                          onClick={() => onNextSegment?.(q.nextSegment!.id)} style={pill(true)}>
                          Következő szakasz → <kbd style={{ opacity: 0.7, fontSize: 12 }}>Enter</kbd>
                        </button>
                        : <span>Nincs több gyanús szakasz.</span>}
                      <button className="ql-btn" onClick={onSegmentList} style={pill(false)}>Vissza a listához</button>
                    </>}
                  </>
                ) : (
                  <button className="ql-btn" onClick={q.retry} style={pill(true)}>
                    Újrapróbálás
                  </button>
                )}
              </div>
            )}
          </main>

          <div
            style={{
              padding: '6px 12px 0',
              fontSize: 13,
              minHeight: 24,
              overflow: 'hidden',
              whiteSpace: 'nowrap',
              textOverflow: 'ellipsis',
            }}>
            <LastResultLine last={q.lastResult} />
          </div>

          <div
            style={{
              display: 'grid',
              gridTemplateColumns: `repeat(${RATING_LEVELS.length}, minmax(0, 1fr))`,
              gap: 4,
              padding: '6px 10px',
              ...rowWidth,
            }}>
            {BUTTON_LEVELS.map(level => (
              <RateButton
                key={level.value}
                level={level}
                example={q.examples.find(e => e.rqi === level.value)}
                disabled={!current}
                onRate={q.rate}
              />
            ))}
          </div>

          <div
            style={{
              display: 'flex',
              gap: 6,
              padding: '0 12px calc(10px + env(safe-area-inset-bottom))',
              ...rowWidth,
            }}>
            <button
              className="ql-btn"
              onClick={q.undo}
              disabled={!q.canUndo}
              style={{
                ...pill(false),
                flex: 1,
                justifyContent: 'center',
                padding: '10px 12px',
                fontSize: 14,
              }}>
              <RotateCcw size={16} /> Visszavonás <Kbd>←</Kbd>
            </button>
            <button
              className="ql-btn"
              onClick={q.skip}
              disabled={!current}
              style={{
                ...pill(false),
                flex: 1,
                justifyContent: 'center',
                padding: '10px 12px',
                fontSize: 14,
              }}>
              Kihagyás <SkipForward size={16} /> <Kbd>→</Kbd>
            </button>
          </div>
        </>
      )}

      {q.error && (
        <div
          role="alert"
          style={{
            position: 'fixed',
            left: 12,
            right: 12,
            top: 12,
            zIndex: 30,
            background: '#7f1d1d',
            color: '#fff',
            borderRadius: 10,
            padding: '10px 12px',
            display: 'flex',
            gap: 8,
            alignItems: 'center',
            fontSize: 14,
          }}>
          <span style={{ flex: 1 }}>{q.error}</span>
          <button
            className="ql-btn"
            onClick={q.clearError}
            aria-label="Bezárás"
            style={{ background: 'none', color: '#fff', display: 'flex' }}>
            <X size={18} />
          </button>
        </div>
      )}

      {rubricOpen && <Rubric examples={q.examples} onClose={() => setRubricOpen(false)} />}
    </div>
  )
}
