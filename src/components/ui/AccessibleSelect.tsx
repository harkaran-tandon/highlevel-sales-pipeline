import {
  useEffect,
  useCallback,
  useId,
  useRef,
  useState,
  type KeyboardEvent,
  type ReactNode,
  type CSSProperties,
} from 'react';
import { Check, ChevronDown } from 'lucide-react';
import { createPortal } from 'react-dom';

export interface AccessibleSelectOption {
  value: string;
  label: string;
  disabled?: boolean;
  color?: string;
}

interface AccessibleSelectProps {
  value: string;
  options: readonly AccessibleSelectOption[];
  onChange: (value: string) => void;
  ariaLabel: string;
  className?: string;
  iconBefore?: ReactNode;
  placeholder?: string;
  disabled?: boolean;
  tabIndex?: number;
  triggerRefCallback?: (element: HTMLButtonElement | null) => void;
  triggerStyle?: CSSProperties;
}

export default function AccessibleSelect({
  value,
  options,
  onChange,
  ariaLabel,
  className = '',
  iconBefore,
  placeholder,
  disabled = false,
  tabIndex = 0,
  triggerRefCallback,
  triggerStyle,
}: AccessibleSelectProps) {
  const [open, setOpen] = useState(false);
  const [activeIndex, setActiveIndex] = useState(() =>
    Math.max(
      0,
      options.findIndex((option) => option.value === value),
    ),
  );
  const [position, setPosition] = useState({ top: 0, left: 0, width: 180 });
  const triggerRef = useRef<HTMLButtonElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const id = useId();

  function closeAndRestore() {
    setOpen(false);
    triggerRef.current?.focus({ preventScroll: true });
  }

  function openMenu() {
    const selectedIndex = options.findIndex((option) => option.value === value);
    setActiveIndex(
      selectedIndex >= 0
        ? selectedIndex
        : Math.max(
            0,
            options.findIndex((option) => !option.disabled),
          ),
    );
    positionMenu();
    setOpen(true);
  }

  const positionMenu = useCallback(() => {
    const rect = triggerRef.current?.getBoundingClientRect();
    if (!rect) return;
    const menuWidth = Math.max(rect.width, 180);
    const left = Math.max(
      8,
      Math.min(rect.left, window.innerWidth - menuWidth - 8),
    );
    const estimatedHeight = Math.min(options.length * 36 + 8, 280);
    const openAbove =
      rect.bottom + estimatedHeight > window.innerHeight - 8 &&
      rect.top > estimatedHeight;
    setPosition({
      left,
      width: menuWidth,
      top: openAbove
        ? Math.max(8, rect.top - estimatedHeight - 6)
        : Math.min(window.innerHeight - estimatedHeight - 8, rect.bottom + 6),
    });
  }, [options.length]);

  useEffect(() => {
    if (!open) return;
    const onPointerDown = (event: PointerEvent) => {
      if (
        !menuRef.current?.contains(event.target as Node) &&
        !triggerRef.current?.contains(event.target as Node)
      ) {
        setOpen(false);
      }
    };
    const onReposition = () => positionMenu();
    window.addEventListener('pointerdown', onPointerDown);
    window.addEventListener('resize', onReposition);
    window.addEventListener('scroll', onReposition, true);
    return () => {
      window.removeEventListener('pointerdown', onPointerDown);
      window.removeEventListener('resize', onReposition);
      window.removeEventListener('scroll', onReposition, true);
    };
  }, [open, options, positionMenu]);

  const selected = options.find((option) => option.value === value);
  const label = selected?.label ?? placeholder ?? '';

  function findLastEnabledIndex(): number {
    for (let index = options.length - 1; index >= 0; index -= 1) {
      if (!options[index].disabled) return index;
    }
    return 0;
  }

  function choose(index: number) {
    const option = options[index];
    if (!option || option.disabled) return;
    onChange(option.value);
    closeAndRestore();
  }

  function handleKeyDown(event: KeyboardEvent<HTMLButtonElement>) {
    if (!open) {
      if (
        ['ArrowDown', 'ArrowUp', 'Enter', ' ', 'Home', 'End'].includes(
          event.key,
        )
      ) {
        event.preventDefault();
        openMenu();
        if (event.key === 'ArrowUp') {
          setActiveIndex(findLastEnabledIndex());
        } else if (event.key === 'End') {
          setActiveIndex(findLastEnabledIndex());
        } else if (event.key === 'Home') {
          setActiveIndex(
            Math.max(
              0,
              options.findIndex((option) => !option.disabled),
            ),
          );
        }
      }
      return;
    }
    if (event.key === 'Escape') {
      event.preventDefault();
      closeAndRestore();
    } else if (event.key === 'Tab') {
      setOpen(false);
    } else if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault();
      const direction = event.key === 'ArrowDown' ? 1 : -1;
      let next = activeIndex;
      for (let count = 0; count < options.length; count += 1) {
        next = (next + direction + options.length) % options.length;
        if (!options[next].disabled) break;
      }
      setActiveIndex(next);
      menuRef.current
        ?.querySelector<HTMLElement>(`[data-index="${next}"]`)
        ?.scrollIntoView({ block: 'nearest' });
    } else if (event.key === 'Enter' || event.key === ' ') {
      event.preventDefault();
      choose(activeIndex);
    } else if (event.key === 'Home' || event.key === 'End') {
      event.preventDefault();
      setActiveIndex(
        event.key === 'Home'
          ? options.findIndex((option) => !option.disabled)
          : findLastEnabledIndex(),
      );
    } else if (event.key.length === 1) {
      const match = options.findIndex(
        (option, index) =>
          index >= 0 &&
          !option.disabled &&
          option.label.toLowerCase().startsWith(event.key.toLowerCase()),
      );
      if (match >= 0) setActiveIndex(match);
    }
  }

  return (
    <div className={`accessible-select ${className}`}>
      <button
        aria-controls={open ? id : undefined}
        aria-activedescendant={open ? `${id}-option-${activeIndex}` : undefined}
        aria-expanded={open}
        aria-haspopup="listbox"
        aria-label={ariaLabel}
        className="accessible-select-trigger"
        disabled={disabled}
        ref={(element) => {
          triggerRef.current = element;
          triggerRefCallback?.(element);
        }}
        tabIndex={tabIndex}
        type="button"
        style={triggerStyle}
        onClick={() => {
          if (open) {
            setOpen(false);
          } else {
            openMenu();
          }
        }}
        onKeyDown={handleKeyDown}
      >
        {iconBefore}
        <span>{label}</span>
        <ChevronDown aria-hidden="true" size={14} />
      </button>
      {open &&
        createPortal(
          <div
            aria-label={ariaLabel}
            className="accessible-select-menu"
            id={id}
            ref={menuRef}
            role="listbox"
            style={{
              left: position.left,
              top: position.top,
              width: position.width,
            }}
          >
            {options.map((option, index) => (
              <button
                aria-selected={option.value === value}
                className={`accessible-select-option${index === activeIndex ? ' is-active' : ''}${option.value === value ? ' is-selected' : ''}`}
                data-index={index}
                id={`${id}-option-${index}`}
                disabled={option.disabled}
                key={option.value}
                role="option"
                type="button"
                onMouseEnter={() => setActiveIndex(index)}
                onClick={() => choose(index)}
              >
                {option.color && (
                  <span
                    aria-hidden="true"
                    className="accessible-select-color"
                    style={{ backgroundColor: option.color }}
                  />
                )}
                <span>{option.label}</span>
                {option.value === value && (
                  <Check aria-hidden="true" size={14} />
                )}
              </button>
            ))}
          </div>,
          document.body,
        )}
    </div>
  );
}
