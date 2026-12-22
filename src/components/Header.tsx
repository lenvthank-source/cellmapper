import { useState } from 'react';
import {
  Eye,
  EyeOff,
  KeyRound,
  ListFilter,
  LoaderCircle,
  LocateFixed,
  MapPin,
  Moon,
  Radar,
  Satellite,
  Sun,
} from 'lucide-react';
import type { HomePin } from '../types/telecom';

export type Theme = 'light' | 'dark';

interface HeaderProps {
  apiKey: string;
  scanning: boolean;
  locating: boolean;
  homePin: HomePin | null;
  creditsUsed: number;
  creditAllowance: number;
  theme: Theme;
  /** Whether the current view is zoomed in enough to scan the 1.5 km box. */
  scanReady: boolean;
  onToggleTheme: () => void;
  onApiKeyChange: (value: string) => void;
  onScan: () => void;
  onLocate: () => void;
  onClearHome: () => void;
  onToggleSidebar: () => void;
}

const iconButton =
  'grid h-9 w-9 shrink-0 place-items-center rounded-lg text-tertiary transition hover:bg-wash/5 hover:text-accent-text';

export function Header({
  apiKey,
  scanning,
  locating,
  homePin,
  creditsUsed,
  creditAllowance,
  theme,
  scanReady,
  onToggleTheme,
  onApiKeyChange,
  onScan,
  onLocate,
  onClearHome,
  onToggleSidebar,
}: HeaderProps) {
  const [showKey, setShowKey] = useState(false);

  const creditsLeft = Math.max(0, creditAllowance - creditsUsed);
  const ratio = creditAllowance > 0 ? creditsLeft / creditAllowance : 0;
  const tone =
    ratio > 0.5 ? 'text-emerald-500' : ratio > 0.2 ? 'text-amber-500' : 'text-rose-500';
  const dot =
    ratio > 0.5 ? 'bg-emerald-500' : ratio > 0.2 ? 'bg-amber-500' : 'bg-rose-500';

  return (
    <header className="relative z-[1300] shrink-0 border-b border-line bg-panel/95 backdrop-blur-xl">
      <div className="flex flex-wrap items-center gap-x-2 gap-y-2 px-3 py-2 sm:px-4">
        <button
          type="button"
          onClick={onToggleSidebar}
          title="Show or hide the filters &amp; legend sidebar"
          className={iconButton}
        >
          <ListFilter size={17} />
        </button>

        <div className="flex min-w-0 shrink-0 items-center gap-2.5">
          <div className="relative grid h-9 w-9 place-items-center rounded-xl bg-gradient-to-br from-sky-500 to-blue-700">
            <Radar size={19} className="text-white" />
          </div>
          <div className="min-w-0">
            <h1 className="truncate text-sm font-extrabold tracking-tight text-primary sm:text-[15px]">
              CellScope RF
            </h1>
            <p className="hidden truncate text-[10px] text-tertiary sm:block">
              Cellular Tower &amp; Spectrum Explorer
            </p>
          </div>
        </div>

        <div className="ml-auto flex min-w-0 flex-1 flex-wrap items-center justify-end gap-1.5 sm:flex-none">
          <div
            className="flex shrink-0 items-center gap-1.5 pr-1"
            title={`Estimated credits left today. OpenCelliD allows ~${creditAllowance.toLocaleString()} credits/day; a 1.5 km scan box costs ~30 credits per request (extra pages cost more). This is a local estimate — it resets daily.`}
          >
            <span className={`h-1.5 w-1.5 rounded-full ${dot}`} />
            <span className={`font-mono text-[11px] font-semibold ${tone}`}>
              {creditsLeft.toLocaleString()}
            </span>
            <span className="text-[10px] text-tertiary">credits</span>
          </div>

          <div className="group relative order-3 w-full sm:order-none sm:w-[210px] lg:w-[250px]">
            <KeyRound size={13} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-placeholder" />
            <input
              type={showKey ? 'text' : 'password'}
              value={apiKey}
              onChange={(event) => onApiKeyChange(event.target.value)}
              placeholder="OpenCelliD API key"
              spellCheck={false}
              autoComplete="off"
              aria-label="OpenCelliD API key"
              className="h-9 w-full rounded-lg border border-line bg-raised pl-8 pr-9 text-xs text-primary outline-none transition placeholder:text-placeholder focus:border-accent/60 focus:ring-1 focus:ring-accent/30"
            />
            <button
              type="button"
              onClick={() => setShowKey((value) => !value)}
              title={showKey ? 'Hide key' : 'Show key'}
              className="absolute right-2 top-1/2 -translate-y-1/2 text-placeholder transition hover:text-secondary"
            >
              {showKey ? <EyeOff size={14} /> : <Eye size={14} />}
            </button>
          </div>

          <button
            type="button"
            onClick={onScan}
            disabled={scanning}
            title={
              scanReady
                ? 'Scans the green 1.5 × 1.5 km box at the map centre. OpenCelliD bills by area (~30 credits per request; extra pages cost more).'
                : 'Choose a specific area first — zoom in until the scan box turns green, or use “Zoom to scan box”.'
            }
            className="inline-flex h-9 shrink-0 items-center gap-1.5 rounded-lg bg-sky-500 px-3.5 text-xs font-bold text-white transition hover:bg-sky-400 disabled:cursor-not-allowed disabled:opacity-60"
          >
            {scanning ? <LoaderCircle size={14} className="animate-spin" /> : <Satellite size={14} />}
            {scanning ? 'Scanning…' : 'Scan Area'}
          </button>

          <button
            type="button"
            onClick={onLocate}
            disabled={locating}
            title="Use my location as rooftop pin"
            className={`${iconButton} disabled:opacity-60`}
          >
            {locating ? <LoaderCircle size={16} className="animate-spin" /> : <LocateFixed size={16} />}
          </button>

          {homePin && (
            <button
              type="button"
              onClick={onClearHome}
              title="Clear rooftop pin"
              className={iconButton}
            >
              <MapPin size={16} />
            </button>
          )}

          <button
            type="button"
            onClick={onToggleTheme}
            title={theme === 'dark' ? 'Switch to light theme' : 'Switch to dark (AMOLED) theme'}
            className={iconButton}
            aria-label="Toggle color theme"
          >
            {theme === 'dark' ? <Sun size={16} /> : <Moon size={16} />}
          </button>
        </div>
      </div>
    </header>
  );
}
