import { useCallback, useMemo, useState } from 'react';
import type { ZodType, ZodTypeDef } from 'zod';

/**
 * LITE-16: react-hook-form yerine hafif, kontrollu form durumu + zod.safeParse.
 * Dogrulama davranisi onceki `mode: 'onTouched'` ile aynidir: bir alanin hatasi
 * alan blur oldugunda (veya submit denendiginde) gorunur; sonrasinda her
 * degisiklikte yeniden hesaplanir.
 */
export type ZodFormValues = Record<string, string | undefined>;

export type ZodForm<TIn extends ZodFormValues, TOut> = {
  values: TIn;
  /** Yalnizca gosterilmesi gereken (touched/submitted) alanlarin ilk hata mesaji. */
  errors: Partial<Record<keyof TIn, string>>;
  setValue: <K extends keyof TIn>(name: K, value: TIn[K]) => void;
  touch: (name: keyof TIn) => void;
  /** Gecerliyse onValid'i zod'un cozumlenmis (trim/lowercase uygulanmis) verisiyle cagirir. */
  submit: (onValid: (data: TOut) => void) => () => void;
};

export function firstErrorsByPath<TIn extends ZodFormValues>(
  issues: { path: (string | number)[]; message: string }[],
): Partial<Record<keyof TIn, string>> {
  const out: Partial<Record<keyof TIn, string>> = {};
  for (const issue of issues) {
    const key = issue.path[0] as keyof TIn | undefined;
    if (key === undefined || out[key] !== undefined) continue;
    out[key] = issue.message;
  }
  return out;
}

export function useZodForm<TIn extends ZodFormValues, TOut = TIn>(
  schema: ZodType<TOut, ZodTypeDef, TIn>,
  initial: TIn,
): ZodForm<TIn, TOut> {
  const [values, setValues] = useState<TIn>(initial);
  const [touched, setTouched] = useState<Partial<Record<keyof TIn, boolean>>>({});
  const [submitted, setSubmitted] = useState(false);

  const allErrors = useMemo((): Partial<Record<keyof TIn, string>> => {
    const parsed = schema.safeParse(values);
    return parsed.success ? {} : firstErrorsByPath<TIn>(parsed.error.issues);
  }, [schema, values]);

  const errors = useMemo(() => {
    if (submitted) return allErrors;
    const visible: Partial<Record<keyof TIn, string>> = {};
    for (const key of Object.keys(allErrors) as (keyof TIn)[]) {
      if (touched[key]) visible[key] = allErrors[key];
    }
    return visible;
  }, [allErrors, touched, submitted]);

  const setValue = useCallback(<K extends keyof TIn>(name: K, value: TIn[K]) => {
    setValues((prev) => (prev[name] === value ? prev : { ...prev, [name]: value }));
  }, []);

  const touch = useCallback((name: keyof TIn) => {
    setTouched((prev) => (prev[name] ? prev : { ...prev, [name]: true }));
  }, []);

  const submit = useCallback(
    (onValid: (data: TOut) => void) => () => {
      setSubmitted(true);
      const parsed = schema.safeParse(values);
      if (parsed.success) onValid(parsed.data);
    },
    [schema, values],
  );

  return { values, errors, setValue, touch, submit };
}
