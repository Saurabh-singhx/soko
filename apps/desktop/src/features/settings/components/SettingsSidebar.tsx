import React, { useEffect, useRef, useState } from 'react';
import { motion, useReducedMotion } from 'framer-motion';
import { Sliders, Smartphone, Zap, FolderDown, ShieldCheck, Sparkles, RefreshCw, Bot, Search, X, Power, Radio } from 'lucide-react';
import { SettingsTabId } from '../types.ts';

export const SETTINGS_NAVIGATION = [
  { id: 'general', label: 'General', icon: Sliders, group: 'Preferences', shortcut: '1', keywords: 'startup system display notifications launch reset position privacy' },
  { id: 'mascot', label: 'Mascot & island', icon: Sparkles, group: 'Preferences', shortcut: '7', keywords: 'characters appearance idle cursor eyes tracking sleep preview' },
  { id: 'security', label: 'Security', icon: ShieldCheck, group: 'Preferences', shortcut: '6', keywords: 'trust tunnel credentials' },
  { id: 'updates', label: 'Updates', icon: RefreshCw, group: 'Preferences', shortcut: '8', keywords: 'version feed download' },
  { id: 'pairing', label: 'Devices & pairing', icon: Smartphone, group: 'Workspace', shortcut: '2', keywords: 'phone bluetooth wifi connect' },
  { id: 'files', label: 'File transfers', icon: FolderDown, group: 'Workspace', shortcut: '5', keywords: 'storage downloads send apk' },
  { id: 'swarm', label: 'Agent activity', icon: Bot, group: 'Workspace', shortcut: '3', keywords: 'swarm sub agents visualizer' },
  { id: 'tokens', label: 'Token usage', icon: Zap, group: 'Workspace', shortcut: '9', keywords: 'ai telemetry tracker cost' },
] satisfies { id: SettingsTabId; label: string; icon: typeof Sliders; group: string; shortcut: string; keywords: string }[];

interface SettingsSidebarProps {
  activeTab: SettingsTabId;
  onSelectTab: (tab: SettingsTabId) => void;
  version: string;
  isBridgeOnline: boolean;
  deviceName?: string;
  onQuit?: () => void;
}

export const SettingsSidebar: React.FC<SettingsSidebarProps> = ({ activeTab, onSelectTab, version, isBridgeOnline, deviceName, onQuit }) => {
  const [query, setQuery] = useState('');
  const searchRef = useRef<HTMLInputElement>(null);
  const navRef = useRef<HTMLElement>(null);
  const reduced = useReducedMotion();
  useEffect(() => {
    if (activeTab === 'swarm') return;
    const focusSearch = (event: KeyboardEvent) => {
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'k') {
        event.preventDefault();
        searchRef.current?.select();
      }
    };
    window.addEventListener('keydown', focusSearch);
    return () => window.removeEventListener('keydown', focusSearch);
  }, [activeTab]);

  const selectTab = (id: SettingsTabId) => {
    setQuery('');
    searchRef.current?.blur();
    onSelectTab(id);
  };
  const clearSearch = () => {
    setQuery('');
    searchRef.current?.focus();
  };
  const matches = SETTINGS_NAVIGATION.filter(tab => `${tab.label} ${tab.keywords}`.toLowerCase().includes(query.trim().toLowerCase()));

  return (
    <aside className="settings-sidebar">
      <div className="settings-brand">
        <div className="settings-brand-mark" aria-hidden="true"><i /><i /></div>
        <div><span className="settings-brand-name">soko<span>.</span></span></div>
      </div>
      <div className="settings-search" onClick={event => {
        if (!(event.target as HTMLElement).closest('button')) searchRef.current?.focus();
      }}>
        <Search size={16} aria-hidden="true" />
        <input ref={searchRef} type="text" autoComplete="off" spellCheck={false} onKeyDown={event => {
          if (event.key === 'Escape') {
            event.preventDefault();
            event.stopPropagation();
            setQuery('');
            event.currentTarget.blur();
          } else if (event.key === 'Enter' && matches.length) {
            event.preventDefault();
            selectTab(matches[0].id);
          } else if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
            event.preventDefault();
            const items = navRef.current?.querySelectorAll('button');
            items?.[event.key === 'ArrowDown' ? 0 : items.length - 1]?.focus();
          }
        }} aria-label="Find a settings section" placeholder="Search settings" value={query} onChange={event => setQuery(event.target.value)} />
        {query ? <button type="button" onClick={clearSearch} aria-label="Clear settings search"><X size={14} /></button>
          : activeTab !== 'swarm' && <kbd>Ctrl K</kbd>}
      </div>
      <nav className="settings-navigation" aria-label="Settings sections" ref={navRef} onKeyDown={event => {
        if (event.key !== 'ArrowDown' && event.key !== 'ArrowUp') return;
        event.preventDefault();
        const items = Array.from(event.currentTarget.querySelectorAll('button'));
        const next = items.indexOf(event.target as HTMLButtonElement) + (event.key === 'ArrowDown' ? 1 : -1);
        (items[next] ?? searchRef.current)?.focus();
      }}>
        {['Preferences', 'Workspace'].map(group => {
          const tabs = matches.filter(tab => tab.group === group);
          if (!tabs.length) return null;
          return <div className="settings-nav-group" key={group}>
            <p className="settings-nav-label">{group}</p>
            {tabs.map(({ id, label, icon: Icon, shortcut }) => (
              <button key={id} className={`settings-nav-item ${activeTab === id ? 'is-active' : ''}`} aria-current={activeTab === id ? 'page' : undefined}
                aria-controls="settings-content" onClick={() => selectTab(id)} title={`${label} · ${shortcut}`}>
                {activeTab === id && <motion.i aria-hidden="true" layoutId="settings-selection"
                  transition={reduced ? { duration: 0 } : { type: 'spring', stiffness: 490, damping: 37 }} />}
                <Icon size={17} aria-hidden="true" /><span>{label}</span><kbd>{shortcut}</kbd>
              </button>
            ))}
          </div>;
        })}
        {!matches.length && <p className="settings-search-empty" role="status">No matching sections. Try “devices”, “files”, or “startup”.</p>}
      </nav>
      <div className="settings-sidebar-footer">
        <button className="settings-connection" onClick={() => selectTab('pairing')} aria-label="View device connection">
          <Radio size={18} className={isBridgeOnline ? 'text-emerald-400' : 'text-amber-300'} aria-hidden="true" />
          <span><strong>{deviceName || (isBridgeOnline ? 'Local bridge' : 'Bridge offline')}</strong><small>{deviceName ? 'Device connected' : (isBridgeOnline ? 'This computer only' : 'Waiting for the local bridge')}</small></span>
        </button>
        <div className="settings-version"><span>Soko Desktop <span className="font-mono">v{version}</span></span>
          {onQuit && <button onClick={onQuit} title="Quit Soko" aria-label="Quit Soko"><Power size={16} /></button>}
        </div>
      </div>
    </aside>
  );
};
