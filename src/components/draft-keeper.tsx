"use client";
import { useEffect, useRef } from "react";

const KEY = "bizmate-draft";
/** Remembers the request someone typed before they had an account, on their own device only. */
export function DraftKeeper({ value }: { value: string }) {
  useEffect(() => { try { localStorage.setItem(KEY, value); } catch { /* private browsing */ } }, [value]);
  return null;
}
/** Hands the kept request to the next form. */
export function DraftInput() {
  const ref = useRef<HTMLInputElement>(null);
  useEffect(() => { try { if (ref.current) ref.current.value = localStorage.getItem(KEY) ?? ""; } catch { /* nothing kept */ } }, []);
  return <input ref={ref} type="hidden" name="draft" />;
}
export function DraftClear() {
  useEffect(() => { try { localStorage.removeItem(KEY); } catch { /* nothing kept */ } }, []);
  return null;
}
