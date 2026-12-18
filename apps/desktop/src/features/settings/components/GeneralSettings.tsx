import React, { useState } from 'react';
import { saveGeneralPreferences, useGeneralPreferences, GeneralPreferences } from '../preferences.ts';

function Toggle({ id, checked, disabled, onChange }: { id: string; checked: boolean; disabled?: boolean; onChange: () => void }) {
  return <button id={id} type="button" role="switch" aria-labelledby={`${id}-label`} aria-describedby={`${id}-description`} aria-checked={checked} disabled={disabled} onClick={onChange} className={`general-toggle ${checked ? 'is-on' : ''}`}><span /></button>;
}
function Row({ id, title, description, children }: { id: string; title: string; description: string; children: React.ReactNode }) {
  return <div className="general-setting-row"><div><label id={`${id}-label`} htmlFor={id}>{title}</label><p id={`${id}-description`}>{description}</p></div>{children}</div>;
}
export function GeneralSettings({ autoStartEnabled, isSavingAutoStart, startupError, onToggleAutoStart }: {
  autoStartEnabled: boolean; isSavingAutoStart: boolean; startupError: string | null; onToggleAutoStart: () => void;
}) {
  const preferences = useGeneralPreferences();
  const [error, setError] = useState<string | null>(null);
  const [positionNotice, setPositionNotice] = useState('');
  function update(patch: Partial<GeneralPreferences>) {
    try { saveGeneralPreferences(patch); setError(null); }
    catch { setError('Your preference could not be saved. Please try again.'); }
  }
  return <div className="settings-page general-settings">
    <div><h2>Make Soko work for you</h2><p className="general-intro">Choose how Soko starts and displays notifications.</p></div>
    <section className="linear-card" aria-labelledby="general-desktop-heading"><h3 id="general-desktop-heading">Desktop</h3>
      <Row id="launch-soko" title="Launch at login" description={window.electronAPI?.setAutoStart ? 'Keep Soko ready whenever you sign in to your computer.' : 'Available in the Soko desktop app.'}>
        <Toggle id="launch-soko" checked={autoStartEnabled} disabled={isSavingAutoStart || !window.electronAPI?.setAutoStart} onChange={onToggleAutoStart} />
      </Row>
      {startupError && <p role="alert" className="general-error">{startupError}</p>}
      <Row id="reset-island" title="Island position" description="Move the island back to the top center of your screen.">
        <button id="reset-island" type="button" className="general-action" disabled={!window.electronAPI?.resetPosition} onClick={async () => {
          try { await window.electronAPI?.resetPosition(); setPositionNotice('Island moved to the top center.'); }
          catch { setPositionNotice('Could not move the island. Please try again.'); }
        }}>Reset position</button>
      </Row>
      {positionNotice && <p role="status" className="general-intro">{positionNotice}</p>}
    </section>
    <section className="linear-card" aria-labelledby="general-notifications-heading"><h3 id="general-notifications-heading">Phone notifications <small>Pairing unavailable</small></h3>
      <Row id="phone-notifications" title="Show phone notifications" description="Save your preference for when phone pairing is available.">
        <Toggle id="phone-notifications" checked={preferences.phoneNotifications} onChange={() => update({ phoneNotifications: !preferences.phoneNotifications })} />
      </Row>
      <Row id="message-previews" title="Show message previews" description="Include sender names and message text. Turn off to show only the app name.">
        <Toggle id="message-previews" checked={preferences.messagePreviews} disabled={!preferences.phoneNotifications} onChange={() => update({ messagePreviews: !preferences.messagePreviews })} />
      </Row>
      <Row id="notification-duration" title="Keep notifications visible" description="Choose your reading time. Hover over a notification to keep it open.">
        <select id="notification-duration" aria-describedby="notification-duration-description" value={preferences.notificationDuration} disabled={!preferences.phoneNotifications} onChange={event => update({ notificationDuration: Number(event.target.value) })}>
          <option value={0}>Automatic</option><option value={5000}>5 seconds</option><option value={10000}>10 seconds</option><option value={20000}>20 seconds</option>
        </select>
      </Row>
    </section>
    <p className="general-intro" role={error ? 'alert' : undefined}>{error || 'Preferences save automatically. Customize your companion in Mascot &amp; island.'}</p>
  </div>;
}
