import React, { useCallback, useEffect, useState } from 'react';
import { Box, Icon, IconButton, Icons, Text, color } from 'folds';
import {
  VoiceLink,
  VoiceHeader,
  Segment,
  loadVoice,
  playVoice,
  pauseIfPlaying,
  normalize,
  formatDuration,
} from '../../features/voice/voice';

type Loaded = { header: VoiceHeader; url: string };

/** Text-first voice message: the words, a speaker button, and tap-a-sentence playback. */
export function VoiceText({ voice, children }: { voice: VoiceLink; children: React.ReactNode }) {
  const [loaded, setLoaded] = useState<Loaded>();
  const [error, setError] = useState<string>();
  const [playing, setPlaying] = useState(false);
  const [timeMs, setTimeMs] = useState(-1);

  const ensure = useCallback(() => {
    const p = loadVoice(voice);
    p.then(setLoaded, (e: Error) =>
      setError(
        e.message === 'not_found'
          ? 'Recording expired or removed.'
          : 'Could not load the recording.'
      )
    );
    return p;
  }, [voice]);
  useEffect(() => {
    ensure().catch(() => undefined);
  }, [ensure]);

  const onTime = useCallback((ms: number) => setTimeMs(ms), []);
  const play = (from?: number, to?: number) => {
    ensure().then(
      (v) => playVoice(voice.id, v.url, { from, to: to ?? null, onTime, onState: setPlaying }),
      () => undefined
    );
  };
  const toggle = () => {
    if (!pauseIfPlaying(voice.id)) play();
  };

  const segments: Segment[] = (loaded?.header.segments || []).filter((s) => s.text?.trim());
  const sameText = loaded && normalize(loaded.header.transcript) === normalize(voice.text);
  const useSegments = segments.length > 0 && sameText;

  return (
    <Box direction="Column" gap="100" data-voice-id={voice.id}>
      {useSegments ? (
        <div>
          {segments.map((s, i) => {
            const on = playing && timeMs >= s.start_ms && timeMs < s.end_ms + 150;
            return (
              <button
                // eslint-disable-next-line react/no-array-index-key
                key={i}
                type="button"
                className="vt-seg"
                title="Play this sentence"
                onClick={() => play(s.start_ms, s.end_ms)}
                style={{
                  all: 'unset',
                  cursor: 'pointer',
                  borderRadius: 4,
                  background: on ? color.Primary.Container : undefined,
                  textDecoration: 'underline dotted',
                  textUnderlineOffset: 3,
                }}
              >
                {s.text}
                {i < segments.length - 1 ? ' ' : ''}
              </button>
            );
          })}
        </div>
      ) : (
        children
      )}
      <Box alignItems="Center" gap="100">
        <IconButton
          size="300"
          radii="300"
          variant="SurfaceVariant"
          onClick={toggle}
          aria-label={playing ? 'Pause original' : 'Play original'}
        >
          <Icon size="100" src={playing ? Icons.Pause : Icons.VolumeHigh} />
        </IconButton>
        <Text size="T200" priority="300">
          {error ??
            (loaded
              ? `Original voice · ${formatDuration(loaded.header.duration_ms || 0)}`
              : `Original voice${voice.durationLabel ? ` · ${voice.durationLabel}` : ''}`)}
        </Text>
        {loaded && segments.length > 0 && !sameText && (
          <Text size="T200" priority="300">
            · edited after recording
          </Text>
        )}
        {useSegments && loaded?.header.timing === 'estimated' && (
          <Text size="T200" priority="300">
            · sentence timings are approximate
          </Text>
        )}
      </Box>
    </Box>
  );
}
