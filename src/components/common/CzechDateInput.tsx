import React, { useState, useEffect, useId, useRef } from 'react';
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
  'data-initial-focus'?: boolean;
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
      if (day > maxDays) return null;
      const mm = String(month).padStart(2, '0');
      const dd = String(day).padStart(2, '0');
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
      if (day > maxDays) return null;
      const mm = String(month).padStart(2, '0');
      const dd = String(day).padStart(2, '0');
      return `${year}-${mm}-${dd}`;
    }
  }

  return null;
}

function validateDateText(
  rawText: string,
  options: { required: boolean; min?: string; max?: string },
): { valid: boolean; iso: string; error: string | null } {
  const trimmed = rawText.trim();
  if (!trimmed) {
    if (options.required) {
      return { valid: false, iso: '', error: 'Zadejte datum.' };
    }
    return { valid: true, iso: '', error: null };
  }

  const parsed = parseDateToIso(trimmed);
  if (!parsed) {
    return { valid: false, iso: '', error: 'Zadejte platné datum ve formátu DD. MM. RRRR.' };
  }
  if (options.min && parsed < options.min) {
    return { valid: false, iso: '', error: `Datum nesmí být dříve než ${isoToCzechDate(options.min)}.` };
  }
  if (options.max && parsed > options.max) {
    return { valid: false, iso: '', error: `Datum nesmí být později než ${isoToCzechDate(options.max)}.` };
  }
  return { valid: true, iso: parsed, error: null };
}

