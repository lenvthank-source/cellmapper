import { LocateFixed, LoaderCircle, X } from 'lucide-react';

interface LocationPromptProps {
  locating: boolean;
  onUseLocation: () => void;
  onNotNow: () => void;
}

/** Explicit first-load choice: use browser location, or keep the standard Delhi map. */
export function LocationPrompt({ locating, onUseLocation, onNotNow }: LocationPromptProps) {
  return (
    <div
      className="fixed inset-0 z-[2000] flex items-center justify-center bg-black/35 p-4 backdrop-blur-[2px]"
      role="dialog"
      aria-modal="true"
      aria-labelledby="location-prompt-title"
    >
      <div className="max-h-[calc(100svh-2rem)] w-full max-w-sm overflow-y-auto overscroll-contain rounded-2xl border border-line bg-panel/95 p-5 shadow-panel backdrop-blur-xl animate-fade-up">
        <div className="flex items-start gap-3">
          <div className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-sky-500/15 text-accent-text">
            <LocateFixed size={20} />
          </div>
          <div className="min-w-0 flex-1">
            <h2 id="location-prompt-title" className="text-sm font-bold text-primary">
              Find towers near you?
            </h2>
            <p className="mt-1 text-xs leading-relaxed text-secondary">
              Use your browser location to centre the map on your area and set a rooftop pin for nearby
              distance and bearing. You can choose <strong className="text-primary">Not now</strong> and
              browse the standard Delhi map instead.
            </p>
          </div>
          <button
            type="button"
            onClick={onNotNow}
            disabled={locating}
            aria-label="Close location prompt"
            className="grid h-7 w-7 shrink-0 place-items-center rounded-lg text-tertiary transition hover:bg-wash/5 hover:text-primary disabled:opacity-50"
          >
            <X size={15} />
          </button>
        </div>

        <div className="mt-4 flex gap-2">
          <button
            type="button"
            onClick={onUseLocation}
            disabled={locating}
            className="inline-flex h-9 flex-1 items-center justify-center gap-1.5 rounded-lg bg-sky-500 px-3 text-xs font-bold text-white transition hover:bg-sky-400 disabled:cursor-not-allowed disabled:opacity-60"
          >
            {locating ? <LoaderCircle size={14} className="animate-spin" /> : <LocateFixed size={14} />}
            {locating ? 'Locating…' : 'Use my location'}
          </button>
          <button
            type="button"
            onClick={onNotNow}
            disabled={locating}
            className="inline-flex h-9 items-center justify-center rounded-lg border border-line2 bg-raised px-3 text-xs font-semibold text-secondary transition hover:bg-wash/5 hover:text-primary disabled:cursor-not-allowed disabled:opacity-60"
          >
            Not now
          </button>
        </div>

        <p className="mt-3 text-[10px] leading-snug text-tertiary">
          Location is used only in this browser to centre the map and set the rooftop pin. CellScope has
          no server, so your location is not uploaded anywhere.
        </p>
      </div>
    </div>
  );
}

interface LocationSuggestionProps {
  locating: boolean;
  onEnable: () => void;
  onDismiss: () => void;
}

/** Non-blocking reminder after the user chose “Not now” or denied browser permission. */
export function LocationSuggestion({ locating, onEnable, onDismiss }: LocationSuggestionProps) {
  return (
    <div className="absolute left-1/2 top-14 z-[950] w-[min(360px,calc(100%-24px))] -translate-x-1/2 rounded-xl border border-accent/25 bg-panel/90 p-3 shadow-lg backdrop-blur-md animate-fade-up">
      <div className="flex items-start gap-2.5">
        <LocateFixed size={16} className="mt-0.5 shrink-0 text-accent-text" />
        <div className="min-w-0 flex-1">
          <p className="text-xs font-semibold text-primary">Find towers nearby</p>
          <p className="mt-0.5 text-[10px] leading-snug text-tertiary">
            Enable location to centre the map on your area, then press Scan Area to find nearby towers.
          </p>
          <div className="mt-2 flex flex-wrap gap-1.5">
            <button
              type="button"
              onClick={onEnable}
              disabled={locating}
              className="inline-flex h-7 items-center gap-1 rounded-full bg-sky-500 px-2.5 text-[10px] font-bold text-white transition hover:bg-sky-400 disabled:cursor-not-allowed disabled:opacity-60"
            >
              {locating ? <LoaderCircle size={11} className="animate-spin" /> : <LocateFixed size={11} />}
              Use my location
            </button>
            <button
              type="button"
              onClick={onDismiss}
              disabled={locating}
              className="inline-flex h-7 items-center rounded-full border border-line2 px-2.5 text-[10px] font-semibold text-secondary transition hover:bg-wash/5 hover:text-primary disabled:opacity-60"
            >
              Maybe later
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}