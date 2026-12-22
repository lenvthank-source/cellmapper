import { useState, type ButtonHTMLAttributes } from 'react';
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
  'grid h-9 w-9 shrink-0 place-items-center rounded-lg text-tertiary transition hover:bg-wash/5 hover:text-accent-text disabled:opacity-60';

function IconButton({
  children,
  className = '',
  ...props
}: ButtonHTMLAttributes<HTMLButtonElement>) {
  return (
    <button type="button" className={`${iconButton} ${className}`} {...props}>
      {children}
    </button>
  );
}

function Brand({ compact = false }: { compact?: boolean }) {
  return (
    <div className="flex min-w-0 shrink-0 items-center gap-2.5">
      <div className="relative grid h-9 w-9 shrink-0 place-items-center rounded-xl bg-gradient-to-br from-sky-500 to-blue-700">
        <Radar size={19} className="text-white" />
      </div>
      <div className="min-w-0">
        <h1 className="truncate text-sm font-extrabold tracking-tight text-primary sm:text-[15px]">
          CellScope RF
        </h1>
        {!compact && (
          <p className="hidden truncate text-[10px] text-tertiary sm:block">
            Cellular Tower &amp; Spectrum Explorer
          </p>
        )}
      </div>
    </div>
  );
}

function Credits({
  creditsLeft,
  tone,
  dot,
  compact = false,
  className = '',
}: {
  creditsLeft: number;
  tone: string;
  dot: string;
  compact?: boolean;
  className?: string;
}) {
  return (
    <div
      className={`flex shrink-0 items-center gap-1.5 tabular-nums ${compact ? 'w-[3.25rem] justify-end' : 'pr-1'} ${className}`}
      title={`Estimated credits left today. OpenCelliD bills 1 credit per returned cell; counting a box first costs 2. Free allowance ~1,000 credits/day. This meter is a local estimate — it resets daily.`}
    >
      <span className={`h-1.5 w-1.5 rounded-full ${dot}`} />
      <span className={`font-mono text-[11px] font-semibold ${tone}`}>
        {creditsLeft.toLocaleString()}
      </span>
      {!compact && <span className="text-[10px] text-tertiary">credits</span>}
    </div>
  );
}

function ApiKeyField({
  apiKey,
  showKey,
  onToggleKey,
  onApiKeyChange,
  className = '',
}: {
  apiKey: string;
  showKey: boolean;
  onToggleKey: () => void;
  onApiKeyChange: (value: string) => void;
  className?: string;
}) {
  return (
    <div className={`group relative ${className}`}>
      <KeyRound
        size={13}
        className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-placeholder"
      />
      <input
        type={showKey ? 'text' : 'password'}
        value={apiKey}
        onChange={(event) => onApiKeyChange(event.target.value)}
        placeholder="OpenCelliD API key"
        spellCheck={false}
        autoComplete="off"
        aria-label="OpenCelliD API key"
        className="h-9 w-full rounded-lg border border-line bg-raised pl-8 pr-9 text-base text-primary outline-none transition placeholder:text-placeholder focus:border-accent/60 focus:ring-1 focus:ring-accent/30 sm:text-xs"
      />
      <button
        type="button"
        onClick={onToggleKey}
        title={showKey ? 'Hide key' : 'Show key'}
        aria-label={showKey ? 'Hide API key' : 'Show API key'}
        className="absolute right-2 top-1/2 -translate-y-1/2 text-placeholder transition hover:text-secondary"
      >
        {showKey ? <EyeOff size={14} /> : <Eye size={14} />}
      </button>
    </div>
  );
}

