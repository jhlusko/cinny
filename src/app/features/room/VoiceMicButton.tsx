import React, { useEffect, useRef, useState } from 'react';
import { Editor, Transforms } from 'slate';
import { ReactEditor } from 'slate-react';
import { Box, Icon, IconButton, Icons, Spinner, Text, config } from 'folds';
import {
  postOpenidRequestToken,
  PostOpenidRequestTokenOK,
} from 'neurone/lib/api/matrix/client/v3/user';
import { parseMatrixResp } from 'neurone/lib/matrix-request';
import { useClient } from '../../hooks/useClient';
import {
  canRecord,
  formatDuration,
  getUploadPass,
  publishVoice,
  removePendingVoice,
  setPendingVoice,
  onVoiceTaken,
  startRecording,
  transcribe,
} from '../voice/voice';

type Phase = 'idle' | 'recording' | 'working' | 'attached';
type Session = Awaited<ReturnType<typeof startRecording>>;

// Upload passes last 24 hours; reuse one per signed-in user.
const passes = new Map<string, { pass: string; until: number }>();

export type VoiceRecorder = {
  phase: Phase;
  status?: string;
  start: () => void;
  stop: () => void;
  remove: () => void;
  dismiss: () => void;
};

/**
 * 🎤 → record → Whisper → text into the composer (editable) → encrypted audio uploads in the
 * background. The state is shared by the mic button (beside Send) and the status bar (above the
 * text box), so the status never takes room from the text on narrow screens.
 */
export function useVoiceRecorder(editor: Editor, composerId: string): VoiceRecorder {
  const ct = useClient();
  const [phase, setPhase] = useState<Phase>('idle');
  const [status, setStatus] = useState<string>();
  const session = useRef<Session>();
  useEffect(
    () =>
      onVoiceTaken((id) => {
        if (id !== composerId) return;
        setPhase('idle');
        setStatus(undefined);
      }),
    [composerId]
  );
  // A different room or thread starts clean (its own attached voice, if any, stays pending).
  useEffect(() => {
    setPhase('idle');
    setStatus(undefined);
    return () => session.current?.cancel();
  }, [composerId]);

  const uploadPass = async () => {
    const { userId } = ct.session;
    const cached = passes.get(userId);
    if (cached && cached.until > Date.now()) return cached.pass;
    const [err, openId] = await parseMatrixResp<PostOpenidRequestTokenOK>(
      await ct.requestAuthJSON(postOpenidRequestToken({ pathParams: { userId } }))
    );
    if (err) throw new Error(err.data.error ?? 'Could not get a Matrix OpenID token.');
    const pass = await getUploadPass(openId);
    passes.set(userId, { pass, until: Date.now() + 23 * 3600 * 1000 });
    return pass;
  };

  const start = async () => {
    try {
      session.current = await startRecording((ms) =>
        setStatus(`Recording… ${Math.floor(ms / 1000)} s`)
      );
      setPhase('recording');
    } catch (e) {
      setStatus(`Microphone: ${(e as Error).message}`);
    }
  };

  const stop = async () => {
    const s = session.current;
    session.current = undefined;
    if (!s) return;
    setPhase('working');
    setStatus('Transcribing…');
    try {
      const rec = await s.stop();
      if (rec.silent) throw new Error('The recording was silent. Is the microphone muted?');
      const pass = await uploadPass();
      const done = await transcribe(rec, pass);
      if (!done.text) throw new Error("Didn't catch any words.");
      ReactEditor.focus(editor);
      Transforms.select(editor, Editor.end(editor, []));
      const before = Editor.string(editor, []);
      editor.insertText((before && !/\s$/.test(before) ? ' ' : '') + done.text);
      const upload = publishVoice(done, pass);
      setPendingVoice(composerId, { upload, pass });
      upload.catch(() => {
        setPhase('idle');
        setStatus('Voice upload failed. The text will send without it.');
      });
      setPhase('attached');
      setStatus(`🔊 Voice attached · ${formatDuration(done.durationMs)}`);
    } catch (e) {
      setPhase('idle');
      setStatus((e as Error).message);
    }
  };

  const remove = () => {
    removePendingVoice(composerId);
    setPhase('idle');
    setStatus(undefined);
  };

  const dismiss = () => setStatus(undefined);

  return { phase, status, start, stop, remove, dismiss };
}

export function VoiceMicButton({ recorder }: { recorder: VoiceRecorder }) {
  if (!canRecord()) return null;
  const { phase, start, stop } = recorder;
  return (
    <IconButton
      data-voice-mic
      onClick={phase === 'recording' ? stop : start}
      disabled={phase === 'working'}
      variant={phase === 'recording' ? 'Critical' : 'SurfaceVariant'}
      size="300"
      radii="300"
      aria-label={phase === 'recording' ? 'Stop recording' : 'Record voice'}
    >
      {phase === 'working' ? (
        <Spinner size="100" />
      ) : (
        <Icon src={phase === 'recording' ? Icons.MicMute : Icons.Mic} />
      )}
    </IconButton>
  );
}

/** Recording time, progress, errors and the attached voice, in a bar above the text box. */
export function VoiceStatusBar({ recorder }: { recorder: VoiceRecorder }) {
  const { phase, status, remove, dismiss } = recorder;
  if (!status) return null;
  const attached = phase === 'attached';
  const closable = attached || phase === 'idle';
  return (
    <Box
      data-voice-status
      alignItems="Center"
      gap="300"
      style={{ padding: `${config.space.S200} ${config.space.S300} 0` }}
    >
      {closable && (
        <IconButton
          data-voice-remove
          onClick={attached ? remove : dismiss}
          variant="SurfaceVariant"
          size="300"
          radii="300"
          aria-label={attached ? 'Remove voice' : 'Dismiss'}
          title={attached ? 'Remove voice (keeps the text)' : 'Dismiss'}
        >
          <Icon src={Icons.Cross} size="50" />
        </IconButton>
      )}
      <Text size="T300" truncate>
        {status}
      </Text>
    </Box>
  );
}
