import React, { useState, useEffect, useRef } from 'react';
import { Calendar as CalendarIcon } from 'lucide-react';

interface CzechDateInputProps {
  id?: string;
  value: string; // ISO format: YYYY-MM-DD or empty string
  onChange: (isoDate: string) => void;
  required?: boolean;
  placeholder?: string;
  className?: string;
  disabled?: boolean;
  min?: string;
  max?: string;
  'aria-invalid'?: boolean;
  'aria-describedby'?: string;
}

export function isoToCzechDate(iso?: string): string {
  if (!iso) return '';
  const match = iso.match(/^(\d{4})-(\d{1,2})-(\d{1,2})/);
  if (!match) return iso;
  const [, y, m, d] = match;
  const dd = d.padStart(2, '0');
  const mm = m.padStart(2, '0');
  return `${dd}. ${mm}. ${y}`;
}

export function parseDateToIso(input: string): string | null {
  const trimmed = input.trim();
  if (!trimmed) return '';

  // Case 1: DD.MM.YYYY or D.M.YYYY or DD. MM. YYYY
  const czechMatch = trimmed.match(/^(\d{1,2})\s*\.\s*(\d{1,2})\s*\.\s*(\d{4})$/);
  if (czechMatch) {
    const day = parseInt(czechMatch[1], 10);
    const month = parseInt(czechMatch[2], 10);
    const year = parseInt(czechMatch[3], 10);

    if (month >= 1 && month <= 12 && day >= 1 && day <= 31 && year >= 1900 && year <= 2100) {
      const maxDays = new Date(year, month, 0).getDate();
      const validDay = Math.min(day, maxDays);
      const mm = String(month).padStart(2, '0');
      const dd = String(validDay).padStart(2, '0');
      return `${year}-${mm}-${dd}`;
    }
  }

  // Case 2: YYYY-MM-DD (ISO)
  const isoMatch = trimmed.match(/^(\d{4})-(\d{1,2})-(\d{1,2})$/);
  if (isoMatch) {
    const year = parseInt(isoMatch[1], 10);
    const month = parseInt(isoMatch[2], 10);
    const day = parseInt(isoMatch[3], 10);
    if (month >= 1 && month <= 12 && day >= 1 && day <= 31 && year >= 1900 && year <= 2100) {
      const maxDays = new Date(year, month, 0).getDate();
      const validDay = Math.min(day, maxDays);
      const mm = String(month).padStart(2, '0');
      const dd = String(validDay).padStart(2, '0');
      return `${year}-${mm}-${dd}`;
    }
  }

  return null;
}

export const CzechDateInput: React.FC<CzechDateInputProps> = ({
  id,
  value,
  onChange,
  required = false,
  placeholder = 'DD. MM. YYYY',
  className = '',
  disabled = false,
  min,
  max,
  'aria-invalid': ariaInvalid,
  'aria-describedby': ariaDescribedBy,
}) => {
  const [textValue, setTextValue] = useState(() => isoToCzechDate(value));
  const hiddenDateInputRef = useRef<HTMLInputElement>(null);

  // Synchronize display text when external value changes
  useEffect(() => {
    setTextValue(isoToCzechDate(value));
  }, [value]);

  const handleTextChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const nextText = e.target.value;
    setTextValue(nextText);

    // If text forms a complete valid date, update parent
    const parsed = parseDateToIso(nextText);
    if (parsed) {
      onChange(parsed);
    } else if (!nextText.trim() && !required) {
      onChange('');
    }
  };

  const handleBlur = () => {
    const parsed = parseDateToIso(textValue);
    if (parsed) {
      onChange(parsed);
      setTextValue(isoToCzechDate(parsed));
    } else if (!textValue.trim()) {
      if (!required) {
        onChange('');
        setTextValue('');
      } else {
        // Revert to valid value if required
        setTextValue(isoToCzechDate(value));
      }
    } else {
      // Invalid input - revert to last valid value
      setTextValue(isoToCzechDate(value));
    }
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Enter') {
      handleBlur();
    }
  };

  const handleNativePickerChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const nextIso = e.target.value;
    onChange(nextIso);
    setTextValue(isoToCzechDate(nextIso));
  };

  const triggerPicker = () => {
    if (disabled) return;
    const input = hiddenDateInputRef.current;
    if (input) {
      input.focus();
      try {
        input.showPicker();
      } catch {
        // Focus remains a functional fallback in browsers blocking showPicker().
      }
    }
  };

  return (
    <div className={`relative flex items-center ${className}`}>
      <input
        type="text"
        id={id}
        required={required}
        aria-invalid={ariaInvalid}
        aria-describedby={ariaDescribedBy}
        disabled={disabled}
        placeholder={placeholder}
        value={textValue}
        onChange={handleTextChange}
        onBlur={handleBlur}
        onKeyDown={handleKeyDown}
        className="w-full py-1.5 pl-3 pr-9 bg-surface border border-rule-strong rounded focus:ring-1 focus:ring-primary tabular-nums text-xs font-semibold text-ink disabled:bg-surface-raised disabled:text-ink-secondary"
      />

      {/* Calendar trigger icon button */}
      <div className="absolute right-1.5 top-1/2 -translate-y-1/2 flex items-center justify-center">
        <button
          type="button"
          disabled={disabled}
          onClick={triggerPicker}
          aria-label="Otevřít kalendář"
          title="Otevřít kalendář"
          className="p-1 text-ink-secondary hover:text-primary-ink rounded transition-colors"
        >
          <CalendarIcon className="w-4 h-4" />
        </button>

        {/* Hidden native HTML date input to leverage browser calendar picker */}
        <input
          ref={hiddenDateInputRef}
          id={id ? `${id}-picker` : undefined}
          aria-label="Výběr data v kalendáři"
          type="date"
          min={min}
          max={max}
          tabIndex={-1}
          disabled={disabled}
          value={value || ''}
          onChange={handleNativePickerChange}
          className="sr-only"
        />
      </div>
    </div>
  );
};
