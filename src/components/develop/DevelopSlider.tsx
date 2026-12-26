import { useEffect, useRef, useState } from "react";
import { useDevelopStore } from "../../store/useDevelopStore";

interface DevelopSliderProps {
  label: string;
  value: number;
  min: number;
  max: number;
  step?: number;
  defaultValue?: number;
  decimals?: number;
  suffix?: string;
  trackGradient?: string;
  disabled?: boolean;
  onChange: (nextValue: number) => void;
}

export function DevelopSlider({
  label,
  value,
  min,
  max,
  step = 1,
  defaultValue = 0,
  decimals = 0,
  suffix = "",
  trackGradient,
  disabled = false,
  onChange,
}: DevelopSliderProps) {
  const [isEditingText, setIsEditingText] = useState(false);
  const [draftText, setDraftText] = useState("");
  const dragTickCountRef = useRef(0);
  const isPointerDraggingRef = useRef(false);

  const clampAndRound = (raw: number): number => {
    const clamped = Math.max(min, Math.min(max, raw));
    const inv = 1 / step;
    return Math.round(clamped * inv) / inv;
  };

  useEffect(() => {
    return () => {
      if (isPointerDraggingRef.current) {
        useDevelopStore.temporal.getState().resume();
        isPointerDraggingRef.current = false;
      }
    };
  }, []);

  const handleReset = () => {
    if (disabled) return;
    useDevelopStore.temporal.getState().resume();
    onChange(defaultValue);
  };

  const handlePointerDown = () => {
    if (disabled) return;
    isPointerDraggingRef.current = true;
    dragTickCountRef.current = 0;
    useDevelopStore.temporal.getState().resume();
  };

  const handlePointerUp = () => {
    if (isPointerDraggingRef.current) {
      isPointerDraggingRef.current = false;
      dragTickCountRef.current = 0;
      useDevelopStore.temporal.getState().resume();
    }
  };

  const handleRangeChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const next = clampAndRound(parseFloat(e.target.value));
    onChange(next);
    if (isPointerDraggingRef.current) {
      dragTickCountRef.current += 1;
      // After recording the initial pre-drag state on tick 1, pause zundo until pointer release
      if (dragTickCountRef.current === 1) {
        useDevelopStore.temporal.getState().pause();
      }
    }
  };

  const startTextEdit = () => {
    if (disabled) return;
    setDraftText(value.toFixed(decimals));
    setIsEditingText(true);
  };

  const commitTextEdit = () => {
    setIsEditingText(false);
    const parsed = parseFloat(draftText);
    if (!Number.isNaN(parsed)) {
      useDevelopStore.temporal.getState().resume();
      onChange(clampAndRound(parsed));
    }
  };

  const span = Math.max(1e-6, max - min);
  const valuePct = Math.max(0, Math.min(100, ((value - min) / span) * 100));
  const isBipolar = min < 0 && max > 0;
  const zeroPct = isBipolar ? ((0 - min) / span) * 100 : 0;

  const fillLeft = isBipolar ? Math.min(zeroPct, valuePct) : 0;
  const fillWidth = isBipolar ? Math.abs(valuePct - zeroPct) : valuePct;
  const isModified = Math.abs(value - defaultValue) > step * 0.25;

  const formattedValue = `${
    isBipolar && value > 0 ? "+" : ""
  }${value.toFixed(decimals)}${suffix}`;

  return (
    <div
      className={`space-y-1 select-none ${disabled ? "opacity-40 pointer-events-none" : ""}`}
    >
      <div className="flex items-center justify-between gap-2 text-[11px]">
        <button
          type="button"
          onDoubleClick={handleReset}
          title="Double-click untuk reset ke nilai awal"
          style={{
            color: isModified ? "var(--text-primary)" : "var(--text-muted)",
          }}
          className={`text-left truncate cursor-pointer transition-colors ${
            isModified ? "font-medium" : ""
          }`}
        >
          {label}
        </button>

        {isEditingText ? (
          <input
            type="number"
            step={step}
            min={min}
            max={max}
            autoFocus
            value={draftText}
            onChange={(e) => setDraftText(e.target.value)}
            onBlur={commitTextEdit}
            onKeyDown={(e) => {
              if (e.key === "Enter") commitTextEdit();
              if (e.key === "Escape") setIsEditingText(false);
            }}
            style={{
              backgroundColor: "var(--bg-app)",
              borderColor: "var(--border-strong)",
              color: "var(--text-primary)",
            }}
            className="w-16 px-1.5 py-0.2 rounded border text-[11px] font-mono text-right outline-none"
          />
        ) : (
          <button
            type="button"
            onClick={startTextEdit}
            onDoubleClick={handleReset}
            title="Klik untuk ketik angka • Double-click untuk reset"
            style={{
              color: isModified ? "#10b981" : "var(--text-secondary)",
            }}
            className="font-mono text-[11px] px-1 rounded hover:bg-black/15 cursor-text"
          >
            {formattedValue}
          </button>
        )}
      </div>

      {/* Custom precision track + invisible full-area range input */}
      <div
        onDoubleClick={handleReset}
        className="relative h-4 flex items-center"
      >
        <div
          style={{
            background: trackGradient ?? "var(--bg-app)",
            borderColor: "var(--border-strong)",
          }}
          className="relative w-full h-1.5 rounded-full border overflow-hidden"
        >
          {!trackGradient && (
            <div
              style={{
                left: `${fillLeft}%`,
                width: `${fillWidth}%`,
              }}
              className={`absolute inset-y-0 ${
                isModified ? "bg-emerald-500/85" : "bg-neutral-500/50"
              }`}
            />
          )}
        </div>

        {/* Center zero tick mark for bipolar sliders */}
        {isBipolar && (
          <div
            style={{
              left: `${zeroPct}%`,
              backgroundColor: "var(--text-muted)",
            }}
            className="absolute top-0.5 bottom-0.5 w-px -translate-x-1/2 opacity-45 pointer-events-none"
          />
        )}

        {/* Visual thumb */}
        <div
          style={{ left: `${valuePct}%` }}
          className={`absolute w-3 h-3 rounded-full -translate-x-1/2 border shadow pointer-events-none transition-transform ${
            isModified
              ? "bg-emerald-400 border-neutral-900"
              : "bg-neutral-200 border-neutral-700"
          }`}
        />

        <input
          type="range"
          min={min}
          max={max}
          step={step}
          value={value}
          disabled={disabled}
          aria-label={label}
          onPointerDown={handlePointerDown}
          onPointerUp={handlePointerUp}
          onPointerCancel={handlePointerUp}
          onChange={handleRangeChange}
          onDoubleClick={handleReset}
          className="absolute inset-0 w-full h-full opacity-0 cursor-pointer"
        />
      </div>
    </div>
  );
}
