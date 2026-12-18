import { useEffect, useState } from 'react';
import { CharacterHost } from '../../../characters/CharacterHost.tsx';
import { getActiveCharacter, subscribeToCharacterChanges } from '../../../characters/registry.ts';
import { IslandErrorBoundary } from '../../../components/common/IslandErrorBoundary.tsx';

const moods = {
  Idle: 'idle',
  Thinking: 'thinking',
  Working: 'working',
  Music: 'idle',
  Happy: 'happy',
  Sleep: 'idle',
} as const;

type PreviewMode = keyof typeof moods;

export function MascotPreview({ tracking, onToggle }: { tracking: boolean; onToggle: () => void }) {
  const [mode, setMode] = useState<PreviewMode>('Idle');
  const [character, setCharacter] = useState(() => getActiveCharacter());
  useEffect(() => subscribeToCharacterChanges(() => setCharacter(getActiveCharacter())), []);
  const supportsTracking = Boolean(character.capabilities?.supportsCursorTracking);
  const followsCursor = supportsTracking && tracking;

  return (
    <section className="mascot-preview" aria-labelledby="preview-heading" data-mode={mode}>
      <div className="mascot-stage">
        <IslandErrorBoundary key={character.id} name="Mascot preview" compact>
          <CharacterHost
            character={character}
            size={108}
            mood={moods[mode]}
            isMusicPlaying={mode === 'Music'}
            isIdleMascotOnly={mode === 'Sleep'}
            enableCursorTracking={followsCursor}
          />
        </IslandErrorBoundary>
      </div>
      <div className="mascot-options">
        <h3 id="preview-heading">Live preview</h3>
        <div className="preview-controls" role="group" aria-label="Preview a reaction">
          {(Object.keys(moods) as PreviewMode[]).map(name => (
            <button key={name} type="button" aria-pressed={mode === name} onClick={() => setMode(name)}>
              {name}
            </button>
          ))}
        </div>
        <div className="mascot-tracking">
          <div>
            <strong>Follow the cursor</strong>
            <p id="tracking-hint">{supportsTracking ? 'Move the pointer around this window in Idle.' : 'This character has a fixed gaze.'}</p>
          </div>
          <button type="button" role="switch" aria-label="Follow the cursor" aria-describedby="tracking-hint"
            className={`general-toggle ${followsCursor ? 'is-on' : ''}`}
            disabled={!supportsTracking} aria-checked={followsCursor}
            onClick={() => { setMode('Idle'); onToggle(); }}>
            <span />
          </button>
        </div>
      </div>
    </section>
  );
}