function ScanButton({
  scanning,
  scanReady,
  onScan,
  className = '',
}: {
  scanning: boolean;
  scanReady: boolean;
  onScan: () => void;
  className?: string;
}) {
  return (
    <button
      type="button"
      onClick={onScan}
      disabled={scanning}
      title={
        scanReady
          ? 'Counts the cells in the green 1.5 × 1.5 km box first (2 credits), then fetches them. OpenCelliD bills 1 credit per returned cell (up to 150 per scan).'
          : 'Choose a specific area first — zoom in until the scan box turns green, or use “Zoom to scan box”.'
      }
      className={`inline-flex h-9 min-w-[6.75rem] shrink-0 items-center justify-center gap-1.5 rounded-lg bg-sky-500 px-3.5 text-xs font-bold text-white transition hover:bg-sky-400 disabled:cursor-not-allowed disabled:opacity-60 ${className}`}
    >
      {scanning ? <LoaderCircle size={14} className="animate-spin" /> : <Satellite size={14} />}
      {scanning ? 'Scanning…' : 'Scan Area'}
    </button>
  );
}

function HomePinButton({
  homePin,
  onClearHome,
  className = '',
}: {
  homePin: HomePin | null;
  onClearHome: () => void;
  className?: string;
}) {
  return (
    <IconButton
      onClick={onClearHome}
      title="Clear rooftop pin"
      aria-label="Clear rooftop pin"
      className={`${homePin ? '' : 'pointer-events-none invisible'} ${className}`}
    >
      <MapPin size={16} />
    </IconButton>
  );
}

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

  const locateButton = (
    <IconButton
      onClick={onLocate}
      disabled={locating}
      title="Use my location as rooftop pin"
      aria-label="Use my location as rooftop pin"
    >
      {locating ? <LoaderCircle size={16} className="animate-spin" /> : <LocateFixed size={16} />}
    </IconButton>
  );

  const themeButton = (
    <IconButton
      onClick={onToggleTheme}
      title={theme === 'dark' ? 'Switch to light theme' : 'Switch to dark (AMOLED) theme'}
      aria-label="Toggle color theme"
    >
      {theme === 'dark' ? <Sun size={16} /> : <Moon size={16} />}
    </IconButton>
  );

  const sidebarButton = (
    <IconButton onClick={onToggleSidebar} title="Show or hide the filters &amp; legend sidebar">
      <ListFilter size={17} />
    </IconButton>
  );

  return (
    <header className="app-header relative z-[1300] shrink-0 border-b border-line bg-panel/95 backdrop-blur-xl">
      {/* Mobile: two fixed-height rows so the header never reflows or jumps. */}
      <div className="sm:hidden">
        <div className="flex h-14 items-center gap-2 px-3">
          {sidebarButton}
          <Brand compact />
          <div className="ml-auto flex items-center gap-1">
            <Credits creditsLeft={creditsLeft} tone={tone} dot={dot} compact className="hidden min-[360px]:flex" />
            {locateButton}
            {themeButton}
          </div>
        </div>
        <div className="flex h-12 items-center gap-2 border-t border-line/70 px-3">
          <ApiKeyField
            apiKey={apiKey}
            showKey={showKey}
            onToggleKey={() => setShowKey((value) => !value)}
            onApiKeyChange={onApiKeyChange}
            className="min-w-0 flex-1"
          />
          <HomePinButton homePin={homePin} onClearHome={onClearHome} />
          <ScanButton scanning={scanning} scanReady={scanReady} onScan={onScan} />
        </div>
      </div>

      {/* Desktop / tablet: one stable, non-wrapping row. */}
      <div className="hidden items-center gap-2 px-4 py-2 sm:flex sm:flex-nowrap">
        {sidebarButton}
        <Brand />
        <div className="ml-auto flex min-w-0 items-center gap-1.5">
          <Credits
            creditsLeft={creditsLeft}
            tone={tone}
            dot={dot}
            className="hidden lg:flex"
          />
          <ApiKeyField
            apiKey={apiKey}
            showKey={showKey}
            onToggleKey={() => setShowKey((value) => !value)}
            onApiKeyChange={onApiKeyChange}
            className="w-[160px] md:w-[210px] lg:w-[250px]"
          />
          <ScanButton scanning={scanning} scanReady={scanReady} onScan={onScan} />
          <HomePinButton homePin={homePin} onClearHome={onClearHome} />
          {locateButton}
          {themeButton}
        </div>
      </div>
    </header>
  );
}
