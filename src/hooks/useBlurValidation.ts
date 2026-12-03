import { useRef, useState, type FocusEvent, type FormEvent } from 'react';
import type { ZodType } from '../../server/src/shared/contracts';

export function useBlurValidation(fields: Record<string, ZodType>) {
  const [errors, setErrors] = useState<Record<string, string>>({});
  const editedInputs = useRef(new WeakSet<HTMLInputElement>());
  const onBlur = (event: FocusEvent<HTMLFormElement>) => {
    const field = event.target;
    if (!(field instanceof HTMLInputElement) || !fields[field.name] || !editedInputs.current.has(field)) return;
    const result = fields[field.name].safeParse(field.value);
    setErrors(previous => ({ ...previous, [field.name]: result.success ? '' : result.error.issues[0]?.message || 'Zkontrolujte údaj.' }));
  };
  const onChange = (event: FormEvent<HTMLFormElement>) => {
    const field = event.target;
    if (!(field instanceof HTMLInputElement) || !fields[field.name]) return;
    editedInputs.current.add(field);
    setErrors(previous => previous[field.name] ? { ...previous, [field.name]: '' } : previous);
  };
  return { errors, onBlur, onChange };
}