export const CzechDateInput: React.FC<CzechDateInputProps> = ({
  id,
  value,
  onChange,
  required = false,
  placeholder = 'DD. MM. RRRR',
  className = '',
  disabled = false,
  min,
  max,
  'aria-invalid': ariaInvalid,
  'aria-describedby': ariaDescribedBy,
  'data-initial-focus': dataInitialFocus,
}) => {
  const generatedErrorId = useId();
  const errorId = id ? `${id}-error` : generatedErrorId;
  const [textValue, setTextValue] = useState(() => isoToCzechDate(value));
  const [internalError, setInternalError] = useState<string | null>(null);
  const textInputRef = useRef<HTMLInputElement>(null);
  const hiddenDateInputRef = useRef<HTMLInputElement>(null);
  const textValueRef = useRef(textValue);
  textValueRef.current = textValue;
  const internalEditRef = useRef(false);

  // Synchronize display text when external value changes
  useEffect(() => {
    if (internalEditRef.current) {
      internalEditRef.current = false;
      return;
    }
    setTextValue(isoToCzechDate(value));
    setInternalError(null);
  }, [value]);

  // Re-check displayed error if min/max/required constraints change while invalid text is shown
  useEffect(() => {
    if (!internalError) return;
    const result = validateDateText(textValueRef.current, { required, min, max });
    setInternalError(result.error);
  }, [internalError, required, min, max]);

  // Keep native custom validity in sync
  useEffect(() => {
    if (textInputRef.current) {
      textInputRef.current.setCustomValidity(internalError || '');
    }
  }, [internalError]);

  // Block enclosing <form> submission (including noValidate forms) when manual date text is invalid
  useEffect(() => {
    const input = textInputRef.current;
    const form = input?.form;
    if (!form) return;

    const handleFormSubmitCapture = (event: SubmitEvent) => {
      if (disabled) return;
      const result = validateDateText(textValueRef.current, { required, min, max });
      if (!result.valid) {
        if (!event.defaultPrevented) {
          input.focus({ preventScroll: true });
        }
        event.preventDefault();
        event.stopPropagation();
        setInternalError(result.error);
        input.setCustomValidity(result.error || 'Zadejte platné datum.');
      } else {
        setInternalError(null);
        input.setCustomValidity('');
      }
    };

    form.addEventListener('submit', handleFormSubmitCapture, true);
    return () => form.removeEventListener('submit', handleFormSubmitCapture, true);
  }, [disabled, required, min, max]);

  const handleTextChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const nextText = e.target.value;
    setTextValue(nextText);

    const result = validateDateText(nextText, { required, min, max });
    if (result.valid) {
      setInternalError(null);
      if (result.iso !== value) {
        internalEditRef.current = true;
        onChange(result.iso);
      }
    } else if (internalError) {
      setInternalError(result.error);
    }
  };

  const handleBlur = () => {
    const result = validateDateText(textValue, { required, min, max });
    if (result.valid) {
      setInternalError(null);
      setTextValue(result.iso ? isoToCzechDate(result.iso) : '');
      if (result.iso !== value) {
        onChange(result.iso);
      }
    } else {
      setInternalError(result.error);
    }
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Enter') {
      const result = validateDateText(textValue, { required, min, max });
      if (!result.valid) {
        e.preventDefault();
        e.stopPropagation();
        setInternalError(result.error);
      } else {
        setInternalError(null);
        setTextValue(result.iso ? isoToCzechDate(result.iso) : '');
        if (result.iso !== value) {
          onChange(result.iso);
        }
      }
    }
  };

  const handleNativePickerChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const nextIso = e.target.value;
    const result = validateDateText(nextIso, { required, min, max });
    setTextValue(isoToCzechDate(nextIso));
    if (result.valid) {
      setInternalError(null);
      onChange(nextIso);
    } else {
      setInternalError(result.error);
    }
    requestAnimationFrame(() => {
      const input = textInputRef.current;
      if (!input) return;
      input.dispatchEvent(new Event('input', { bubbles: true }));
      input.dispatchEvent(new Event('change', { bubbles: true }));
      input.focus();
    });
  };

  const triggerPicker = (event: React.MouseEvent<HTMLButtonElement>) => {
    if (disabled) return;
    const input = hiddenDateInputRef.current;
    if (input) {
      event.currentTarget.focus({ preventScroll: true });
      try {
        input.showPicker();
      } catch {
        textInputRef.current?.focus();
      }
    }
  };

  const effectiveAriaInvalid = ariaInvalid || Boolean(internalError) || undefined;
  const describedBy = [ariaDescribedBy, internalError ? errorId : null].filter(Boolean).join(' ') || undefined;
  const isDraftMismatch = textValue.trim() !== (value ? isoToCzechDate(value) : '') || Boolean(internalError);

  return (
    <div className={className}>
      <div className="relative flex items-center">
        <input
          ref={textInputRef}
          type="text"
          id={id}
          required={required}
          data-initial-focus={dataInitialFocus ? 'true' : undefined}
          data-date-draft-dirty={isDraftMismatch ? 'true' : undefined}
          aria-invalid={effectiveAriaInvalid}
          aria-describedby={describedBy}
          disabled={disabled}
          placeholder={placeholder}
          value={textValue}
          onChange={handleTextChange}
          onBlur={handleBlur}
          onKeyDown={handleKeyDown}
          className="w-full min-h-[2.125rem] py-1.5 pl-3 pr-9 bg-surface border border-field-border rounded-control tabular-nums text-xs font-semibold text-ink disabled:bg-surface-raised disabled:text-ink-secondary"
        />

        {/* Calendar trigger icon button */}
        <div className="absolute right-0 inset-y-0 flex items-center justify-center pr-1">
          <button
            type="button"
            disabled={disabled}
            onClick={triggerPicker}
            aria-label="Otevřít kalendář"
            title="Otevřít kalendář"
            data-compact-touch="exempt"
            className="h-full min-h-0 px-1.5 inline-flex items-center justify-center text-ink-secondary hover:text-primary-ink rounded transition-colors"
          >
            <CalendarIcon aria-hidden="true" className="w-4 h-4" />
          </button>

          {/* Hidden native HTML date input to leverage browser calendar picker */}
          <input
            ref={hiddenDateInputRef}
            id={id ? `${id}-picker` : undefined}
            aria-hidden="true"
            data-no-dirty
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
      {internalError && (
        <p id={errorId} role="alert" className="mt-1 text-xs font-medium text-danger">
          {internalError}
        </p>
      )}
    </div>
  );
};
