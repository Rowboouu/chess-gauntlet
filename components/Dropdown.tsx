'use client';

import { useEffect, useId, useRef, useState } from 'react';

type DropdownOption<T extends string | number> = { value: T; label: string };

export function Dropdown<T extends string | number>({
  label,
  options,
  value,
  onChange,
  compact = false,
  className,
}: {
  label: string;
  options: readonly DropdownOption<T>[];
  value: T;
  onChange: (value: T) => void;
  compact?: boolean;
  className?: string;
}) {
  const id = useId();
  const rootRef = useRef<HTMLDivElement>(null);
  const listRef = useRef<HTMLDivElement>(null);
  const optionRefs = useRef<Array<HTMLDivElement | null>>([]);
  const typeaheadRef = useRef('');
  const typeaheadTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const selectedIndex = Math.max(0, options.findIndex((option) => option.value === value));
  const [open, setOpen] = useState(false);
  const [activeIndex, setActiveIndex] = useState(selectedIndex);
  const [placement, setPlacement] = useState({ opensUp: false, maxHeight: 240 });

  useEffect(() => {
    if (!open) return;
    const onPointerDown = (event: PointerEvent) => {
      if (event.target instanceof Node && !rootRef.current?.contains(event.target)) setOpen(false);
    };
    document.addEventListener('pointerdown', onPointerDown);
    return () => document.removeEventListener('pointerdown', onPointerDown);
  }, [open]);

  useEffect(() => {
    const list = listRef.current;
    const option = optionRefs.current[activeIndex];
    if (!open || !list || !option) return;
    const top = option.offsetTop;
    const bottom = top + option.offsetHeight;
    if (top < list.scrollTop) list.scrollTop = top;
    else if (bottom > list.scrollTop + list.clientHeight) list.scrollTop = bottom - list.clientHeight;
  }, [open, activeIndex]);

  useEffect(() => () => {
    if (typeaheadTimerRef.current) clearTimeout(typeaheadTimerRef.current);
  }, []);

  const show = (index = selectedIndex) => {
    const rect = rootRef.current?.getBoundingClientRect();
    const roomBelow = rect ? window.innerHeight - rect.bottom : window.innerHeight;
    const roomAbove = rect ? rect.top : 0;
    const opensUp = roomBelow < 240 && roomAbove > roomBelow;
    setPlacement({ opensUp, maxHeight: Math.min(240, Math.max(0, (opensUp ? roomAbove : roomBelow) - 8)) });
    setActiveIndex(index);
    setOpen(true);
  };

  const choose = (index: number) => {
    const option = options[index];
    if (option) onChange(option.value);
    setOpen(false);
  };

  const onKeyDown = (event: React.KeyboardEvent<HTMLButtonElement>) => {
    if (event.key === 'Tab') {
      setOpen(false);
      return;
    }
    if (event.key === 'Escape') {
      if (open) {
        event.preventDefault();
        setOpen(false);
      }
      return;
    }
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp' || event.key === 'Home' || event.key === 'End') {
      event.preventDefault();
      if (!options.length) return;
      if (!open) {
        const initial = event.key === 'ArrowUp' ? options.length - 1 : selectedIndex;
        show(initial);
        return;
      }
      if (event.key === 'Home') setActiveIndex(0);
      else if (event.key === 'End') setActiveIndex(options.length - 1);
      else setActiveIndex((current) => (current + (event.key === 'ArrowDown' ? 1 : -1) + options.length) % options.length);
      return;
    }
    if (event.key === 'Enter' || event.key === ' ') {
      event.preventDefault();
      if (open) choose(activeIndex);
      else show();
      return;
    }
    if (event.key.length === 1 && !event.ctrlKey && !event.metaKey && !event.altKey) {
      typeaheadRef.current += event.key.toLocaleLowerCase();
      if (typeaheadTimerRef.current) clearTimeout(typeaheadTimerRef.current);
      typeaheadTimerRef.current = setTimeout(() => { typeaheadRef.current = ''; }, 700);
      const start = open ? activeIndex + 1 : selectedIndex;
      const found = Array.from({ length: options.length }, (_, offset) => (start + offset) % options.length)
        .find((index) => options[index].label.toLocaleLowerCase().startsWith(typeaheadRef.current));
      if (found !== undefined) {
        if (open) setActiveIndex(found);
        else show(found);
      }
    }
  };

  const selected = options[selectedIndex];
  return (
    <div ref={rootRef} className={`relative min-w-0 ${className ?? ''}`}>
      <button
        type="button"
        role="combobox"
        aria-label={label}
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-controls={`${id}-listbox`}
        aria-activedescendant={open && options[activeIndex] ? `${id}-option-${activeIndex}` : undefined}
        onClick={() => open ? setOpen(false) : show()}
        onKeyDown={onKeyDown}
        className={`flex w-full items-center justify-between gap-2 rounded-lg border border-panel-border bg-[#303030] text-left text-foreground transition-colors hover:border-[#626262] hover:bg-[#3c3c3c] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent-strong ${compact ? 'min-h-9 px-2.5 py-1.5 text-xs' : 'min-h-11 px-3.5 py-2 text-sm'}`}
      >
        <span className="truncate">{selected?.label ?? String(value)}</span>
        <svg aria-hidden="true" viewBox="0 0 20 20" fill="currentColor" className={`h-4 w-4 shrink-0 text-muted transition-transform ${open ? 'rotate-180' : ''}`}>
          <path fillRule="evenodd" d="M5.22 7.47a.75.75 0 0 1 1.06 0L10 11.19l3.72-3.72a.75.75 0 1 1 1.06 1.06l-4.25 4.25a.75.75 0 0 1-1.06 0L5.22 8.53a.75.75 0 0 1 0-1.06Z" clipRule="evenodd" />
        </svg>
      </button>
      {open && (
        <div
          ref={listRef}
          id={`${id}-listbox`}
          role="listbox"
          aria-label={label}
          style={{ maxHeight: placement.maxHeight }}
          className={`absolute z-50 min-w-full overflow-y-auto overscroll-contain rounded-lg border border-panel-border bg-[#252525] p-1 shadow-xl ${placement.opensUp ? 'bottom-full mb-1' : 'top-full mt-1'}`}
        >
          {options.map((option, index) => {
            const isSelected = option.value === value;
            const isActive = index === activeIndex;
            return (
              <div
                key={`${typeof option.value}:${option.value}`}
                ref={(node) => { optionRefs.current[index] = node; }}
                id={`${id}-option-${index}`}
                role="option"
                aria-selected={isSelected}
                onPointerMove={() => setActiveIndex(index)}
                onClick={() => choose(index)}
                className={`flex min-h-9 cursor-pointer items-center justify-between gap-3 rounded-md px-2.5 py-2 text-sm ${isActive ? 'bg-[#3c3c3c]' : ''} ${isSelected ? 'font-semibold text-accent-strong' : 'text-foreground'} hover:bg-[#3c3c3c]`}
              >
                <span className="truncate">{option.label}</span>
                {isSelected && <span aria-hidden="true" className="text-accent-strong">✓</span>}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
